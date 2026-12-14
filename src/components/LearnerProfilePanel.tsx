'use client';

import { useEffect, useState } from 'react';
import {
  dominantLearnerErrors,
  NOTE_FORMAT_OPTIONS,
  UNIVERSITY_TUTOR_PRESETS,
  type UniversityTutorPreset,
} from '../lib/learner-profile';
import { errorTypeLabels } from '../lib/learning-memory';
import type { LearnerCognitiveSlots, LearnerErrorCategory, LearnerProfileState } from '../lib/v3-contract';
import { useLocale } from './LocaleProvider';
import './learner-profile-panel.css';

const EN_ERROR_LABELS: Record<LearnerErrorCategory, string> = {
  concept: 'Concept confusion',
  derivation: 'Derivation jumps',
  boundary: 'Boundary conditions',
  application: 'Problem transfer',
  recall: 'Formula/definition recall',
};

async function profile(method = 'GET', slots?: Partial<LearnerCognitiveSlots>): Promise<LearnerProfileState> {
  const response = await fetch('/api/study/profile', {
    method,
    body: slots ? JSON.stringify({ slots }) : undefined,
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await response.json<{ error?: string; profile: LearnerProfileState }>();
  if (!response.ok) throw new Error(data.error ?? response.statusText);
  return data.profile;
}

export function LearnerProfilePanel() {
  const { locale, t } = useLocale();
  const en = locale === 'en';
  const [current, setCurrent] = useState<LearnerProfileState>();
  const [draft, setDraft] = useState<LearnerCognitiveSlots>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    profile()
      .then((p) => {
        if (active) setCurrent(p);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);

  const slots = draft ?? current?.slots;
  const dirty = !!draft && JSON.stringify(current?.slots) !== JSON.stringify(draft);

  async function save(method: string) {
    setBusy(true);
    setError('');
    try {
      const changes: Partial<LearnerCognitiveSlots> | undefined =
        method === 'PATCH' && draft && current
          ? Object.fromEntries(
              Object.entries(draft).filter(
                ([key, value]) =>
                  JSON.stringify(value) !== JSON.stringify(current.slots[key as keyof LearnerCognitiveSlots]),
              ),
            )
          : undefined;
      if (method === 'PATCH' && draft && current) {
        if (!draft.customPreference && current.slots.customPreference) {
          changes!.customPreference = '';
        }
        if (!draft.tutoringPresetId && current.slots.tutoringPresetId) {
          changes!.tutoringPresetId = '';
        }
      }
      const next = await profile(method, method === 'PATCH' ? changes : undefined);
      setCurrent(next);
      setDraft(undefined);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pagewise:profile-updated', { detail: next }));
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  function applyPreset(preset: UniversityTutorPreset) {
    if (!slots) return;
    setDraft({
      ...slots,
      ...preset.patch,
      tutoringPresetId: preset.id,
    });
  }

  const labels = {
    rigorPreference: en ? 'Depth & rigor' : '推导严谨度',
    proofVsIntuitionWeight: en ? 'Intuition & examples first' : '偏重直觉与举例',
    socraticTolerance: en ? 'Guiding questions' : '启发式反问',
  };
  const usagePct = current ? Math.min(100, Math.round((current.tokenCount / current.tokenBudget) * 100)) : 0;
  const dominantErrors = dominantLearnerErrors(current?.slots.errorTypeCounts, 3);

  return (
    <section className="pw-profile" aria-busy={busy}>
      <header>
        <strong>{en ? 'My study habits' : '我的学习习惯'}</strong>
        {current && (
          <small>
            {current.interactionCount > 0
              ? en
                ? `${current.interactionCount} study signals`
                : `已沉淀 ${current.interactionCount} 次学习信号`
              : en
                ? 'Adapts as you study'
                : '随学习过程持续进化'}
          </small>
        )}
        {dirty && (
          <strong className="profile-dirty" role="status">
            {en ? 'Unsaved changes' : '有未保存的改动'}
          </strong>
        )}
      </header>

      {current && slots && (
        <>
          <fieldset disabled={busy}>
            <div className="profile-section">
              <span className="profile-section-title">
                {en ? 'University course presets' : '高校课程辅导预设（一键切换）'}
              </span>
              <div className="profile-preset-grid" role="group" aria-label={en ? 'Course presets' : '高校课程辅导预设'}>
                {UNIVERSITY_TUTOR_PRESETS.map((preset) => {
                  const active = slots.tutoringPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`profile-preset-btn${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => applyPreset(preset)}
                    >
                      <strong>{en ? preset.labelEn : preset.label}</strong>
                      <small>{en ? preset.coursesEn : preset.courses}</small>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="profile-custom-field">
              <span>
                {en ? 'Custom tutoring preference' : '自定义辅导方式喜好'}
                <small className="profile-char-count">{(slots.customPreference ?? '').length}/240</small>
              </span>
              <textarea
                rows={3}
                maxLength={240}
                value={slots.customPreference ?? ''}
                placeholder={
                  en
                    ? 'e.g. Start with physical intuition, show every derivation step without skipping, end with one exam-style check.'
                    : '例如：先讲物理直觉再做数学证明，公式一步不跳，标明边界条件，最后给一道考研难度变式题。'
                }
                onChange={(e) => setDraft({ ...slots, customPreference: e.target.value })}
              />
            </label>

            <div className="profile-select-row">
              <label>
                {en ? 'Step detail' : '讲解细致程度'}
                <select
                  value={slots.stepGranularity}
                  onChange={(e) =>
                    setDraft({
                      ...slots,
                      stepGranularity: e.target.value as LearnerCognitiveSlots['stepGranularity'],
                    })
                  }
                >
                  <option value="compact">{en ? 'Concise' : '简洁直给'}</option>
                  <option value="balanced">{en ? 'Balanced' : '适中'}</option>
                  <option value="micro_steps">{en ? 'Step by step' : '一步步展开'}</option>
                </select>
              </label>
              <label>
                {en ? 'Default note format' : '默认笔记格式'}
                <select
                  value={slots.noteFormattingStyle}
                  onChange={(e) =>
                    setDraft({
                      ...slots,
                      noteFormattingStyle: e.target.value as LearnerCognitiveSlots['noteFormattingStyle'],
                    })
                  }
                >
                  {NOTE_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {en ? opt.labelEn : opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
              <label key={key}>
                <span>
                  {labels[key]} <output>{slots[key]}</output>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={slots[key]}
                  onChange={(e) => setDraft({ ...slots, [key]: e.target.valueAsNumber })}
                />
              </label>
            ))}

            <div className="profile-actions">
              <button type="button" className="save" disabled={!dirty} onClick={() => save('PATCH')}>
                {en ? 'Save preferences' : '保存偏好'}
              </button>
              <button type="button" disabled={dirty} onClick={() => save('GET')}>
                {en ? 'Refresh' : '刷新'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      en
                        ? 'Reset your study habits and clear recorded history?'
                        : '确定恢复默认学习习惯并清空记录吗？',
                    )
                  ) {
                    void save('DELETE');
                  }
                }}
              >
                {en ? 'Reset' : '重置'}
              </button>
            </div>
          </fieldset>

          {dominantErrors.length > 0 && (
            <aside className="profile-fingerprint">
              <strong>{en ? 'Cognitive error tendencies' : '个人高频失分维度'}</strong>
              <div className="profile-chip-row">
                {dominantErrors.map((err) => (
                  <span key={err} className="profile-trait-chip">
                    {en ? EN_ERROR_LABELS[err] : errorTypeLabels[err]}
                  </span>
                ))}
              </div>
              <small>
                {en
                  ? 'AI automatically adds guardrails for these patterns across your courses.'
                  : 'AI 会在跨课程讲解时自动针对这些薄弱维度补全提示与反例。'}
              </small>
            </aside>
          )}

          <details>
            <summary>{en ? 'Current explanation style' : '当前生效的讲解指令'}</summary>
            <ul>
              {current.slots.customPreference && (
                <li>
                  <strong>{en ? 'Custom: ' : '自定义偏好：'}</strong>
                  {current.slots.customPreference}
                </li>
              )}
              {current.directives.map((item) => (
                <li key={item}>{t(item)}</li>
              ))}
            </ul>
          </details>
          <details>
            <summary>{en ? 'Advanced profile details' : '偏好容量与同步状态'}</summary>
            <label>
              {en
                ? `Profile capacity ${usagePct}% · Update #${current.version}`
                : `偏好容量 ${usagePct}% · 第 ${current.version} 次更新`}
              <meter min={0} max={current.tokenBudget} value={current.tokenCount} />
            </label>
          </details>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export default LearnerProfilePanel;
