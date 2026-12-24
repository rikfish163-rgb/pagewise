import { stripSourceLinks } from '../lib/daily-digest.ts';
import { extractCleanTopic, isQuickAskTemplate, truncateMarkdownSafe } from '../lib/workspace-model.ts';
import { recordMemorySignal } from './memory-signals.ts';
import { recordLearnerSignal } from './learner-profile-service.ts';
import { z } from 'zod';
import { NOTE_EDGE_RELATIONS, NOTE_GRAPH_RELATION_LABELS } from '../lib/note-graph.ts';
import { upsertNoteEdge } from './study-note-graph.ts';
import { buildStudyDeepLink, type AcademicMcpToolName, type McpInvocationResult } from '../lib/v3-contract.ts';
import { getLogicalNow } from './dev-clock.ts';
import { handleExternalSync, obsidianSchema, notionSchema, type SyncContext } from './external-sync-service.ts';

class InputError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
const id = z.string().trim().min(1).max(250);
const expression = z.string().trim().min(1).max(512);
const formulaSchema = z.strictObject({
  mode: z.enum(['identity', 'derivative', 'convergence', 'pseudocode']).optional(),
  expression,
  expected: expression.optional(),
  variable: z
    .string()
    .regex(/^[a-zA-Z_]\w*$/)
    .optional(),
  invariant: expression.optional(),
  values: z.record(z.string(), z.number()).optional(),
});
type Point = Record<string, number>;
type Expr = (p: Point) => number;
const math: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  abs: Math.abs,
  sqrt: Math.sqrt,
};

const SCALAR_DOMAIN_NOTE =
  '仅按实数标量数值抽样；若符号代表矩阵或算符，乘法一般不满足交换律 (AB ≠ BA)。';

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-',
};

type RawToken = { value: string; start: number; end: number };

function normalizeMathUnicode(source: string): string {
  const unsupported = /[∇∂∫∑∏\[\]{}≠]/.exec(source);
  if (unsupported) {
    const sym = unsupported[0];
    if (sym === '≠') {
      throw new InputError('Unsupported symbol "≠": use =, <, <=, >, or >= for scalar comparisons.');
    }
    throw new InputError(
      `Unsupported symbol "${sym}": scalar formula check supports +, -, *, /, ^, (), sin, cos, tan, ln, log, exp, abs, sqrt (e.g. x² - 1 = (x-1)(x+1)).`,
    );
  }
  return source
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (seq) => {
      const mapped = [...seq].map((ch) => SUPERSCRIPT_DIGITS[ch] ?? '').join('');
      return mapped.length === 1 && mapped !== '-' ? `^${mapped}` : `^(${mapped})`;
    })
    .replace(/[×·⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/([A-Za-z])π/g, '$1*π')
    .replace(/π(?=[A-Za-z_(])/g, 'pi*')
    .replace(/π/g, 'pi');
}

function scanTokens(source: string): RawToken[] {
  const regex = /(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?|[A-Za-z_]\w*|<=|>=|==|[^\s]/g;
  const out: RawToken[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    out.push({ value: match[0], start: match.index, end: match.index + match[0].length });
  }
  return out;
}

const isNumberToken = (tok: string) => /^(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/.test(tok);
const isIdentToken = (tok: string) => /^[A-Za-z_]\w*$/.test(tok);

function expandImplicitTokens(rawTokens: RawToken[], knownSingles: ReadonlySet<string>): string[] {
  const tokens: string[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const cur = rawTokens[i];
    const prev = i > 0 ? rawTokens[i - 1] : undefined;
    const next = i + 1 < rawTokens.length ? rawTokens[i + 1] : undefined;
    const adjacentToPrev = !!prev && prev.end === cur.start;

    if (prev) {
      const prevIsNum = isNumberToken(prev.value);
      const prevIsClose = prev.value === ')';
      const curIsOpen = cur.value === '(';
      const curIsIdent = isIdentToken(cur.value);
      const curIsNum = isNumberToken(cur.value);
      // Insert implicit multiplication for adjacent forms like 2x, 2(x+1), (x-1)(x+1), sin(x)cos(x),
      // while never joining space-separated invalid words like "1+2 garbage".
      if (
        (curIsOpen && (prevIsClose || /^[A-Za-z]$/.test(prev.value) || prev.value === 'pi'))
        || (adjacentToPrev && prevIsNum && (curIsIdent || curIsOpen))
        || (adjacentToPrev && prevIsClose && (curIsIdent || curIsNum))
      ) {
        tokens.push('*');
      }
    }

    const followedByCall = next?.value === '(';
    const canSplitLetters =
      isIdentToken(cur.value)
      && /^[A-Za-z]{2,4}$/.test(cur.value)
      && !Object.hasOwn(math, cur.value)
      && cur.value !== 'pi'
      && !followedByCall;

    if (canSplitLetters) {
      const precededByAdjacentNum = !!prev && prev.end === cur.start && isNumberToken(prev.value);
      const allUpperProduct = /^[A-Z]{2,3}$/.test(cur.value);
      const allKnownSingles = [...cur.value].every((ch) => knownSingles.has(ch));
      if (precededByAdjacentNum || allUpperProduct || allKnownSingles) {
        const letters = [...cur.value];
        for (let k = 0; k < letters.length; k++) {
          if (k > 0) tokens.push('*');
          tokens.push(letters[k]);
        }
        continue;
      }
    }

    tokens.push(cur.value);
  }
  return tokens;
}

// Compile the grammar into numeric closures. Names only resolve against the sample or the whitelist.
function parse(source: string, names: Set<string>, knownSingles: ReadonlySet<string> = new Set()): Expr {
  const normalized = normalizeMathUnicode(source);
  const tokens = expandImplicitTokens(scanTokens(normalized), knownSingles);
  if (tokens.length > 200) throw new InputError('Expression too complex');
  let i = 0;
  function take(s: string) {
    if (tokens[i] !== s) return false;
    i++;
    return true;
  }
  function grouped() {
    const expr = sum();
    if (!take(')')) throw new InputError('Missing closing parenthesis ")"');
    return expr;
  }
  function primary(): Expr {
    if (take('(')) return grouped();
    const token = tokens[i++];
    if (!token) throw new InputError('Missing operand');
    if (/^[\d.]/.test(token) && Number.isFinite(Number(token))) return () => Number(token);
    if (!/^[A-Za-z_]\w*$/.test(token)) throw new InputError(`Invalid token "${token}"`);
    if (token === 'pi') return () => Math.PI;
    if (token === 'e') return () => Math.E;
    if (Object.hasOwn(math, token)) {
      if (!take('(')) throw new InputError(`Expected function argument after ${token}(`);
      const arg = grouped();
      return (p) => math[token](arg(p));
    }
    if (take('(')) throw new InputError(`Unknown function "${token}"`);
    names.add(token);
    return (p) => p[token];
  }
  function unary(): Expr {
    if (take('+')) return unary();
    if (take('-')) {
      const arg = unary();
      return (p) => -arg(p);
    }
    const base = primary();
    if (!take('^')) return base;
    const power = unary();
    return (p) => base(p) ** power(p);
  }
  function product(): Expr {
    let result = unary();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++],
        left: Expr = result,
        right = unary();
      result = op === '*' ? (p) => left(p) * right(p) : (p) => left(p) / right(p);
    }
    return result;
  }
  function sum(): Expr {
    let result = product();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++],
        left: Expr = result,
        right = product();
      result = op === '+' ? (p) => left(p) + right(p) : (p) => left(p) - right(p);
    }
    return result;
  }
  const result = sum();
  if (i !== tokens.length) throw new InputError(`Unexpected token "${tokens[i]}"`);
  return result;
}

