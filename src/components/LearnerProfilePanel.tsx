'use client';

import { useEffect, useState } from 'react';
import type { LearnerCognitiveSlots, LearnerProfileState } from '../lib/v3-contract';
import { useLocale } from './LocaleProvider';
import './learner-profile-panel.css';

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
  const {locale,t} = useLocale();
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
      const changes =
        draft && current
          ? Object.fromEntries(
              Object.entries(draft).filter(
                ([key, value]) => value !== current.slots[key as keyof LearnerCognitiveSlots],
              ),
            )
          : undefined;
      setCurrent(await profile(method, method === 'PATCH' ? changes : undefined));
      setDraft(undefined);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const labels = {
    rigorPreference: en ? 'Depth & rigor' : '推导严谨度',
    proofVsIntuitionWeight: en ? 'Intuition & examples first' : '偏重直觉与举例',
    socraticTolerance: en ? 'Guiding questions' : '启发式反问',
  };
  const usagePct = current ? Math.min(100, Math.round((current.tokenCount / current.tokenBudget) * 100)) : 0;
  return (
    <section className="pw-profile" aria-busy={busy}>
      <header>
        <strong>{en ? 'My study habits' : '我的学习习惯'}</strong>
        {current && (
          <small>
            {current.interactionCount > 0
              ? (en ? `${current.interactionCount} study sessions recorded` : `已记录 ${current.interactionCount} 次有效学习`)
              : (en ? 'Adapts as you study' : '随学习过程自动适配')}
          </small>
        )}
        {dirty && <strong className="profile-dirty" role="status">{en ? 'Unsaved changes' : '有未保存的改动'}</strong>}
      </header>
      {current && slots && (
        <>
          <fieldset disabled={busy}>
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
              {en ? 'Note style' : '笔记格式'}
              <select
                value={slots.noteFormattingStyle}
                onChange={(e) =>
                  setDraft({
                    ...slots,
                    noteFormattingStyle: e.target.value as LearnerCognitiveSlots['noteFormattingStyle'],
                  })
                }
              >
                {['structured_outline', 'cornell_qa', 'formula_sheet', 'concise_bullets'].map((v, i) => (
                  <option key={v} value={v}>
                    {en
                      ? ['Structured outline', 'Cornell Q&A', 'Formula sheet', 'Concise bullets'][i]
                      : ['结构化提纲', '康奈尔问答', '公式清单', '精炼要点'][i]}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <button
                className="save"
                disabled={!dirty}
                onClick={() => save('PATCH')}
              >
                {en ? 'Save preferences' : '保存偏好'}
              </button>
              <button disabled={dirty} onClick={() => save('GET')}>{en ? 'Refresh' : '刷新'}</button>
              <button
                onClick={() => {
                  if (window.confirm(en ? 'Reset your study habits and clear recorded history?' : '确定恢复默认学习习惯并清空记录吗？'))
                    void save('DELETE');
                }}
              >
                {en ? 'Reset' : '重置'}
              </button>
            </div>
          </fieldset>
          {slots.crossCourseBlindSpots.length ? (
            <aside>
              <strong>{en ? 'Recurring weak spots' : '常卡壳的知识点'}</strong>
              <p>{slots.crossCourseBlindSpots.map(item=>t(item)).join(' · ')}</p>
            </aside>
          ) : (
            <aside>{en ? 'No recurring weak spots yet. Follow-up questions and flashcards will highlight topics worth revisiting.'
              : '暂未发现常卡壳的知识点。继续追问或刷闪卡后，这里会帮你标出需要重点巩固的内容。'}</aside>
          )}
          <details open>
            <summary>{en ? 'Current explanation style' : '当前讲解风格'}</summary>
            <ul>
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
