import { recordLearnerSignal } from './learner-profile-service.ts';
import { getLogicalNow } from './dev-clock.ts';
import {
  appendNoteBody, NOTE_ORIGINS, noteSourceKey,
  type NoteOrigin, type NoteSource, type NoteSourceInput, type StudyNote,
} from '../lib/notebook-model.ts';
import {discussionTopic, type Discussion} from '../lib/workspace-model.ts';
import {changed, learningCreditAward, persistWithCredit, validRequestId} from './learning-credits.ts';
import {projectName} from './study-projects.ts';

type NoteRow = {
  id: string; owner: string; number: number; title: string; body: string;
  revision: number; write_token: string; created_at: number; updated_at: number;
  origin?: string | null; summary?: string | null; tags?: string | null;
};
type SourceRow = {
  note_id: string; source_key: string; project: string; doc_id: string | null;
  document_name: string | null; thread_id: string | null;
  discussion_title: string | null; page: number | null;
};
type DocRow = {id: string; name: string; course: string};
type ThreadRow = {id: string; doc_id: string; page: number; selection_text: string | null; messages: string};
type Catalog = {docs: Map<string, DocRow>; threads: Map<string, ThreadRow>; projects: Set<string>};

class NoteError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {super(message); this.status = status; this.code = code;}
}
const reply = (body: unknown, status = 200) =>
  Response.json(body, {status, headers: {'Cache-Control': 'private, no-store'}});
const sha256 = async (text: string) => [...new Uint8Array(
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
  .map(byte => byte.toString(16).padStart(2, '0')).join('');
export const legacyNoteId = (owner: string) => `legacy-notebook:${owner}`;

function sourceSnapshot(row: SourceRow): NoteSource {
  const source = {
    project: row.project,
    ...(row.doc_id ? {docId: row.doc_id} : {}),
    ...(row.document_name ? {documentName: row.document_name} : {}),
    ...(row.thread_id ? {threadId: row.thread_id} : {}),
    ...(row.discussion_title ? {discussionTitle: row.discussion_title} : {}),
    ...(row.page ? {page: row.page} : {}),
  };
  // Rows written before page-specific keys still carry their recorded page in this column.
  return {...source, key: source.docId ? noteSourceKey(source) : row.source_key, available: false};
}

function sourceView(source: NoteSource, catalog: Catalog): NoteSource {
  if (!source.docId) return {...source, available: catalog.projects.has(source.project)};
  const doc = catalog.docs.get(source.docId);
  const thread = source.threadId ? catalog.threads.get(source.threadId) : undefined;
  return {
    ...source,
    ...(doc ? {project: doc.course, documentName: doc.name} : {}),
    ...(thread ? {discussionTitle: discussionLabel(thread)} : {}),
    available: !!doc && (!source.threadId || thread?.doc_id === doc.id),
  };
}

// The source snapshot must match the topic the student sees in the margin.
// A short follow-up such as "1/q" is not a topic, so use A's shared helper
// instead of keeping a second title rule on the server.
function discussionLabel(thread: ThreadRow): string {
  const messages = JSON.parse(thread.messages) as Discussion['messages'];
  const topic = discussionTopic({
    id: thread.id, docId: thread.doc_id, page: thread.page,
    ...(thread.selection_text ? {text: thread.selection_text} : {}),
    messages,
  });
  return (topic === '未发送的问题' ? `第 ${thread.page} 页的对话` : topic).replace(/\s+/g, ' ').slice(0, 120);
}
const sourceIdentity = (source: NoteSource) =>
  [noteSourceKey(source), source.project, source.docId ?? null, source.threadId ?? null, source.page ?? null];
const sourceKeys = (sources: NoteSourceInput[]) => [...new Set(sources.map(noteSourceKey))].sort();

async function sourceCatalog(db: D1Database, owner: string): Promise<Catalog> {
  const [docs, threads, projects] = await Promise.all([
    db.prepare('SELECT id,name,course FROM documents WHERE owner=?').bind(owner).all<DocRow>(),
    db.prepare(`SELECT t.id,t.doc_id,t.page,t.selection_text,t.messages
      FROM threads t JOIN documents d ON d.id=t.doc_id
      WHERE t.owner=? AND d.owner=?`).bind(owner, owner).all<ThreadRow>(),
    db.prepare(`SELECT name FROM study_projects WHERE owner=?
      UNION SELECT course AS name FROM documents WHERE owner=?`).bind(owner, owner).all<{name: string}>(),
  ]);
  return {
    docs: new Map(docs.results.map(doc => [doc.id, doc])),
    threads: new Map(threads.results.map(thread => [thread.id, thread])),
    projects: new Set(projects.results.map(project => project.name)),
  };
}

const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 250 && !/[\x00-\x1f\x7f]/.test(value);
const validNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 999999999;

function isNoteOrigin(value: unknown): value is NoteOrigin {
  return typeof value === 'string' && (NOTE_ORIGINS as readonly string[]).includes(value);
}

function parseOrigin(value: unknown): NoteOrigin | undefined {
  if (value === undefined) return undefined;
  if (!isNoteOrigin(value)) throw new NoteError('笔记来源类型无效。');
  return value;
}

function parseSummary(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw new NoteError('笔记摘要格式无效。');
  const clean = value.trim().replace(/\s+/g, ' ');
  if (clean.length > 500) throw new NoteError('笔记摘要最多 500 字。');
  return clean || null;
}

function parseTags(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new NoteError('笔记标签格式无效。');
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') throw new NoteError('笔记标签格式无效。');
    const clean = item.trim().replace(/\s+/g, ' ');
    if (!clean) continue;
    if (clean.length > 40) throw new NoteError('单个标签最多 40 字。');
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(clean);
    if (tags.length > 20) throw new NoteError('每条笔记最多 20 个标签。');
  }
  return tags;
}

function decodeStoredTags(raw: string | null | undefined): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 20);
  } catch {
    return [];
  }
}

