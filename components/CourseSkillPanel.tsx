'use client';

import { useEffect, useState } from 'react';
import { useLocale } from './LocaleProvider';
import { COURSE_SKILL_IDS, COURSE_SKILL_TEMPLATES, type CourseSkillRecommendation } from '../lib/course-skills';
import type { CourseSkillState } from '../lib/v3-contract';
import './course-skill-panel.css';

type Props = { course: string; documentNames?: string[]; sampleText?: string; chapterHeading?: string };
const endpoint = '/api/study/skills';
async function load(url: string, body?: unknown) {
  const res = await fetch(
    url,
    body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {},
  );
  const data = await res.json<{
    error?: string;
    state: (CourseSkillState & {pruned?:boolean}) | null;
    recommendation: CourseSkillRecommendation;
  }>();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data;
}
export function CourseSkillPanel(props: Props) {
  return <Binding key={props.course} {...props} />;
}
const EN_SKILL_TITLES: Record<keyof typeof COURSE_SKILL_TEMPLATES, string> = {
  stem_first_principles: 'Step-by-step formula derivation',
  stem_waveform_counterexample: 'Waveforms, spectra & edge cases',
  cs_systems_trace: 'Algorithms & system step-by-step',
  circuits_hardware_analysis: 'Circuits & hardware models',
  humanities_medical_recall: 'Concept links & active recall',
  exam_cram_distiller: 'Exam essentials & common traps',
};

function Binding({ course, documentNames, sampleText, chapterHeading }: Props) {
  const {locale,t} = useLocale();
  const en = locale === 'en';
  const [state, setState] = useState<(CourseSkillState & {pruned?:boolean}) | null>(null);
  const [rec, setRec] = useState<CourseSkillRecommendation>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [pattern, setPattern] = useState('');
  const query = '?course=' + encodeURIComponent(course);
  const context = JSON.stringify({ course, documentNames, sampleText, chapterHeading });
  const title = (id: string) => {
    const key = id as keyof typeof COURSE_SKILL_TEMPLATES;
    return en ? EN_SKILL_TITLES[key] : COURSE_SKILL_TEMPLATES[key].title;
  };
  useEffect(() => {
    let active = true;
    load(endpoint + query)
      .then((data) => {
        if (active) setState(data.state);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [query]);
  useEffect(() => {
    let active = true;
    load(endpoint + '/recommend', JSON.parse(context))
      .then((data) => {
        if (active) setRec(data.recommendation);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [context]);
  async function update(data: object, feedback = false) {
    setBusy(true);
    setError('');
    try {
      const response = await load(endpoint + (feedback ? '/feedback' : ''), { course, ...data });
      setState(response.state);
      if ('pattern' in data) setPattern('');
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  const feedbackActions = (ruleId?: string) => (
    <div>
      {[
        ['helpful', en ? 'Helpful' : '有帮助'],
        ['unhelpful', en ? 'Not helpful' : '没帮助'],
        ['reask', en ? 'Still unclear' : '还是没懂'],
        ['note_adopted', en ? 'Saved to notes' : '已采纳'],
      ].map(([signal, label]) => (
        <button key={signal} disabled={busy} onClick={() => update({ruleId, signal}, true)}>{label}</button>
      ))}
    </div>
  );
  const usagePct = state ? Math.min(100, Math.round((state.tokenCount / state.tokenBudget) * 100)) : 0;
  return (
    <section className="pw-skills" aria-busy={busy}>
      <header>
        <strong>{en ? 'Course tutoring style' : '本课辅导方式'}</strong>
        <small>{course}</small>
      </header>
      {rec && (
        <aside>
          <small>
            {en ? `Recommended · ${rec.confidence}% match` : `为你推荐 · 匹配度 ${rec.confidence}%`}
          </small>
          <strong>{title(rec.skillId)}</strong>
          <p>{en ? 'Matched from your course name, files, and chapter content.' : rec.rationale}</p>
          <button
            className="mount"
            disabled={busy || state?.skillId === rec.skillId}
            onClick={() => update({ skillId: rec.skillId, autoRecommended: true })}
          >
            {state?.skillId === rec.skillId
              ? en
                ? 'In use'
                : '正在使用'
              : en
                ? 'Use recommended style'
                : '使用推荐方式'}
          </button>
        </aside>
      )}
      <label>
        {en ? 'Tutoring style' : '切换辅导方式'}
        <select value={state?.skillId ?? ''} disabled={busy} onChange={(e) => update({ skillId: e.target.value })}>
          <option disabled value="">
            {en ? 'Choose a style' : '请选择辅导方式'}
          </option>
          {COURSE_SKILL_IDS.map((id) => (
            <option key={id} value={id}>
              {title(id)}
            </option>
          ))}
        </select>
      </label>
      {state && (
        <>
          <details>
            <summary>{en ? 'How AI explains this course' : 'AI 讲解重点'}</summary>
            <ul>
              {state.baseDirectives.map((d) => (
                <li key={d}>{t(d)}</li>
              ))}
            </ul>
          </details>
          <header>
            <strong>{en ? `Mistake reminders · v${state.version}` : `易错提醒 · 第 ${state.version} 版`}</strong>
            <small>
              {en ? `${usagePct}% used` : `已用篇幅 ${usagePct}%`}
            </small>
          </header>
          <meter aria-label={en ? 'Reminder capacity' : '易错提醒容量'} min={0} max={state.tokenBudget} value={state.tokenCount} />
          {state.pruned && <p role="status">{en ? 'Older reminders were trimmed to stay within the length limit.' : '提醒篇幅已满，已自动精简较早的条目。'}</p>}
          {!state.rules.length && feedbackActions()}
          <ul>
            {state.rules.map((rule) => (
              <li key={rule.id}>
                <strong>{t(rule.pattern)}</strong>
                <p>{t(rule.heuristic)}</p>
                <header>
                  <small>
                    {en ? `Priority ${rule.weight} · Seen ${rule.hits}×` : `重要度 ${rule.weight} · 出现 ${rule.hits} 次`}
                  </small>
                  {feedbackActions(rule.id)}
                </header>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (pattern.trim()) void update({ signal: 'mistake_recorded', pattern }, true);
            }}
          >
            <input
              aria-label={en ? 'Recurring mistake' : '易错点'}
              disabled={busy}
              value={pattern}
              maxLength={80}
              onChange={(e) => setPattern(e.target.value)}
              placeholder={en ? 'Note something you keep getting wrong' : '写下容易搞混或做错的地方'}
            />
            <button disabled={busy || !pattern.trim()}>{en ? 'Add reminder' : '记下易错点'}</button>
          </form>
          <footer>
            {en ? 'Export' : '导出'}{' '}
            <a href={endpoint + '/export' + query} download="SKILL.md">
              SKILL.md
            </a>{' '}
            ·{' '}
            <a href={endpoint + '/export' + query + '&format=json'} download>
              JSON
            </a>
          </footer>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export default CourseSkillPanel;
