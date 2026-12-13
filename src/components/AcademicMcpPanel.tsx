'use client';

import { parseWorkspaceRoute } from '../lib/workspace-route';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from './LocaleProvider';
import MarkdownAnswer from './MarkdownAnswer';
import { refreshObsidianMarkdown, contentHash, parseObsidianMarkdownUpdate } from '../lib/external-sync-mcp';
import { FormulaOcrTool, type ToolAiParams } from './tools/FormulaOcrTool';
import { HandoutPurifierTool, type ToolboxDocSummary } from './tools/HandoutPurifierTool';
import { SmartExamTool } from './tools/SmartExamTool';
import './academic-mcp.css';

type BundleFile = { filename: string; markdown: string; title?: string; course?: string; page?: number };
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
type FormulaSamplePoint = {
  point?: Record<string, number>;
  left?: number;
  right?: number;
  diff?: number;
  passed?: boolean;
  f_max?: number;
  f_s?: number;
  aliasing?: boolean;
  boundary?: boolean;
};
type MatrixCounterexample = {
  reason: string;
  message: string;
  counterexample: {
    assignments: Record<string, number[][]>;
    left: number[][];
    right: number[][];
  };
};
type FormulaResult = {
  verdict: string;
  verified?: boolean;
  scope?: string;
  domainNote?: string;
  matrixWarning?: MatrixCounterexample;
  tested: number;
  skipped: number;
  variables?: string[];
  counterexample?: { point: Record<string, number>; left: number; right: number };
  sampling?: FormulaSamplePoint[];
  issues?: string[];
};
function formatMatrix(m: number[][]): string {
  return '[' + m.map((row) => '[' + row.join(', ') + ']').join(', ') + ']';
}
export function FormulaCard({ result, en }: { result: FormulaResult; en: boolean }) {
  const sample = result.counterexample;
  const format = (n: number) => Number(n.toPrecision(10)).toString();
  const labels = en ? ['Variables', 'Left side', 'Right side', 'Difference'] : ['变量取值', '左式结果', '右式结果', '差值'];
  const scalarSamples = (result.sampling ?? []).filter(
    (item): item is Required<Pick<FormulaSamplePoint, 'point' | 'left' | 'right'>> & FormulaSamplePoint =>
      !!item && typeof item === 'object' && typeof item.left === 'number' && typeof item.right === 'number' && !!item.point,
  );
  const nyquistSamples = (result.sampling ?? []).filter(
    (item): item is Required<Pick<FormulaSamplePoint, 'f_max' | 'f_s' | 'aliasing'>> & FormulaSamplePoint =>
      !!item && typeof item === 'object' && typeof item.f_s === 'number' && typeof item.f_max === 'number',
  );
  const verdictLabel =
    result.verdict === 'passed'
      ? en ? 'Checks out (real scalar scope)' : '验算通过（实数标量范围）'
      : result.verdict === 'conditional'
        ? en ? 'Scalar only · Fails for matrices (AB ≠ BA)' : '仅标量成立，矩阵不成立'
        : result.verdict === 'counterexample'
          ? en ? 'Counterexample found' : '发现反例'
          : en ? 'Inconclusive' : '无法确定';
  const domainNote = en
    ? 'Checked with real scalar sampling only; for matrices or operators, multiplication is generally non-commutative (AB ≠ BA).'
    : (result.domainNote || '仅按实数标量数值抽样；若符号代表矩阵或算符，乘法一般不满足交换律 (AB ≠ BA)。');
  return (
    <article className="formula-card" aria-live="polite">
      <header>
        <strong className="formula-verdict" data-verdict={result.verdict}>
          {verdictLabel}
        </strong>
        {result.tested !== undefined && <small>
          {en ? 'Checked / skipped' : '已检样本 / 跳过'} · {result.tested} / {result.skipped}
        </small>}
      </header>
      {result.tested !== undefined && (
        <p className="formula-scope-note">{domainNote}</p>
      )}
      {result.matrixWarning && (
        <div className="formula-matrix-warning" role="alert">
          <strong>
            {en
              ? 'Non-commutative matrix counterexample (AB ≠ BA)'
              : '矩阵乘法不满足交换律反例 (AB ≠ BA)'}
          </strong>
          <small>
            {Object.entries(result.matrixWarning.counterexample.assignments)
              .map(([name, mat]) => `${name} = ${formatMatrix(mat)}`)
              .join(' · ')}
          </small>
          <small>
            {en ? 'LHS' : '左式'} = {formatMatrix(result.matrixWarning.counterexample.left)} ≠{' '}
            {en ? 'RHS' : '右式'} = {formatMatrix(result.matrixWarning.counterexample.right)}
          </small>
        </div>
      )}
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
      {scalarSamples.length > 0 && (
        <div className="formula-samples-wrap">
          <table className="formula-samples">
            <thead>
              <tr>
                <th>{en ? 'Sample inputs' : '抽样取值'}</th>
                <th>{en ? 'LHS' : '左式'}</th>
                <th>{en ? 'RHS' : '右式'}</th>
                <th>{en ? 'Diff' : '差值'}</th>
              </tr>
            </thead>
            <tbody>
              {scalarSamples.map((row, idx) => (
                <tr key={idx}>
                  <td>{Object.entries(row.point).map(([k, v]) => `${k}=${format(v)}`).join(', ') || '—'}</td>
                  <td>{format(row.left)}</td>
                  <td>{format(row.right)}</td>
                  <td>{format(row.diff ?? (row.left - row.right))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {nyquistSamples.length > 0 && (
        <div className="formula-samples-wrap">
          <table className="formula-samples">
            <thead>
              <tr>
                <th>f_max</th>
                <th>f_s</th>
                <th>{en ? 'Status' : '采样状态'}</th>
              </tr>
            </thead>
            <tbody>
              {nyquistSamples.map((row, idx) => (
                <tr key={idx}>
                  <td>{format(row.f_max)}</td>
                  <td>{format(row.f_s)}</td>
                  <td>
                    {row.aliasing
                      ? (en ? 'Aliasing' : '发生混叠')
                      : row.boundary
                        ? (en ? 'Nyquist boundary' : '奈奎斯特边界')
                        : (en ? 'No aliasing' : '无混叠')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
export type ToolboxTabId =
  | 'formula_ocr'
  | 'handout_purify'
  | 'smart_exam'
  | 'verify'
  | 'graph'
  | 'quiz'
  | 'sync';

type AcademicProps = {
  course: string;
  docId?: string;
  page?: number;
  docs?: ToolboxDocSummary[];
  initialTab?: ToolboxTabId;
  initialFormula?: string;
  autoRunFormulaKey?: number;
  initialFormulaImage?: string;
  autoRunOcrKey?: number;
  isPersonalModel?: boolean;
  getToolAiParams?: (cap: number) => Promise<ToolAiParams>;
  onCreditsChanged?: () => void;
  onSaveFormulaToNote?: (title: string, markdown: string) => void;
  onNavigateDeepLink?: (docId: string, page: number, threadId?: string, highlightId?: string) => void;
};
export function AcademicMcpPanel(props:AcademicProps) {
  return <Tools key={props.course} {...props} />;
}
function Tools({
  course,
  docId,
  page,
  docs = [],
  initialTab,
  onNavigateDeepLink,
  initialFormula,
  autoRunFormulaKey,
  initialFormulaImage,
  autoRunOcrKey,
  isPersonalModel = false,
  getToolAiParams,
  onCreditsChanged,
  onSaveFormulaToNote,
}: AcademicProps) {
  function openSource(event:React.MouseEvent<HTMLAnchorElement>) {
    if (!onNavigateDeepLink || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const route = parseWorkspaceRoute(new URL(event.currentTarget.href).search);
    if (!route.document || !route.page) return;
    event.preventDefault();
    onNavigateDeepLink(route.document,route.page,route.discussion,route.highlight);
  }
  const { t, locale: activeLocale } = useLocale();
  const en = activeLocale === 'en';
  const hasCourse = Boolean(course.trim());
  const defaultTab: ToolboxTabId = initialTab ?? (initialFormula !== undefined ? 'verify' : 'formula_ocr');
  const [activeTab, setActiveTab] = useState<ToolboxTabId>(defaultTab);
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
  const fallbackAiParams = async (cap: number): Promise<ToolAiParams> => ({ maxCredits: cap });
  const resolveAiParams = getToolAiParams ?? fallbackAiParams;
  const canPickDirectory = useSyncExternalStore(
    () => () => {},
    () => typeof (window as PickerWindow).showDirectoryPicker === 'function',
    () => false,
  );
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
      else if (activeTab === 'verify') {
        const unsupported = /Unsupported symbol "([^"]+)"/.exec(error);
        const unknownFn = /Unknown function "([^"]+)"/.exec(error);
        const unexpected = /Unexpected token "([^"]+)"/.exec(error);
        if (unsupported) {
          setMessage(en
            ? `Unsupported symbol "${unsupported[1]}". Use real scalar operators (+, -, *, /, ^, (), sin, cos, ln, sqrt).`
            : `暂不支持符号「${unsupported[1]}」。当前仅支持实数标量算式（+、-、*、/、^、() 及 sin/cos/ln/sqrt，如 x² - 1 = (x-1)(x+1)）。`);
        } else if (unknownFn) {
          setMessage(en
            ? `Unknown function "${unknownFn[1]}". Supported functions: sin, cos, tan, ln, log, exp, abs, sqrt.`
            : `未识别函数「${unknownFn[1]}」。支持的函数：sin、cos、tan、ln、log、exp、abs、sqrt。`);
        } else if (unexpected) {
          setMessage(en
            ? `Check syntax near "${unexpected[1]}". Use * for multiplication if needed (e.g. (x-1)(x+1) = x^2 - 1).`
            : `请检查「${unexpected[1]}」附近的语法与运算符（如 6xy = 3*2*x*y 或 (x-1)(x+1) = x² - 1）。`);
        } else {
          setMessage(en ? 'Check the formula, operators and parentheses.' : '请检查公式、运算符和括号是否完整。');
        }
      }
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
    setActiveTab('verify');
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

  const openOcrFromCrop = useEffectEvent(() => {
    setActiveTab('formula_ocr');
    setMessage('');
  });
  useEffect(() => {
    if (!initialFormulaImage || autoRunOcrKey === undefined) return;
    const frame = requestAnimationFrame(() => openOcrFromCrop());
    return () => cancelAnimationFrame(frame);
  }, [initialFormulaImage, autoRunOcrKey]);

  const primaryTabs: { id: ToolboxTabId; label: string }[] = en
    ? [
        { id: 'formula_ocr', label: 'Formula Capture (PNG + TeX)' },
        { id: 'handout_purify', label: 'Purify & LaTeX PDF' },
        { id: 'smart_exam', label: 'Smart Exam Builder' },
      ]
    : [
        { id: 'formula_ocr', label: '拍照/框选公式 (图+TeX)' },
        { id: 'handout_purify', label: '讲义去水印 & LaTeX PDF' },
        { id: 'smart_exam', label: '资料智能组卷' },
      ];

  const classicTabs: { id: ToolboxTabId; label: string }[] = en
    ? [
        { id: 'verify', label: 'Formula check' },
        { id: 'graph', label: 'Related notes' },
        { id: 'quiz', label: 'Quick quiz' },
        { id: 'sync', label: 'Note sync' },
      ]
    : [
        { id: 'verify', label: '公式验算' },
        { id: 'graph', label: '关联笔记' },
        { id: 'quiz', label: '薄弱点自测' },
        { id: 'sync', label: '笔记同步' },
      ];

  async function search() {
    if (!hasCourse) return t('请先导入资料或创建笔记后再查询概念溯源。');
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
    if (!hasCourse) throw new Error(en ? 'No page-linked notes' : '暂无关联页码的笔记');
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
      <div className="pw-nav-group">
        <nav className="pw-nav-primary" aria-label={en ? 'Core study tools' : '核心效率工具'}>
          {primaryTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              aria-pressed={activeTab === item.id}
              onClick={() => {
                setActiveTab(item.id);
                setMessage('');
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <nav className="pw-nav-secondary" aria-label={en ? 'Course review tools' : '学术核验与同步'}>
          {classicTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              aria-pressed={activeTab === item.id}
              onClick={() => {
                setActiveTab(item.id);
                setMessage('');
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>
      <fieldset disabled={busy}>
        {activeTab === 'formula_ocr' && (
          <FormulaOcrTool
            en={en}
            course={course}
            docId={docId}
            page={page}
            initialImage={initialFormulaImage}
            autoRunKey={autoRunOcrKey}
            isPersonalModel={isPersonalModel}
            getAiParams={resolveAiParams}
            onCreditsChanged={onCreditsChanged}
            onSendToVerifier={(expr) => {
              setActiveTab('verify');
              setMode('identity');
              setFormula(expr);
              verify(expr, 'identity');
            }}
            onSaveToNote={onSaveFormulaToNote}
          />
        )}
        {activeTab === 'handout_purify' && (
          <HandoutPurifierTool
            en={en}
            course={course}
            docs={docs}
            activeDocId={docId}
            isPersonalModel={isPersonalModel}
            getAiParams={resolveAiParams}
            onCreditsChanged={onCreditsChanged}
          />
        )}
        {activeTab === 'smart_exam' && (
          <SmartExamTool
            en={en}
            course={course}
            docs={docs}
            activeDocId={docId}
            isPersonalModel={isPersonalModel}
            getAiParams={resolveAiParams}
            onCreditsChanged={onCreditsChanged}
          />
        )}
        {activeTab === 'verify' && (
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
                ? 'Real scalar sampling (supports x², 6xy, (x-1)(x+1), sin/cos/ln/sqrt). Does not replace a formal proof; matrix products are non-commutative.'
                : '按实数标量数值抽样（支持 x²、6xy、(x-1)(x+1)、sin/cos/ln/sqrt），不能代替严格证明；矩阵乘法一般不满足交换律。'}
            </small>
            <button className="primary" onClick={() => verify(formula,mode)}>
              {en ? 'Check' : '开始验算'}
            </button>
            {result && <FormulaCard result={result} en={en} />}
          </>
        )}
        {activeTab === 'graph' && (
          !hasCourse ? (
            <aside className="academic-empty">
              <p>{t('请先导入资料或创建笔记后再查询概念溯源。')}</p>
            </aside>
          ) : (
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
                <div className="academic-md">
                  <MarkdownAnswer content={source.text} />
                </div>
              </article>
            ))}
          </>
          )
        )}
        {activeTab === 'quiz' && (
          !hasCourse ? (
            <aside className="academic-empty">
              <p>{t('请先导入资料或创建笔记后再生成薄弱点自测。')}</p>
            </aside>
          ) : (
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
                <div className="academic-md">
                  <MarkdownAnswer content={q.prompt} />
                </div>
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
                  <div className="academic-grade-box">
                    {answers[q.id] !== grades[q.id].answer && (
                      <p>{en ? 'Previously graded answer' : '上次评分的答案'} · {grades[q.id].answer}</p>
                    )}
                    <strong>{grades[q.id].score} / 100</strong>
                    {grades[q.id].steps.map((step) => (
                      <div key={step.step} className="academic-grade-step">
                        <span className="academic-step-head">{step.step} · {step.earned}/{step.points}</span>
                        <div className="academic-md">
                          <MarkdownAnswer content={[step.diagnosis, step.expected].filter(Boolean).join(' · ')} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </>
          )
        )}
        {activeTab === 'sync' && (
          !hasCourse ? (
            <aside className="academic-empty">
              <p>{en ? 'Import a document or save a note first to sync notes.' : '请先导入资料或创建笔记后再同步笔记。'}</p>
            </aside>
          ) : (
          <>
            <strong>Obsidian</strong>
            <small>
              {canPickDirectory
                ? (en
                    ? 'Only Pagewise files in the selected folder are synced. Edit below the body marker.'
                    : '只同步所选文件夹内的 Pagewise 文件，请在正文标记下编辑。')
                : (en
                    ? 'Export a Pagewise note bundle or import Markdown files below. Folder sync requires a desktop Chromium browser.'
                    : '可通过下方导出笔记包或导入 Markdown 进行同步（直接挂载本地文件夹仅支持桌面端 Chromium 浏览器）。')}
            </small>
            {canPickDirectory && (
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
            )}
            <button
              className={canPickDirectory ? undefined : 'primary'}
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
                <span className="bundle-file-meta">
                  <strong>{file.title || file.filename}</strong>
                  {file.page ? <small> · P{file.page}</small> : null}
                  <code>{file.filename}</code>
                </span>{' '}
                <a href={uri(file,'open')}>{en ? 'Open' : '打开'}</a> ·{' '}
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
          )
        )}
      </fieldset>
      <output aria-live="polite">{busy ? (en ? 'Working…' : '处理中…') : message}</output>
    </section>
  );
}
export default AcademicMcpPanel;
