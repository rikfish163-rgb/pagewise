import { stripSourceLinks } from '../lib/daily-digest.ts';
import { recordLearnerSignal } from './learner-profile-service.ts';
import { z } from 'zod';
import { NOTE_EDGE_RELATIONS, NOTE_GRAPH_RELATION_LABELS } from '../lib/note-graph.ts';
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

// Compile the grammar into numeric closures. Names only resolve against the sample or the whitelist.
function parse(source: string, names: Set<string>): Expr {
  const tokens = source.match(/(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?|[A-Za-z_]\w*|[^\s]/g) ?? [];
  if (tokens.length > 200) throw new InputError('Expression too complex');
  let i = 0;
  function take(s: string) {
    if (tokens[i] !== s) return false;
    i++;
    return true;
  }
  function grouped() {
    const expr = sum();
    if (!take(')')) throw new InputError('Missing closing parenthesis');
    return expr;
  }
  function primary(): Expr {
    if (take('(')) return grouped();
    const token = tokens[i++];
    if (!token) throw new InputError('Missing operand');
    if (/^[\d.]/.test(token) && Number.isFinite(Number(token))) return () => Number(token);
    if (!/^[A-Za-z_]\w*$/.test(token)) throw new InputError('Invalid token');
    if (token === 'pi') return () => Math.PI;
    if (token === 'e') return () => Math.E;
    if (Object.hasOwn(math, token)) {
      if (!take('(')) throw new InputError('Expected function argument');
      const arg = grouped();
      return (p) => math[token](arg(p));
    }
    if (take('(')) throw new InputError('Unknown function');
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
  if (i !== tokens.length) throw new InputError('Unexpected token');
  return result;
}

function comparison(source: string, names: Set<string>) {
  const [lhs, op, rhs, ...extra] = source.split(/(<=|>=|==|=|<|>)/);
  if (!op || extra.length) throw new InputError('Expected one comparison');
  const left = parse(lhs, names),
    right = parse(rhs, names);
  return { op, left, right };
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
      if (!Number.isFinite(left) || !Number.isFinite(right) || !holds(left, check.op, right))
        issues.add('Invariant fails at n=' + n + ', x=' + x);
    }
    if (!n && /\[\s*(?:0|n\s*-\s*1)\s*\]|\/\s*n\b/.test(code))
      issues.add('Empty input may cause invalid access or division by zero');
    if (x < 0 && /sqrt|\[\s*x\s*\]|\bn\b/.test(code)) issues.add('Check negative input x=' + x + ', n=' + n);
    if (n > 1 && /\b[nx]\s*(?:\*|\+|\+\+)/.test(code)) issues.add('Possible signed 32-bit overflow at ' + n);
  }
  return {
    verdict: issues.size ? 'counterexample' : 'inconclusive',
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
  const { left, right, op } = comparison(expected ? expression + '=' + expected : expression, names);
  if (mode === 'derivative') names.add(key);
  const variables = [...names];
  const sampling =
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
  if (sampling.length) {
    for (const point of points) {
      point.f_max = values.f_max ?? 1 + Math.random() * 100;
      point.f_s = values.f_s ?? Math.random() * 4 * point.f_max;
    }
    points.unshift(...sampling.map((s) => ({ ...points[0], f_s: values.f_s ?? s.f_s, f_max: s.f_max })));
  }
  if (mode === 'convergence') {
    if (!names.has(key)) throw new InputError('Missing sequence variable');
    const ns = [100000, 100001, 100003, 1000000, 1000001, 1000003, 10000000, 10000001, 10000003];
    points.splice(0, points.length, ...ns.map((n) => ({ ...values, [key]: n })));
  }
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
        skipped++;
        continue;
      }
    }
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      skipped++;
      continue;
    }
    tested++;
    if (!holds(a, op, b, mode === 'derivative' ? 1e-5 : mode === 'convergence' ? 1e-4 : 1e-9)) {
      return {
        verdict: mode === 'convergence' ? 'inconclusive' : 'counterexample',
        variables,
        tested,
        skipped,
        counterexample: { point, left: a, right: b },
        sampling,
      };
    }
  }
  return { verdict: tested >= 3 ? 'passed' : 'inconclusive', tested, skipped, variables, sampling };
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
  return db
    .prepare(
      `INSERT INTO study_note_edges
    (id,owner,source_note_id,target_note_id,relation,label,rationale,weight,origin,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,85,'manual',?,?) ON CONFLICT(owner,source_note_id,target_note_id,relation)
    DO UPDATE SET rationale=COALESCE(excluded.rationale,study_note_edges.rationale),origin='manual',updated_at=excluded.updated_at
    RETURNING id,relation,label`,
    )
    .bind(
      crypto.randomUUID(),
      owner,
      sourceNoteId,
      targetNoteId,
      relation,
      NOTE_GRAPH_RELATION_LABELS[relation],
      rationale ?? null,
      now,
      now,
    )
    .first();
}

