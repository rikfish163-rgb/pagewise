import { useState } from 'react';
import MarkdownAnswer from '../MarkdownAnswer';
import type { ToolStatusTone } from './FormulaOcrTool';

type Question = {
  id: string;
  prompt: string;
  page: number;
  deepLink: string;
  rubric: {step: string; points: number}[];
};
type Grade = {
  score: number;
  steps: { step: string; points: number; earned: number; expected: string; diagnosis: string }[];
};

export function DiagnosticQuiz({ course, en, invoke }: {
  course: string;
  en: boolean;
  invoke: <T>(tool: string, args: object) => Promise<T>;
}) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [grades, setGrades] = useState<Record<string, Grade>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [noticeTone, setNoticeTone] = useState<ToolStatusTone>('info');
  async function submit(q?: Question) {
    setBusy(true);
    setNotice('');
    setNoticeTone('info');
    try {
      const common = { course, locale: en ? 'en' : 'zh-CN' };
      if (!q) {
        const data = await invoke<{questions: Question[]}>('exam_diagnostic_generate', {...common, limit: 3});
        setQuestions(data.questions);
        setAnswers({});
        setGrades({});
        if (data.questions.length < 3) {
          setNoticeTone('info');
          setNotice(en
            ? 'Only ' + data.questions.length + ' questions available. Add page-linked notes or discussions for more.'
            : '现有资料可出 ' + data.questions.length + ' 题。可在讲义中提问或保存关联页码的笔记来补充题源。');
        }
      } else {
        const grade = await invoke<Grade>('exam_diagnostic_grade', {...common, questionId:q.id, answer:answers[q.id]});
        setGrades(previous => ({...previous, [q.id]: grade}));
      }
    } catch (error) {
      setNoticeTone('error');
      setNotice(error instanceof Error ? error.message : en ? 'Quiz failed.' : '自测失败。');
    } finally {
      setBusy(false);
    }
  }
  return <fieldset className="pw-quiz" aria-busy={busy}>
    <div>
      <button type="button" className="primary" disabled={busy || !course} onClick={() => void submit()}>
        {en ? 'Weak spots · 3-question quiz' : '薄弱点 3 题自测'}
      </button>
      <small>{!course ? (en ? 'Choose a course first.' : '请先选择课程。') : en
        ? 'Graded answers update your weak spots.'
        : '提交后自动更新本课薄弱点'}</small>
    </div>
    {questions.map((q, index) => {
      const result = grades[q.id];
      return <article key={q.id}>
        <header>
          <strong>{index + 1} / {questions.length}</strong>
          <a href={q.deepLink} target="_blank" rel="noreferrer">{en ? 'Source p. ' : '回跳原页 P'}{q.page}</a>
        </header>
        <MarkdownAnswer content={q.prompt}/>
        <small>{q.rubric.map(r => r.step + ' (' + r.points + ')').join(' · ')}</small>
        <textarea aria-label={(en ? 'Answer ' : '作答 ') + (index + 1)} maxLength={8000}
          value={answers[q.id] ?? ''} readOnly={busy || !!result}
          onKeyDown={event => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !busy && !result && answers[q.id]?.trim()) {
              event.preventDefault();
              void submit(q);
            }
          }}
          onChange={event => setAnswers({...answers, [q.id]: event.target.value})}/>
        {result ? <section aria-live="polite">
          <strong>{result.score} / 100</strong>
          {result.steps.map(s => <p key={s.step}>{s.step} · {s.earned}/{s.points} · {s.expected} {s.diagnosis}</p>)}
        </section> : <button type="button" disabled={busy || !answers[q.id]?.trim()} onClick={() => void submit(q)}>
          {en ? 'Grade answer' : '提交判分'}
        </button>}
      </article>;
    })}
    <output className="pw-tool-status" data-tone={busy ? 'info' : noticeTone} aria-live="polite">{busy ? (en ? 'Working…' : '处理中…') : notice}</output>
  </fieldset>;
}