function comparison(source: string, names: Set<string>) {
  const normalized = normalizeMathUnicode(source);
  const [lhs, op, rhs, ...extra] = normalized.split(/(<=|>=|==|=|<|>)/);
  if (!op || extra.length) throw new InputError('Expected one comparison (=, <, <=, >, or >=)');
  const allRaw = [...scanTokens(lhs), ...scanTokens(rhs)];
  const knownSingles = new Set(
    allRaw
      .map((t) => t.value)
      .filter((v) => /^[A-Za-z]$/.test(v)),
  );
  const left = parse(lhs, names, knownSingles),
    right = parse(rhs, names, knownSingles);
  return { op, left, right, lhs, rhs, knownSingles };
}

type Mat2 = [[number, number], [number, number]];
const NON_COMMUTING_MATRICES: readonly Mat2[] = [
  [[1, 1], [0, 1]],
  [[1, 0], [1, 1]],
  [[0, 1], [-1, 2]],
  [[2, 1], [1, 0]],
  [[1, 2], [0, 3]],
  [[3, 0], [2, 1]],
];
const matScalar = (v: number): Mat2 => [[v, 0], [0, v]];
const matAdd = (a: Mat2, b: Mat2): Mat2 => [
  [a[0][0] + b[0][0], a[0][1] + b[0][1]],
  [a[1][0] + b[1][0], a[1][1] + b[1][1]],
];
const matSub = (a: Mat2, b: Mat2): Mat2 => [
  [a[0][0] - b[0][0], a[0][1] - b[0][1]],
  [a[1][0] - b[1][0], a[1][1] - b[1][1]],
];
const matNeg = (a: Mat2): Mat2 => [[-a[0][0], -a[0][1]], [-a[1][0], -a[1][1]]];
const matMul = (a: Mat2, b: Mat2): Mat2 => [
  [a[0][0] * b[0][0] + a[0][1] * b[1][0], a[0][0] * b[0][1] + a[0][1] * b[1][1]],
  [a[1][0] * b[0][0] + a[1][1] * b[1][0], a[1][0] * b[0][1] + a[1][1] * b[1][1]],
];
const isScalarMat = (m: Mat2): number | null =>
  Math.abs(m[0][1]) < 1e-9 && Math.abs(m[1][0]) < 1e-9 && Math.abs(m[0][0] - m[1][1]) < 1e-9 ? m[0][0] : null;
function matPow(base: Mat2, exp: number): Mat2 | null {
  if (!Number.isInteger(exp) || exp < 0 || exp > 6) return null;
  let out = matScalar(1);
  for (let k = 0; k < exp; k++) out = matMul(out, base);
  return out;
}
function evalMatrixExpr(
  source: string,
  env: Record<string, Mat2>,
  knownSingles: ReadonlySet<string>,
): Mat2 | null {
  try {
    const tokens = expandImplicitTokens(scanTokens(normalizeMathUnicode(source)), knownSingles);
    let i = 0;
    const take = (s: string) => (tokens[i] === s ? (i++, true) : false);
    const primary = (): Mat2 | null => {
      if (take('(')) {
        const v = sum();
        return take(')') ? v : null;
      }
      const token = tokens[i++];
      if (!token) return null;
      if (/^[\d.]/.test(token) && Number.isFinite(Number(token))) return matScalar(Number(token));
      if (token === 'pi') return matScalar(Math.PI);
      if (token === 'e') return matScalar(Math.E);
      if (Object.hasOwn(math, token)) return null;
      return env[token] ?? null;
    };
    const unary = (): Mat2 | null => {
      if (take('+')) return unary();
      if (take('-')) {
        const arg = unary();
        return arg ? matNeg(arg) : null;
      }
      const base = primary();
      if (!base) return null;
      if (!take('^')) return base;
      const expMat = unary();
      const exp = expMat ? isScalarMat(expMat) : null;
      return exp === null ? null : matPow(base, exp);
    };
    const product = (): Mat2 | null => {
      let result = unary();
      if (!result) return null;
      while (tokens[i] === '*' || tokens[i] === '/') {
        const op = tokens[i++];
        const right = unary();
        if (!right) return null;
        if (op === '*') {
          result = matMul(result, right);
        } else {
          const s = isScalarMat(right);
          if (s === null || Math.abs(s) < 1e-12) return null;
          result = matMul(result, matScalar(1 / s));
        }
      }
      return result;
    };
    const sum = (): Mat2 | null => {
      let result = product();
      if (!result) return null;
      while (tokens[i] === '+' || tokens[i] === '-') {
        const op = tokens[i++];
        const right = product();
        if (!right) return null;
        result = op === '+' ? matAdd(result, right) : matSub(result, right);
      }
      return result;
    };
    const out = sum();
    return i === tokens.length ? out : null;
  } catch {
    return null;
  }
}

