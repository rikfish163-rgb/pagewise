'use client';

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import {
  mapSkillToPrimaryCategory,
  GENERAL_TUTOR_DIRECTIVES,
  PRIMARY_COURSE_SKILL_IDS,
  type CourseSkillId,
  type CourseSkillRecommendation,
} from '../lib/course-skills';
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
    state: (CourseSkillState & { pruned?: boolean }) | null;
    recommendation: CourseSkillRecommendation;
  }>();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data;
}

type EmptyCourseActions = {
  onCreateProject: (name: string) => Promise<void>;
  onOpenSample: () => void;
};

function TemplatePreview() {
  const { t } = useLocale();
  return (
    <aside className="skill-preview">
      <strong>{t('通用辅导模板预览')}</strong>
      <ol>{GENERAL_TUTOR_DIRECTIVES.map(item => <li key={item}>{t(item)}</li>)}</ol>
    </aside>
  );
}

function EmptyCourse({ onCreateProject, onOpenSample }: EmptyCourseActions) {
  const { t } = useLocale();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="pw-skills" aria-busy={busy}>
      <p>{t('创建项目或打开示例讲义，即可选择本课的辅导方式。')}</p>
      <form onSubmit={async event => {
        event.preventDefault();
        setBusy(true);
        setError('');
        try {
          await onCreateProject(name.trim());
        } catch (e) {
          setError(String(e));
        } finally {
          setBusy(false);
        }
      }}>
        <input required maxLength={100} aria-label={t('项目名称')} placeholder={t('项目名称')}
          disabled={busy} value={name} onChange={event => setName(event.target.value)} />
        <button className="mount" disabled={busy || !name.trim()}>{t('新建项目')}</button>
        <button type="button" disabled={busy} onClick={onOpenSample}>{t('打开示例讲义')}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <TemplatePreview />
    </section>
  );
}

export function CourseSkillPanel(props: Props | EmptyCourseActions) {
  if ('onCreateProject' in props) return <EmptyCourse {...props} />;
  return <Binding key={props.course} {...props} />;
}

const CATEGORY_META: Partial<Record<CourseSkillId, { zh: string; zhSub: string; en: string; enSub: string }>> = {
  stem_first_principles: {
    zh: '数理与工科推导',
    zhSub: '高数 / 线代 / 物理 / 工程 / 信号',
    en: 'STEM & Engineering Proof',
    enSub: 'Math / Physics / Signals / EE',
  },
  cs_systems_trace: {
    zh: '计算机与系统',
    zhSub: '数据结构 / 算法 / OS / 计网 / AI',
    en: 'CS & Systems',
    enSub: 'DSA / OS / Networks / AI',
  },
  econ_mgmt_modeling: {
    zh: '经管与金融',
    zhSub: '宏微观 / 计量 / 金融 / 运筹',
    en: 'Economics & Finance',
    enSub: 'Econ / Econometrics / Finance',
  },
  humanities_medical_recall: {
    zh: '医学与人文法政',
    zhSub: '医学 / 法学 / 文史哲 / 社科',
    en: 'Medicine, Law & Humanities',
    enSub: 'Medicine / Law / History / Soc',
  },
  research_paper_reading: {
    zh: '科研论文精读',
    zhSub: '顶会论文 / 文献综述 / 组会研讨',
    en: 'Research Paper Reading',
    enSub: '3-Pass Paper / Ablations / Survey',
  },
  exam_cram_distiller: {
    zh: '期末真题冲刺',
    zhSub: '高频考点 / 题型模板 / 易错复盘',
    en: 'Finals & Exam Sprint',
    enSub: 'High-yield / Patterns / Traps',
  },
};

