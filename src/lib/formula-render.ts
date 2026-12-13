import katex from 'katex';
import { normalizeFormulaLatex } from './study-tools-contract.ts';

export type FormulaSvgMetrics = {
  svg: string;
  widthEx: number;
  heightEx: number;
  verticalAlignEx: number;
};

type MathJaxEngine = {
  convert: (latex: string, display: boolean) => string;
};

type BrowserMathJaxGlobal = {
  tex?: Record<string, unknown>;
  svg?: Record<string, unknown>;
  startup?: {
    typeset?: boolean;
    promise?: Promise<void>;
  };
  tex2svg?: (latex: string, options?: { display?: boolean }) => HTMLElement;
};

let mathJaxPromise: Promise<MathJaxEngine> | null = null;

async function getBrowserMathJaxEngine(): Promise<MathJaxEngine> {
  const win = window as Window & { MathJax?: BrowserMathJaxGlobal };
  if (typeof win.MathJax?.tex2svg !== 'function') {
    win.MathJax = {
      tex: {
        inlineMath: [['$', '$']],
        displayMath: [['$$', '$$']],
      },
      svg: {
        fontCache: 'none',
      },
      startup: {
        typeset: false,
      },
    };
    await new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>('script[data-pw-mathjax="1"]');
      if (existing) {
        if (typeof win.MathJax?.tex2svg === 'function') {
          resolve();
          return;
        }
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('无法加载公式渲染引擎，请刷新后重试。')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = '/mathjax/tex-svg.js';
      script.async = true;
      script.dataset.pwMathjax = '1';
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        reject(new Error('无法加载公式渲染引擎，请刷新后重试。'));
      };
      document.head.appendChild(script);
    });
    if (win.MathJax?.startup?.promise) {
      await win.MathJax.startup.promise;
    }
  }
  const tex2svg = win.MathJax?.tex2svg;
  if (typeof tex2svg !== 'function') {
    throw new Error('公式矢量引擎初始化失败，请刷新页面重试。');
  }
  return {
    convert(latex: string, display: boolean) {
      const container = tex2svg(latex, { display });
      const svgEl = container.querySelector('svg');
      if (!svgEl) throw new Error('公式语法无法渲染为矢量图，请检查 LaTeX 语法。');
      return svgEl.outerHTML;
    },
  };
}

async function getNodeMathJaxEngine(): Promise<MathJaxEngine> {
  // Keep Node-only mathjax-full/js imports invisible to Vite's browser bundler
  // so mathjax-full/js/components/version.js never emits eval('require') in browser bundles.
  const base = 'mathjax-full/js';
  const [
    { mathjax },
    { TeX },
    { SVG },
    { liteAdaptor },
    { RegisterHTMLHandler },
    { AllPackages },
  ] = await Promise.all([
    import(/* @vite-ignore */ `${base}/mathjax.js`),
    import(/* @vite-ignore */ `${base}/input/tex.js`),
    import(/* @vite-ignore */ `${base}/output/svg.js`),
    import(/* @vite-ignore */ `${base}/adaptors/liteAdaptor.js`),
    import(/* @vite-ignore */ `${base}/handlers/html.js`),
    import(/* @vite-ignore */ `${base}/input/tex/AllPackages.js`),
  ]);
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const safePackages = AllPackages.filter((pkg: string) => pkg !== 'require' && pkg !== 'configmacros');
  const doc = mathjax.document('', {
    InputJax: new TeX({ packages: safePackages }),
    OutputJax: new SVG({ fontCache: 'none' }),
  });
  return {
    convert(latex: string, display: boolean) {
      const node = doc.convert(latex, { display });
      return adaptor.innerHTML(node);
    },
  };
}

async function getMathJaxEngine(): Promise<MathJaxEngine> {
  if (!mathJaxPromise) {
    mathJaxPromise = (typeof window !== 'undefined' && typeof document !== 'undefined'
      ? getBrowserMathJaxEngine()
      : getNodeMathJaxEngine()
    ).catch((err) => {
      mathJaxPromise = null;
      throw err;
    });
  }
  return mathJaxPromise;
}

function parseEx(attr: string | undefined, fallback: number): number {
  if (!attr) return fallback;
  const match = /-?\d+(?:\.\d+)?/.exec(attr);
  if (!match) return fallback;
  const val = Number(match[0]);
  return Number.isFinite(val) ? val : fallback;
}

/**
 * Renders a LaTeX math string to a 100% standalone pure-path SVG (no external fonts required).
 */
