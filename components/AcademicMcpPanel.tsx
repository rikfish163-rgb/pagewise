'use client';

import { parseWorkspaceRoute } from '../lib/workspace-route';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLocale } from './LocaleProvider';
import { refreshObsidianMarkdown, contentHash, parseObsidianMarkdownUpdate } from '../lib/external-sync-mcp';
import './academic-mcp.css';

type BundleFile = { filename: string; markdown: string };
type Source = {
  deepLink: string;
  page: number;
  title?: string;
  documentName: string;
  text: string;
  noteId?: string;
};
type Question = {
  id: string;
  prompt: string;
  deepLink: string;
  page: number;
  rubric: { step: string; points: number }[];
};
type Grade = {
  score: number;
  steps: { step: string; earned: number; points: number; diagnosis: string; expected: string }[];
};
type FormulaResult = {
  verdict: string;
  tested: number;
  skipped: number;
  variables?: string[];
  counterexample?: { point: Record<string, number>; left: number; right: number };
  sampling?: unknown[];
  issues?: string[];
};
export function FormulaCard({ result, en }: { result: FormulaResult; en: boolean }) {
  const sample = result.counterexample;
  const format = (n: number) => Number(n.toPrecision(10)).toString();
  const labels = en ? ['Variables', 'Left side', 'Right side', 'Difference'] : ['变量取值', '左式结果', '右式结果', '差值'];
  return (
    <article className="formula-card" aria-live="polite">
      <header>
        <strong className="formula-verdict" data-verdict={result.verdict}>
          {result.verdict === 'passed' ? (en ? 'Checks out' : '验算通过')
            : result.verdict === 'counterexample' ? (en ? 'Counterexample found' : '发现反例')
            : en ? 'Inconclusive' : '无法确定'}
        </strong>
        {result.tested !== undefined && <small>
          {en ? 'Checked / skipped' : '已检样本 / 跳过'} · {result.tested} / {result.skipped}
        </small>}
      </header>
      <div className="formula-symbols">
        {en ? 'Variables' : '涉及变量'}
        {result.variables?.length ? result.variables.map(name => <code key={name}>{name}</code>)
          : <small>{en ? 'No variables' : '无变量'}</small>}
      </div>
      {sample && (
        <dl>
          {[
            Object.entries(sample.point).map(([name,value]) => name + ' = ' + format(value)).join(' · ') || '—',
            format(sample.left), format(sample.right), format(sample.left - sample.right),
          ].map((value,i) => <div key={labels[i]}><dt>{labels[i]}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
      {result.issues?.map(issue => <p key={issue}>{issue}</p>)}
      <details>
        <summary>{en ? 'Show full check details' : '查看详细验算记录'}</summary>
        <pre>{JSON.stringify(result, null, 2)}</pre>
      </details>
    </article>
  );
}

type Graph = { sources: Source[]; chains: string[][] };
type PickerWindow = Window & {
  showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};
async function call<T>(path: string, body?: unknown) {
  const res = await fetch(
    '/api/study/' + path,
    body ? { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {},
  );
  const data = await res.json<T & { error?: string }>();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data;
}
async function invoke<T>(tool: string, args: object) {
  return (await call<{ data: T }>('mcp/invoke', { tool, arguments: args })).data;
}
function download(files: BundleFile[]) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ files }, null, 2)], { type: 'application/json' }));
  a.download = 'Pagewise-Markdown.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function localFile(dir: FileSystemDirectoryHandle, name: string) {
  try {
    const handle = await dir.getFileHandle(name);
    return (await handle.getFile()).text();
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') return null;
    throw e;
  }
}
async function syncVault(dir: FileSystemDirectoryHandle, course: string, load: () => Promise<BundleFile[]>) {
  const originals = new Map<string, string | null>();
  const changes = [];
  for (const file of await load()) {
    const original = await localFile(dir, file.filename);
    originals.set(file.filename, original);
    if (original === null || original === file.markdown) continue;
    const vault = parseObsidianMarkdownUpdate(original);
    const cloud = parseObsidianMarkdownUpdate(file.markdown);
    if (vault.noteId !== cloud.noteId || vault.course !== course)
      throw new Error('File collision · ' + file.filename);
    if (vault.title === cloud.title && vault.body === cloud.body) continue;
    if (vault.revision !== cloud.revision && vault.baseHash === (await contentHash(vault.title, vault.body)))
      continue;
    changes.push({ markdown: original });
  }
  if (changes.length) await call('sync/obsidian', { course, files: changes });
  const files = await load();
  for (const file of files) {
    const original = originals.get(file.filename);
    if (original === undefined || file.markdown === original) continue;
    const output = original === null ? file.markdown : refreshObsidianMarkdown(original, file.markdown);
    if (output === original) continue;
    if ((await localFile(dir, file.filename)) !== original) throw new Error('File changed · ' + file.filename);
    const handle = await dir.getFileHandle(file.filename, { create: true });
    const writer = await handle.createWritable();
    await writer.write(output);
    await writer.close();
  }
  return files;
}
type AcademicProps = {
  course:string; docId?:string; page?:number;
  initialFormula?: string;
  autoRunFormulaKey?: number;
  onNavigateDeepLink?:(docId:string,page:number,threadId?:string,highlightId?:string)=>void;
};
export function AcademicMcpPanel(props:AcademicProps) {
  return <Tools key={props.course} {...props} />;
}
function Tools({ course,docId,page,onNavigateDeepLink,initialFormula,autoRunFormulaKey }: AcademicProps) {
  function openSource(event:React.MouseEvent<HTMLAnchorElement>) {
    if (!onNavigateDeepLink || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const route = parseWorkspaceRoute(new URL(event.currentTarget.href).search);
    if (!route.document || !route.page) return;
    event.preventDefault();
    onNavigateDeepLink(route.document,route.page,route.discussion,route.highlight);
  }
  const en = useLocale().locale === 'en';
  const tabs = en ? ['Formula check', 'Related notes', 'Quick quiz', 'Note sync'] : ['公式验算', '关联笔记', '薄弱点自测', '笔记同步'];
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [invariant, setInvariant] = useState('n > 0');
  const [mode, setMode] = useState('identity');
  const [formula, setFormula] = useState(initialFormula ?? '(a+b)^2 = a^2 + b^2');
  const [result, setResult] = useState<FormulaResult>();
  const [query, setQuery] = useState('');
  const [graph, setGraph] = useState<Graph>();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [grades, setGrades] = useState<Record<string, Grade & { answer:string }>>({});
  const locale = en ? 'en' : 'zh-CN';
  const operation = useRef(0);
  const [vault, setVault] = useState('');
  const [files, setFiles] = useState<BundleFile[]>([]);
  const [token, setToken] = useState('');
  const [targetRef, setTarget] = useState('');
  async function run(work: () => Promise<string | void>) {
    const id = ++operation.current;
    setBusy(true);
    setMessage('');
    try {
      const notice = await work();
      if (operation.current === id) setMessage(notice || '');
    } catch (e) {
      if (operation.current !== id) return;
      const error = e instanceof Error ? e.message : '';
      if (e instanceof Error && e.name === 'AbortError')
        setMessage(en ? 'Folder selection canceled.' : '已取消选择文件夹。');
      else if (/Notion/.test(error))
        setMessage(en ? 'Check your Notion token and target page permissions.' : '请检查 Notion 密钥及目标页面的访问权限。');
      else if (/collision|changed|conflict|duplicate|preserved/i.test(error))
        setMessage(en ? 'The source changed. Reload and review before retrying.' : '来源或版本已变化，请刷新并核对内容后再试。');
      else if (e instanceof SyntaxError || /Obsidian|Markdown|metadata|note title|bundle/i.test(error))
        setMessage(en ? 'Choose a valid Pagewise Markdown file or JSON bundle.' : '请选择有效的 Pagewise Markdown 文件或 JSON 文件包，请保留页首信息和正文标记。');
      else if (tab === 0)
        setMessage(en ? 'Check the formula, operators and parentheses.' : '请检查公式、运算符和括号是否完整。');
      else if (/No page-linked notes|暂无关联页码/.test(error)) setMessage(error);
      else setMessage(en ? 'Could not complete the request. Check your input and connection.' : '操作未完成，请检查输入内容和网络连接。');
    } finally {
      if (operation.current === id) setBusy(false);
    }
  }
  function verify(expression: string, method: string) {
    setResult(undefined);
    void run(async () => {
      if (!expression.trim()) return en ? 'Enter a formula first.' : '请先输入要验算的公式。';
      if (expression.length > 512) return en ? 'Use at most 512 characters.' : '公式最多 512 个字符。';
      const id = operation.current;
      const data = await invoke<FormulaResult>('formula_verifier_check', {
        expression, mode:method, invariant:method === 'pseudocode' && invariant ? invariant : undefined,
      });
      if (id === operation.current) setResult(data);
    });
  }
  const prefill = useEffectEvent((value: string) => {
    setTab(0);
    setMode('identity');
    setFormula(value);
    verify(value, 'identity');
  });
  useEffect(() => {
    if (initialFormula === undefined) return;
    // Cancel a superseded selection before sending a probe (including Strict Mode remounts).
    const frame = requestAnimationFrame(() => prefill(initialFormula));
    return () => cancelAnimationFrame(frame);
  }, [initialFormula, autoRunFormulaKey]);

  async function search() {
    if (query.trim().length > 200) return en ? 'Use a query of up to 200 characters.' : '查询内容最多 200 个字符，请缩短后再试。';
    const data = await invoke<Graph>('course_graph_provenance_query', { course, query });
    if (docId) {
      const current = (source:Source) => Number(source.page===page && new URL(source.deepLink).searchParams.get('document')===docId);
      data.sources.sort((a,b)=>current(b)-current(a));
    }
    setGraph(data);
    setFrom('');
    setTo('');
    if (!data.sources.length) return en ? 'No matching pages' : '未找到相关页面';
  }
  const titles = new Map(graph?.sources.filter((s) => s.noteId && s.title).map((s) => [s.noteId!, s.title!]));
  const loadFiles = async (): Promise<BundleFile[]> => {
    const response = await call<{ files: BundleFile[] }>('sync/obsidian?course=' + encodeURIComponent(course));
    if (!response.files.length) throw new Error(en ? 'No page-linked notes' : '暂无关联页码的笔记');
    return response.files;
  };
  const uri = (file: BundleFile, action: 'open' | 'new') =>
    'obsidian://' +
    action +
    '?' +
    new URLSearchParams({
      ...(vault ? { vault } : {}),
      file: file.filename,
      ...(action === 'new' ? { content: file.markdown } : {}),
    });
  return (
    <section className="pw-academic" aria-busy={busy}>
      <nav aria-label={en ? 'Study toolkit' : '学习工具箱'}>
        {tabs.map((title, i) => (
          <button
            key={title}
            disabled={busy}
            aria-pressed={tab === i}
            onClick={() => {
              setTab(i);
              setMessage('');
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      <fieldset disabled={busy}>
        {tab === 0 && (
          <>
            <select
              aria-label={en ? 'Mode' : '验算方式'}
              value={mode}
              onChange={(e) => {
                setMode(e.target.value);
                setResult(undefined);
                setFormula(
                  ['(a+b)^2 = a^2 + b^2', 'sin(x) = cos(x)', '1/n = 0', 'a[0] + n*n'][e.target.selectedIndex],
                );
              }}
            >
              {['identity', 'derivative', 'convergence', 'pseudocode'].map((m, i) => (
                <option key={m} value={m}>
                  {en
                    ? ['Equations & inequalities', 'Derivative · f(x) = expected', 'Limit · f(n) = expected', 'Pseudocode bounds'][i]
                    : ['等式与不等式', '导数 · f(x) = 预期导数', '数列极限 · f(n) = 预期极限', '伪代码边界检查'][i]}
                </option>
              ))}
            </select>
            <textarea
              aria-label={en ? 'Expression' : '表达式'}
              value={formula}
              maxLength={512}
              onChange={(e) => {
                setFormula(e.target.value);
                setResult(undefined);
              }}
            />
            {mode === 'pseudocode' && (
              <label>
                {en ? 'Loop invariant (n, x)' : '循环不变量（n, x）'}
                <input
                  value={invariant}
                  maxLength={512}
                  onChange={(e) => {
                    setInvariant(e.target.value);
                    setResult(undefined);
                  }}
                />
              </label>
            )}
            <small>
              {en
                ? 'Numeric checks help spot errors quickly, but cannot replace a formal proof.'
                : '数值检验可帮你快速查错，不能代替严格证明。'}
            </small>
            <button className="primary" onClick={() => verify(formula,mode)}>
              {en ? 'Check' : '开始验算'}
            </button>
            {result && <FormulaCard result={result} en={en} />}
          </>
        )}
        {tab === 1 && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(search);
              }}
            >
              <input
                placeholder={en ? 'Definition or theorem' : '输入概念或定理，留空查看全部'}
                aria-label={en ? 'Query' : '查询'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button className="primary">{en ? 'Search' : '查找'}</button>
            </form>
            {graph?.chains.map((chain) => (
              <strong key={chain.join('/')}>{chain.map((k) => titles.get(k)).join(' → ')}</strong>
            ))}
            {titles.size > 1 && (
              <div>
                {[from, to].map((value, i) => (
                  <select
                    key={i}
                    value={value}
                    aria-label={i ? (en ? 'Follow-up note' : '后续笔记') : en ? 'Prerequisite note' : '前置笔记'}
                    onChange={(e) => (i ? setTo : setFrom)(e.target.value)}
                  >
                    <option value="">
                      {i ? (en ? 'Follow-up note' : '后续笔记') : en ? 'Prerequisite note' : '前置笔记'}
                    </option>
                    {[...titles].map(([id, title]) => (
                      <option key={id} value={id}>
                        {title}
                      </option>
                    ))}
                  </select>
                ))}
                <button
                  disabled={!from || !to || from === to}
                  onClick={() =>
                    run(async () => {
                      await invoke('course_graph_provenance_link', {
                        course,
                        sourceNoteId: from,
                        targetNoteId: to,
                        relation: 'prerequisite',
                      });
                      return search();
                    })
                  }
                >
                  {en ? 'Link notes' : '建立关联'}
                </button>
              </div>
            )}
            {graph?.sources.map((source, i) => (
              <article key={i}>
                <a href={source.deepLink} onClick={openSource}>
                  {source.documentName} · P{source.page}
                </a>
                <h4>{source.title}</h4>
                <p>{source.text}</p>
              </article>
            ))}
          </>
        )}
        {tab === 2 && (
          <>
            <button
              className="primary"
              onClick={() =>
                run(async () => {
                  const data = await invoke<{ questions: Question[] }>('exam_diagnostic_generate', { course, locale });
                  setQuestions(data.questions);
                  setAnswers({});
                  setGrades({});
                  if (!data.questions.length) return en ? 'No pages with notes yet for generating questions' : '暂无可用于出题的笔记页';
                })
              }
            >
              {en ? 'Generate practice questions' : '按薄弱点出题'}
            </button>
            {questions.map((q) => (
              <article key={q.id}>
                <a href={q.deepLink} onClick={openSource}>
                  {en ? 'Source' : '原页'} P{q.page}
                </a>
                <p>{q.prompt}</p>
                <small>{q.rubric.map((r) => r.step + ' · ' + r.points).join(' / ')}</small>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const answer = answers[q.id] ?? '';
                    void run(async () => {
                      const grade = await invoke<Grade>('exam_diagnostic_grade', {
                        course,
                        locale, questionId: q.id,
                        answer,
                      });
                      setGrades((prev) => ({ ...prev, [q.id]: {...grade, answer} }));
                    });
                  }}
                >
                  <textarea required name="answer" value={answers[q.id] ?? ''}
                    onChange={event => setAnswers({...answers, [q.id]:event.target.value})} aria-label={en ? 'Answer' : '作答'} maxLength={8000} />
                  <button disabled={!answers[q.id]?.trim()}>{en ? 'Grade' : '提交评分'}</button>
                </form>
                {grades[q.id] && (
                  <>
                    {answers[q.id] !== grades[q.id].answer && (
                      <p>{en ? 'Previously graded answer' : '上次评分的答案'} · {grades[q.id].answer}</p>
                    )}
                    <strong>{grades[q.id].score} / 100</strong>
                    {grades[q.id].steps.map((step) => (
                      <p key={step.step}>
                        {step.step} · {step.earned}/{step.points} {step.diagnosis} {step.expected}
                      </p>
                    ))}
                  </>
                )}
              </article>
            ))}
          </>
        )}
        {tab === 3 && (
          <>
            <strong>Obsidian</strong>
            <small>
              {en
                ? 'Only Pagewise files in the selected folder are synced. Edit below the body marker.'
                : '只同步所选文件夹内的 Pagewise 文件，请在正文标记下编辑。'}
            </small>
            <button
              className="primary"
              onClick={() =>
                run(async () => {
                  const win = window as PickerWindow;
                  if (!win.showDirectoryPicker)
                    return en ? 'This browser does not support folder access. Use export/import below.' : '当前浏览器不支持直接选择文件夹，请改用下方导出或导入功能。';
                  const dir = await win.showDirectoryPicker({ mode: 'readwrite' });
                  const output = await syncVault(dir, course, loadFiles);
                  setFiles(output);
                  setVault(dir.name);
                  return (en ? 'Synced files · ' : '已同步文件 · ') + output.length;
                })
              }
            >
              {en ? 'Choose local folder and sync' : '选择本地笔记文件夹并同步'}
            </button>
            <button
              onClick={() =>
                run(async () => {
                  const list = await loadFiles();
                  setFiles(list);
                  download(list);
                })
              }
            >
              {en ? 'Export note bundle (.json)' : '导出笔记包 (.json)'}
            </button>
            <label className="bundle-picker">
              {en ? 'Import Markdown or note bundle' : '导入 Markdown 或笔记包'}
              <input
                className="sr-only" type="file"
                accept=".md,.json"
                multiple
                onChange={(e) => {
                  const selected = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  if (selected.length)
                    void run(async () => {
                      const items = [];
                      for (const f of selected) {
                        const text = await f.text();
                        const batch = f.name.toLowerCase().endsWith('.json') ? JSON.parse(text)?.files : [{ markdown:text }];
                        if (!Array.isArray(batch) || !batch.length || items.length + batch.length > 500)
                          throw new Error('Invalid bundle');
                        for (const item of batch) {
                          if (typeof item?.markdown !== 'string') throw new Error('Invalid Markdown');
                          parseObsidianMarkdownUpdate(item.markdown);
                          items.push({markdown:item.markdown});
                        }
                      }
                      const response = await call<{ updated: number }>('sync/obsidian', { course, files: items });
                      setFiles(await loadFiles());
                      return (en ? 'Updated · ' : '已更新 · ') + response.updated;
                    });
                }}
              />
            </label>
            <input
              placeholder={en ? 'Obsidian vault name (optional)' : 'Obsidian 笔记库名称（选填）'}
              aria-label={en ? 'Obsidian vault name' : 'Obsidian 笔记库名称'}
              value={vault}
              onChange={(e) => setVault(e.target.value)}
            />
            {!files.length ? (
              <button onClick={() => run(async () => setFiles(await loadFiles()))}>
                {en ? 'Load note links' : '加载笔记链接'}
              </button>
            ) : (
              <ul className="bundle-links">{files.map(file => <li key={file.filename}>
                {file.filename} <a href={uri(file,'open')}>{en ? 'Open' : '打开'}</a> ·{' '}
                <a href={uri(file,'new')}>{en ? 'Create' : '新建'}</a>
              </li>)}</ul>
            )}
            <strong>Notion</strong>
            <small>
              {en
                ? 'Uploads all page-linked notes in this course to your chosen Notion page.'
                : '会将本课程所有带页码出处的笔记同步到指定的 Notion 页面下。'}
            </small>
            <input
              aria-label={en ? 'Target Notion page ID' : '目标页面 ID'}
              placeholder={en ? 'Target Notion page ID' : '目标页面 ID'}
              value={targetRef}
              onChange={(e) => setTarget(e.target.value)}
            />
            <input
              type="password"
              aria-label={en ? 'Notion Integration Token' : 'Notion 密钥'}
              placeholder={en ? 'Notion Integration Token' : 'Notion 密钥（Integration Token）'}
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            {token && !token.trim() && <p role="alert">{en ? 'Enter a valid Notion Integration Token.' : '请输入有效的 Notion 密钥。'}</p>}
            <div>
              {['push', 'pull', 'sync'].map((action, i) => (
                <button
                  key={action}
                  disabled={!token.trim() || !targetRef.trim()}
                  onClick={() =>
                    run(async () => {
                      const { pushed, pulled } = await call<{ pushed: number; pulled: number }>('sync/notion', {
                        course,
                        action,
                        token,
                        targetRef:targetRef.trim(),
                      });
                      return (en ? 'Uploaded / pulled' : '已上传 / 已拉取') + ' · ' + pushed + ' / ' + pulled;
                    })
                  }
                >
                  {en ? ['Upload', 'Pull', 'Two-way sync'][i] : ['上传到 Notion', '从 Notion 拉取', '双向同步'][i]}
                </button>
              ))}
            </div>
          </>
        )}
      </fieldset>
      <output aria-live="polite">{busy ? (en ? 'Working…' : '处理中…') : message}</output>
    </section>
  );
}
export default AcademicMcpPanel;