function checkMatrixNonCommutativity(
  lhs: string,
  rhs: string,
  variables: string[],
  knownSingles: ReadonlySet<string>,
) {
  const upperVars = variables.filter((v) => /^[A-Z](?:_[A-Za-z0-9]+|\d*)?$/.test(v));
  if (upperVars.length < 2) return null;
  const assignments: Record<string, Mat2> = {};
  const env: Record<string, Mat2> = {};
  upperVars.forEach((name, idx) => {
    const mat = NON_COMMUTING_MATRICES[idx % NON_COMMUTING_MATRICES.length];
    assignments[name] = mat;
    env[name] = mat;
  });
  let scalarSeed = 2;
  for (const name of variables) {
    if (!Object.hasOwn(env, name)) {
      env[name] = matScalar(scalarSeed++);
    }
  }
  const left = evalMatrixExpr(lhs, env, knownSingles);
  const right = evalMatrixExpr(rhs, env, knownSingles);
  if (!left || !right) return null;
  const equal =
    Math.abs(left[0][0] - right[0][0]) < 1e-6
    && Math.abs(left[0][1] - right[0][1]) < 1e-6
    && Math.abs(left[1][0] - right[1][0]) < 1e-6
    && Math.abs(left[1][1] - right[1][1]) < 1e-6;
  if (equal) return null;
  return {
    reason: 'non_commutative' as const,
    message: '实数标量下成立，但矩阵/算符乘法一般不满足交换律 (AB ≠ BA)。',
    counterexample: { assignments, left, right },
  };
}
function holds(a: number, op: string, b: number, tol = 1e-9) {
  if (op === '<') return a < b;
  if (op === '>') return a > b;
  if (op === '<=') return a <= b;
  if (op === '>=') return a >= b;
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}
function checkPseudocode(code: string, invariant?: string) {
  const names = new Set<string>();
  const check = invariant ? comparison(invariant, names) : undefined;
  const issues = new Set<string>();
  let violation = false;
  const cases = [
    { n: 0, x: 0 },
    { n: 1, x: -1 },
    { n: -1, x: -1 },
    { n: 2147483647, x: 2147483647 },
  ];
  if ([...names].some((name) => name !== 'n' && name !== 'x'))
    throw new InputError('Pseudocode invariants use n and x');
  for (const point of cases) {
    const { n, x } = point;
    if (check) {
      const left = check.left(point),
        right = check.right(point);
      if (!Number.isFinite(left) || !Number.isFinite(right)) {
        issues.add('Invariant undefined at n=' + n + ', x=' + x);
      } else if (!holds(left, check.op, right)) {
        violation = true;
        issues.add('Invariant fails at n=' + n + ', x=' + x);
      }
    }
    if (!n && /\[\s*(?:0|n\s*-\s*1)\s*\]|\/\s*n\b/.test(code))
      issues.add('Empty input may cause invalid access or division by zero');
    if (x < 0 && /sqrt|\[\s*[xn]\s*\]/.test(code)) issues.add('Check negative input x=' + x + ', n=' + n);
    if (n > 1 && /\b[nx]\s*(?:\*|\+|\+\+)/.test(code)) issues.add('Possible signed 32-bit overflow at ' + n);
  }
  return {
    verdict: violation ? 'counterexample' : 'inconclusive',
    variables: ['n', 'x'].filter(name => names.has(name) || new RegExp('\\b' + name + '\\b').test(code)),
    issues: [...issues],
    cases,
    method: 'static warnings and invariant probes (n, x)',
  };
}
export function verifyFormula(raw: z.infer<typeof formulaSchema>) {
  const { mode = 'identity', expression, expected, variable, values = {}, invariant } = formulaSchema.parse(raw);
  if (mode === 'pseudocode') return checkPseudocode(expression, invariant);
  const names = new Set<string>();
  const key = variable ?? (mode === 'convergence' ? 'n' : 'x');
  const { left, right, op, lhs, rhs, knownSingles } = comparison(
    expected ? expression + '=' + expected : expression,
    names,
  );
  if (mode === 'derivative') names.add(key);
  const variables = [...names];
  const nyquistSampling =
    names.has('f_s') && names.has('f_max')
      ? [1.5, 2, 2.5].map((ratio) => ({
          f_max: values.f_max ?? 100,
          f_s: ratio * (values.f_max ?? 100),
          aliasing: ratio < 2,
          boundary: ratio === 2,
        }))
      : [];
  const boundary = [0, 1, -1, 2, -2, 0.5, Math.PI, 1e-6, 10];
  let tested = 0,
    skipped = 0;
  const points: Point[] = Array.from({ length: 48 }, (_, i) =>
    Object.fromEntries(
      variables.map((name, j) => [
        name,
        Object.hasOwn(values, name)
          ? values[name]
          : i < boundary.length
            ? boundary[(i + j) % boundary.length]
            : Math.random() * 12 - 6,
      ]),
    ),
  );
  if (nyquistSampling.length) {
    for (const point of points) {
      point.f_max = values.f_max ?? 1 + Math.random() * 100;
      point.f_s = values.f_s ?? Math.random() * 4 * point.f_max;
    }
    points.unshift(...nyquistSampling.map((s) => ({ ...points[0], f_s: values.f_s ?? s.f_s, f_max: s.f_max })));
  }
  if (mode === 'convergence') {
    if (!names.has(key)) throw new InputError('Missing sequence variable');
    const ns = [100000, 100001, 100003, 1000000, 1000001, 1000003, 10000000, 10000001, 10000003];
    points.splice(0, points.length, ...ns.map((n) => ({ ...values, [key]: n })));
  }
  const issues: string[] = [];
  const residuals: number[] = [];
  const evaluatedSamples: Array<{ point: Point; left: number; right: number; diff: number; passed: boolean }> = [];
  for (const point of points) {
    let a = left(point);
    const b = right(point);
    if (mode === 'derivative') {
      const x = point[key];
      // Increase the step when the increment is smaller than the rounding error of f(x).
      let h = 1e-5 * Math.max(1, Math.abs(x));
      let stable = false;
      for (let attempt = 0; attempt < 9; attempt++, h *= 10) {
        const forward = (left({ ...point, [key]: x + h }) - a) / h;
        const backward = (a - left({ ...point, [key]: x - h })) / h;
        const slope = (forward + backward) / 2;
        if (Math.abs(a) * Number.EPSILON > h * 1e-6 * Math.max(1, Math.abs(slope))) continue;
        if (!holds(forward, '=', backward, 1e-3)) break;
        a = slope;
        stable = true;
        break;
      }
      if (!stable) {
        if (issues.length < 3) issues.push(key + '=' + x + ' 处可能不可导或差分不稳定');
        skipped++;
        continue;
      }
    }
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      if (issues.length < 3) issues.push(JSON.stringify(point) + ' 超出定义域或数值溢出');
      skipped++;
      continue;
    }
    if (mode === 'convergence') residuals.push(Math.abs(a - b));
    tested++;
    const ok = holds(a, op, b, mode === 'derivative' ? 1e-5 : mode === 'convergence' ? 1e-4 : 1e-9);
    if (evaluatedSamples.length < 5 || !ok) {
      evaluatedSamples.push({ point, left: a, right: b, diff: a - b, passed: ok });
      if (evaluatedSamples.length > 5) evaluatedSamples.shift();
    }
    if (!ok) {
      return {
        verdict: mode === 'convergence' ? 'inconclusive' : 'counterexample',
        verified: false,
        scope: 'real_scalar' as const,
        domainNote: SCALAR_DOMAIN_NOTE,
        variables,
        tested,
        skipped,
        counterexample: { point, left: a, right: b },
        sampling: nyquistSampling.length ? nyquistSampling : evaluatedSamples,
      };
    }
  }
  const sampling = nyquistSampling.length ? nyquistSampling : evaluatedSamples;
  if (tested >= 3 && mode === 'identity' && (op === '=' || op === '==')) {
    const matrixWarning = checkMatrixNonCommutativity(lhs, rhs, variables, knownSingles);
    if (matrixWarning) {
      return {
        verdict: 'conditional',
        verified: false,
        scope: 'real_scalar' as const,
        domainNote: SCALAR_DOMAIN_NOTE,
        matrixWarning,
        tested,
        skipped,
        variables,
        sampling,
      };
    }
  }
  if (mode === 'convergence' && !skipped) {
    // Compare the worst residual in each adjacent even/odd group, not just the endpoint.
    const [early, middle, late] = [0, 3, 6].map(i => Math.max(...residuals.slice(i, i + 3)));
    const constantLimit = !scanTokens(rhs).some(t => t.value === key);
    if (!constantLimit || !['=', '=='].includes(op) || (late !== 0 && !(late < middle && middle < early)))
      issues.push('需要固定的极限值和跨数量级持续缩小的误差。');
  }
  const verdict = tested >= 3 && !issues.length ? 'passed' : 'inconclusive';
  return {
    verdict,
    issues,
    verified: verdict === 'passed',
    scope: 'real_scalar' as const,
    domainNote: SCALAR_DOMAIN_NOTE,
    tested,
    skipped,
    variables,
    sampling,
  };
}

