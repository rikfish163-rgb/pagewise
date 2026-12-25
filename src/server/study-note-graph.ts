import type { ModelTask, TopicCard } from '../lib/learning-memory.ts';
import {
  buildNoteGraph,
  makeGraphEnrichTask,
  NOTE_EDGE_RELATIONS,
  NOTE_GRAPH_RELATION_LABELS,
  parseGraphEnrichOutput,
  type MemoryTopicEdge,
  type PersistedEdgeRelation,
  type PersistedNoteEdge,
} from '../lib/note-graph.ts';
import {
  makeNoteSynthesisTask,
  NOTE_SYNTHESIS_STYLES,
  parseNoteSynthesisOutput,
  synthesizeNoteDeterministic,
  type NoteSynthesisInput,
  type NoteSynthesisStyle,
} from '../lib/note-synthesis.ts';
import { resolveTutorSettings, type TutorSettings } from '../lib/tutor-models.ts';
import { changed, releaseCreditRequest, settleSiteMemory, sitePricing } from './learning-credits.ts';
import { PersonalError, type PersonalProfile } from './personal-api.ts';
import { ProjectMemory } from './project-memory.ts';
import { holdForOperation, openSiteOperation, siteReceipt, UnpricedSiteUsage, type SiteOperation } from './site-billing.ts';
import { readNotes } from './study-notes.ts';
import { getLogicalNow } from './dev-clock.ts';
import type { TutorAnswer, TutorInput } from './tutor.ts';

export type NoteIntelligenceContext = {
  db: D1Database;
  bucket: R2Bucket;
  owner: string;
  key?: string;
  baseUrl?: string;
  defaultModel?: string;
  siteModelPause?: string;
  siteUsagePricing?: boolean;
  answer: (input: TutorInput) => Promise<string | TutorAnswer>;
  personalFor: (source: unknown, revision: unknown, model: unknown) => Promise<PersonalProfile | null>;
  runMemoryModel: (
    task: ModelTask,
    personal: PersonalProfile | null,
    settings: Partial<TutorSettings>,
    purpose: 'retrieval' | 'index',
    operation?: SiteOperation,
  ) => Promise<string>;
};

type EdgeRow = {
  id: string;
  owner: string;
  source_note_id: string;
  target_note_id: string;
  relation: string;
  label: string;
  rationale: string | null;
  weight: number;
  origin: string;
  created_at: number;
  updated_at: number;
};

type DocRow = { id: string; name: string; course: string };
type ThreadRow = { id: string; doc_id: string; page: number; selection_text: string | null; messages: string };
type HighlightRow = { page: number; color: string; quote: string | null; annotation: string | null };

class GraphError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 250 && !/[\x00-\x1f\x7f]/.test(value);

const isRelation = (value: unknown): value is PersistedEdgeRelation =>
  typeof value === 'string' && (NOTE_EDGE_RELATIONS as readonly string[]).includes(value);

const isSynthesisStyle = (value: unknown): value is NoteSynthesisStyle =>
  typeof value === 'string' && (NOTE_SYNTHESIS_STYLES as readonly string[]).includes(value);

const isSchemaMissing = (error: unknown) =>
  error instanceof Error && /no such (table|column)/i.test(error.message);