export async function renderLatexToSvg(
  rawLatex: string,
  options: { display?: boolean; color?: string; exPx?: number } = {},
): Promise<FormulaSvgMetrics> {
  const latex = normalizeFormulaLatex(rawLatex);
  const display = options.display ?? true;
  const color = options.color ?? '#111827';
  const exPx = options.exPx ?? 16;

  const engine = await getMathJaxEngine();
  let svg = engine.convert(latex, display);
  const widthMatch = /\bwidth="([^"]+)"/.exec(svg);
  const heightMatch = /\bheight="([^"]+)"/.exec(svg);
  const valignMatch = /vertical-align:\s*([^;"]+)/.exec(svg);

  const widthEx = Math.max(0.5, parseEx(widthMatch?.[1], 4));
  const heightEx = Math.max(0.5, parseEx(heightMatch?.[1], 1.6));
  const verticalAlignEx = parseEx(valignMatch?.[1], 0);

  const widthPx = Math.max(8, Math.ceil(widthEx * exPx));
  const heightPx = Math.max(8, Math.ceil(heightEx * exPx));

  // Replace ex dimensions with explicit pixel dimensions and inline color so Canvas / <img> renders crisply.
  svg = svg
    .replace(/\bwidth="[^"]+"/, `width="${widthPx}"`)
    .replace(/\bheight="[^"]+"/, `height="${heightPx}"`)
    .replace(/currentColor/g, color);

  if (!svg.includes('xmlns="http://www.w3.org/2000/svg"')) {
    svg = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
  }

  return { svg, widthEx, heightEx, verticalAlignEx };
}

export type FormulaPngOptions = {
  display?: boolean;
  scale?: number;
  exPx?: number;
  padding?: number;
  background?: 'white' | 'transparent';
  color?: string;
};

export type FormulaPngResult = {
  blob: Blob;
  dataUrl: string;
  svg: string;
  width: number;
  height: number;
};

/**
 * Rasterizes LaTeX to a crisp high-DPI PNG Blob (white paper or transparent background)
 * completely client-side with zero external font fetches and zero tainted canvas issues.
 */
export async function renderLatexToPng(
  rawLatex: string,
  options: FormulaPngOptions = {},
): Promise<FormulaPngResult> {
  if (typeof document === 'undefined') {
    throw new Error('renderLatexToPng requires a browser DOM environment.');
  }
  const scale = Math.min(4, Math.max(1, options.scale ?? 3));
  const exPx = options.exPx ?? 18;
  const padding = options.padding ?? 24;
  const background = options.background ?? 'white';
  const color = options.color ?? '#141311';

  const metrics = await renderLatexToSvg(rawLatex, {
    display: options.display ?? true,
    color,
    exPx,
  });

  const drawW = Math.max(12, Math.ceil(metrics.widthEx * exPx));
  const drawH = Math.max(12, Math.ceil(metrics.heightEx * exPx));
  const canvasW = Math.ceil((drawW + padding * 2) * scale);
  const canvasH = Math.ceil((drawH + padding * 2) * scale);

  const svgBlob = new Blob([metrics.svg], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('公式 SVG 渲染失败，请检查 LaTeX 语法。'));
      el.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持 2D Canvas 导出。');

    if (background === 'white') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvasW, canvasH);
    } else {
      ctx.clearRect(0, 0, canvasW, canvasH);
    }

    ctx.scale(scale, scale);
    ctx.drawImage(img, padding, padding, drawW, drawH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败。'))), 'image/png');
    });
    const dataUrl = canvas.toDataURL('image/png');
    return { blob, dataUrl, svg: metrics.svg, width: canvasW, height: canvasH };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

/**
 * Copies a rendered formula PNG directly to the OS clipboard so it pastes cleanly
 * into PowerPoint, Word, WPS, WeChat, QQ, Keynote, and Notion.
 */
export async function copyFormulaPngToClipboard(
  rawLatex: string,
  options: FormulaPngOptions = {},
): Promise<FormulaPngResult> {
  const rendered = await renderLatexToPng(rawLatex, options);
  if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error('当前浏览器不支持直接复制图片到剪贴板，请使用「下载 PNG」。');
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': rendered.blob })]);
  return rendered;
}

/**
 * Converts LaTeX to clean Presentation MathML HTML suitable for pasting into Word / WPS
 * as an editable native equation.
 */
export function renderLatexToWordMathML(rawLatex: string, display = true): string {
  const latex = normalizeFormulaLatex(rawLatex);
  const raw = katex.renderToString(latex, {
    output: 'mathml',
    displayMode: display,
    throwOnError: false,
    strict: false,
    trust: false,
  });
  const mathMatch = /<math[\s\S]*?<\/math>/.exec(raw);
  if (!mathMatch) return raw;
  return mathMatch[0]
    .replace(/<annotation[\s\S]*?<\/annotation>/g, '')
    .replace(/<semantics>([\s\S]*?)<\/semantics>/g, '$1');
}

