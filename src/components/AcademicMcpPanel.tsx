'use client';

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from './LocaleProvider';
import MarkdownAnswer from './MarkdownAnswer';
import { DiagnosticQuiz } from './tools/DiagnosticQuiz';
import type { StudyNote } from '../lib/notebook-model';
import { exportObsidianMarkdown, refreshObsidianMarkdown, contentHash, parseObsidianMarkdownUpdate } from '../lib/external-sync-mcp';
import { FormulaOcrTool, type ToolAiParams } from './tools/FormulaOcrTool';
import { HandoutPurifierTool, type ToolboxDocSummary } from './tools/HandoutPurifierTool';
import { SmartExamTool } from './tools/SmartExamTool';
import './academic-mcp.css';

type BundleFile = { filename: string; markdown: string; title?: string; course?: string; page?: number };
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
// Filenames are presentation only. Keep existing vault paths across local and remote renames.
export async function syncVault(dir: FileSystemDirectoryHandle, course: string, load: () => Promise<BundleFile[]>) {
  const originals = new Map<string, {name: string; text: string}>();
  const entries = dir as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
  for await (const handle of entries.values()) {
    if (handle.kind !== 'file' || !/\.md$/i.test(handle.name)) continue;
    const text = await localFile(dir, handle.name);
    if (!text || !/^\uFEFF?---\r?\n/.test(text) || !/^pagewise_note_id:/m.test(text)) continue;
    const local = parseObsidianMarkdownUpdate(text);
    if (local.course !== course) continue;
    if (originals.has(local.noteId)) throw new Error('Duplicate note · ' + handle.name);
    originals.set(local.noteId, {name:handle.name, text});
  }
  const changes = [];
  const files = await load();
  const paths = new Map<string,string>();
  for (const file of files) {
    const cloud = parseObsidianMarkdownUpdate(file.markdown);
    const original = originals.get(cloud.noteId);
    paths.set(cloud.noteId, original?.name ?? file.filename);
    if (!original) {
      if (await localFile(dir, file.filename) !== null) throw new Error('File collision · ' + file.filename);
      continue;
    }
    const vault = parseObsidianMarkdownUpdate(original.text);
    if (vault.title === cloud.title && vault.body === cloud.body) continue;
    if (vault.revision !== cloud.revision && vault.baseHash === await contentHash(vault.title, vault.body)) continue;
    changes.push({ markdown: original.text });
  }
  if (changes.length) await call('sync/obsidian', { course, files: changes });
  const fresh = changes.length ? await load() : files;
  const aliases = new Map<string,string>();
  for (const file of fresh) {
    const id = parseObsidianMarkdownUpdate(file.markdown).noteId;
    const path = paths.get(id);
    if (!path) throw new Error('Notebook changed');
    aliases.set(file.filename.slice(0,-3), path.slice(0,-3));
  }
  for (const file of fresh) {
    const id = parseObsidianMarkdownUpdate(file.markdown).noteId;
    file.filename = paths.get(id)!;
    const original = originals.get(id)?.text ?? null;
    const marker = file.markdown.indexOf('<!-- pagewise:body -->');
    const header = file.markdown.slice(0, marker).replace(/^- \[\[(Pagewise-[^|\n]+)\|/gm,
      (match, name) => aliases.has(name) ? '- [[' + aliases.get(name) + '|' : match);
    const markdown = header + file.markdown.slice(marker);
    const output = original === null ? markdown : refreshObsidianMarkdown(original, markdown);
    if (output === original) continue;
    if ((await localFile(dir, file.filename)) !== original) throw new Error('File changed · ' + file.filename);
    const handle = await dir.getFileHandle(file.filename, { create: true });
    const writer = await handle.createWritable();
    await writer.write(output);
    await writer.close();
  }
  return fresh;
}

export function FormulaPreview({formula}: {formula:string}) {
  const tex = formula.replace(/\*/g, '\\cdot ').replace(/<=/g, '\\le ').replace(/>=/g, '\\ge ')
    .replace(/\bpi\b/g, '\\pi ').replace(/_([a-zA-Z0-9]+)/g, '_{$1}')
    .replace(/\^(-?\d+)/g, '^{$1}').replace(/\b(sin|cos|tan|log|ln|exp)\b/g, '\\$1 ');
  return <div className="pw-formula-render-box"><MarkdownAnswer content={'$$\n' + tex + '\n$$'}/></div>;
}

export type ToolboxTabId =
  | 'formula_ocr'
  | 'handout_purify'
  | 'smart_exam'
  | 'verify'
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
  onConsumeAutoOcr?: () => void;
  initialSyncNotice?: string;
  getToolAiParams?: (cap: number) => Promise<ToolAiParams>;
  onCreditsChanged?: () => void;
  onSaveFormulaToNote?: (title: string, markdown: string) => Promise<boolean> | boolean | void;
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
  initialFormula,
  autoRunFormulaKey,
  initialFormulaImage,
  autoRunOcrKey,
  onConsumeAutoOcr,
  initialSyncNotice,
  getToolAiParams,
  onCreditsChanged,
  onSaveFormulaToNote,
}: AcademicProps) {
  const { locale: activeLocale } = useLocale();
  const en = activeLocale === 'en';
  const [counts, setCounts] = useState<{course: number; standalone: number}>();
  const [standalone, setStandalone] = useState<boolean>();
  const independent = !course || (standalone ?? (counts?.course === 0 && counts.standalone > 0));
  const syncCourse = independent ? '' : course;
  const count = independent ? counts?.standalone : counts?.course;
  const defaultTab: ToolboxTabId = initialTab ?? (initialFormula !== undefined ? 'verify' : 'formula_ocr');
  const [activeTab, setActiveTab] = useState<ToolboxTabId>(defaultTab);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(initialSyncNotice ?? '');
  const [invariant, setInvariant] = useState('');
  const [mode, setMode] = useState('identity');
  const [formula, setFormula] = useState(initialFormula ?? '(a+b)^2 = a^2 + b^2');
  const [result, setResult] = useState<FormulaResult>();
  const operation = useRef(0);
  const [vaultDir, setVaultDir] = useState<FileSystemDirectoryHandle>();
  const vault = vaultDir?.name;
  const [files, setFiles] = useState<BundleFile[]>([]);
  const [token, setToken] = useState('');
  const [targetRef, setTarget] = useState('');
  const [notionStatus, setNotionStatus] = useState<{
    oauthConfigured: boolean;
    connected: boolean;
    workspaceName: string;
    defaultTargetId: string;
  }>({ oauthConfigured: false, connected: false, workspaceName: '', defaultTargetId: '' });
  const [notionPages, setNotionPages] = useState<Array<{ id: string; title: string; url?: string }>>([]);
  const [notionError, setNotionError] = useState('');
  const [showManualNotion, setShowManualNotion] = useState(false);

  useEffect(() => {
    if (activeTab !== 'sync') return;
    let alive = true;
    const failed = (e: Error) => { if (alive) setMessage(e.message); };
    void call<{notes: StudyNote[]}>('notes').then(({notes}) => {
      if (alive) setCounts({
        standalone: notes.filter(n => !n.sources.length).length,
        course: notes.filter(n => n.sources.some(s => s.project === course)).length,
      });
    }).catch(failed);
    void call<typeof notionStatus>('sync/notion/status').then(async st => {
      if (!alive) return;
      setNotionError('');
      setNotionStatus(st);
      if (!st.connected) return;
      const {pages} = await call<{pages: typeof notionPages}>('sync/notion/pages');
      if (!alive) return;
      setNotionPages(pages);
      setTarget(prev => prev || st.defaultTargetId || pages[0]?.id || '');
    }).catch((error: Error) => {
      if (alive) setNotionError(error.message);
    });
    return () => { alive = false; };
  }, [activeTab, course]);
  useEffect(() => {
    document.querySelector('.pw-nav-primary [aria-pressed="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }, [activeTab]);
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
        setMessage(error);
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
      else if (/No notes|暂无笔记/.test(error)) setMessage(error);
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

  const tabs: { id: ToolboxTabId; label: string }[] = en
    ? [
        { id: 'formula_ocr', label: 'Formula capture' },
        { id: 'handout_purify', label: 'PDF cleanup' },
        { id: 'smart_exam', label: 'Exam builder' },
        { id: 'verify', label: 'Formula check' },
        { id: 'sync', label: 'Note sync' },
      ]
    : [
        { id: 'formula_ocr', label: '公式提取' },
        { id: 'handout_purify', label: '讲义净化' },
        { id: 'smart_exam', label: '资料智能组卷' },
        { id: 'verify', label: '公式验算' },
        { id: 'sync', label: '笔记同步' },
      ];

  const loadFiles = async (): Promise<BundleFile[]> => {
    const response = await call<{ files: BundleFile[] }>('sync/obsidian?course=' + encodeURIComponent(syncCourse));
    if (!response.files.length) throw new Error(en ? 'No notes in this scope.' : '当前范围暂无笔记。');
    return response.files;
  };
  const connectVault = async (switchFolder = false) => {
    const picker = (window as PickerWindow).showDirectoryPicker;
    if (!picker) throw new Error('Directory access unavailable');
    const dir = !switchFolder && vaultDir ? vaultDir : await picker.call(window, {mode:'readwrite'});
    if (!count) {
      setVaultDir(dir);
      return en ? 'Vault selected for this session.' : '已为本次会话选择笔记库。';
    }
    const output = await syncVault(dir, syncCourse, loadFiles);
    setVaultDir(dir);
    setFiles(output);
    return (en ? 'Synced with Obsidian · ' : '已与 Obsidian 双向同步 · ') + output.length + (en ? ' notes' : ' 篇笔记');
  };
  const openObsidianUri = (file: BundleFile) =>
    'obsidian://open?' +
    new URLSearchParams({
      ...(vault ? { vault } : {}),
      file: file.filename,
    });
  return (
    <section className="pw-academic" aria-busy={busy}>
      <div className="pw-nav-group">
        <nav className="pw-nav-primary" aria-label={en ? 'Core study tools' : '核心效率工具'}>
          {tabs.map((item) => (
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
            page={page}
            initialImage={initialFormulaImage}
            autoRunKey={autoRunOcrKey}
            onConsumeAutoRun={onConsumeAutoOcr}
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
            getAiParams={resolveAiParams}
            onCreditsChanged={onCreditsChanged}
          />
        )}
        {activeTab === 'smart_exam' && (
          <>
            <DiagnosticQuiz course={course} en={en} invoke={invoke}/>
            <SmartExamTool
              en={en}
              course={course}
              docs={docs}
              activeDocId={docId}
              getAiParams={resolveAiParams}
              onCreditsChanged={onCreditsChanged}
            />
          </>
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
            {mode !== 'pseudocode' && formula.trim() && <FormulaPreview formula={formula}/>}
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
                ? 'Real scalar sampling (not a formal proof).'
                : '实数标量数值抽样（支持 sin/cos/ln/sqrt，不替代严格证明）。'}
            </small>
            <button className="primary" onClick={() => verify(formula,mode)}>
              {en ? 'Check' : '开始验算'}
            </button>
            {result && <FormulaCard result={result} en={en} />}
          </>
        )}
        {activeTab === 'sync' && (
          <>
          {course && <label>{en ? 'Sync scope' : '同步范围'}
            <select value={syncCourse} onChange={e => {setStandalone(!e.target.value); setFiles([]);}}>
              <option value={course}>{course} ({counts?.course ?? '…'})</option>
              <option value="">{en ? 'Standalone notes' : '独立笔记'} ({counts?.standalone ?? '…'})</option>
            </select>
          </label>}
          {count === 0 && <aside className="academic-empty">
            <p>{en ? 'No notes here yet. You can connect now.' : '当前范围暂无笔记，可先连接笔记库或授权 Notion。'}</p>
            <div>
              <button type="button" onClick={event => {
                const dialog = event.currentTarget.closest('dialog');
                void run(async () => {
                  const create = document.querySelector<HTMLButtonElement>('.nl-full .nl-create:enabled');
                  if (create) create.click();
                  else {
                    await call('notes', {id: crypto.randomUUID(), title: en ? 'Untitled' : '未命名笔记', body: '',
                      sources: syncCourse ? [{project:syncCourse}] : []});
                    window.location.hash = '#notebook';
                  }
                  dialog?.dispatchEvent(new Event('cancel'));
                });
              }}>{en ? 'New note' : '新建笔记'}</button>
              <button type="button" onClick={event => {
                event.currentTarget.closest('dialog')?.dispatchEvent(new Event('cancel'));
                document.querySelector<HTMLButtonElement>('.sh-import .sh-primary, #study-library .add-document')!.click();
              }}>{en ? 'Import material' : '导入资料'}</button>
              <button type="button" onClick={event => {
                event.currentTarget.closest('dialog')?.dispatchEvent(new Event('cancel'));
                const sample = document.querySelector<HTMLButtonElement>('.sh-example');
                if (sample) sample.click();
                else window.open('/lesson.pdf', '_blank', 'noopener,noreferrer');
              }}>{en ? 'Open sample' : '打开示例讲义'}</button>
            </div>
          </aside>}
          <details>
            <summary>{en ? 'Preview export template' : '预览导出模板'}</summary>
            <pre className="pw-code-preview">{exportObsidianMarkdown({
              id: 'example', course: syncCourse, revision: 1, filename: 'Pagewise-002.md',
              title: en ? 'Example note' : '示例笔记', body: '[[#001]]', page: 0, deepLink: '/#notebook',
            }, ['Pagewise-001|#001'], [], '…')}</pre>
          </details>
          <small>{en
            ? '[[#001]] stays in the body. Matching notes in this scope get a file link above it, not a block anchor. Keep pagewise_note_id when renaming.'
            : '正文保留 [[#001]]，同范围内的目标会在正文上方映射为文件双链（非块锚点）。改名时保留 pagewise_note_id，用它识别同一篇笔记。'}</small>
          <div className="pw-sync-grid">
            <section className="pw-sync-card" aria-label="Obsidian">
              <header className="pw-sync-card-head">
                <div className="pw-sync-brand">
                  <span className="pw-sync-logo is-obsidian" aria-hidden="true">◆</span>
                  <div>
                    <strong>Obsidian</strong>
                    <small>{vault ? (en ? `Vault: ${vault}` : `已连接笔记库：${vault}`) : (en ? 'Local Markdown vault' : '本地双向同步 · 自动保留双链与页码回跳')}</small>
                  </div>
                </div>
                {vault && <span className="pw-sync-pill is-connected">{en ? 'Connected' : '已连接'}</span>}
              </header>

              <div className="pw-sync-actions">
                {canPickDirectory ? (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => run(() => connectVault())}
                  >
                    {vault
                      ? (en ? 'Sync Obsidian Vault Now' : '立即双向同步到 Obsidian')
                      : (en ? 'Connect Obsidian Vault' : '授权连接本地 Obsidian 笔记库')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="primary"
                    onClick={() =>
                      run(async () => {
                        const list = await loadFiles();
                        setFiles(list);
                        download(list);
                        return (en ? 'Exported · ' : '已导出笔记包 · ') + list.length;
                      })
                    }
                  >
                    {en ? 'Export for Obsidian' : '导出 Obsidian 笔记包'}
                  </button>
                )}

                {vault && (
                  <a
                    className="pw-sync-link-btn"
                    href={`obsidian://open?${new URLSearchParams({ vault }).toString()}`}
                  >
                    {en ? 'Open in Obsidian' : '在 Obsidian 中打开'}
                  </a>
                )}
              </div>

              <div className="pw-sync-secondary">
                {vault && canPickDirectory && (
                  <button
                    type="button"
                    onClick={() => run(() => connectVault(true))}
                  >
                    {en ? 'Switch vault' : '更换文件夹'}
                  </button>
                )}
                {canPickDirectory && (
                  <button
                    type="button"
                    onClick={() =>
                      run(async () => {
                        const list = await loadFiles();
                        setFiles(list);
                        download(list);
                      })
                    }
                  >
                    {en ? 'Export .json' : '导出笔记包'}
                  </button>
                )}
                <label className="bundle-picker">
                  {en ? 'Import .md / .json' : '导入 Markdown'}
                  <input
                    className="sr-only"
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
                            const batch = f.name.toLowerCase().endsWith('.json') ? JSON.parse(text)?.files : [{ markdown: text }];
                            if (!Array.isArray(batch) || !batch.length || items.length + batch.length > 500)
                              throw new Error('Invalid bundle');
                            for (const item of batch) {
                              if (typeof item?.markdown !== 'string') throw new Error('Invalid Markdown');
                              parseObsidianMarkdownUpdate(item.markdown);
                              items.push({ markdown: item.markdown });
                            }
                          }
                          const response = await call<{ updated: number }>('sync/obsidian', { course: syncCourse, files: items });
                          setFiles(await loadFiles());
                          return (en ? 'Updated · ' : '已导入更新 · ') + response.updated;
                        });
                    }}
                  />
                </label>
              </div>

              {files.length > 0 && (
                <ul className="bundle-links">
                  {files.map((file) => (
                    <li key={file.filename}>
                      <span className="bundle-file-meta">
                        <strong>{file.title || file.filename}</strong>
                        {file.page ? <small> · P{file.page}</small> : null}
                      </span>
                      <a href={openObsidianUri(file)}>{en ? 'Open' : '在 Obsidian 打开'}</a>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="pw-sync-card" aria-label="Notion">
              <header className="pw-sync-card-head">
                <div className="pw-sync-brand">
                  <span className="pw-sync-logo is-notion" aria-hidden="true">N</span>
                  <div>
                    <strong>Notion</strong>
                    <small>
                      {notionStatus.connected
                        ? (en ? `Workspace: ${notionStatus.workspaceName}` : `已授权工作区：${notionStatus.workspaceName}`)
                        : (en ? 'One-click OAuth & page sync' : '授权工作区后选择目标页面即可一键同步')}
                    </small>
                  </div>
                </div>
                {notionStatus.connected && <span className="pw-sync-pill is-connected">{en ? 'Connected' : '已授权'}</span>}
              </header>

              {notionError && <p role="alert">{notionError}</p>}
              {notionStatus.connected ? (
                <>
                  <div className="pw-sync-page-picker">
                    {notionPages.length > 0 && (
                      <select
                        aria-label={en ? 'Target Notion page' : '选择 Notion 目标页面'}
                        value={targetRef}
                        onChange={(e) => setTarget(e.target.value)}
                      >
                        <option value="">{en ? 'Select a Notion page…' : '选择要同步到的 Notion 页面…'}</option>
                        {notionPages.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      aria-label={en ? 'Target Notion page ID' : '目标 Notion 页面 ID'}
                      placeholder={en ? 'Target Notion page ID' : '也可直接输入目标页面 ID'}
                      value={targetRef}
                      onChange={(e) => setTarget(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        run(async () => {
                          const pRes = await fetch('/api/study/sync/notion/pages', { cache: 'no-store' });
                          if (!pRes.ok) throw new Error('Notion 页面刷新失败');
                          const pData = (await pRes.json()) as { pages?: Array<{ id: string; title: string; url?: string }> };
                          const list = pData.pages ?? [];
                          setNotionError('');
                          setNotionPages(list);
                          if (!targetRef && list[0]?.id) setTarget(list[0].id);
                          return (en ? 'Loaded pages · ' : '已刷新可访问页面 · ') + list.length;
                        })
                      }
                    >
                      {en ? 'Refresh' : '刷新页面'}
                    </button>
                  </div>

                  <div className="pw-sync-actions">
                    <button
                      type="button"
                      className="primary"
                      disabled={!count || !targetRef.trim()}
                      onClick={() =>
                        run(async () => {
                          const { pushed, pulled } = await call<{ pushed: number; pulled: number }>('sync/notion', {
                            course: syncCourse,
                            action: 'sync',
                            targetRef: targetRef.trim(),
                          });
                          return (en ? 'Synced (push/pull) · ' : '双向同步完成（上传/拉取）· ') + pushed + ' / ' + pulled;
                        })
                      }
                    >
                      {en ? 'Two-way sync' : '一键双向同步'}
                    </button>
                    <button
                      type="button"
                      disabled={!count || !targetRef.trim()}
                      onClick={() =>
                        run(async () => {
                          const { pushed } = await call<{ pushed: number; pulled: number }>('sync/notion', {
                            course: syncCourse,
                            action: 'push',
                            targetRef: targetRef.trim(),
                          });
                          return (en ? 'Uploaded · ' : '已上传到 Notion · ') + pushed;
                        })
                      }
                    >
                      {en ? 'Push' : '上传'}
                    </button>
                    <button
                      type="button"
                      disabled={!count || !targetRef.trim()}
                      onClick={() =>
                        run(async () => {
                          const { pulled } = await call<{ pushed: number; pulled: number }>('sync/notion', {
                            course: syncCourse,
                            action: 'pull',
                            targetRef: targetRef.trim(),
                          });
                          return (en ? 'Pulled · ' : '已从 Notion 拉取 · ') + pulled;
                        })
                      }
                    >
                      {en ? 'Pull' : '拉取'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        run(async () => {
                          await call('sync/notion/disconnect', {});
                          setNotionStatus((prev) => ({ ...prev, connected: false, workspaceName: '', defaultTargetId: '' }));
                          setNotionError('');
                          setNotionPages([]);
                          setTarget('');
                          return en ? 'Disconnected Notion.' : '已断开 Notion 授权。';
                        })
                      }
                    >
                      {en ? 'Disconnect' : '断开'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="pw-sync-actions">
                    {notionStatus.oauthConfigured ? (
                      <a
                        className="pw-sync-oauth-btn"
                        href={`/api/study/sync/notion/oauth/start?returnTo=${encodeURIComponent(
                          typeof window !== 'undefined' ? window.location.pathname + window.location.search + window.location.hash : '/#reader',
                        )}`}
                      >
                        {en ? 'Authorize with Notion' : '跳转 Notion 一键授权'}
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="primary"
                        onClick={() => {
                          window.open('https://www.notion.so/profile/integrations', '_blank', 'noopener,noreferrer');
                          setShowManualNotion(true);
                        }}
                      >
                        {en ? 'Connect Notion Account' : '前往 Notion 授权连接'}
                      </button>
                    )}
                    <button type="button" onClick={() => setShowManualNotion((v) => !v)}>
                      {showManualNotion ? (en ? 'Hide token input' : '收起密钥连接') : (en ? 'Use Integration Token' : '使用密钥连接')}
                    </button>
                  </div>

                  {showManualNotion && (
                    <div className="pw-sync-connect-form">
                      <input
                        type="password"
                        aria-label={en ? 'Notion Integration Token' : 'Notion 授权密钥'}
                        placeholder={en ? 'Paste Notion Internal Integration Secret (ntn_...)' : '粘贴 Notion 授权密钥（仅需绑定一次，后续自动选择页面）'}
                        autoComplete="off"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                      />
                      <button
                        type="button"
                        className="primary"
                        disabled={!token.trim()}
                        onClick={() =>
                          run(async () => {
                            const res = await call<{
                              connected: boolean;
                              workspaceName: string;
                              pages: Array<{ id: string; title: string; url?: string }>;
                            }>('sync/notion/connect', { token: token.trim() });
                            setNotionStatus((prev) => ({
                              ...prev,
                              connected: true,
                              workspaceName: res.workspaceName,
                              defaultTargetId: res.pages[0]?.id ?? '',
                            }));
                            setNotionError('');
                            setNotionPages(res.pages);
                            if (res.pages[0]?.id) setTarget(res.pages[0].id);
                            setToken('');
                            setShowManualNotion(false);
                            return (en ? 'Connected to ' : '已授权连接工作区：') + res.workspaceName;
                          })
                        }
                      >
                        {en ? 'Verify & Connect' : '验证并绑定'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
          </>
        )}
      </fieldset>
      <output aria-live="polite">{busy ? (en ? 'Working…' : '处理中…') : message}</output>
    </section>
  );
}
export default AcademicMcpPanel;