function mapEdgeRow(row: EdgeRow): PersistedNoteEdge {
  const relation: PersistedEdgeRelation = isRelation(row.relation) ? row.relation : 'related';
  return {
    id: row.id,
    sourceNoteId: row.source_note_id,
    targetNoteId: row.target_note_id,
    relation,
    label: row.label,
    ...(row.rationale ? { rationale: row.rationale } : {}),
    weight: row.weight,
    origin: row.origin === 'manual' ? 'manual' : 'ai',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function assertEdgesTable(db: D1Database): Promise<void> {
  try {
    await db.prepare('SELECT id FROM study_note_edges LIMIT 0').all();
  } catch (error) {
    if (isSchemaMissing(error)) {
      throw new GraphError(
        '笔记知识网络需要完成数据库升级，请稍后重试。',
        503,
        'schema_migration_required',
      );
    }
    throw error;
  }
}

async function listPersistedEdges(db: D1Database, owner: string): Promise<PersistedNoteEdge[]> {
  await assertEdgesTable(db);
  const { results } = await db.prepare(
    'SELECT * FROM study_note_edges WHERE owner=? ORDER BY weight DESC, updated_at DESC, id ASC',
  ).bind(owner).all<EdgeRow>();
  return results.map(mapEdgeRow);
}

async function listMemoryTopicEdges(db: D1Database, owner: string, project: string): Promise<MemoryTopicEdge[]> {
  const now = await getLogicalNow(db, owner);
  try {
    const { results } = await db.prepare(
      `SELECT course, from_topic_key AS fromTopicKey, to_topic_key AS toTopicKey, relation, weight, confidence
       FROM memory_topic_edges
       WHERE owner = ? AND (valid_to IS NULL OR valid_to > ?)
         AND relation IN ('prerequisite', 'contrast', 'resolves')${project ? ' AND course = ?' : ''}
       ORDER BY course, from_topic_key, to_topic_key, relation`,
    ).bind(owner, now, ...(project ? [project] : [])).all<MemoryTopicEdge>();
    return results;
  } catch (error) {
    // Older deployments without the memory migration still support channels 1–4.
    if (isSchemaMissing(error)) return [];
    throw error;
  }
}

async function loadOwnerTopics(db: D1Database, owner: string, projects: readonly string[]): Promise<Array<TopicCard & { course: string }>> {
  if (!projects.length) return [];
  const memory = new ProjectMemory(db, owner);
  const uniqueProjects = [...new Set(projects.filter(Boolean))];
  const batches = await Promise.all(
    uniqueProjects.map(async course => {
      try {
        const cards = await memory.topics(course);
        return cards.map(card => ({ ...card, course }));
      } catch (error) {
        if (!isSchemaMissing(error)) throw error;
        return [] as Array<TopicCard & { course: string }>;
      }
    }),
  );
  return batches.flat();
}

async function verifyOwnerNoteIds(db: D1Database, owner: string, ids: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  const owned = new Set<string>();
  const chunkSize = 80; // Keep total bound params (1 + chunkSize) safely under D1's 100-variable limit.
  for (let offset = 0; offset < unique.length; offset += chunkSize) {
    const slice = unique.slice(offset, offset + chunkSize);
    const placeholders = slice.map(() => '?').join(',');
    const { results } = await db.prepare(
      `SELECT id FROM study_notes WHERE owner=? AND id IN (${placeholders})`,
    ).bind(owner, ...slice).all<{ id: string }>();
    for (const row of results) owned.add(row.id);
  }
  return owned;
}

function parseTutorSettings(
  payload: Record<string, unknown>,
  options?: Parameters<typeof resolveTutorSettings>[1],
): Partial<TutorSettings> {
  try {
    return resolveTutorSettings(payload, options);
  } catch (error) {
    throw new GraphError(error instanceof Error ? error.message : '模型参数无效。', 400);
  }
}

async function prepareAtomicAiEdgesWrite(
  db: D1Database,
  owner: string,
  parsedEdges: ReadonlyArray<{
    sourceNoteId: string;
    targetNoteId: string;
    relation: PersistedEdgeRelation;
    label: string;
    rationale?: string;
    weight: number;
  }>,
  now: number,
): Promise<{ expectedEdges: PersistedNoteEdge[]; action?: D1PreparedStatement }> {
  if (!parsedEdges.length) return { expectedEdges: [] };
  const [ownedIds, existingRows] = await Promise.all([
    verifyOwnerNoteIds(db, owner, parsedEdges.flatMap(e => [e.sourceNoteId, e.targetNoteId])),
    db.prepare('SELECT id,source_note_id,target_note_id,relation,origin,created_at FROM study_note_edges WHERE owner=?')
      .bind(owner)
      .all<Pick<EdgeRow, 'id' | 'source_note_id' | 'target_note_id' | 'relation' | 'origin' | 'created_at'>>(),
  ]);
  const existingMap = new Map(
    existingRows.results.map(row => [`${row.source_note_id}\0${row.target_note_id}\0${row.relation}`, row]),
  );

  const expectedEdges: PersistedNoteEdge[] = [];
  const rowsJson: Array<{
    id: string;
    sourceNoteId: string;
    targetNoteId: string;
    relation: PersistedEdgeRelation;
    label: string;
    rationale: string | null;
    weight: number;
  }> = [];

  for (const edge of parsedEdges) {
    if (!ownedIds.has(edge.sourceNoteId) || !ownedIds.has(edge.targetNoteId) || edge.sourceNoteId === edge.targetNoteId) {
      continue;
    }
    const existing = existingMap.get(`${edge.sourceNoteId}\0${edge.targetNoteId}\0${edge.relation}`);
    const id = existing?.id ?? crypto.randomUUID();
    const origin: 'ai' | 'manual' = existing?.origin === 'manual' ? 'manual' : 'ai';
    const createdAt = existing?.created_at ?? now;
    expectedEdges.push({
      id,
      sourceNoteId: edge.sourceNoteId,
      targetNoteId: edge.targetNoteId,
      relation: edge.relation,
      label: edge.label,
      ...(edge.rationale ? { rationale: edge.rationale } : {}),
      weight: edge.weight,
      origin,
      createdAt,
      updatedAt: now,
    });
    rowsJson.push({
      id,
      sourceNoteId: edge.sourceNoteId,
      targetNoteId: edge.targetNoteId,
      relation: edge.relation,
      label: edge.label,
      rationale: edge.rationale ?? null,
      weight: edge.weight,
    });
  }

  if (!rowsJson.length) return { expectedEdges: [] };

  const action = db.prepare(`INSERT INTO study_note_edges
    (id,owner,source_note_id,target_note_id,relation,label,rationale,weight,origin,created_at,updated_at)
    SELECT
      json_extract(j.value,'$.id'),
      ?1,
      json_extract(j.value,'$.sourceNoteId'),
      json_extract(j.value,'$.targetNoteId'),
      json_extract(j.value,'$.relation'),
      json_extract(j.value,'$.label'),
      json_extract(j.value,'$.rationale'),
      CAST(json_extract(j.value,'$.weight') AS INTEGER),
      'ai',
      ?2,
      ?2
    FROM json_each(?3) AS j
    JOIN study_notes s ON s.id=json_extract(j.value,'$.sourceNoteId') AND s.owner=?1
    JOIN study_notes t ON t.id=json_extract(j.value,'$.targetNoteId') AND t.owner=?1
    WHERE s.id<>t.id
    ON CONFLICT(owner,source_note_id,target_note_id,relation) DO UPDATE SET
      label=excluded.label,
      rationale=excluded.rationale,
      weight=excluded.weight,
      origin=CASE WHEN study_note_edges.origin='manual' THEN 'manual' ELSE 'ai' END,
      updated_at=excluded.updated_at`).bind(owner, now, JSON.stringify(rowsJson));

  return { expectedEdges, action };
}

export async function upsertNoteEdge(
  db: D1Database,
  owner: string,
  input: {
    sourceNoteId: string;
    targetNoteId: string;
    relation: PersistedEdgeRelation;
    label: string;
    rationale?: string;
    weight: number;
    origin: 'ai' | 'manual';
  },
  options?: { now?: number; preserveRationaleWhenOmitted?: boolean },
): Promise<PersistedNoteEdge> {
  const now = options?.now ?? Date.now();
  const id = crypto.randomUUID();
  const rationaleUpdate = options?.preserveRationaleWhenOmitted
    ? 'COALESCE(excluded.rationale,study_note_edges.rationale)'
    : 'excluded.rationale';
  const stored = await db.prepare(`INSERT INTO study_note_edges
    (id,owner,source_note_id,target_note_id,relation,label,rationale,weight,origin,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(owner,source_note_id,target_note_id,relation) DO UPDATE SET
      label=excluded.label,
      rationale=${rationaleUpdate},
      weight=excluded.weight,
      origin=CASE WHEN study_note_edges.origin='manual' AND excluded.origin='ai' THEN 'manual' ELSE excluded.origin END,
      updated_at=excluded.updated_at
    RETURNING *`)
    .bind(
      id, owner, input.sourceNoteId, input.targetNoteId, input.relation,
      input.label, input.rationale ?? null, input.weight, input.origin, now, now,
    ).first<EdgeRow>();
  if (!stored) throw new GraphError('保存笔记关联失败，请重试。', 500);
  return mapEdgeRow(stored);
}

function validateEdgePayload(raw: unknown, defaultOrigin: 'manual' | 'ai') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new GraphError('笔记关联格式无效。');
  }
  const value = raw as Record<string, unknown>;
  const sourceNoteId = value.sourceNoteId;
  const targetNoteId = value.targetNoteId;
  if (!validId(sourceNoteId) || !validId(targetNoteId)) {
    throw new GraphError('请选择有效的两条笔记。');
  }
  if (sourceNoteId === targetNoteId) {
    throw new GraphError('不能将一条笔记关联到自身。');
  }
  const relation: PersistedEdgeRelation = value.relation === undefined
    ? (defaultOrigin === 'manual' ? 'manual' : 'related')
    : (isRelation(value.relation) ? value.relation : (() => { throw new GraphError('关联类型无效。'); })());
  const rawLabel = value.label === undefined ? NOTE_GRAPH_RELATION_LABELS[relation] : value.label;
  if (typeof rawLabel !== 'string' || !rawLabel.trim() || rawLabel.trim().length > 60) {
    throw new GraphError('关联标签须为 1 到 60 字。');
  }
  const label = rawLabel.trim().replace(/\s+/g, ' ');
  let rationale: string | undefined;
  if (value.rationale !== undefined && value.rationale !== null) {
    if (typeof value.rationale !== 'string') throw new GraphError('关联说明格式无效。');
    const clean = value.rationale.trim().replace(/\s+/g, ' ');
    if (clean.length > 400) throw new GraphError('关联说明最多 400 字。');
    if (clean) rationale = clean;
  }
  const rawWeight = value.weight === undefined ? (defaultOrigin === 'manual' ? 85 : 68) : Number(value.weight);
  if (!Number.isInteger(rawWeight) || rawWeight < 1 || rawWeight > 100) {
    throw new GraphError('关联权重须为 1 到 100 的整数。');
  }
  return { sourceNoteId, targetNoteId, relation, label, rationale, weight: rawWeight, origin: defaultOrigin };
}