export function stripMarkdownLinksAndUrls(text: string) {
  return stripSourceLinks(text.replace(/^#{1,6}[ \t]*(?:核心要点|关键摘录与批注|问答提炼|易错点与复盘|速记问答卡|问题|回答)[ \t]*\r?$/gm,' '))
    .replace(/(?:\blocalhost(?::\d+)?(?:\/[^\s，。；！？]*)?|[?&][\w.-]+=[^\s，。；！？]*|#reader\b)/gi, ' ')
    .replace(/\b(?:highlight|document|discussion|localhost)\b(?:=[\w.-]+)?/gi, ' ')
    .replace(/\s+/g, ' ').trim();
}

type Evidence = {
  kind: 'note' | 'thread' | 'highlight' | 'memory';
  docId: string;
  page: number;
  documentName: string;
  text: string;
  noteId?: string;
  topicKey?: string;
  threadId?: string;
  highlightId?: string;
  title?: string;
  geometry?: string;
};
async function evidence({ db, owner, origin }: SyncContext, course: string, search = '') {
  const query = async (sql: string, ...extra: string[]) =>
    (
      await db
        .prepare(sql)
        .bind(...extra, owner, course)
        .all<Evidence>()
    ).results;
  const rows = await Promise.all([
    query(
      `SELECT 'note' kind,d.id docId,d.name documentName,COALESCE(s.page,t.page) page,n.title,
      n.id noteId,t.id threadId,t.rect geometry,n.body text FROM study_notes n
      JOIN study_note_sources s ON n.id=s.note_id AND n.owner=s.owner
      JOIN documents d ON d.id=s.doc_id AND d.owner=n.owner
      LEFT JOIN threads t ON t.owner=n.owner AND t.id=s.thread_id AND t.doc_id=d.id
      WHERE d.owner=? AND d.course=? AND COALESCE(s.page,t.page)>0`,
    ),
    query(
      `SELECT 'thread' kind,d.id docId,d.name documentName,t.page,t.id threadId,t.rect geometry,
      trim(COALESCE(t.selection_text,'') || ' ' || COALESCE((SELECT group_concat(json_extract(value,'$.content'),' ')
        FROM json_each(t.messages) WHERE instr(lower(json_extract(value,'$.content')),lower(?))>0),'')) text FROM threads t
      JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner WHERE d.owner=? AND d.course=?`,
      search,
    ),
    query(`SELECT 'highlight' kind,d.id docId,d.name documentName,h.page,h.id highlightId,h.note_id noteId,
      h.rects geometry,trim(COALESCE(h.quote,'')||' '||COALESCE(h.annotation,'')) text
      FROM study_highlights h JOIN documents d ON d.id=h.doc_id AND d.owner=h.owner WHERE d.owner=? AND d.course=?`),
    query(`SELECT 'memory' kind,d.id docId,d.name documentName,t.page,t.id threadId,t.rect geometry,
      e.topic_key topicKey,e.topic title,COALESCE(e.detail,e.misconception,'') text FROM memory_evidence e
      JOIN threads t ON t.id=e.thread_id AND t.owner=e.owner
      JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner WHERE d.owner=? AND d.course=?`),
  ]);
  return rows.flat().map(({ geometry, ...row }) => {
    const rect = geometry ? JSON.parse(geometry) : [];
    const clean = stripMarkdownLinksAndUrls(row.text);
    const start = search ? Math.max(0, clean.toLowerCase().indexOf(search.toLowerCase()) - 240) : 0;
    return { ...row, text:clean.slice(start, start + 1800),
      title:row.title && stripMarkdownLinksAndUrls(row.title),
      topicKey:row.topicKey && stripMarkdownLinksAndUrls(row.topicKey), rects: Array.isArray(rect) ? rect : [rect], deepLink: buildStudyDeepLink(row, origin) };
  });
}
const graphQuery = z.strictObject({ course: id, query: z.string().trim().max(200).optional() });
const graphLink = z.strictObject({
  course: id,
  sourceNoteId: id,
  targetNoteId: id,
  relation: z.enum(NOTE_EDGE_RELATIONS),
  rationale: z.string().trim().max(240).optional(),
});
async function queryGraph(ctx: SyncContext, { course, query }: z.infer<typeof graphQuery>) {
  const sources = await evidence(ctx, course, query);
  const ids = new Set(sources.filter((s) => s.kind === 'note').map((s) => s.noteId));
  const rows = await ctx.db
    .prepare(
      `SELECT source_note_id sourceNoteId,target_note_id targetNoteId,relation,label,rationale
    FROM study_note_edges WHERE owner=? ORDER BY weight DESC`,
    )
    .bind(ctx.owner)
    .all<{ sourceNoteId: string; targetNoteId: string; relation: string }>();
  const edges = rows.results.filter((e) => ids.has(e.sourceNoteId) && ids.has(e.targetNoteId));
  const matches = sources.filter(
    (s) =>
      !query ||
      [s.title, s.text, s.topicKey, s.documentName].some((t) => t?.toLowerCase().includes(query.toLowerCase())),
  );
  const relevant = new Set(matches.map((s) => s.noteId).filter((v): v is string => !!v));
  const chains: string[][] = [];
  function trace(path: string[]) {
    if (chains.length >= 100) return;
    const parents = edges.filter(
      (e) => e.relation === 'prerequisite' && e.targetNoteId === path[0] && !path.includes(e.sourceNoteId),
    );
    if (!parents.length || path.length >= 12) {
      if (path.length > 1) chains.push(path);
      return;
    }
    for (const parent of parents) {
      relevant.add(parent.sourceNoteId);
      trace([parent.sourceNoteId, ...path]);
    }
  }
  for (const note of [...relevant]) trace([note]);
  const selected = new Set(matches);
  const related = edges.filter((e) => relevant.has(e.sourceNoteId) || relevant.has(e.targetNoteId));
  for (const edge of related) {
    relevant.add(edge.sourceNoteId);
    relevant.add(edge.targetNoteId);
  }
  return {
    sources: sources.filter((s) => selected.has(s) || (s.noteId && relevant.has(s.noteId))),
    chains,
    edges: related,
  };
}
async function linkGraph(ctx: SyncContext, input: z.infer<typeof graphLink>) {
  const { db, owner } = ctx;
  const { course, sourceNoteId, targetNoteId, relation, rationale } = input;
  const notes = (await evidence(ctx, course)).filter((s) => s.kind === 'note');
  const a = notes.filter((s) => s.noteId === sourceNoteId),
    b = notes.filter((s) => s.noteId === targetNoteId);
  if (!a.length || !b.length) throw new InputError('Unknown course note', 404);
  if (sourceNoteId === targetNoteId || !a.some((x) => b.some((y) => x.docId !== y.docId || x.page !== y.page)))
    throw new InputError('Choose two distinct notes on different pages');
  const now = await getLogicalNow(db, owner);
  const edge = await upsertNoteEdge(
    db,
    owner,
    {
      sourceNoteId,
      targetNoteId,
      relation,
      label: NOTE_GRAPH_RELATION_LABELS[relation],
      rationale,
      weight: 85,
      origin: 'manual',
    },
    { now, preserveRationaleWhenOmitted: true },
  );
  return { id: edge.id, relation: edge.relation, label: edge.label };
}

const locale = z.enum(['zh-CN','zh','en']).optional();
const examInput = z.strictObject({ course: id, locale, limit: z.number().int().min(1).max(10).optional() });
const gradeInput = z.strictObject({ course: id, locale, questionId: id, answer: z.string().trim().min(1).max(8000) });
type Rubric = { step: string; answer: string; points: number; diagnosis: string };
const segmenter = new Intl.Segmenter('zh', {granularity:'word'});
const QUIZ_STOP_WORDS = new Set([
  // Chinese function words, prompt boilerplate, and structural meta-words
  '必须', '需要', '可以', '因为', '所以', '其中', '一个', '通过', '说明', '我们', '进行', '以及', '如何',
  '这个', '那个', '这些', '那些', '什么', '怎么', '为什么', '符号', '内容', '选区', '讲义', '上下文',
  '解释', '结合', '推导', '框选', '区域', '公式', '含义', '例子', '直观', '中文', '英文', '翻译', '保留',
  '术语', '逐步', '定理', '前提', '假设', '边界', '解读', '图表', '示意图', '结构', '关系', '语言', '总结',
  '核心', '结论', '对比', '辨析', '容易', '混淆', '相关', '概念', '定义', '条件', '适用', '场景', '典型',
  '区别', '基于', '一道', '中等', '难度', '期末', '自测', '题目', '作答', '之后', '以后', '已经', '如果',
  '那么', '但是', '而且', '或者', '关于', '对于', '根据', '按照', '使用', '得到', '表示', '对应', '具有',
  '包括', '属于', '就是', '不是', '没有', '应该', '可能', '通常', '一般', '主要', '这里', '那里', '一下',
  '一些', '一种', '问题', '回答', '笔记', '页面', '本页', '原文', '下面', '以上', '如下', '可以', '物理',
  '数学', '每个', '这张', '坐标', '曲线', '变化', '请把', '请将', '请用',
  // English stop-words and prompt/LaTeX command tokens
  'the', 'and', 'with', 'that', 'from', 'this', 'these', 'those', 'have', 'has', 'had', 'are', 'was',
  'were', 'been', 'being', 'for', 'not', 'but', 'can', 'will', 'would', 'should', 'could', 'into', 'onto',
  'about', 'above', 'below', 'under', 'over', 'between', 'among', 'such', 'than', 'then', 'when', 'where',
  'what', 'which', 'who', 'whom', 'whose', 'how', 'why', 'each', 'every', 'some', 'any', 'all', 'most',
  'more', 'less', 'very', 'just', 'only', 'also', 'even', 'still', 'here', 'there', 'text', 'content',
  'page', 'section', 'selection', 'region', 'formula', 'symbol', 'term', 'explain', 'derive', 'example',
  'context', 'lecture', 'question', 'answer', 'note', 'concept', 'meaning', 'definition', 'please', 'give',
  'show', 'make', 'using', 'used', 'use', 'based', 'step', 'steps', 'one', 'two',
  'frac', 'dfrac', 'tfrac', 'partial', 'nabla', 'sum', 'int', 'sqrt', 'cdot', 'times', 'left', 'right',
  'mathrm', 'mathbf', 'mathcal', 'mathbb', 'begin', 'end', 'infty', 'max', 'min', 'leq', 'geq', 'neq',
  'approx', 'equiv', 'alpha', 'beta', 'gamma', 'delta', 'theta', 'lambda', 'sigma', 'omega',
]);

const QUICK_ASK_SENTENCE_RE = new RegExp(
  [
    '请结合讲义上下文[，,、\\s]*解释(?:这个|该|当前)?选区[^。！？!?\\n]*[。！？!?]?',
    '请把选区内容翻译成中文[^。！？!?\\n]*(?:[。！？!?][^。！？!?\\n]*保留公式与术语[。！？!?]?)?',
    '请逐步推导框选区域中的公式或定理[^。！？!?\\n]*[。！？!?]?',
    '请逐元素解读这张图表\\/示意图[^。！？!?\\n]*[。！？!?]?',
    '请将框选内容与本讲义中容易混淆的相关概念[^。！？!?\\n]*[。！？!?]?',
    '请基于框选区域(?:（第\\s*\\d+\\s*页）|\\(第\\s*\\d+\\s*页\\))?出一道[^。！？!?\\n]*(?:[。！？!?][^。！？!?\\n]*逐步讲解[。！？!?]?)?',
    '请梳理第\\s*\\d+\\s*页的核心概念[^。！？!?\\n]*[。！？!?]?',
    '请根据第\\s*\\d+\\s*页出一道自测题[^。！？!?\\n]*(?:[。！？!?][^。！？!?\\n]*讲解[。！？!?]?)?',
    'Derive the formula or theorem in the selected region[^.\\n]*\\.?',
    'Break down the axes, curves, and structure of this chart or diagram[^.\\n]*\\.?',
    'Compare the selected content against commonly confused concepts[^.\\n]*\\.?',
    'Create one medium-difficulty exam practice question based on the selected region[^.\\n]*\\.?',
  ].join('|'),
  'gi',
);

function stripQuickAskSentences(text: string): string {
  return text.replace(QUICK_ASK_SENTENCE_RE, ' ').replace(/\s+/g, ' ').trim();
}

function stripMathSpans(value: string): string {
  return value
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$[^$\n]+?\$/g, ' ')
    .replace(/\\\([\s\S]*?\\\)/g, ' ')
    .replace(/\\\[[\s\S]*?\\\]/g, ' ');
}

function replaceOutsideMath(value: string, term: string, replacement: string): string {
  const parts = value.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\])/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : part.replaceAll(term, replacement)))
    .join('');
}