async function hasNoteMetaColumns(db: D1Database): Promise<boolean> {
  try {
    await db.prepare('SELECT origin,summary,tags FROM study_notes LIMIT 0').all();
    return true;
  } catch (error) {
    if (error instanceof Error && /no such column/i.test(error.message)) return false;
    throw error;
  }
}

async function existingOptionalTables(db: D1Database, names: readonly string[]): Promise<Set<string>> {
  const placeholders = names.map(() => '?').join(',');
  const {results} = await db.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${placeholders})`,
  ).bind(...names).all<{name: string}>();
  return new Set(results.map(row => row.name));
}

function parseSources(input: unknown): NoteSourceInput[] {
  if (!Array.isArray(input)) throw new NoteError('请选择有效的笔记来源。');
  if (input.length > 50) throw new NoteError('每条笔记最多关联 50 个来源。');
  return input.map(item => {
    if (!item || typeof item !== 'object') throw new NoteError('请选择有效的笔记来源。');
    const value = item as NoteSourceInput;
    const project = projectName(value.project);
    if (!project || (value.docId !== undefined && !validId(value.docId))
      || (value.threadId !== undefined && !validId(value.threadId))
      || (value.page !== undefined && (!Number.isSafeInteger(value.page) || value.page <= 0)))
      throw new NoteError('请选择有效的项目、对话和页码。');
    return {project, docId: value.docId, threadId: value.threadId, page: value.page};
  });
}

function resolveSources(input: NoteSourceInput[], catalog: Catalog, previous: NoteSource[] = []): NoteSource[] {
  const sources = new Map<string, NoteSource>();
  for (const value of input) {
    const {project} = value;
    const key = noteSourceKey(value);
    const old = previous.find(source => source.key === key);
    const thread = value.threadId ? catalog.threads.get(value.threadId) : undefined;
    const doc = catalog.docs.get(thread?.doc_id ?? value.docId ?? '');
    if (value.threadId && (!thread || !doc)) {
      if (!old) throw new NoteError('来源对话已不存在，或不属于当前账户。', 404);
      sources.set(key, sourceView(old, catalog));
    } else if (value.docId && (!doc || (thread && thread.doc_id !== value.docId))) {
      if (!old || doc) throw new NoteError('来源资料已不存在，或不属于当前账户。', 404);
      sources.set(key, sourceView(old, catalog));
    } else if (doc) {
      sources.set(key, {
        key, project: doc.course, docId: doc.id, documentName: doc.name, available: true,
        ...(thread ? {threadId: thread.id, discussionTitle: discussionLabel(thread)} : {}),
        ...(value.page !== undefined ? {page: value.page} : {}),
      });
    } else if (catalog.projects.has(project)) {
      sources.set(key, {key, project, available: true});
    } else if (old) {
      sources.set(key, sourceView(old, catalog));
    } else {
      throw new NoteError('来源项目已不存在，或不属于当前账户。', 404);
    }
    if (sources.size > 50) throw new NoteError('每条笔记最多关联 50 个来源。');
  }
  return [...sources.values()];
}

async function allocateNumber(db: D1Database, owner: string, requested?: number): Promise<number> {
  const row = await db.prepare(`INSERT INTO study_note_counters(owner,last_number) VALUES(?1,COALESCE(?2,1))
    ON CONFLICT(owner) DO UPDATE SET last_number=CASE WHEN ?2 IS NULL THEN last_number+1
      ELSE MAX(last_number,?2) END RETURNING last_number`).bind(owner, requested ?? null)
    .first<{last_number: number}>();
  const number = requested ?? row!.last_number;
  if (!validNumber(number)) throw new NoteError('笔记编号须为 1 到 999999999 的整数。');
  return number;
}

// The previous Worker may write after migrations and before the new Worker
// takes over. Reconcile its newer revision without granting another reward.
async function importLegacyNotebook(db: D1Database, owner: string) {
  const id = legacyNoteId(owner);
  const existing = await db.prepare('SELECT revision FROM study_notes WHERE id=? AND owner=?')
    .bind(id, owner).first<{revision: number}>();
  const old = await db.prepare('SELECT body,revision FROM notebooks WHERE owner=?').bind(owner)
    .first<{body: string; revision: number}>();
  if (existing) {
    if (old && old.revision > existing.revision) {
      await db.prepare(`UPDATE study_notes SET body=?,revision=?,write_token=?,updated_at=?
        WHERE id=? AND owner=? AND revision<?
          AND EXISTS(SELECT 1 FROM notebooks WHERE owner=? AND revision=? AND body=?)`)
        .bind(old.body, old.revision, crypto.randomUUID(), await getLogicalNow(db, owner), id, owner, old.revision,
          owner, old.revision, old.body).run();
    }
    return;
  }
  if (!old?.body) return;
  const number = await allocateNumber(db, owner);
  await db.prepare(`INSERT INTO study_notes(id,owner,number,title,body,revision,write_token,created_at,updated_at)
    VALUES(?,?,?,'原学习笔记',?,?,?,0,0) ON CONFLICT(id) DO NOTHING`)
    .bind(id, owner, number, old.body, Math.max(1, old.revision), crypto.randomUUID()).run();
}

export async function readNotes(db: D1Database, owner: string, id?: string, preloadedCatalog?: Awaited<ReturnType<typeof sourceCatalog>>): Promise<StudyNote[]> {
  const [rows, sources, catalog] = await Promise.all([
    db.prepare(`SELECT * FROM study_notes WHERE owner=?${id ? ' AND id=?' : ''}
      ORDER BY updated_at DESC,number DESC`).bind(owner, ...(id ? [id] : [])).all<NoteRow>(),
    db.prepare(`SELECT s.* FROM study_note_sources s JOIN study_notes n ON n.id=s.note_id
      WHERE s.owner=? AND n.owner=?${id ? ' AND n.id=?' : ''} ORDER BY s.rowid`)
      .bind(owner, owner, ...(id ? [id] : [])).all<SourceRow>(),
    preloadedCatalog ? Promise.resolve(preloadedCatalog) : sourceCatalog(db, owner),
  ]);
  const byNote = new Map<string, NoteSource[]>();
  for (const row of sources.results) {
    const list = byNote.get(row.note_id) ?? [];
    const source = sourceView(sourceSnapshot(row), catalog);
    if (!list.some(entry => entry.key === source.key)) list.push(source);
    byNote.set(row.note_id, list);
  }
  return rows.results.map(row => {
    const tags = decodeStoredTags(row.tags);
    return {
      id: row.id, number: row.number, title: row.title, body: row.body, revision: row.revision,
      createdAt: row.created_at, updatedAt: row.updated_at, sources: byNote.get(row.id) ?? [],
      ...(isNoteOrigin(row.origin) ? {origin: row.origin} : {}),
      ...(typeof row.summary === 'string' && row.summary.trim() ? {summary: row.summary} : {}),
      ...(tags !== undefined ? {tags} : {}),
    };
  });
}

function sourceWrites(db: D1Database, owner: string, id: string, token: string, sources: NoteSource[]) {
  const guard = 'EXISTS(SELECT 1 FROM study_notes WHERE id=? AND owner=? AND write_token=?)';
  return [
    db.prepare(`DELETE FROM study_note_sources WHERE note_id=? AND owner=? AND ${guard}`)
      .bind(id, owner, id, owner, token),
    ...sources.map(source => db.prepare(`INSERT INTO study_note_sources
      (note_id,source_key,owner,project,doc_id,document_name,thread_id,discussion_title,page)
      SELECT ?,?,?,?,?,?,?,?,? WHERE ${guard}`)
      .bind(id, source.key, owner, source.project, source.docId ?? null, source.documentName ?? null,
        source.threadId ?? null, source.discussionTitle ?? null, source.page ?? null, id, owner, token)),
  ];
}

async function replayCreate(db: D1Database, owner: string, note: StudyNote, input: Record<string, unknown>, sources?: NoteSourceInput[]) {
  const conflict = new NoteError('这个笔记标识已保存了其他内容，请使用新的保存标识。', 409, 'note_exists');
  if ((input.title !== undefined && (typeof input.title !== 'string' || (input.title.trim() || '未命名笔记') !== note.title))
    || (input.body !== undefined && input.body !== note.body)
    || (input.number !== undefined && input.number !== note.number)) throw conflict;
  if (sources) {
    const requested = sourceKeys(sources), saved = JSON.stringify(sourceKeys(note.sources));
    if (JSON.stringify(requested) !== saved) {
      // Old Workers used an unpaged thread key even when they saved the thread's start page.
      // A renamed project can likewise retain its previous key. Only a stored alias counts.
      const {results} = await db.prepare('SELECT * FROM study_note_sources WHERE owner=? AND note_id=?')
        .bind(owner, note.id).all<SourceRow>();
      const aliases = new Map(results.map(row => [row.source_key, noteSourceKey(sourceSnapshot(row))]));
      const keys = [...new Set(requested.map(key => aliases.get(key) ?? key))].sort();
      if (JSON.stringify(keys) !== saved) throw conflict;
    }
  }
  return reply({note});
}

export async function handleNotes(request: Request, path: string[], db: D1Database, owner: string): Promise<Response> {
  try {
    if (path.length > 2 || (path[1] && !validId(path[1]))) return reply({error: '找不到这条笔记。'}, 404);
    await importLegacyNotebook(db, owner);
    const id = path[1];
    if (request.method === 'GET') {
      const notes = await readNotes(db, owner, id);
      return id ? notes[0] ? reply({note: notes[0]}) : reply({error: '找不到这条笔记。'}, 404) : reply({notes});
    }
    const previous = id ? await db.prepare('SELECT * FROM study_notes WHERE id=? AND owner=?')
      .bind(id, owner).first<NoteRow>() : null;
    if (id && !previous) return reply({error: '找不到这条笔记。'}, 404);
    if (request.method === 'DELETE' && previous) {
      // No document/discussion is deleted with a note. Clean up v2 references safely when tables exist.
      const optional = await existingOptionalTables(db, ['study_highlights', 'study_note_edges']);
      await db.batch([
        db.prepare('DELETE FROM study_note_sources WHERE note_id=? AND owner=?').bind(id, owner),
        ...(optional.has('study_highlights')
          ? [db.prepare('UPDATE study_highlights SET note_id=NULL, updated_at=? WHERE owner=? AND note_id=?').bind(await getLogicalNow(db, owner), owner, id)]
          : []),
        ...(optional.has('study_note_edges')
          ? [db.prepare('DELETE FROM study_note_edges WHERE owner=? AND (source_note_id=? OR target_note_id=?)').bind(owner, id, id)]
          : []),
        ...(id === legacyNoteId(owner) ? [db.prepare('DELETE FROM notebooks WHERE owner=?').bind(owner)] : []),
        db.prepare('DELETE FROM study_notes WHERE id=? AND owner=?').bind(id, owner),
      ]);
      return reply({ok: true});
    }
    if (request.method !== 'POST') return reply({error: '不支持此笔记操作。'}, 405);
    const input = await request.json() as Record<string, unknown> | null;
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new NoteError('笔记格式无效。');
    const suppliedSources = input.sources === undefined ? undefined : parseSources(input.sources);
    const noteId = id ?? (input.id === undefined ? crypto.randomUUID() : input.id);
    if (!id && !validRequestId(noteId)) throw new NoteError('笔记标识无效。');
    if (!id) {
      // Check before resolving sources: a saved source may have been deleted
      // between the original create and a retry of its lost response.
      const exists = await db.prepare('SELECT 1 AS ok FROM study_notes WHERE id=? AND owner=?').bind(noteId, owner).first<{ok: number}>();
      if (exists) {
        const existing = (await readNotes(db, owner, noteId as string))[0];
        if (existing) return await replayCreate(db, owner, existing, input, suppliedSources);
      }
    }
    const token = input.requestId === undefined ? crypto.randomUUID() : input.requestId;
    if (!validRequestId(token)) throw new NoteError('笔记保存标识无效，请重试。');
    if (input.mode === 'append') {
      // Appending is its own intent: the caller never sends a replacement body,
      // so an edit made in another window cannot be overwritten here.
      if (!id || !previous) throw new NoteError('请选择要追加的笔记。', 404);
      const addition = typeof input.text === 'string' ? appendNoteBody('', input.text) : '';
      if (!addition) throw new NoteError('请提供要追加的内容。');
      const hash = 'v2:' + await sha256(JSON.stringify([addition, sourceKeys(suppliedSources ?? [])]));
      const receipt = db.prepare(`SELECT text_hash FROM study_note_writes
        WHERE owner=? AND note_id=? AND request_id=?`).bind(owner, previous.id, token);
      async function alreadyAppended() {
        const prior = await receipt.first<{text_hash: string}>();
        if (!prior) return false;
        // Pre-page ledgers recorded only the text. A replay must never touch today's sources.
        if (prior.text_hash === hash || (!prior.text_hash.startsWith('v2:') && prior.text_hash === await sha256(addition))) return true;
        throw new NoteError('请使用新的保存标识提交修改。', 409, 'note_changed');
      }
      if (await alreadyAppended()) return reply({note: (await readNotes(db, owner, previous.id))[0]});
      const catalog = await sourceCatalog(db, owner);
      const oldSources = (await readNotes(db, owner, previous.id, catalog))[0].sources;
      const body = appendNoteBody(previous.body, addition);
      if (body.length > 250000) throw new NoteError('每条笔记最多 25 万字。');
      const sources = resolveSources([...oldSources, ...(suppliedSources ?? [])], catalog, oldSources);
      const now = await getLogicalNow(db, owner);
      const legacy = previous.id === legacyNoteId(owner);
      const writeToken = crypto.randomUUID();
      // The ledger remembers every append request, not just the last token, so
      // a replay still converges after another window appended in between.
      const action = db.prepare(`UPDATE study_notes SET body=?,revision=revision+1,write_token=?,updated_at=?
        WHERE id=? AND owner=? AND revision=?${legacy
          ? ' AND NOT EXISTS(SELECT 1 FROM notebooks WHERE owner=? AND revision>?)' : ''}
          AND NOT EXISTS(SELECT 1 FROM study_note_writes WHERE owner=? AND note_id=? AND request_id=?)`)
        .bind(body, writeToken, now, previous.id, owner, previous.revision,
          ...(legacy ? [owner, previous.revision] : []), owner, previous.id, token);
      const ledger = db.prepare(`INSERT OR IGNORE INTO study_note_writes(owner,note_id,request_id,text_hash,created_at)
        SELECT ?,?,?,?,? WHERE changes()>0`).bind(owner, previous.id, token, hash, now);
      const following = sourceWrites(db, owner, previous.id, writeToken, sources);
      if (legacy) following.push(db.prepare(`UPDATE notebooks SET body=?,revision=?
        WHERE owner=? AND EXISTS(SELECT 1 FROM study_notes WHERE id=? AND owner=? AND write_token=?)`)
        .bind(body, previous.revision + 1, owner, previous.id, owner, writeToken));
      const [saved] = await db.batch([action, ledger,
        learningCreditAward(db, owner, 'note_saved', previous.id, true, now), ...following]);
      if (!changed(saved) && !await alreadyAppended()) {
        return reply({error: '笔记已在其他窗口更新。请先导出当前编辑，再读取已保存版本。', code: 'note_changed'}, 409);
      }
      if (changed(saved)) await recordLearnerSignal(db, owner, {kind:'note_edit', excerpt:addition}, now);
      return reply({note: (await readNotes(db, owner, previous.id, catalog))[0]});
    }
    const body = input.body;
    const title = input.title === undefined ? previous?.title ?? '未命名笔记' : input.title;
    if (typeof body !== 'string' || body.length > 250000) throw new NoteError('每条笔记最多 25 万字。');
    if (typeof title !== 'string' || title.trim().length > 120) throw new NoteError('笔记标题最多 120 字。');
    if (input.number !== undefined && !validNumber(input.number)) throw new NoteError('笔记编号须为 1 到 999999999 的整数。');
    const suppliedOrigin = parseOrigin(input.origin);
    const suppliedSummary = parseSummary(input.summary);
    const suppliedTags = parseTags(input.tags);
    const catalog = await sourceCatalog(db, owner);
    const oldSources = previous ? (await readNotes(db, owner, previous.id, catalog))[0].sources : [];
    const sources = resolveSources(suppliedSources ?? oldSources, catalog, oldSources);
    if (previous && (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1))
      throw new NoteError('请提供笔记的已保存版本。');
    const number = input.number as number | undefined ?? previous?.number ?? await allocateNumber(db, owner);
    const cleanTitle = title.trim() || '未命名笔记';
    const supportsMeta = await hasNoteMetaColumns(db);
    const nextOrigin: NoteOrigin = suppliedOrigin ?? (isNoteOrigin(previous?.origin) ? previous.origin : 'manual');
    const nextSummary: string | null = suppliedSummary !== undefined ? suppliedSummary : (previous?.summary ?? null);
    const nextTags: string[] = suppliedTags !== undefined ? suppliedTags : (decodeStoredTags(previous?.tags) ?? []);
    const replayEdit = async () => {
      const current = (await readNotes(db, owner, noteId as string, catalog))[0];
      if (!current || current.body !== body || current.title !== cleanTitle || current.number !== number
        || JSON.stringify(current.sources.map(sourceIdentity)) !== JSON.stringify(sources.map(sourceIdentity))
        || (supportsMeta && suppliedOrigin !== undefined && current.origin !== nextOrigin)
        || (supportsMeta && suppliedSummary !== undefined && (current.summary ?? null) !== nextSummary)
        || (supportsMeta && suppliedTags !== undefined && JSON.stringify(current.tags ?? []) !== JSON.stringify(nextTags)))
        throw new NoteError('请使用新的保存标识提交修改。', 409);
      return reply({note: current});
    };
    if (previous?.write_token === token) return await replayEdit();
    const now = await getLogicalNow(db, owner);
    const legacy = noteId === legacyNoteId(owner);
    if (input.number !== undefined) await allocateNumber(db, owner, number);
    // Only the batch that actually changed the note may replace its sources.
    // Concurrent attempts with the same client requestId need distinct guards.
    const writeToken = crypto.randomUUID();
    const action = previous
      ? (supportsMeta
        ? db.prepare(`UPDATE study_notes SET number=?,title=?,body=?,origin=?,summary=?,tags=?,revision=revision+1,write_token=?,updated_at=?
          WHERE id=? AND owner=? AND revision=?${legacy
            ? ' AND NOT EXISTS(SELECT 1 FROM notebooks WHERE owner=? AND revision>?)' : ''}`)
          .bind(number, cleanTitle, body, nextOrigin, nextSummary, JSON.stringify(nextTags), writeToken, now, noteId, owner, input.revision,
            ...(legacy ? [owner, input.revision] : []))
        : db.prepare(`UPDATE study_notes SET number=?,title=?,body=?,revision=revision+1,write_token=?,updated_at=?
          WHERE id=? AND owner=? AND revision=?${legacy
            ? ' AND NOT EXISTS(SELECT 1 FROM notebooks WHERE owner=? AND revision>?)' : ''}`)
          .bind(number, cleanTitle, body, writeToken, now, noteId, owner, input.revision,
            ...(legacy ? [owner, input.revision] : [])))
      : (supportsMeta
        ? db.prepare(`INSERT INTO study_notes(id,owner,number,title,body,origin,summary,tags,revision,write_token,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,1,?,?,?) ON CONFLICT(id) DO NOTHING`)
          .bind(noteId, owner, number, cleanTitle, body, nextOrigin, nextSummary, JSON.stringify(nextTags), writeToken, now, now)
        : db.prepare(`INSERT INTO study_notes(id,owner,number,title,body,revision,write_token,created_at,updated_at)
          VALUES(?,?,?,?,?,1,?,?,?) ON CONFLICT(id) DO NOTHING`)
          .bind(noteId, owner, number, cleanTitle, body, writeToken, now, now));
    const following = sourceWrites(db, owner, noteId as string, writeToken, sources);
    if (legacy) following.push(db.prepare(`UPDATE notebooks SET body=?,revision=?
      WHERE owner=? AND EXISTS(SELECT 1 FROM study_notes WHERE id=? AND owner=? AND write_token=?)`)
      .bind(body, Number(input.revision) + 1, owner, noteId, owner, writeToken));
    if (previous) following.push(db.prepare('UPDATE study_notes SET write_token=? WHERE id=? AND owner=? AND write_token=?')
      .bind(token, noteId, owner, writeToken));
    const saved = await persistWithCredit(db, action, owner, 'note_saved', noteId as string,
      !!body.trim() && body !== previous?.body, now, following);
    if (!changed(saved)) {
      if (!previous) {
        const existing = (await readNotes(db, owner, noteId as string, catalog))[0];
        if (existing) return await replayCreate(db, owner, existing, input, suppliedSources);
      } else {
        const latest = await db.prepare('SELECT write_token FROM study_notes WHERE owner=? AND id=?')
          .bind(owner, previous.id).first<{write_token: string}>();
        if (latest?.write_token === token) return await replayEdit();
      }
      return reply({error: '笔记已在其他窗口更新。请先导出当前编辑，再读取已保存版本。', code: 'note_changed'}, 409);
    }
    await recordLearnerSignal(db, owner, {kind:'note_edit', excerpt:body}, now);
    return reply({note: (await readNotes(db, owner, noteId as string, catalog))[0]});
  } catch (error) {
    if (error instanceof NoteError) return reply({error: error.message, ...(error.code ? {code: error.code} : {})}, error.status);
    // The batch is transactional, so a missing ledger table leaves the note and
    // its reward untouched. Say that instead of a generic outage.
    if (error instanceof Error && /no such table: (main\.)?study_note_writes/i.test(error.message))
      return reply({error: '笔记追加需要完成数据库升级，本次没有保存任何内容。请稍后重试。', code: 'note_write_ledger_missing'}, 503);
    if (error instanceof SyntaxError) return reply({error: '笔记格式无效。'}, 400);
    if (error instanceof Error && /UNIQUE constraint failed: study_notes.owner, study_notes.number/i.test(error.message))
      return reply({error: '已有相同编号的笔记，请换一个编号。', code: 'note_number_taken'}, 409);
    throw error;
  }
}
