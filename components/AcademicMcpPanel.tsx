'use client';

import { parseWorkspaceRoute } from '../lib/workspace-route';
import { useState } from 'react';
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
  counterexample?: unknown;
  sampling?: unknown[];
  issues?: string[];
};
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
  onNavigateDeepLink?:(docId:string,page:number,threadId?:string,highlightId?:string)=>void;
};
export function AcademicMcpPanel(props:AcademicProps) {
  return <Tools key={props.course} {...props} />;
}
function Tools({ course,docId,page,onNavigateDeepLink }: AcademicProps) {
  function openSource(event:React.MouseEvent<HTMLAnchorElement>) {
    if (!onNavigateDeepLink || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const route = parseWorkspaceRoute(new URL(event.currentTarget.href).search);
    if (!route.document || !route.page) return;
    event.preventDefault();
    onNavigateDeepLink(route.document,route.page,route.discussion,route.highlight);
  }
  const en = useLocale().locale === 'en';
  const tabs = en ? ['Verify', 'Sources', 'Exam', 'Sync'] : ['公式验算', '课程图谱溯源', '考前诊断', '双向同步'];
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [invariant, setInvariant] = useState('n > 0');
  const [mode, setMode] = useState('identity');
  const [formula, setFormula] = useState('(a+b)^2 = a^2 + b^2');
  const [result, setResult] = useState<FormulaResult>();
  const [query, setQuery] = useState('');
  const [graph, setGraph] = useState<Graph>();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [grades, setGrades] = useState<Record<string, Grade>>({});
  const [vault, setVault] = useState('');
  const [files, setFiles] = useState<BundleFile[]>([]);
  const [token, setToken] = useState('');
  const [targetRef, setTarget] = useState('');
  async function run(work: () => Promise<string | void>) {
    setBusy(true);
    setMessage('');
    try {
      setMessage((await work()) || '');
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function search() {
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
  const first = files[0];
  const uri = (action: 'open' | 'new') =>
    'obsidian://' +
    action +
    '?' +
    new URLSearchParams({
      ...(vault ? { vault } : {}),
      file: first.filename,
      ...(action === 'new' ? { content: first.markdown } : {}),
    });
  return (
    <section className="pw-academic" aria-busy={busy}>
      <nav aria-label={en ? 'Academic tools' : '学术工具'}>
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
                    ? m
                    : ['等式与不等式', '导数 · f(x) = 预期导数', '数列 · f(n) = 预期限值', '伪代码边界检查'][i]}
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
                {en ? 'Invariant (n, x)' : '不变量（n, x）'}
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
                ? 'Numerical probes and static checks cannot prove a claim.'
                : '数值采样与静态检查仅供验证，不能代替证明。'}
            </small>
            <button
              className="primary"
              onClick={() =>
                run(async () =>
                  setResult(
                    await invoke<FormulaResult>('formula_verifier_check', {
                      expression: formula,
                      mode,
                      invariant: mode === 'pseudocode' && invariant ? invariant : undefined,
                    }),
                  ),
                )
              }
            >
              {en ? 'Check' : '开始验算'}
            </button>
            {result && (
              <article>
                <strong>
                  {en
                    ? result.verdict
                    : result.verdict === 'passed'
                      ? '采样通过'
                      : result.verdict === 'counterexample'
                        ? '发现反例或风险'
                        : '证据不足'}
                </strong>
                {result.tested !== undefined && (
                  <p>
                    {en ? 'Tested / skipped' : '已测 / 跳过'} · {result.tested} / {result.skipped}
                  </p>
                )}
                {!!result.counterexample && <pre>{JSON.stringify(result.counterexample, null, 2)}</pre>}
                {result.issues?.map((issue) => (
                  <p key={issue}>{issue}</p>
                ))}
                {!!result.sampling?.length && <pre>{JSON.stringify(result.sampling, null, 2)}</pre>}
              </article>
            )}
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
              <button className="primary">{en ? 'Trace' : '溯源'}</button>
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
                    aria-label={i ? 'Dependent' : 'Prerequisite'}
                    onChange={(e) => (i ? setTo : setFrom)(e.target.value)}
                  >
                    <option value="">
                      {i ? (en ? 'Dependent' : '后续笔记') : en ? 'Prerequisite' : '前置笔记'}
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
                  {en ? 'Link' : '关联先修'}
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
                  const data = await invoke<{ questions: Question[] }>('exam_diagnostic_generate', { course });
                  setQuestions(data.questions);
                  setGrades({});
                  if (!data.questions.length) return en ? 'No suitable source pages' : '暂无适合出题的来源页';
                })
              }
            >
              {en ? 'Generate practice exam' : '根据薄弱页出题'}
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
                    const answer = new FormData(e.currentTarget).get('answer');
                    void run(async () => {
                      const grade = await invoke<Grade>('exam_diagnostic_grade', {
                        course,
                        questionId: q.id,
                        answer,
                      });
                      setGrades((prev) => ({ ...prev, [q.id]: grade }));
                    });
                  }}
                >
                  <textarea required name="answer" aria-label={en ? 'Answer' : '作答'} maxLength={8000} />
                  <button>{en ? 'Grade' : '提交评分'}</button>
                </form>
                {grades[q.id] && (
                  <>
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
                    return en ? 'Use the Markdown bundle in this browser' : '此浏览器请使用 Markdown 包';
                  const dir = await win.showDirectoryPicker({ mode: 'readwrite' });
                  const output = await syncVault(dir, course, loadFiles);
                  setFiles(output);
                  setVault(dir.name);
                  return (en ? 'Synced files · ' : '已同步文件 · ') + output.length;
                })
              }
            >
              {en ? 'Choose folder and sync' : '选择 Vault 文件夹并同步'}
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
              {en ? 'Export Markdown bundle' : '导出 Markdown 包'}
            </button>
            <label>
              {en ? 'Import Markdown or bundle' : '导入 Markdown 或文件包'}
              <input
                type="file"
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
                        if (f.name.endsWith('.json')) items.push(...JSON.parse(text).files);
                        else items.push({ markdown: text });
                      }
                      const response = await call<{ updated: number }>('sync/obsidian', { course, files: items });
                      setFiles(await loadFiles());
                      return (en ? 'Updated · ' : '已更新 · ') + response.updated;
                    });
                }}
              />
            </label>
            <input
              placeholder="Vault"
              aria-label="Vault"
              value={vault}
              onChange={(e) => setVault(e.target.value)}
            />
            {!first ? (
              <button onClick={() => run(async () => setFiles(await loadFiles()))}>
                {en ? 'Load note links' : '加载笔记链接'}
              </button>
            ) : (
              <div>
                {first.filename} <a href={uri('open')}>{en ? 'Open' : '打开'}</a> ·{' '}
                <a href={uri('new')}>{en ? 'Create' : '新建'}</a>
              </div>
            )}
            <strong>Notion</strong>
            <small>
              {en
                ? 'Push sends all page-linked course notes to the parent page.'
                : '推送会将本课程所有关联页码的笔记发送到指定父页面。'}
            </small>
            <input
              aria-label="Parent page ID"
              placeholder={en ? 'Parent page ID' : '父页面 ID'}
              value={targetRef}
              onChange={(e) => setTarget(e.target.value)}
            />
            <input
              type="password"
              aria-label="Notion token"
              placeholder="Notion token"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <div>
              {['push', 'pull', 'sync'].map((action, i) => (
                <button
                  key={action}
                  disabled={!token || !targetRef}
                  onClick={() =>
                    run(async () => {
                      const { pushed, pulled } = await call<{ pushed: number; pulled: number }>('sync/notion', {
                        course,
                        action,
                        token,
                        targetRef,
                      });
                      return (en ? 'Pushed / pulled' : '推送 / 拉取') + ' · ' + pushed + ' / ' + pulled;
                    })
                  }
                >
                  {en ? action : ['推送', '拉取', '双向同步'][i]}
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