function termsIn(value: string): string[] {
  const plain = stripMathSpans(value).replace(/\*\*/g, ' ');
  return Array.from(segmenter.segment(plain), (part) => part.segment).filter(
    (term) =>
      /^(?:[a-zA-Z]{3,}|[\u3400-\u9fff]{2,}|\d+(?:\.\d+)?[a-zA-Z]+)$/.test(term)
      && !QUIZ_STOP_WORDS.has(term.toLowerCase()),
  );
}

function variant(topic: string, detail: string, page: number, zh: boolean) {
  if (/aliasing|nyquist|混叠|采样/i.test(topic)) {
    const freq = 100 * (1 + (page % 7)),
      rate = 1.5 * freq;
    return {
      sampling: true,
      prompt: zh ? `${topic} · 以 ${rate} Hz 采样 ${freq} Hz 的正弦信号。请依次说明频谱变化、奈奎斯特采样率和折叠后的基带频率（Hz）。` : `${topic} · A sinusoid at ${freq} Hz is sampled at ${rate} Hz. Explain the spectral effect, give the Nyquist rate and the observed baseband frequency in Hz, in that order.`,
      rubric: [
        {
          step: zh ? '频谱变化' : 'Spectral effect',
          answer: 'spectrum replicas overlap|spectral overlap|aliasing|频谱重叠|混叠',
          points: 30,
          diagnosis: zh ? '比较平移后的频谱是否重叠。' : 'Compare shifted spectral copies.',
        },
        {
          step: zh ? '奈奎斯特采样率' : 'Nyquist rate',
          answer: String(2 * freq),
          points: 30,
          diagnosis: zh ? '将输入信号的最高频率乘以二。' : 'Double the maximum input frequency.',
        },
        {
          step: zh ? '折叠频率' : 'Folded frequency',
          answer: String(rate - freq),
          points: 40,
          diagnosis: zh ? '将频率折叠到第一奈奎斯特区间。' : 'Fold into the first Nyquist interval.',
        },
      ],
    };
  }
  const words = [...new Set(termsIn(detail))].filter((term) => !topic.includes(term));
  if (!words.length) {
    const tokens = termsIn(topic);
    if (!tokens.length) return;
    const term = tokens.sort((a, b) => b.length - a.length)[0];
    const prompt = replaceOutsideMath(topic, term, '___');
    if (prompt === topic) return;
    return {
      prompt: zh ? `请补全概念中的核心术语：“${prompt}”` : 'Restore the missing domain term: “' + prompt + '”',
      rubric: [
        {
          step: zh ? '缺失术语' : 'Recalled term',
          answer: term,
          points: 100,
          diagnosis: zh ? '回到原页，对照题干中的核心术语。' : 'Compare the highlighted concept with the source.',
        },
      ],
    };
  }
  const terms = words
    .sort((a, b) => b.length - a.length)
    .slice(0, 2)
    .sort((a, b) => detail.indexOf(a) - detail.indexOf(b));
  let stem = detail;
  for (const term of terms) stem = replaceOutsideMath(stem, term, '___');
  return {
    prompt: zh ? `请写出核心概念，并凭记忆补全空缺：“${stem}”` : `Name the concept and restore the missing terms from memory: “${stem}”`,
    rubric: [
      { step: zh ? '核心概念' : 'Concept', answer: topic, points: 40, diagnosis: zh ? '请复习概念定义。' : 'Revisit the definition.' },
      ...terms.map((answer, i) => ({
        step: (zh ? '填空 ' : 'Missing term ') + (i + 1),
        answer,
        points: 60 / terms.length,
        diagnosis: zh ? '请核对原页中的条件或术语。' : 'Check the source for the omitted condition or term.',
      })),
    ],
  };
}
async function questions(ctx: SyncContext, course: string, language?: z.infer<typeof locale>) {
  const { db, owner, origin } = ctx;
  const [sources, topics, cards] = await Promise.all([
    evidence(ctx, course),
    db
      .prepare(
        'SELECT topic_key,summary,weakness_score FROM memory_topic_state WHERE owner=? AND course=? ORDER BY weakness_score DESC',
      )
      .bind(owner, course)
      .all<{ topic_key: string; summary: string; weakness_score: number }>(),
    db
      .prepare(
        `SELECT c.doc_id,c.front,c.page,c.lapses,c.forgetting_risk FROM study_flashcard_schedules c
      JOIN documents d ON d.owner=c.owner AND d.id=c.doc_id AND d.course=c.course
      WHERE c.owner=? AND c.course=? AND c.page>0 ORDER BY c.lapses DESC`,
      )
      .bind(owner, course)
      .all<{ doc_id: string; front: string; page: number; lapses: number; forgetting_risk: number }>(),
  ]);
  const candidates = sources.map((s) => {
    const topic = topics.results.find(
      (t) =>
        t.topic_key === s.topicKey ||
        [s.title, s.text].some((v) => v?.toLowerCase().includes(t.topic_key.toLowerCase())),
    );
    const card = cards.results.find((c) => c.doc_id === s.docId && c.page === s.page);
    const cleanedText = stripQuickAskSentences(s.text);
    const rawTopic = s.title
      || topic?.topic_key
      || (card?.front && !isQuickAskTemplate(card.front) ? card.front : '')
      || truncateMarkdownSafe(cleanedText, 60);
    return {
      docId: s.docId,
      topicKey: topic?.topic_key ?? s.topicKey,
      page: s.page,
      deepLink: s.deepLink,
      topic: rawTopic,
      detail: cleanedText || topic?.summary || '',
      priority: (topic?.weakness_score ?? 0) + (card ? card.lapses * 10 + card.forgetting_risk * 50 : 0),
    };
  });
  for (const c of cards.results) {
    if (isQuickAskTemplate(c.front)) continue;
    candidates.push({
      docId: c.doc_id,
      topicKey: undefined,
      page: c.page,
      topic: c.front,
      detail: c.front,
      priority: c.lapses * 10 + c.forgetting_risk * 50,
      deepLink: buildStudyDeepLink({ docId: c.doc_id, page: c.page }, origin),
    });
  }
  const result = [];
  const seen = new Set<string>();
  for (const c of candidates.sort((a, b) => b.priority - a.priority)) {
    const cleanedDetail = stripQuickAskSentences(stripMarkdownLinksAndUrls(c.detail));
    const rawTopic = stripMarkdownLinksAndUrls(c.topic);
    const topic = isQuickAskTemplate(rawTopic)
      ? extractCleanTopic(rawTopic, undefined, cleanedDetail, c.page)
      : rawTopic;
    if (!topic || isQuickAskTemplate(topic) || /^第\s*\d+\s*页选区概念/.test(topic) || seen.has(c.deepLink)) continue;
    const detail = truncateMarkdownSafe(cleanedDetail, 240);
    const zh = language ? language !== 'en' : /[\u3400-\u9fff]/.test(course + topic + detail);
    const task = variant(topic, detail, c.page, zh);
    if (!task) continue;
    seen.add(c.deepLink);
    result.push({ docId: c.docId, topicKey: c.topicKey || topic, page: c.page, deepLink: c.deepLink, ...task });
    if (result.length === 10) break;
  }
  return result;
}
async function generateDiagnostic(ctx: SyncContext, {course, locale, limit = 3}: z.infer<typeof examInput>) {
  const sessionId = crypto.randomUUID();
  const items = (await questions(ctx, course, locale)).slice(0, limit)
    .map((item, index) => ({ ...item, id: sessionId + ':' + index }));
  const now = await getLogicalNow(ctx.db, ctx.owner);
  if (items.length) {
    await ctx.db.prepare('DELETE FROM study_diagnostic_sessions WHERE owner=? AND expires_at<=?')
      .bind(ctx.owner, now).run();
    await ctx.db.prepare('INSERT INTO study_diagnostic_sessions(id,owner,course,items_json,created_at,expires_at) VALUES(?,?,?,?,?,?)')
      .bind(sessionId, ctx.owner, course, JSON.stringify(items), now, now + 86400000).run();
  }
  return {
    questions: items.map(({ id, page, deepLink, prompt, rubric }) => ({
      id, page, deepLink, prompt, rubric: rubric.map(({ step, points }) => ({ step, points })),
    })),
  };
}