async function buildSynthesisInputFromRequest(
  payload: Record<string, unknown>,
  db: D1Database,
  owner: string,
): Promise<NoteSynthesisInput> {
  const style: NoteSynthesisStyle = payload.style === undefined
    ? 'structured'
    : (isSynthesisStyle(payload.style) ? payload.style : (() => { throw new GraphError('笔记风格无效。'); })());

  let project = typeof payload.project === 'string' ? payload.project.trim().slice(0, 100) : '';
  let docId = validId(payload.docId) ? payload.docId : undefined;
  const threadId = validId(payload.threadId) ? payload.threadId : undefined;
  let documentName = typeof payload.documentName === 'string' ? payload.documentName.trim().slice(0, 200) : undefined;
  let messages: NoteSynthesisInput['messages'] = Array.isArray(payload.messages)
    ? payload.messages
        .filter((m): m is { role: string; content: string; page?: number } =>
          !!m && typeof m === 'object' && typeof (m as { role?: unknown }).role === 'string' && typeof (m as { content?: unknown }).content === 'string')
        .slice(-24)
        .map(m => ({
          role: m.role,
          content: m.content.slice(0, 4000),
          ...(typeof m.page === 'number' && Number.isInteger(m.page) && m.page > 0 ? { page: m.page } : {}),
        }))
    : undefined;

  if (threadId) {
    const thread = await db.prepare(
      'SELECT id,doc_id,page,selection_text,messages FROM threads WHERE id=? AND owner=?',
    ).bind(threadId, owner).first<ThreadRow>();
    if (!thread) throw new GraphError('找不到来源对话，或不属于当前账户。', 404);
    docId = thread.doc_id;
    if (!messages?.length) {
      try {
        const parsed = JSON.parse(thread.messages) as Array<{ role?: string; content?: string; page?: number }>;
        messages = parsed
          .filter(m => typeof m.role === 'string' && typeof m.content === 'string')
          .map(m => ({
            role: m.role!,
            content: m.content!,
            page: typeof m.page === 'number' ? m.page : thread.page,
          }));
      } catch { messages = []; }
    }
  }

  if (docId) {
    const doc = await db.prepare('SELECT id,name,course FROM documents WHERE id=? AND owner=?')
      .bind(docId, owner).first<DocRow>();
    if (!doc) throw new GraphError('找不到来源资料，或不属于当前账户。', 404);
    if (project && doc.course && project !== doc.course) {
      throw new GraphError('来源资料与所选课程不一致，请重新选择来源。', 400);
    }
    project = doc.course || project;
    documentName = documentName || doc.name;
  }

  let highlights: NoteSynthesisInput['highlights'] = Array.isArray(payload.highlights)
    ? payload.highlights
        .filter((h): h is NonNullable<NoteSynthesisInput['highlights']>[number] => !!h && typeof h === 'object')
        .slice(0, 24)
    : undefined;

  if (!highlights && docId && payload.includeHighlights !== false) {
    try {
      const { results } = await db.prepare(
        'SELECT page,color,quote,annotation FROM study_highlights WHERE owner=? AND doc_id=? ORDER BY page ASC, created_at ASC LIMIT 24',
      ).bind(owner, docId).all<HighlightRow>();
      if (results.length) {
        highlights = results.map(row => ({
          page: row.page,
          color: row.color as NonNullable<NoteSynthesisInput['highlights']>[number]['color'],
          ...(row.quote ? { quote: row.quote } : {}),
          ...(row.annotation ? { annotation: row.annotation } : {}),
        }));
      }
    } catch (error) {
      if (!isSchemaMissing(error)) throw error;
    }
  }

  let weaknesses: NoteSynthesisInput['weaknesses'] = Array.isArray(payload.weaknesses)
    ? payload.weaknesses
        .filter((w): w is { topic: string; detail: string } =>
          !!w && typeof w === 'object' && typeof (w as { topic?: unknown }).topic === 'string' && typeof (w as { detail?: unknown }).detail === 'string')
        .slice(0, 12)
    : undefined;

  if (!weaknesses && project && payload.includeWeaknesses !== false) {
    const cards = await loadOwnerTopics(db, owner, [project]);
    const reviewCards = cards.filter(c => c.stage === 'review');
    if (reviewCards.length) {
      weaknesses = reviewCards.slice(0, 8).map(c => ({
        topic: c.topic,
        detail: c.evidence[0]?.detail ?? '',
      }));
    }
  }

  const rawText = typeof payload.rawText === 'string' ? payload.rawText.slice(0, 20000) : undefined;
  const titleHint = typeof payload.titleHint === 'string' ? payload.titleHint.trim().slice(0, 120) : undefined;
  const sources = Array.isArray(payload.sources)
    ? payload.sources.filter((s): s is NonNullable<NoteSynthesisInput['sources']>[number] =>
      !!s && typeof s === 'object' && typeof (s as { project?: unknown }).project === 'string')
    : undefined;

  if (!project && !rawText && !messages?.length && !highlights?.length && !weaknesses?.length) {
    throw new GraphError('请提供要提炼的对话、高亮、薄弱点或文本内容。');
  }

  return {
    project: project || '学习笔记',
    ...(documentName ? { documentName } : {}),
    ...(docId ? { docId } : {}),
    ...(threadId ? { threadId } : {}),
    style,
    ...(titleHint ? { titleHint } : {}),
    ...(rawText ? { rawText } : {}),
    ...(messages ? { messages } : {}),
    ...(highlights ? { highlights } : {}),
    ...(weaknesses ? { weaknesses } : {}),
    ...(sources ? { sources } : {}),
  };
}