export async function copyFormulaWordMathML(rawLatex: string, display = true): Promise<string> {
  const mathml = renderLatexToWordMathML(rawLatex, display);
  const plain = normalizeFormulaLatex(rawLatex);
  if (typeof navigator === 'undefined' || !navigator.clipboard) {
    throw new Error('当前浏览器不支持剪贴板写入。');
  }
  if (navigator.clipboard.write && typeof ClipboardItem !== 'undefined') {
    const html = `<html><body><!--StartFragment-->${mathml}<!--EndFragment--></body></html>`;
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      }),
    ]);
  } else {
    await navigator.clipboard.writeText(mathml);
  }
  return mathml;
}

/* ==================== LaTeX -> Scalar Formula Verifier Bridge ==================== */

function readBracedArg(src: string, start: number): { content: string; end: number } | null {
  let i = start;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] !== '{') return null;
  let depth = 0;
  const contentStart = i + 1;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) {
        return { content: src.slice(contentStart, i), end: i + 1 };
      }
    }
  }
  return null;
}

function replaceCommandWithTwoArgs(
  src: string,
  command: string,
  format: (a: string, b: string) => string,
): string {
  let out = src;
  let guard = 0;
  while (guard++ < 40) {
    const idx = out.indexOf(command);
    if (idx < 0) break;
    const first = readBracedArg(out, idx + command.length);
    if (!first) break;
    const second = readBracedArg(out, first.end);
    if (!second) break;
    out = out.slice(0, idx) + format(first.content, second.content) + out.slice(second.end);
  }
  return out;
}

function replaceCommandWithOneArg(
  src: string,
  command: string,
  format: (a: string) => string,
): string {
  let out = src;
  let guard = 0;
  while (guard++ < 40) {
    const idx = out.indexOf(command);
    if (idx < 0) break;
    const first = readBracedArg(out, idx + command.length);
    if (!first) break;
    out = out.slice(0, idx) + format(first.content) + out.slice(first.end);
  }
  return out;
}

export type VerifierBridgeResult =
  | { ok: true; expression: string }
  | { ok: false; reason: string };

/**
 * Safely translates common scalar LaTeX equations into Pagewise's numeric verifier grammar.
 * Rejects symbolic-only constructs (integrals, sums, matrices, differentials) with a clear message.
 */
export function latexToVerifierExpression(rawLatex: string): VerifierBridgeResult {
  const latex = normalizeFormulaLatex(rawLatex);
  if (!latex) return { ok: false, reason: '公式为空。' };

  if (/\\(?:int|iint|iiint|oint|sum|prod|lim|partial|nabla|begin\{(?:p?b?v?V?matrix|cases|aligned)\}|forall|exists|in\b)/.test(latex)) {
    return {
      ok: false,
      reason: '该公式含微积分、求和、矩阵或分段结构，暂不支持直接标量抽样验算（可照常复制图片、TeX 源码或保存笔记）。',
    };
  }

  let expr = latex
    .replace(/\\left\s*/g, '')
    .replace(/\\right\s*/g, '')
    .replace(/\\,|\\;|\\:|\\!|\\quad|\\qquad/g, ' ')
    .replace(/\\cdot|\\times/g, '*')
    .replace(/\\div/g, '/')
    .replace(/\\le\b|\\leq\b/g, '<=')
    .replace(/\\ge\b|\\geq\b/g, '>=')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\(?:sin|cos|tan|ln|log|exp|abs)\b/g, (m) => m.slice(1));

  expr = replaceCommandWithTwoArgs(expr, '\\frac', (a, b) => `((${a})/(${b}))`);
  expr = replaceCommandWithTwoArgs(expr, '\\dfrac', (a, b) => `((${a})/(${b}))`);
  expr = replaceCommandWithTwoArgs(expr, '\\tfrac', (a, b) => `((${a})/(${b}))`);
  expr = replaceCommandWithOneArg(expr, '\\sqrt', (a) => `sqrt(${a})`);
  expr = expr.replace(/\^\{([^{}]+)\}/g, '^($1)');
  expr = expr.replace(/\{([^{}]+)\}/g, '($1)');

  // Wrap bare trigonometric arguments like sin x -> sin(x)
  expr = expr.replace(/\b(sin|cos|tan|ln|log|exp|abs|sqrt)\s+([A-Za-z0-9_]+)\b/g, '$1($2)');
  expr = expr.replace(/\s+/g, ' ').trim();

  if (/[\\{}]/.test(expr)) {
    return {
      ok: false,
      reason: '公式包含高级 LaTeX 命令，请简化为初等代数/函数表达式后再验算。',
    };
  }
  if (!/(<=|>=|==|=|<|>)/.test(expr)) {
    return {
      ok: false,
      reason: '验算器需要包含比较关系（如 =、<=、>=），可在表达式中补全等式两侧后再验算。',
    };
  }
  return { ok: true, expression: expr };
}