// Prefer labelled conclusions, otherwise use the ordered results of equations or bare quantities.
function samplingResults(text: string) {
  const labels: (number | undefined)[] = [];
  const values: number[] = [];
  for (const clause of text.split(/[,，。;；\n]|\band\b|(?=nyquist|奈奎斯特|折叠|observed|folded)/)) {
    const part = clause.split('=').at(-1)!;
    const numbers = part.match(/[-−]?\d+(?:\.\d+)?/g);
    if (!numbers) continue;
    const value = Number(numbers.at(-1)!.replace('−', '-'));
    if (/nyquist|奈奎斯特/.test(clause)) labels[0] = value;
    else if (/folded|observed|baseband|折叠|基带/.test(clause)) labels[1] = value;
    else if (clause.includes('=')) values.push(value);
    else if (!/sampled at|sampling rate|采样率|采样频率|输入|input/.test(clause))
      values.push(...numbers.map(n => Number(n.replace('−', '-'))));
  }
  return [labels[0] ?? values.shift(), labels[1] ?? values.shift()];
}

async function grade(ctx: SyncContext, { course, questionId, answer, locale: language }: z.infer<typeof gradeInput>) {
  const now = await getLogicalNow(ctx.db, ctx.owner);
  const row = await ctx.db.prepare('SELECT items_json FROM study_diagnostic_sessions WHERE id=? AND owner=? AND course=? AND expires_at>?')
    .bind(questionId.split(':')[0], ctx.owner, course, now).first<{items_json: string}>();
  type Item = Awaited<ReturnType<typeof questions>>[number] & {id: string};
  const q = row && (JSON.parse(row.items_json) as Item[]).find(item => item.id === questionId);
  if (!q) throw new InputError(language === 'en' ? 'Question changed or expired. Regenerate the exam.' : '题目已变化或过期，请重新出题。', 404);
  const parrotingTemplate = isQuickAskTemplate(answer);
  const normalized = stripMarkdownLinksAndUrls(answer.replace(/(^|\n)\s*\d+[.)、]\s+/g, '$1').replace(/\r?\n/g, '，')).toLowerCase();
  const compact = (value: string) => value.replace(/[\s*·×]+/g, '');
  const compactNormalized = compact(normalized);
  const sampling = q.sampling;
  const numbers = sampling ? samplingResults(normalized) : [];
  const steps = q.rubric.map(({ step, answer: expected, points, diagnosis }: Rubric, position) => {
    let correct = false;
    if (!parrotingTemplate) {
      const expectedLower = expected.toLowerCase();
      correct = normalized.includes(expectedLower)
        || (expectedLower.length >= 2 && compactNormalized.includes(compact(expectedLower)));
      if (!correct && !sampling) {
        const expectedTerms = [...new Set(termsIn(expected))];
        if (expectedTerms.length >= 2) {
          const hits = expectedTerms.filter((term) => normalized.includes(term.toLowerCase())).length;
          correct = hits >= Math.max(2, Math.ceil(expectedTerms.length * 0.6));
        } else if (expectedTerms.length === 1 && position === 0) {
          correct = normalized.includes(expectedTerms[0].toLowerCase());
        }
      }
      if (sampling) {
        if (position === 0) {
          correct =
            expected.split('|').some((term) => normalized.includes(term)) &&
            !/(?:aliasing|overlap)\s+(?:does not|doesn't|is not|cannot|won't)|(?:no|not|without)\s+(?:spectral overlap|aliasing)|(?:无|不|没有|不会)(?:发生|产生|出现)?(?:频谱重叠|混叠)/i.test(
              answer,
            );
        } else {
          correct = numbers[position - 1] === Number(expected);
        }
      }
    }
    if (sampling && position === 0) expected = step === '频谱变化' ? '频谱重叠（混叠）' : 'Aliasing';
    return { step, expected, earned: correct ? points : 0, points, diagnosis: correct ? '' : diagnosis };
  });
  const score = steps.reduce((sum, s) => sum + s.earned, 0);
  const rating = score === 100 ? 'easy' : score >= 70 ? 'good' : score >= 30 ? 'hard' : 'again';
  const reviewId = crypto.randomUUID();
  await ctx.db
    .prepare(
      `INSERT INTO study_review_logs(id,owner,card_id,course,kind,rating,forgetting_risk,reviewed_at)
    VALUES(?,?,?,?,'exam_diagnostic',?,?,?)`,
    )
    .bind(
      reviewId,
      ctx.owner,
      q.id,
      course,
      rating,
      1 - score / 100,
      now,
    )
    .run();
  await recordMemorySignal(ctx.db, ctx.owner, {
    course, topicKey: q.topicKey, docId: q.docId, page: q.page, sourceKind: 'exam',
    outcome: score === 100 ? 'positive' : score === 0 ? 'negative' : 'partial',
    dedupeKey: 'exam_diagnostic:' + reviewId,
    payload: { questionId, score, rating, missed: steps.filter(s => !s.earned).map(s => s.step) },
  }, now);
  return {
    score,
    steps,
    rating,
    misconceptions: steps.map((s) => s.diagnosis).filter(Boolean),
    deepLink: q.deepLink,
  };
}