async function handleSynthesize(request: Request, ctx: NoteIntelligenceContext): Promise<Response> {
  if (request.method !== 'POST') return reply({ error: '不支持此笔记提炼操作。' }, 405);
  const payload = await request.json() as Record<string, unknown> | null;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new GraphError('笔记提炼请求格式无效。');
  }

  const synthInput = await buildSynthesisInputFromRequest(payload, ctx.db, ctx.owner);
  if (payload.mode === 'deterministic') {
    const draft = synthesizeNoteDeterministic(synthInput);
    return reply({ draft, mode: 'deterministic', creditsCharged: 0 });
  }

  const personal = await ctx.personalFor(payload.source, payload.revision, payload.model);
  if (!personal && !ctx.key) {
    return reply({ error: '请先选择可用的模型来提炼笔记，或改用零成本结构化整理。' }, 503);
  }
  const settings = personal ? {} : parseTutorSettings(payload, {
    allowCustomModel: Boolean(ctx.baseUrl), defaultModel: ctx.defaultModel, preferDefaultForLegacyOpenAi: Boolean(ctx.baseUrl),
  });
  const task = makeNoteSynthesisTask(synthInput);

  let operation: SiteOperation | undefined;
  if (!personal) {
    // Fingerprint the stable client-submitted request payload (including documentName)
    // rather than DB-hydrated state so retries stay idempotent even if underlying records change.
    const submittedFingerprint = [
      typeof payload.project === 'string' ? payload.project.trim() : null,
      typeof payload.docId === 'string' ? payload.docId.trim() : null,
      typeof payload.threadId === 'string' ? payload.threadId.trim() : null,
      typeof payload.style === 'string' ? payload.style.trim() : 'structured',
      typeof payload.documentName === 'string' ? payload.documentName.trim() : null,
      typeof payload.titleHint === 'string' ? payload.titleHint.trim() : null,
      typeof payload.rawText === 'string' ? payload.rawText : null,
      payload.messages ?? null,
      payload.highlights ?? null,
      payload.weaknesses ?? null,
      payload.sources ?? null,
    ];
    const opened = await openSiteOperation(
      ctx.db,
      ctx.owner,
      payload.requestId,
      ['note_synthesize', submittedFingerprint, settings],
      payload.maxCredits,
      'index',
    );
    if (opened.reply) return opened.reply;
    operation = opened.operation;
  }

  try {
    if (operation && ctx.siteModelPause) {
      return reply({ error: ctx.siteModelPause, code: 'site_model_paused' }, 503);
    }
    if (operation) {
      const rejected = await holdForOperation(ctx.db, ctx.owner, operation, payload.maxCredits, sitePricing.memoryCap);
      if (rejected) return rejected;
    }

    const output = await ctx.runMemoryModel(task, personal, settings, 'index', operation);
    const draft = parseNoteSynthesisOutput(output, synthInput);

    if (!operation) {
      return reply({ draft, mode: 'ai', creditsCharged: 0 });
    }

    const usage = siteReceipt(operation);
    const responseBody = { draft, mode: 'ai' as const, creditsCharged: usage.creditsCharged };
    const detail = {
      project: synthInput.project,
      operation: 'note_synthesize',
      source: 'site',
      model: usage.calls.at(-1)?.model,
      ...usage,
    };
    const settled = await settleSiteMemory(ctx.db, {
      owner: ctx.owner,
      requestId: operation.id,
      token: operation.token,
      charge: usage.creditsCharged,
      sourceId: synthInput.threadId ?? synthInput.docId ?? synthInput.project,
      detail,
      response: JSON.stringify(responseBody),
    });
    return settled
      ? reply(responseBody)
      : reply({ error: '提炼状态已变更，本次未扣费，请重试。' }, 409);
  } catch (error) {
    if (error instanceof UnpricedSiteUsage) {
      return reply({ error: '站点模型本次无法核算用量，笔记未扣积分。' }, 502);
    }
    if (personal && error instanceof PersonalError) {
      return reply({ error: error.message }, error.status ?? 502);
    }
    if (error instanceof GraphError) throw error;
    return reply({ error: '当前模型未能完成笔记提炼，可以稍后重试或使用零成本结构化整理。' }, 502);
  } finally {
    if (operation) await releaseCreditRequest(ctx.db, ctx.owner, operation.id, operation.token);
  }
}