const locale = z.enum(['zh-CN','zh','en']).optional();
const examInput = z.strictObject({ course: id, locale, limit: z.number().int().min(1).max(10).optional() });
const gradeInput = z.strictObject({ course: id, locale, questionId: id, answer: z.string().trim().min(1).max(8000) });
type Rubric = { step: string; answer: string; points: number; diagnosis: string };
const segmenter = new Intl.Segmenter('zh', {granularity:'word'});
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
  const termsIn = (value: string) => Array.from(
    segmenter.segment(value), part => part.segment,
  ).filter(term => /^(?:[a-zA-Z]{3,}|[\u3400-\u9fff]{2,}|\d+(?:\.\d+)?[a-zA-Z]*)$/.test(term)
    && !/^(?:必须|需要|可以|因为|所以|其中|一个|通过|说明|我们|进行|以及|如何|the|and|with|that|from|this)$/i.test(term));
  const words = [...new Set(termsIn(detail))].filter(term => !topic.includes(term));
  if (!words.length) {
    const tokens = termsIn(topic);
    if (!tokens.length) return;
    const term = tokens[Math.floor(tokens.length / 2)];
    const prompt = topic.replace(term, '___');
    return {
      prompt: zh ? `请补全原题中的术语。“${prompt}”` : 'Restore the missing term in the source question. “' + prompt + '”',
      rubric: [
        {
          step: zh ? '缺失术语' : 'Recalled term',
          answer: term,
          points: 100,
          diagnosis: zh ? '回到原页，对照题干中的术语。' : 'Compare the highlighted question with the source.',
        },
      ],
    };
  }
  const terms = words
    .sort((a, b) => b.length - a.length)
    .slice(0, 2)
    .sort((a, b) => detail.indexOf(a) - detail.indexOf(b));
  let stem = detail;
  for (const term of terms) stem = stem.replaceAll(term, '___');
  return {
    prompt: zh ? `请写出核心概念，并凭记忆补全空缺。“${stem}”` : `Name the concept and restore the missing terms from memory. “${stem}”`,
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
    return {
      page: s.page,
      deepLink: s.deepLink,
      topic: s.title || topic?.topic_key || card?.front || s.text.slice(0, 60),
      detail: s.text || topic?.summary || '',
      priority: (topic?.weakness_score ?? 0) + (card ? card.lapses * 10 + card.forgetting_risk * 50 : 0),
    };
  });
  for (const c of cards.results)
    candidates.push({
      page: c.page,
      topic: c.front,
      detail: c.front,
      priority: c.lapses * 10 + c.forgetting_risk * 50,
      deepLink: buildStudyDeepLink({ docId: c.doc_id, page: c.page }, origin),
    });
  const result = [];
  const seen = new Set<string>();
  for (const c of candidates.sort((a, b) => b.priority - a.priority)) {
    const topic = stripMarkdownLinksAndUrls(c.topic);
    if (!topic || seen.has(c.deepLink)) continue;
    const detail = stripMarkdownLinksAndUrls(c.detail).slice(0, 220);
    const zh = language ? language !== 'en' : /[\u3400-\u9fff]/.test(course + topic + detail);
    const task = variant(topic, detail, c.page, zh);
    if (!task) continue;
    seen.add(c.deepLink);
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify([course, c.deepLink, topic, detail, task.rubric.map(r => r.answer)])),
    );
    result.push({ id: Array.from(new Uint8Array(hash)).join('-'), page: c.page, deepLink: c.deepLink, ...task });
    if (result.length === 10) break;
  }
  return result;
}
async function grade(ctx: SyncContext, { course, questionId, answer, locale: language }: z.infer<typeof gradeInput>) {
  const q = (await questions(ctx, course, language)).find((q) => q.id === questionId);
  if (!q) throw new InputError(language === 'en' ? 'Question changed or expired. Regenerate the exam.' : '题目已变化或过期，请重新出题。', 404);
  const normalized = stripMarkdownLinksAndUrls(answer.replace(/(?:^|\n)\s*\d+[.)、]\s+/g, ' ')).toLowerCase();
  const numbers =
    normalized
      .replace(/(?<!nyquist\s|奈奎斯特)(?:sampling rate|sampled at|采样率|采样频率)\s*(?:of|is|=|为)?\s*\d+(?:\.\d+)?\s*(?:hz)?/gi, '')
      .match(/-?\d+(?:\.\d+)?/g) ?? [];
  const sampling = 'sampling' in q && q.sampling;
  const steps = q.rubric.map(({ step, answer: expected, points, diagnosis }: Rubric, position) => {
    let correct = normalized.includes(expected.toLowerCase());
    if (sampling) {
      if (position === 0) {
        correct =
          expected.split('|').some((term) => normalized.includes(term)) &&
          !/(?:aliasing|overlap)\s+(?:does not|doesn't|is not|cannot|won't)|(?:no|not|without)\s+(?:spectral overlap|aliasing)|(?:无|不|没有|不会发生)(?:频谱重叠|混叠)/i.test(
            answer,
          );
      } else {
        const index = position - 1;
        correct = Number(numbers[index]) === Number(expected);
      }
    }
    if (sampling && position === 0) expected = step === '频谱变化' ? '频谱重叠（混叠）' : 'Aliasing';
    return { step, expected, earned: correct ? points : 0, points, diagnosis: correct ? '' : diagnosis };
  });
  const score = steps.reduce((sum, s) => sum + s.earned, 0);
  const rating = score === 100 ? 'easy' : score >= 70 ? 'good' : score >= 30 ? 'hard' : 'again';
  await ctx.db
    .prepare(
      `INSERT INTO study_review_logs(id,owner,card_id,course,kind,rating,forgetting_risk,reviewed_at)
    VALUES(?,?,?,?,'exam_diagnostic',?,?,?)`,
    )
    .bind(
      crypto.randomUUID(),
      ctx.owner,
      q.id,
      course,
      rating,
      1 - score / 100,
      await getLogicalNow(ctx.db, ctx.owner),
    )
    .run();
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
    async (ctx, input) => ({
      questions: (await questions(ctx, input.course, input.locale))
        .slice(0, input.limit ?? 3)
        .map(({id, page, deepLink, prompt, rubric}) => ({ id, page, deepLink, prompt, rubric: rubric.map(({ step, points }) => ({ step, points })) })),
    }),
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
