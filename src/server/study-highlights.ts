import { buildInvalidateSignalStmt, recordMemorySignal } from './memory-signals.ts';
import { recordLearnerSignal } from './learner-profile-service.ts';
import { getLogicalNow } from './dev-clock.ts';
import {
  isHighlightColor,
  isHighlightKind,
  isValidNormalizedRect,
  MAX_HIGHLIGHT_ANNOTATION_LENGTH,
  MAX_HIGHLIGHT_CONTEXT_LENGTH,
  MAX_HIGHLIGHT_QUOTE_LENGTH,
  MAX_HIGHLIGHT_RECTS,
  normalizeHighlightRect,
  sanitizeHighlightStyle,
  type HighlightColor,
  type HighlightKind,
  type HighlightStyle,
  type NormalizedRect,
  type StudyHighlight,
} from '../lib/highlights-model.ts';
import { changed, validRequestId } from './learning-credits.ts';

type HighlightRow = {
  id: string;
  owner: string;
  doc_id: string;
  page: number;
  kind: HighlightKind;
  color: HighlightColor;
  quote: string | null;
  prefix: string | null;
  suffix: string | null;
  rects: string;
  annotation: string | null;
  thread_id: string | null;
  note_id: string | null;
  style_json?: string | null;
  created_at: number;
  updated_at: number;
};

function isMissingStyleColumnError(error: unknown): boolean {
  return error instanceof Error && /(?:no such column:\s*(?:study_highlights\.)?|table (?:main\.)?study_highlights has no column named\s+)style_json\b/i.test(error.message);
}

class HighlightError extends Error {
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

const validPage = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 100000;

function parseRects(value: unknown): NormalizedRect[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_HIGHLIGHT_RECTS) {
    throw new HighlightError(`高亮选区需包含 1 到 ${MAX_HIGHLIGHT_RECTS} 个有效矩形区域。`);
  }
  const rects: NormalizedRect[] = [];
  for (const item of value) {
    if (!isValidNormalizedRect(item)) {
      throw new HighlightError('高亮选区坐标无效，须为 [0, 1] 归一化矩形。');
    }
    const normalized = normalizeHighlightRect(item);
    if (normalized[2] <= 0 || normalized[3] <= 0) {
      throw new HighlightError('高亮选区面积不能为空。');
    }
    rects.push(normalized);
  }
  return rects;
}

function parseOptionalText(value: unknown, maxLength: number, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new HighlightError(`${label}格式无效。`);
  if (value.length > maxLength) throw new HighlightError(`${label}最多 ${maxLength} 字。`);
  return value.length > 0 ? value : null;
}

