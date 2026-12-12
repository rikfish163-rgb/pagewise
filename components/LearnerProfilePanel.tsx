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
    rigorPreference: en ? 'Rigor' : '严谨度',
    proofVsIntuitionWeight: en ? 'Intuition over proof' : '直觉优先度',
    socraticTolerance: en ? 'Guided questions' : '引导式追问接受度',
  };
  return (
    <section className="pw-profile" aria-busy={busy}>
      <header>
        <strong>{en ? 'Learning preferences' : '跨课程学习画像'}</strong>
        {current && (
          <small>
            {en ? `${current.interactionCount} interactions` : `已交互 ${current.interactionCount} 次`} · v{current.version}
          </small>
        )}
        {dirty && <strong className="profile-dirty" role="status">{en ? 'Unsaved changes' : '有未保存的改动'}</strong>}
      </header>
      {current && slots && (
        <>
          <label>
            {current.tokenCount} / {current.tokenBudget} tokens
            <meter min={0} max={current.tokenBudget} value={current.tokenCount} />
          </label>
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
              {en ? 'Explanation depth' : '步骤粒度'}
              <select
                value={slots.stepGranularity}
                onChange={(e) =>
                  setDraft({
                    ...slots,
                    stepGranularity: e.target.value as LearnerCognitiveSlots['stepGranularity'],
                  })
                }
              >
                <option value="compact">{en ? 'Compact' : '紧凑'}</option>
                <option value="balanced">{en ? 'Balanced' : '平衡'}</option>
                <option value="micro_steps">{en ? 'Micro steps' : '微步骤'}</option>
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
                    {en ? v.replaceAll('_', ' ') : ['结构化提纲', '康奈尔问答', '公式清单', '精炼要点'][i]}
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
                  if (window.confirm(en ? 'Reset preferences and interaction count?' : '重置偏好和交互计数？'))
                    void save('DELETE');
                }}
              >
                {en ? 'Reset' : '重置'}
              </button>
            </div>
          </fieldset>
          {slots.crossCourseBlindSpots.length ? (
            <aside>
              <strong>{en ? 'Recurring blind spots' : '反复出现的盲点'}</strong>
              <p>{slots.crossCourseBlindSpots.map(item=>t(item)).join(' · ')}</p>
            </aside>
          ) : (
            <aside>{en ? 'No recurring blind spots yet. Follow-up questions and difficult flashcards will help identify them.'
              : '暂未发现跨课程盲点。继续追问或复习闪卡后，这里会提示需要再次辨析的知识点。'}</aside>
          )}
          <details open>
            <summary>{en ? 'Current teaching directives' : '当前讲解指令'}</summary>
            <ul>
              {current.directives.map((item) => (
                <li key={item}>{t(item)}</li>
              ))}
            </ul>
          </details>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export default LearnerProfilePanel;
