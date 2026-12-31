'use client';

import { useEffect, useEffectEvent, useRef, useState, lazy, Suspense, type ReactNode } from 'react';
import { useLocale } from './LocaleProvider';
import MarkdownAnswer from './MarkdownAnswer';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import { DiagnosticQuiz } from './tools/DiagnosticQuiz';
import { SyncTool } from './tools/SyncTool';
import { studyRequest } from './tools/useToolRequest';
import { FormulaCard, type FormulaResult } from './tools/FormulaCard';
import { FormulaOcrTool, type ToolAiParams } from './tools/FormulaOcrTool';
import type { ToolboxDocSummary } from './tools/HandoutPurifierTool';
import './academic-mcp.css';

const HandoutPurifierTool = lazy(async () => ({ default: (await import('./tools/HandoutPurifierTool')).HandoutPurifierTool }));
const SmartExamTool = lazy(async () => ({ default: (await import('./tools/SmartExamTool')).SmartExamTool }));

export { FormulaCard };
export { syncVault } from './tools/SyncTool';

async function invoke<T>(tool: string, args: object) {
  return (await studyRequest<{ data: T }>('mcp/invoke', { tool, arguments: args })).data;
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
  const defaultTab: ToolboxTabId = initialTab ?? (initialFormula !== undefined ? 'verify' : 'formula_ocr');
  const [activeTab, setActiveTab] = useState<ToolboxTabId>(defaultTab);
  const [verifying, setVerifying] = useState(false);
  const [message, setMessage] = useState('');
  const [invariant, setInvariant] = useState('');
  const [mode, setMode] = useState('identity');
  const [formula, setFormula] = useState(initialFormula ?? '(a+b)^2 = a^2 + b^2');
  const [result, setResult] = useState<FormulaResult>();
  const operation = useRef(0);
  const activeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeButton.current?.scrollIntoView({block:'nearest', inline:'nearest'});
  }, [activeTab]);
  const fallbackAiParams = async (cap: number): Promise<ToolAiParams> => ({ maxCredits: cap });
  const resolveAiParams = getToolAiParams ?? fallbackAiParams;
  function invalidateCheck() {
    operation.current++;
    setResult(undefined);
    setVerifying(false);
    setMessage('');
  }
  async function verify(expression: string, method: string) {
    setResult(undefined);
    const id = ++operation.current;
    if (!expression.trim() || expression.length > 512) {
      setVerifying(false);
      setMessage(en ? 'Enter a formula of up to 512 characters.' : '请输入 1 至 512 个字符的公式。');
      return;
    }
    setMessage('');
    setVerifying(true);
    try {
      const data = await invoke<FormulaResult>('formula_verifier_check', {
        expression, mode:method, invariant:method === 'pseudocode' && invariant ? invariant : undefined,
      });
      if (id === operation.current) setResult(data);
    } catch (reason) {
      if (id !== operation.current) return;
      const error = String(reason);
      const unsupported = /Unsupported symbol "([^"]+)"/.exec(error);
      const unknownFn = /Unknown function "([^"]+)"/.exec(error);
      const unexpected = /Unexpected token "([^"]+)"/.exec(error);
      const missingComparison = /Expected one comparison/i.test(error);
      const missingParen = /Missing closing parenthesis/i.test(error);
      if (unsupported) {
        setMessage(en
          ? `Unsupported symbol "${unsupported[1]}". Use real scalar operators (+, -, *, /, ^, (), sin, cos, ln, sqrt).`
          : `暂不支持符号「${unsupported[1]}」。当前仅支持实数标量算式（+、-、*、/、^、() 及 sin/cos/ln/sqrt，如 x² - 1 = (x-1)(x+1)）。`);
      } else if (unknownFn) {
        setMessage(en
          ? `Unknown function "${unknownFn[1]}". Supported functions: sin, cos, tan, ln, log, exp, abs, sqrt.`
          : `未识别函数「${unknownFn[1]}」。支持的函数：sin、cos、tan、ln、log、exp、abs、sqrt。`);
      } else if (missingComparison) {
        setMessage(en
          ? 'Include one comparison operator (=, <, <=, >, or >=) to verify an equation or inequality.'
          : '请包含一个比较符号（=、<、<=、> 或 >=）以验算等式或不等式。');
      } else if (missingParen) {
        setMessage(en
          ? 'Missing closing parenthesis ")". Check that all parentheses are paired.'
          : '缺少右括号「)」，请检查括号是否成对闭合。');
      } else if (unexpected) {
        setMessage(en
          ? `Check syntax near "${unexpected[1]}". Use * for multiplication if needed (e.g. (x-1)(x+1) = x^2 - 1).`
          : `请检查「${unexpected[1]}」附近的语法与运算符（如 6xy = 3*2*x*y 或 (x-1)(x+1) = x² - 1）。`);
      } else {
        setMessage(en ? 'Check the formula, operators and parentheses.' : '请检查公式、运算符和括号是否完整。');
      }
    } finally {
      if (id === operation.current) setVerifying(false);
    }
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

  return (
    <section className="pw-academic">
      <div className="pw-nav-group">
        <SpringLayoutGroup id="pw-academic-tabs">
          <nav className="pw-nav-primary" aria-label={en ? 'Core study tools' : '核心效率工具'}>
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                ref={activeTab === item.id ? activeButton : undefined}
                aria-pressed={activeTab === item.id}
                onClick={() => setActiveTab(item.id)}
              >
                {activeTab === item.id && (
                  <SpringPill layoutId="pw-academic-tab-pill" className="pw-nav-pill" />
                )}
                <span className="pw-nav-label">{item.label}</span>
              </button>
            ))}
          </nav>
        </SpringLayoutGroup>
      </div>
      <ToolPane active={activeTab === 'formula_ocr'}>
        <FormulaOcrTool
          active={activeTab === 'formula_ocr'}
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
      </ToolPane>
      <ToolPane active={activeTab === 'handout_purify'}>
        <Suspense fallback={<p role="status">{en ? 'Loading…' : '加载中…'}</p>}>
          <HandoutPurifierTool
            en={en}
            course={course}
            docs={docs}
            activeDocId={docId}
            getAiParams={resolveAiParams}
            onCreditsChanged={onCreditsChanged}
          />
        </Suspense>
      </ToolPane>
      <ToolPane active={activeTab === 'smart_exam'}>
        <DiagnosticQuiz course={course} en={en} invoke={invoke} />
        <Suspense fallback={<p role="status">{en ? 'Loading…' : '加载中…'}</p>}>
          <SmartExamTool
            en={en}
            course={course}
            docs={docs}
            activeDocId={docId}
            getAiParams={resolveAiParams}
            onCreditsChanged={onCreditsChanged}
          />
        </Suspense>
      </ToolPane>
      {activeTab === 'verify' && (
        <section className="pw-tool-body" aria-busy={verifying}>
          {verifying && <span className="pw-light-rail" aria-hidden="true" />}
          <select
            aria-label={en ? 'Mode' : '验算方式'}
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              invalidateCheck();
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
              invalidateCheck();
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
                  invalidateCheck();
                }}
              />
            </label>
          )}
          <small>
            {en
              ? 'Real scalar sampling (not a formal proof).'
              : '实数标量数值抽样（支持 sin/cos/ln/sqrt，不替代严格证明）。'}
          </small>
          <button type="button" className="primary" disabled={verifying} onClick={() => verify(formula,mode)}>
            {en ? 'Check' : '开始验算'}
          </button>
          {result && <FormulaCard result={result} en={en} />}
          <output className="pw-tool-status" data-tone={verifying ? 'info' : 'error'} aria-live="polite">{verifying ? (en ? 'Checking…' : '正在验算…') : message}</output>
        </section>
      )}
      <ToolPane active={activeTab === 'sync'}>
        <SyncTool active={activeTab === 'sync'} course={course} en={en} initialSyncNotice={initialSyncNotice} />
      </ToolPane>
    </section>
  );
}

// Mount on first visit. Switching tabs must preserve pending paid requests and their retry IDs.
function ToolPane({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  return visited ? <section hidden={!active} className="pw-tool-body">{children}</section> : null;
}

export default AcademicMcpPanel;