async function handleGraphEnrich(request: Request, ctx: NoteIntelligenceContext): Promise<Response> {
  if (request.method !== 'POST') return reply({ error: '不支持此操作。' }, 405);
  // Check schema migration BEFORE touching credits or calling any LLM.
  await assertEdgesTable(ctx.db);

  const payload = await request.json() as Record<string, unknown> | null;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new GraphError('请求格式无效。');
  }
  const project = typeof payload.project === 'string' ? payload.project.trim() : '';
  const allNotes = await readNotes(ctx.db, ctx.owner);
  const scopedNotes = project
    ? allNotes.filter(note => note.sources.some(s => s.project === project))
    : allNotes;

  if (scopedNotes.length < 2) {
    return reply({ edges: [], savedCount: 0, creditsCharged: 0 });
  }

  const personal = await ctx.personalFor(payload.source, payload.revision, payload.model);
  if (!personal && !ctx.key) {
    return reply({ error: '请先选择可用的模型来发现笔记关联。' }, 503);
  }
  const settings = personal ? {} : parseTutorSettings(payload, {
    allowCustomModel: Boolean(ctx.baseUrl), defaultModel: ctx.defaultModel, preferDefaultForLegacyOpenAi: Boolean(ctx.baseUrl),
  });
  const task = makeGraphEnrichTask(scopedNotes);

  let operation: SiteOperation | undefined;
  if (!personal) {
    const opened = await openSiteOperation(
      ctx.db,
      ctx.owner,
      payload.requestId,
      ['note_graph_enrich', project || null, scopedNotes.length, settings],
      payload.maxCredits,
      'index',
    );
    if (opened.reply) return opened.reply;
    operation = opened.operation;
  }

  try {
    if (operation && ctx.siteModelPause) {
      return reply({ error: ctx.siteModelPause, code: 'site_model_paused' }, 503);
    }
    if (operation) {
      const rejected = await holdForOperation(ctx.db, ctx.owner, operation, payload.maxCredits, sitePricing.memoryCap);
      if (rejected) return rejected;
    }

    const output = await ctx.runMemoryModel(task, personal, settings, 'index', operation);
    const parsedEdges = parseGraphEnrichOutput(output, scopedNotes);
    const now = Date.now();
    const { expectedEdges, action } = await prepareAtomicAiEdgesWrite(ctx.db, ctx.owner, parsedEdges, now);

    if (!operation) {
      if (action) await action.run();
      return reply({ edges: expectedEdges, savedCount: expectedEdges.length, creditsCharged: 0 });
    }

    // If the LLM proposed edges but all referenced notes were deleted concurrently while it ran,
    // abort with 409 without charging credits.
    if (parsedEdges.length > 0 && !action) {
      return reply({ error: '相关笔记在关联发现期间已被删除，本次未扣费。' }, 409);
    }

    const usage = siteReceipt(operation);
    const responseBody = {
      edges: expectedEdges,
      savedCount: expectedEdges.length,
      creditsCharged: usage.creditsCharged,
    };
    const detail = {
      project: project || 'all',
      operation: 'note_graph_enrich',
      source: 'site',
      model: usage.calls.at(-1)?.model,
      edgeCount: expectedEdges.length,
      ...usage,
    };
    const settled = await settleSiteMemory(ctx.db, {
      owner: ctx.owner,
      requestId: operation.id,
      token: operation.token,
      charge: usage.creditsCharged,
      sourceId: project || 'note-graph',
      detail,
      response: JSON.stringify(responseBody),
      ...(action ? { action } : {}),
    });
    if (!settled) {
      return reply({ error: '关联发现状态已变更，本次未扣费，请重试。' }, 409);
    }
    return reply(responseBody);
  } catch (error) {
    if (error instanceof UnpricedSiteUsage) {
      return reply({ error: '站点模型本次无法核算用量，关联未保存，未扣积分。' }, 502);
    }
    if (personal && error instanceof PersonalError) {
      return reply({ error: error.message }, error.status ?? 502);
    }
    if (error instanceof GraphError) throw error;
    return reply({ error: '当前模型未能完成关联发现，可以稍后重试。' }, 502);
  } finally {
    if (operation) await releaseCreditRequest(ctx.db, ctx.owner, operation.id, operation.token);
  }
}

