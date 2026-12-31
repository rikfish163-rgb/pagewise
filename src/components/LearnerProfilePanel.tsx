'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  dominantLearnerErrors,
  learnerStylePreview,
  NOTE_FORMAT_OPTIONS,
} from '../lib/learner-profile';
import { errorTypeLabels } from '../lib/learning-memory';
import type { LearnerCognitiveSlots, LearnerErrorCategory, LearnerProfileState } from '../lib/v3-contract';
import { useLocale } from './LocaleProvider';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import './learner-profile-panel.css';

const EN_ERROR_LABELS: Record<LearnerErrorCategory, string> = {
  concept: 'Concept confusion',
  derivation: 'Derivation jumps',
  boundary: 'Boundary conditions',
  application: 'Problem transfer',
  recall: 'Formula/definition recall',
};

async function profile(method = 'GET', slots?: Changes): Promise<LearnerProfileState> {
  const response = await fetch('/api/study/profile', {
    method,
    body: slots ? JSON.stringify({ slots }) : undefined,
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await response.json<{ error?: string; profile: LearnerProfileState }>();
  if (!response.ok) throw new Error(data.error ?? response.statusText);
  return data.profile;
}

type Style = Pick<LearnerCognitiveSlots,
  'rigorPreference' | 'proofVsIntuitionWeight' | 'socraticTolerance' | 'stepGranularity'>;
type Changes = Partial<Style & Pick<LearnerCognitiveSlots, 'customPreference' | 'noteFormattingStyle'>>;
export const tutoringStyles = [
  { zh: '直觉', en: 'Intuitive', slots: {
    rigorPreference: 30, proofVsIntuitionWeight: 85, socraticTolerance: 30, stepGranularity: 'balanced',
  } },
  { zh: '严谨', en: 'Rigorous', slots: {
    rigorPreference: 90, proofVsIntuitionWeight: 25, socraticTolerance: 35, stepGranularity: 'micro_steps',
  } },
  { zh: '引导', en: 'Guided', slots: {
    rigorPreference: 55, proofVsIntuitionWeight: 55, socraticTolerance: 85, stepGranularity: 'micro_steps',
  } },
] as const satisfies readonly { zh: string; en: string; slots: Style }[];

export function LearnerProfilePanel() {
  const { locale, t } = useLocale();
  const en = locale === 'en';
  const styleGroupId = useId();
  const [current, setCurrent] = useState<LearnerProfileState>();
  const [draft, setDraft] = useState<Changes>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const pending = useRef<Changes>({});
  const timer = useRef<number | undefined>(undefined);
  const writing = useRef(false);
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

  const slots = current && { ...current.slots, ...draft };
  const selected = slots && (slots.socraticTolerance >= 65 ? '引导'
    : slots.rigorPreference >= 68 ? '严谨' : slots.proofVsIntuitionWeight >= 68 ? '直觉' : '均衡');

  // Only queue user edits. A later response must never replace typing that followed its request.
  const flush = useCallback(async function flush() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    if (writing.current || !Object.keys(pending.current).length) return;
    const changes = pending.current;
    pending.current = {};
    writing.current = true;
    setSaving(true);
    setError('');
    try {
      const next = await profile('PATCH', changes);
      setCurrent(next);
      setDraft(pending.current);
      setSaved(true);
      window.dispatchEvent(new CustomEvent('pagewise:profile-updated', { detail: next }));
    } catch (e) {
      const newerEdits = Object.keys(pending.current).length > 0;
      pending.current = { ...changes, ...pending.current };
      setError(String(e));
      if (!newerEdits) return;
    } finally {
      writing.current = false;
      setSaving(false);
    }
    if (timer.current === undefined && Object.keys(pending.current).length) void flush();
  }, []);

  function edit(change: Changes) {
    setError('');
    setSaved(false);
    setConfirmReset(false);
    pending.current = { ...pending.current, ...change };
    setDraft(previous => ({ ...previous, ...change }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 600);
  }

  useEffect(() => () => {
    if (timer.current !== undefined) {
      void flush();
    }
  }, [flush]);

  useEffect(() => {
    if (!confirmReset) return;
    const timeout = window.setTimeout(() => setConfirmReset(false), 3000);
    return () => window.clearTimeout(timeout);
  }, [confirmReset]);

  async function reset() {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    setResetting(true);
    setSaved(false);
    setError('');
    window.clearTimeout(timer.current);
    timer.current = undefined;
    try {
      const next = await profile('DELETE');
      pending.current = {};
      setDraft({});
      setCurrent(next);
      window.dispatchEvent(new CustomEvent('pagewise:profile-updated', { detail: next }));
    } catch (e) {
      setError(String(e));
    } finally {
      setResetting(false);
    }
  }
  const usagePct = current ? Math.min(100, Math.round((current.tokenCount / current.tokenBudget) * 100)) : 0;
  const dominantErrors = dominantLearnerErrors(current?.slots.errorTypeCounts, 3);

  return (
    <section className="pw-profile" aria-busy={resetting}>
      <header>
        <strong>{en ? 'My study habits' : '我的学习习惯'}</strong>
        {current && (
          <small>
            {current.interactionCount > 0
              ? en
                ? `Learned from ${current.interactionCount} sessions`
                : `已学习 ${current.interactionCount} 次互动偏好`
              : en
                ? 'Adapts as you study'
                : '随学习过程持续进化'}
          </small>
        )}
        <small role="status">
          {resetting ? (en ? 'Resetting…' : '正在重置…')
            : saving ? (en ? 'Saving…' : '保存中…')
            : !error && Object.keys(draft).length ? (en ? 'Unsaved changes' : '有未保存更改')
            : saved && !error ? (en ? 'Saved' : '已保存') : null}
        </small>
        {current && (
          <button
            type="button"
            className="profile-save-btn"
            disabled={resetting || saving || !Object.keys(draft).length}
            onClick={() => void flush()}
          >
            {saving ? (en ? 'Saving…' : '保存中…') : (en ? 'Save preferences' : '保存偏好')}
          </button>
        )}
      </header>

      {!current && !error && (
        <div className="profile-skeleton" aria-hidden="true">
          <span className="pw-light-rail" />
          <div className="profile-skeleton-pills" />
          <div className="profile-skeleton-area" />
          <div className="profile-skeleton-row">
            <div className="profile-skeleton-field" />
            <div className="profile-skeleton-field" />
          </div>
          <div className="profile-skeleton-preview" />
        </div>
      )}

      {current && slots && (
        <>
          <fieldset disabled={resetting}>
            <SpringLayoutGroup id={styleGroupId}>
              <div className="profile-styles" role="group" aria-label={en ? 'Tutoring style' : '讲解风格'}>
                {[
                  { zh: '均衡', en: 'Balanced', slots: { rigorPreference: 56, proofVsIntuitionWeight: 46, socraticTolerance: 50 } },
                  ...tutoringStyles,
                ].map((style) => {
                  const isPressed = selected === style.zh;
                  return (
                    <button
                      key={style.zh}
                      type="button"
                      aria-pressed={isPressed}
                      onClick={() => edit(style.slots)}
                    >
                      {isPressed && <SpringPill layoutId={`${styleGroupId}-pill`} className="profile-style-pill" />}
                      <span className="profile-style-label">{en ? style.en : style.zh}</span>
                    </button>
                  );
                })}
              </div>
            </SpringLayoutGroup>
            <div className="profile-sliders" role="group" aria-label={en ? 'Fine-tune tutoring dimensions' : '精细调节辅导维度'}>
              <label className="profile-slider-row">
                <span className="profile-slider-head">
                  <span>{en ? 'Derivation rigor' : '推导严谨度'}</span>
                  <output>{Math.round(slots.rigorPreference)}%</output>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={2}
                  value={Math.round(slots.rigorPreference)}
                  aria-label={en ? 'Derivation rigor' : '推导严谨度'}
                  onChange={(e) => edit({ rigorPreference: Number(e.target.value) })}
                />
              </label>
              <label className="profile-slider-row">
                <span className="profile-slider-head">
                  <span>{en ? 'Intuition & examples' : '直觉举例比重'}</span>
                  <output>{Math.round(slots.proofVsIntuitionWeight)}%</output>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={2}
                  value={Math.round(slots.proofVsIntuitionWeight)}
                  aria-label={en ? 'Intuition & examples' : '直觉举例比重'}
                  onChange={(e) => edit({ proofVsIntuitionWeight: Number(e.target.value) })}
                />
              </label>
              <label className="profile-slider-row">
                <span className="profile-slider-head">
                  <span>{en ? 'Socratic follow-up' : '启发式反问频率'}</span>
                  <output>{Math.round(slots.socraticTolerance)}%</output>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={2}
                  value={Math.round(slots.socraticTolerance)}
                  aria-label={en ? 'Socratic follow-up' : '启发式反问频率'}
                  onChange={(e) => edit({ socraticTolerance: Number(e.target.value) })}
                />
              </label>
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
                onChange={(e) => edit({ customPreference: e.target.value })}
              />
            </label>

            <div className="profile-select-row">
              <label>
                {en ? 'Step detail' : '讲解细致程度'}
                <select
                  value={slots.stepGranularity}
                  onChange={(e) =>
                    edit({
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
                    edit({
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

            <aside className="profile-preview" aria-live="polite" aria-atomic="true">
              <strong>{t('讲解风格预览')}</strong>
              <p>{learnerStylePreview(slots).map(item => t(item)).join(' · ')}</p>
            </aside>
          </fieldset>

          {dominantErrors.length > 0 && (
            <aside className="profile-fingerprint">
              <strong>{en ? 'Frequent mistake areas' : '高频易错环节'}</strong>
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
            <summary>{en ? 'Developer exports' : '开发者导出'}</summary>
            <div className="profile-actions">
              <a className="profile-export-pill" href="/api/study/profile/export" download="SKILL.md">{t('导出已保存的学习习惯为 SKILL.md')}</a>
              <a className="profile-export-pill" href="/api/study/profile" download="profile.json">JSON</a>
            </div>
            <label>
              {en
                ? `Profile capacity ${usagePct}% · Update #${current.version}`
                : `偏好容量 ${usagePct}% · 第 ${current.version} 次更新`}
              <div
                className="profile-capacity-bar"
                role="progressbar"
                aria-label={en ? 'Profile capacity' : '偏好容量'}
                aria-valuemin={0}
                aria-valuemax={current.tokenBudget}
                aria-valuenow={current.tokenCount}
              >
                <span className="profile-capacity-fill" style={{ width: `${usagePct}%` }} />
              </div>
            </label>
          </details>
          <div className="profile-actions">
            <button
              type="button"
              disabled={saving || resetting}
              onClick={reset}
              className={`profile-reset${confirmReset ? ' is-confirming' : ''}`}
            >
              {confirmReset ? (en ? 'Confirm reset and clear history' : '确认重置并清空记录') : (en ? 'Reset' : '重置')}
            </button>
            {confirmReset && <small role="status">{en ? 'Press again within 3 seconds.' : '3 秒内再次点击确认。'}</small>}
          </div>
        </>
      )}
      {error && <p role="alert">{error} {Object.keys(draft).length > 0 &&
        <button type="button" onClick={flush}>{en ? 'Retry' : '重试'}</button>}</p>}
    </section>
  );
}
export default LearnerProfilePanel;