function rowToHighlight(row: HighlightRow): StudyHighlight {
  let rects: NormalizedRect[] = [];
  try {
    const parsed = JSON.parse(row.rects) as unknown;
    if (Array.isArray(parsed)) rects = parsed.filter(isValidNormalizedRect);
  } catch {
    rects = [];
  }
  const color: HighlightColor = isHighlightColor(row.color) ? row.color : 'amber';
  let style: HighlightStyle | undefined;
  if (typeof row.style_json === 'string' && row.style_json.trim()) {
    try {
      style = sanitizeHighlightStyle(JSON.parse(row.style_json), color);
    } catch {
      style = undefined;
    }
  }
  return {
    id: row.id,
    docId: row.doc_id,
    page: row.page,
    kind: isHighlightKind(row.kind) ? row.kind : 'text',
    color,
    ...(style ? { style } : {}),
    ...(row.quote !== null ? { quote: row.quote } : {}),
    ...(row.prefix !== null ? { prefix: row.prefix } : {}),
    ...(row.suffix !== null ? { suffix: row.suffix } : {}),
    rects,
    ...(row.annotation !== null ? { annotation: row.annotation } : {}),
    ...(row.thread_id !== null ? { threadId: row.thread_id } : {}),
    ...(row.note_id !== null ? { noteId: row.note_id } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function matchesCreatePayload(
  existing: StudyHighlight,
  payload: {
    docId: string;
    page: number;
    kind: HighlightKind;
    color: HighlightColor;
    quote: string | null;
    prefix: string | null;
    suffix: string | null;
    rects: NormalizedRect[];
    annotation: string | null;
    threadId: string | null;
    noteId: string | null;
  },
): boolean {
  return (
    existing.docId === payload.docId &&
    existing.page === payload.page &&
    existing.kind === payload.kind &&
    existing.color === payload.color &&
    (existing.quote ?? null) === payload.quote &&
    (existing.prefix ?? null) === payload.prefix &&
    (existing.suffix ?? null) === payload.suffix &&
    (existing.annotation ?? null) === payload.annotation &&
    (existing.threadId ?? null) === payload.threadId &&
    (existing.noteId ?? null) === payload.noteId &&
    JSON.stringify(existing.rects) === JSON.stringify(payload.rects)
  );
}

async function verifyThreadOwnership(db: D1Database, owner: string, threadId: string, expectedDocId: string) {
  const thread = await db
    .prepare('SELECT id, doc_id FROM threads WHERE id=? AND owner=?')
    .bind(threadId, owner)
    .first<{ id: string; doc_id: string }>();
  if (!thread) throw new HighlightError('关联的讨论不存在，或不属于当前账户。', 404);
  if (thread.doc_id !== expectedDocId) throw new HighlightError('关联的讨论不属于当前讲义。', 400);
}

async function verifyNoteOwnership(db: D1Database, owner: string, noteId: string) {
  const note = await db
    .prepare('SELECT id FROM study_notes WHERE id=? AND owner=?')
    .bind(noteId, owner)
    .first<{ id: string }>();
  if (!note) throw new HighlightError('关联的笔记不存在，或不属于当前账户。', 404);
}

function isMissingTableError(error: unknown): boolean {
  return error instanceof Error && /no such table:\s*(main\.)?study_highlights/i.test(error.message);
}

function isMissingSignalSchemaError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /no such (?:table|column).*(?:memory_signal_events|invalidated_at)/i.test(error.message)
  );
}

export async function handleHighlights(
  request: Request,
  path: string[],
  db: D1Database,
  owner: string,
): Promise<Response> {
  try {
    if (path.length > 2 || (path[1] && !validId(path[1]))) {
      return reply({ error: '找不到这条高亮。' }, 404);
    }
    const id = path[1];

    if (request.method === 'GET') {
      if (id) {
        const row = await db
          .prepare('SELECT * FROM study_highlights WHERE id=? AND owner=?')
          .bind(id, owner)
          .first<HighlightRow>();
        return row ? reply({ highlight: rowToHighlight(row) }) : reply({ error: '找不到这条高亮。' }, 404);
      }
      const url = new URL(request.url);
      const docId = url.searchParams.get('docId');
      const pageParam = url.searchParams.get('page');
      const clauses = ['owner=?'];
      const bindings: unknown[] = [owner];
      if (docId !== null && docId !== '') {
        if (!validId(docId)) throw new HighlightError('讲义标识无效。');
        clauses.push('doc_id=?');
        bindings.push(docId);
      }
      if (pageParam !== null && pageParam !== '') {
        if (!/^\d+$/.test(pageParam)) throw new HighlightError('页码须为正整数。');
        const page = Number(pageParam);
        if (!validPage(page)) throw new HighlightError('页码须为正整数。');
        clauses.push('page=?');
        bindings.push(page);
      }
      const { results } = await db
        .prepare(`SELECT * FROM study_highlights WHERE ${clauses.join(' AND ')} ORDER BY page ASC, created_at ASC, id ASC`)
        .bind(...bindings)
        .all<HighlightRow>();
      return reply({ highlights: results.map(rowToHighlight) });
    }

    if (request.method === 'DELETE') {
      if (!id) return reply({ error: '缺少高亮标识。' }, 400);
      const now = await getLogicalNow(db, owner);
      const deleteStmt = db
        .prepare('DELETE FROM study_highlights WHERE id=? AND owner=?')
        .bind(id, owner);
      let result: D1Result;
      try {
        const [deleteRes] = await db.batch([
          deleteStmt,
          buildInvalidateSignalStmt(db, owner, `highlight:${id}`, now),
        ]);
        result = deleteRes;
      } catch (err) {
        if (!isMissingSignalSchemaError(err)) throw err;
        result = await deleteStmt.run();
      }
      if (!changed(result)) return reply({ error: '找不到这条高亮。' }, 404);
      return reply({ ok: true });
    }

    if (request.method === 'POST' && !id) {
      const input = (await request.json()) as Record<string, unknown> | null;
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new HighlightError('高亮数据格式无效。');
      }
      const highlightId = input.id === undefined ? crypto.randomUUID() : input.id;
      if (!validRequestId(highlightId)) {
        throw new HighlightError('高亮标识须为有效的 UUID。');
      }
      const docId = input.docId;
      if (!validId(docId)) throw new HighlightError('请指定有效的讲义标识。');
      if (!validPage(input.page)) throw new HighlightError('页码须为正整数。');
      const kind: HighlightKind = input.kind === undefined ? 'text' : (isHighlightKind(input.kind) ? input.kind : (() => { throw new HighlightError('高亮类型无效。'); })());
      const color: HighlightColor = input.color === undefined ? 'amber' : (isHighlightColor(input.color) ? input.color : (() => { throw new HighlightError('高亮颜色无效。'); })());
      const rects = parseRects(input.rects);
      const quote = parseOptionalText(input.quote, MAX_HIGHLIGHT_QUOTE_LENGTH, '高亮引文');
      const prefix = parseOptionalText(input.prefix, MAX_HIGHLIGHT_CONTEXT_LENGTH, '前文上下文');
      const suffix = parseOptionalText(input.suffix, MAX_HIGHLIGHT_CONTEXT_LENGTH, '后文上下文');
      const annotation = parseOptionalText(input.annotation, MAX_HIGHLIGHT_ANNOTATION_LENGTH, '高亮批注');
      const style = input.style !== undefined && input.style !== null ? sanitizeHighlightStyle(input.style, color) : undefined;
      const styleJson = style ? JSON.stringify(style) : null;

      let threadId: string | null = null;
      if (input.threadId !== undefined && input.threadId !== null) {
        if (!validId(input.threadId)) throw new HighlightError('关联讨论标识无效。');
        threadId = input.threadId;
      }
      let noteId: string | null = null;
      if (input.noteId !== undefined && input.noteId !== null) {
        if (!validId(input.noteId)) throw new HighlightError('关联笔记标识无效。');
        noteId = input.noteId;
      }

      const payload = { docId, page: input.page, kind, color, quote, prefix, suffix, rects, annotation, threadId, noteId };

      if (input.id !== undefined) {
        const existingRow = await db
          .prepare('SELECT * FROM study_highlights WHERE id=? AND owner=?')
          .bind(highlightId, owner)
          .first<HighlightRow>();
        if (existingRow) {
          const existing = rowToHighlight(existingRow);
          if (matchesCreatePayload(existing, payload)) return reply({ highlight: existing });
          throw new HighlightError('这个高亮标识已保存了其他内容，请使用新的标识。', 409, 'highlight_exists');
        }
      }

      const doc = await db
        .prepare('SELECT course FROM documents WHERE id=? AND owner=?')
        .bind(docId, owner)
        .first<{ course: string }>();
      if (!doc) throw new HighlightError('找不到对应的讲义，或不属于当前账户。', 404);

      if (threadId) await verifyThreadOwnership(db, owner, threadId, docId);
      if (noteId) await verifyNoteOwnership(db, owner, noteId);

      const now = await getLogicalNow(db, owner);
      const rectsJson = JSON.stringify(rects);
      let inserted: D1Result;
      try {
        inserted = await db
          .prepare(
            `INSERT INTO study_highlights
              (id, owner, doc_id, page, kind, color, quote, prefix, suffix, rects, annotation, thread_id, note_id, style_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO NOTHING`,
          )
          .bind(
            highlightId,
            owner,
            docId,
            input.page,
            kind,
            color,
            quote,
            prefix,
            suffix,
            rectsJson,
            annotation,
            threadId,
            noteId,
            styleJson,
            now,
            now,
          )
          .run();
      } catch (err) {
        if (!isMissingStyleColumnError(err)) throw err;
        inserted = await db
          .prepare(
            `INSERT INTO study_highlights
              (id, owner, doc_id, page, kind, color, quote, prefix, suffix, rects, annotation, thread_id, note_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO NOTHING`,
          )
          .bind(
            highlightId,
            owner,
            docId,
            input.page,
            kind,
            color,
            quote,
            prefix,
            suffix,
            rectsJson,
            annotation,
            threadId,
            noteId,
            now,
            now,
          )
          .run();
      }

      if (!changed(inserted)) {
        const raced = await db
          .prepare('SELECT * FROM study_highlights WHERE id=? AND owner=?')
          .bind(highlightId, owner)
          .first<HighlightRow>();
        if (raced) {
          const existing = rowToHighlight(raced);
          if (matchesCreatePayload(existing, payload)) return reply({ highlight: existing });
        }
        throw new HighlightError('这个高亮标识已被使用，请重试。', 409, 'highlight_exists');
      }

      await recordMemorySignal(db, owner, { course: doc.course, docId, page: input.page, sourceKind: 'highlight', outcome: 'friction', dedupeKey: `highlight:${highlightId}` }, now);
      await recordLearnerSignal(db, owner, { kind:'note_edit', excerpt:annotation || quote || '' }, now);
      const created = await db
        .prepare('SELECT * FROM study_highlights WHERE id=? AND owner=?')
        .bind(highlightId, owner)
        .first<HighlightRow>();
      return created ? reply({ highlight: rowToHighlight(created) }) : reply({ error: '找不到这条高亮。' }, 404);
    }

    if ((request.method === 'PATCH' || request.method === 'POST') && id) {
      const existing = await db
        .prepare('SELECT * FROM study_highlights WHERE id=? AND owner=?')
        .bind(id, owner)
        .first<HighlightRow>();
      if (!existing) return reply({ error: '找不到这条高亮。' }, 404);

      const input = (await request.json()) as Record<string, unknown> | null;
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new HighlightError('高亮更新格式无效。');
      }

      // Compare only the supplied columns. SQLite IS also compares NULL safely.
      type Field = 'color' | 'annotation' | 'thread_id' | 'note_id' | 'rects' | 'style_json';
      const patch = new Map<Field, string | null>();
      if (input.color !== undefined) {
        if (!isHighlightColor(input.color)) throw new HighlightError('高亮颜色无效。');
        patch.set('color', input.color);
      }
      // SELECT * omits style_json on databases awaiting migration 0016.
      if (input.style !== undefined && 'style_json' in existing) {
        const style = input.style === null ? null : sanitizeHighlightStyle(input.style, input.color ?? existing.color);
        patch.set('style_json', style ? JSON.stringify(style) : null);
      }
      if (input.annotation !== undefined) {
        patch.set('annotation', parseOptionalText(input.annotation, MAX_HIGHLIGHT_ANNOTATION_LENGTH, '高亮批注'));
      }
      if (input.threadId !== undefined) {
        if (input.threadId === null) {
          patch.set('thread_id', null);
        } else {
          if (!validId(input.threadId)) throw new HighlightError('关联讨论标识无效。');
          await verifyThreadOwnership(db, owner, input.threadId, existing.doc_id);
          patch.set('thread_id', input.threadId);
        }
      }
      if (input.noteId !== undefined) {
        if (input.noteId === null) {
          patch.set('note_id', null);
        } else {
          if (!validId(input.noteId)) throw new HighlightError('关联笔记标识无效。');
          await verifyNoteOwnership(db, owner, input.noteId);
          patch.set('note_id', input.noteId);
        }
      }
      if (input.rects !== undefined) {
        patch.set('rects', JSON.stringify(parseRects(input.rects)));
      }

      if (!patch.size) return reply({ highlight: rowToHighlight(existing) });
      const now = await getLogicalNow(db, owner);
      const fields = [...patch.keys()];
      const nextColor = patch.get('color');
      const leavingCoral = existing.color === 'coral' && nextColor !== undefined && nextColor !== 'coral';
      let updated: HighlightRow | null = null;
      if (leavingCoral) {
        const updateStmt = db
          .prepare(
            `UPDATE study_highlights
               SET ${fields.map(field => `${field}=?`).join(', ')}, updated_at=?
             WHERE id=? AND owner=? AND ${fields.map(field => `${field} IS ?`).join(' AND ')}`,
          )
          .bind(...patch.values(), now, id, owner, ...fields.map(field => existing[field]));
        let updateRes: D1Result;
        try {
          const [res] = await db.batch([
            updateStmt,
            buildInvalidateSignalStmt(db, owner, `highlight:${id}`, now),
          ]);
          updateRes = res;
        } catch (err) {
          if (!isMissingSignalSchemaError(err)) throw err;
          updateRes = await updateStmt.run();
        }
        if (changed(updateRes)) {
          updated = await db
            .prepare('SELECT * FROM study_highlights WHERE id=? AND owner=?')
            .bind(id, owner)
            .first<HighlightRow>();
        }
      } else {
        updated = await db
          .prepare(
            `UPDATE study_highlights
               SET ${fields.map(field => `${field}=?`).join(', ')}, updated_at=?
             WHERE id=? AND owner=? AND ${fields.map(field => `${field} IS ?`).join(' AND ')}
             RETURNING *`,
          )
          .bind(...patch.values(), now, id, owner, ...fields.map(field => existing[field]))
          .first<HighlightRow>();
      }
      if (!updated) {
        const present = await db.prepare('SELECT id FROM study_highlights WHERE id=? AND owner=?').bind(id, owner).first();
        if (!present) return reply({ error: '找不到这条高亮。' }, 404);
        throw new HighlightError('这条高亮已被修改，请刷新后重试。', 409, 'highlight_conflict');
      }
      if (existing.color !== 'coral' && nextColor === 'coral') {
        try {
          await db
            .prepare('UPDATE memory_signal_events SET invalidated_at = NULL WHERE owner = ? AND dedupe_key = ?')
            .bind(owner, `highlight:${id}`)
            .run();
        } catch (err) {
          if (!isMissingSignalSchemaError(err)) throw err;
        }
      }
      const annotation = patch.get('annotation');
      if (annotation && annotation !== existing.annotation) {
        await recordLearnerSignal(db, owner, { kind:'note_edit', excerpt:annotation }, now);
      }
      return reply({ highlight: rowToHighlight(updated) });
    }

    return reply({ error: '不支持此高亮操作。' }, 405);
  } catch (error) {
    if (error instanceof HighlightError) {
      return reply({ error: error.message, ...(error.code ? { code: error.code } : {}) }, error.status);
    }
    if (error instanceof SyntaxError) {
      return reply({ error: '高亮数据格式无效。' }, 400);
    }
    if (isMissingTableError(error)) {
      return reply(
        { error: '文档高亮需要完成数据库升级，请稍后重试。', code: 'schema_migration_required' },
        503,
      );
    }
    throw error;
  }
}