export async function handleNoteIntelligence(
  request: Request,
  path: string[],
  ctx: NoteIntelligenceContext,
): Promise<Response> {
  try {
    // POST /api/study/notes/synthesize
    if (path.length === 2 && path[1] === 'synthesize') {
      return await handleSynthesize(request, ctx);
    }

    if (path[1] !== 'graph') {
      return reply({ error: '找不到这个笔记智能接口。' }, 404);
    }

    // GET /api/study/notes/graph?project=...&edgesOnly=1
    if (path.length === 2 && request.method === 'GET') {
      const searchParams = new URL(request.url).searchParams;
      const project = searchParams.get('project')?.trim() ?? '';
      const edgesOnly = searchParams.get('edgesOnly') === '1';
      const [notes, persistedEdges, memoryTopicEdges] = await Promise.all([
        edgesOnly ? [] : readNotes(ctx.db, ctx.owner),
        listPersistedEdges(ctx.db, ctx.owner),
        listMemoryTopicEdges(ctx.db, ctx.owner, project),
      ]);
      if (edgesOnly) return reply({ persistedEdges, memoryTopicEdges });
      const projects = project
        ? [project]
        : [...new Set(notes.flatMap(n => n.sources.map(s => s.project)))];
      const topicCards = await loadOwnerTopics(ctx.db, ctx.owner, projects);
      const graph = buildNoteGraph(notes, { topics: topicCards, persistedEdges, memoryTopicEdges, project: project || undefined });
      const nodeSet = new Set(graph.nodes.map(n => n.id));
      const scopedPersisted = persistedEdges.filter(e => nodeSet.has(e.sourceNoteId) && nodeSet.has(e.targetNoteId));
      return reply({
        nodes: graph.nodes,
        edges: graph.edges,
        persistedEdges: scopedPersisted,
        stats: {
          noteCount: graph.nodes.length,
          edgeCount: graph.edges.length,
          persistedEdgeCount: scopedPersisted.length,
          weaknessLinkedCount: graph.nodes.filter(n => n.weaknessLevel !== 'none').length,
          autoEdgeCount: graph.edges.filter(e => e.origin === 'auto').length,
          aiEdgeCount: graph.edges.filter(e => e.origin === 'ai').length,
          manualEdgeCount: graph.edges.filter(e => e.origin === 'manual').length,
        },
      });
    }

    // POST /api/study/notes/graph/enrich
    if (path.length === 3 && path[2] === 'enrich') {
      return await handleGraphEnrich(request, ctx);
    }

    // POST /api/study/notes/graph/edges (manual link)
    if (path.length === 3 && path[2] === 'edges' && request.method === 'POST') {
      await assertEdgesTable(ctx.db);
      const payload = await request.json();
      const validated = validateEdgePayload(payload, 'manual');
      const owned = await verifyOwnerNoteIds(ctx.db, ctx.owner, [validated.sourceNoteId, validated.targetNoteId]);
      if (!owned.has(validated.sourceNoteId) || !owned.has(validated.targetNoteId)) {
        return reply({ error: '来源或目标笔记不存在，或不属于当前账户。' }, 404);
      }
      const edge = await upsertNoteEdge(ctx.db, ctx.owner, validated);
      return reply({ edge });
    }

    // POST /api/study/notes/graph/edges/batch
    if (path.length === 4 && path[2] === 'edges' && path[3] === 'batch' && request.method === 'POST') {
      await assertEdgesTable(ctx.db);
      const payload = await request.json() as { edges?: unknown } | null;
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.edges)) {
        throw new GraphError('请提供有效的关联数组。');
      }
      if (payload.edges.length > 60) {
        throw new GraphError('单次最多保存 60 条关联。');
      }
      const validated = payload.edges.map(item => validateEdgePayload(item, 'ai'));
      if (!validated.length) {
        return reply({ edges: [], savedCount: 0 });
      }
      const neededIds = validated.flatMap(e => [e.sourceNoteId, e.targetNoteId]);
      const owned = await verifyOwnerNoteIds(ctx.db, ctx.owner, neededIds);
      if (neededIds.some(id => !owned.has(id))) {
        return reply({ error: '部分关联引用的笔记不存在，或不属于当前账户。' }, 404);
      }
      const saved: PersistedNoteEdge[] = [];
      for (const item of validated) {
        saved.push(await upsertNoteEdge(ctx.db, ctx.owner, item));
      }
      return reply({ edges: saved, savedCount: saved.length });
    }

    // DELETE /api/study/notes/graph/edges/:id
    if (path.length === 4 && path[2] === 'edges' && request.method === 'DELETE') {
      await assertEdgesTable(ctx.db);
      const id = path[3];
      if (!validId(id)) return reply({ error: '找不到这条笔记关联。' }, 404);
      const res = await ctx.db.prepare('DELETE FROM study_note_edges WHERE id=? AND owner=?')
        .bind(id, ctx.owner).run();
      if (!changed(res)) return reply({ error: '找不到这条笔记关联。' }, 404);
      return reply({ ok: true });
    }

    return reply({ error: '不支持此笔记知识网络操作。' }, 405);
  } catch (error) {
    if (error instanceof GraphError) {
      return reply({ error: error.message, ...(error.code ? { code: error.code } : {}) }, error.status);
    }
    if (error instanceof PersonalError) {
      return reply({ error: error.message }, error.status === 409 ? 409 : (error.status ?? 400));
    }
    if (error instanceof SyntaxError) {
      return reply({ error: '请求格式无效。' }, 400);
    }
    if (isSchemaMissing(error)) {
      return reply({ error: '笔记知识网络需要完成数据库升级，请稍后重试。', code: 'schema_migration_required' }, 503);
    }
    throw error;
  }
}
