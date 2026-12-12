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
  const title = (id: string) =>
    en ? id.replaceAll('_', ' ') : COURSE_SKILL_TEMPLATES[id as keyof typeof COURSE_SKILL_TEMPLATES].title;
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
        ['unhelpful', en ? 'Unhelpful' : '没帮助'],
        ['reask', en ? 'Still unclear' : '追问未懂'],
        ['note_adopted', en ? 'Note adopted' : '采纳笔记'],
      ].map(([signal, label]) => (
        <button key={signal} disabled={busy} onClick={() => update({ruleId, signal}, true)}>{label}</button>
      ))}
    </div>
  );
  return (
    <section className="pw-skills" aria-busy={busy}>
      <header>
        <strong>{en ? 'Review skill' : '课程复习策略'}</strong>
        <small>{course}</small>
      </header>
      {rec && (
        <aside>
          <small>
            {en ? 'Suggested' : '推荐'} · {rec.confidence}%
          </small>
          <strong>{title(rec.skillId)}</strong>
          <p>{en ? 'Matched against course, files and chapter content.' : rec.rationale}</p>
          <button
            className="mount"
            disabled={busy || state?.skillId === rec.skillId}
            onClick={() => update({ skillId: rec.skillId, autoRecommended: true })}
          >
            {state?.skillId === rec.skillId
              ? en
                ? 'Active'
                : '已挂载'
              : en
                ? 'Apply suggestion'
                : '挂载推荐策略'}
          </button>
        </aside>
      )}
      <label>
        {en ? 'Discipline' : '切换学科策略'}
        <select value={state?.skillId ?? ''} disabled={busy} onChange={(e) => update({ skillId: e.target.value })}>
          <option disabled value="">
            {en ? 'Choose a skill' : '请选择'}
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
            <summary>{en ? 'Teaching directives' : '基础讲解指令'}</summary>
            <ul>
              {state.baseDirectives.map((d) => (
                <li key={d}>{t(d)}</li>
              ))}
            </ul>
          </details>
          <header>
            <strong>{en ? 'Mistake rules' : '错因规则'} · v{state.version}</strong>
            <small>
              {state.tokenCount} / {state.tokenBudget} tokens
            </small>
          </header>
          <meter aria-label="Skill tokens" min={0} max={state.tokenBudget} value={state.tokenCount} />
          {state.pruned && <p role="status">{en ? 'Rules trimmed to the 420-token limit.' : '已按 420 token 上限自动精简旧规则'}</p>}
          {!state.rules.length && feedbackActions()}
          <ul>
            {state.rules.map((rule) => (
              <li key={rule.id}>
                <strong>{t(rule.pattern)}</strong>
                <p>{t(rule.heuristic)}</p>
                <header>
                  <small>
                    {en ? 'Weight' : '权重'} {rule.weight} · ×{rule.hits}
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
              aria-label={en ? 'Mistake' : '错因'}
              disabled={busy}
              value={pattern}
              maxLength={80}
              onChange={(e) => setPattern(e.target.value)}
              placeholder={en ? 'Describe a recurring mistake' : '输入反复出错的地方'}
            />
            <button disabled={busy || !pattern.trim()}>{en ? 'Record' : '记录错因'}</button>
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