function Binding({ course, documentNames, sampleText, chapterHeading }: Props) {
  const { locale, t } = useLocale();
  const en = locale === 'en';
  const hasCourse = Boolean(course.trim());
  const hasRecommendContext = hasCourse || Boolean(documentNames?.length || sampleText?.trim() || chapterHeading?.trim());
  const [state, setState] = useState<(CourseSkillState & { pruned?: boolean }) | null>(null);
  const [rec, setRec] = useState<CourseSkillRecommendation>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(hasCourse);
  const [pattern, setPattern] = useState('');
  const query = '?course=' + encodeURIComponent(course);
  const context = JSON.stringify({ course, documentNames, sampleText, chapterHeading });

  const metaOf = (id: string) => {
    const key = (Object.hasOwn(CATEGORY_META, id) ? id : 'stem_first_principles') as CourseSkillId;
    return CATEGORY_META[key] ?? CATEGORY_META.stem_first_principles!;
  };

  useEffect(() => {
    if (!hasCourse) return;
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
  }, [hasCourse, query]);

  useEffect(() => {
    if (!hasRecommendContext) return;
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
  }, [hasRecommendContext, context]);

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
    <div className="skill-feedback">
      {[
        ['helpful', en ? 'Helpful' : '有帮助'],
        ['unhelpful', en ? 'Not helpful' : '没帮助'],
        ['reask', en ? 'Still unclear' : '还是没懂'],
      ].map(([signal, label]) => (
        <button key={signal} disabled={busy} onClick={() => update({ ruleId, signal }, true)}>
          {label}
        </button>
      ))}
    </div>
  );

  const activeCategory = state ? mapSkillToPrimaryCategory(state.skillId as CourseSkillId) : null;
  const recCategory = rec ? mapSkillToPrimaryCategory(rec.skillId) : null;
  const showRecommendation = Boolean(rec && recCategory && rec.confidence >= 50);
  const displayed = activeCategory ?? (showRecommendation ? recCategory : null);
  const usagePct = state ? Math.min(100, Math.round((state.tokenCount / state.tokenBudget) * 100)) : 0;

  const unmount = async () => {
    if (!hasCourse || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint + query, { method: 'DELETE' });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || (en ? 'Failed to disable course tutoring.' : '停用失败，请重试。'));
      setState(null);
      setPattern('');
    } catch (e) {
      setError(e instanceof Error ? e.message : (en ? 'Failed to disable course tutoring.' : '停用失败，请重试。'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="pw-skills" aria-busy={busy}>
      <header>
        <strong>{en ? 'Course tutoring style' : '本课辅导方式'}</strong>
        <small>{course}</small>
      </header>

      {busy && !state ? <small role="status">{en ? 'Loading…' : '加载中…'}</small> : (
        <div className="skill-badge" role="status">
          <small>{state
            ? state.autoRecommended ? (en ? 'Auto-matched' : '自动匹配') : (en ? 'Your choice' : '手动选择')
            : displayed ? (en ? 'Suggested' : '匹配建议') : (en ? 'Default' : '默认')}</small>
          <strong>{displayed ? (en ? metaOf(displayed).en : metaOf(displayed).zh)
            : (en ? 'General tutoring' : '通用辅导')}</strong>
          {!state && showRecommendation && recCategory && hasCourse && (
            <button
              type="button"
              className="skill-quick-mount"
              disabled={busy}
              onClick={() => void update({ skillId: recCategory })}
            >
              {en ? 'Enable suggested' : '一键启用推荐方式'}
            </button>
          )}
        </div>
      )}

      <details className="skill-mode-picker">
        <summary>{en ? 'Change discipline' : '手动切换学科'}</summary>
        {!state && !busy && <TemplatePreview />}
        {showRecommendation && rec && recCategory && recCategory !== activeCategory && (
          <p>{en ? `Suggested for these materials: ${metaOf(recCategory).en}` : rec.rationale}</p>
        )}
        {!!state?.rules.length && (
          <p>{en ? 'Switching disciplines clears saved mistake reminders.' : '切换学科会清空当前的易错提醒。'}</p>
        )}
        <div className="skill-mode-grid" role="group" aria-label={en ? 'Discipline category' : '选择学科大类与辅导方式'}>
          {PRIMARY_COURSE_SKILL_IDS.map((id) => {
            const active = activeCategory === id;
            const recommended = showRecommendation && recCategory === id && !active;
            const meta = metaOf(id);
            return (
              <button
                key={id}
                type="button"
                className={`skill-mode-btn${active ? ' is-active' : ''}${recommended ? ' is-recommended' : ''}`}
                aria-pressed={active}
                disabled={busy || active || !hasCourse}
                onClick={() => update({ skillId: id })}
              >
                <span className="skill-mode-head">
                  <strong>{en ? meta.en : meta.zh}</strong>
                  {active && (
                    <span className="skill-mode-check" aria-hidden="true">
                      <Check size={13} strokeWidth={2.5} />
                    </span>
                  )}
                  {recommended && (
                    <span className="skill-mode-rec-badge">{en ? 'Suggested' : '推荐'}</span>
                  )}
                </span>
                <small>{en ? meta.enSub : meta.zhSub}</small>
              </button>
            );
          })}
        </div>
      </details>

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
            <strong>{en ? 'Mistake reminders' : '易错提醒'}</strong>
            {state.rules.length > 0 && (
              <small>{en ? `${state.rules.length} saved` : `已记录 ${state.rules.length} 条`}</small>
            )}
          </header>
          {state.pruned && (
            <p role="status">
              {en
                ? 'Older reminders were trimmed to stay within the length limit.'
                : '提醒篇幅已满，已自动精简较早的条目。'}
            </p>
          )}
          {!state.rules.length ? (
            <p>
              {en
                ? 'No mistake reminders yet. Note any tricky concepts below as you study.'
                : '暂无易错提醒。复习遇到容易混淆的地方时，可以在下方记下来。'}
            </p>
          ) : (
            <ul>
              {state.rules.map((rule) => (
                <li key={rule.id}>
                  <strong>{t(rule.pattern)}</strong>
                  <p>{t(rule.heuristic)}</p>
                  <header>
                    <small>
                      {en
                        ? `Seen ${rule.hits}×`
                        : `已提醒 ${rule.hits} 次`}
                    </small>
                    {feedbackActions(rule.id)}
                  </header>
                </li>
              ))}
            </ul>
          )}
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
          <details>
            <summary>{t('高级导出与规则状态')}</summary>
            <div>
              <small>
                {en
                  ? `Rule capacity ${usagePct}% (${state.tokenCount}/${state.tokenBudget} tokens) · Update #${state.version}`
                  : `规则容量 ${usagePct}%（${state.tokenCount}/${state.tokenBudget} tokens） · 第 ${state.version} 次更新`}
              </small>
              <div
                className="skill-capacity-bar"
                role="progressbar"
                aria-label={en ? 'Reminder capacity' : '易错提醒容量'}
                aria-valuemin={0}
                aria-valuemax={state.tokenBudget}
                aria-valuenow={state.tokenCount}
              >
                <span className="skill-capacity-fill" style={{ width: `${usagePct}%` }} />
              </div>
            </div>
            <footer className="skill-export-footer">
              <span>{en ? 'Export config:' : '导出配置：'}</span>
              <a className="skill-download" href={endpoint + '/export' + query} download="SKILL.md">
                {t('导出 SKILL.md')}
              </a>
              <a className="skill-download" href={endpoint + '/export' + query + '&format=json'} download>
                JSON
              </a>
              <button
                type="button"
                className="skill-disable-btn"
                disabled={busy}
                onClick={() => void unmount()}
              >
                {en ? 'Disable course tutoring' : '停用本课辅导规则'}
              </button>
            </footer>
          </details>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export default CourseSkillPanel;