function tool<T extends z.ZodType>(
  server: string,
  description: string,
  schema: T,
  run: (ctx: SyncContext, input: z.infer<T>) => unknown,
) {
  return {
    server,
    description,
    inputSchema: z.toJSONSchema(schema, { io: 'input' }),
    invoke: (ctx: SyncContext, args: unknown) => run(ctx, schema.parse(args)),
  };
}
function sync(provider: string) {
  return async (ctx: SyncContext, input: unknown) => {
    const response = await handleExternalSync(
      new Request('https://pagewise.invalid/', { method: 'POST', body: JSON.stringify(input) }),
      [provider],
      ctx,
    );
    const data = await response.json<{ error?: string }>();
    if (!response.ok) throw new InputError(data.error ?? 'Sync failed', response.status);
    return data;
  };
}
const tools = {
  formula_verifier_check: tool(
    'formula-verifier-mcp',
    'Sample comparisons, derivatives, sequence limits or n/x invariants',
    formulaSchema,
    async (ctx, input) => {
      const result = verifyFormula(input);
      await recordLearnerSignal(ctx.db, ctx.owner, {kind:'followup_rigor'});
      return result;
    },
  ),
  course_graph_provenance_query: tool(
    'course-graph-provenance-mcp',
    'Find definitions, sources and prerequisite chains',
    graphQuery,
    queryGraph,
  ),
  course_graph_provenance_link: tool(
    'course-graph-provenance-mcp',
    'Link an earlier prerequisite to a dependent note',
    graphLink,
    linkGraph,
  ),
  exam_diagnostic_generate: tool(
    'exam-diagnostic-mcp',
    'Generate variants from weak pages',
    examInput,
    generateDiagnostic,
  ),
  exam_diagnostic_grade: tool(
    'exam-diagnostic-mcp',
    'Grade an answer using server-side evidence and log it',
    gradeInput,
    grade,
  ),
  obsidian_bidirectional_sync: tool(
    'obsidian-sync-mcp',
    'Import or export Markdown',
    obsidianSchema,
    sync('obsidian'),
  ),
  notion_bidirectional_sync: tool(
    'notion-sync-mcp',
    'Synchronize Notion page blocks',
    notionSchema,
    sync('notion'),
  ),
} satisfies Record<AcademicMcpToolName, unknown>;
export const ACADEMIC_MCP_TOOLS = Object.entries(tools).map(([name, { server, description, inputSchema }]) => ({
  name,
  server,
  description,
  inputSchema,
}));
export async function handleAcademicMcp(request: Request, path: string[] | string, ctx: SyncContext) {
  const endpoint = Array.isArray(path) ? path.at(-1) : path.split('/').at(-1);
  const json = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
  if (endpoint === 'tools' && request.method === 'GET') return json({ tools: ACADEMIC_MCP_TOOLS });
  if (endpoint !== 'invoke' || request.method !== 'POST')
    return json({ error: 'Unknown endpoint or method' }, 405);
  const body = await request.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body.tool !== 'string' || !Object.hasOwn(tools, body.tool))
    return json({ error: 'Unknown tool' }, 400);
  const tool = body.tool as AcademicMcpToolName;
  const start = Date.now();
  const result: McpInvocationResult = { tool, ok: false, durationMs: 0 };
  let status = 200;
  try {
    result.data = await tools[tool].invoke(ctx, body.arguments);
    result.ok = true;
  } catch (error) {
    status = error instanceof InputError ? error.status : error instanceof z.ZodError ? 400 : 500;
    result.error =
      error instanceof InputError ? error.message :
      error instanceof z.ZodError && error.issues.some(issue => issue.path[0] === 'token')
        ? '请输入有效的 Notion Integration Token。'
        : status === 400 ? '请检查工具输入内容和长度。' : '工具暂时不可用，请稍后重试。';
  }
  result.durationMs = Date.now() - start;
  return json(result, status);
}
