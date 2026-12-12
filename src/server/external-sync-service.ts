import { changed } from './learning-credits.ts';
import { z } from 'zod';
import { buildStudyDeepLink } from '../lib/v3-contract.ts';
import {
  digest,
  contentHash,
  exportObsidianMarkdown,
  parseObsidianMarkdownUpdate,
  noteToNotionBlocks,
  notionBlocksToMarkdown,
  notionContent,
  richText,
  type SyncNote,
  type NotionBlock,
} from '../lib/external-sync-mcp.ts';
import { legacyNoteId } from './study-notes.ts';
import { getLogicalNow } from './dev-clock.ts';

type Send = (url: string, init: RequestInit) => Promise<Response>;
export type SyncContext = { db: D1Database; owner: string; origin: string; fetchImpl?: Send };
type Cursor = { pageId?: string; revision: number; hash: string; title: string };
type Stored = { target_ref: string; note_mappings_json: string; last_synced_at: number };
class SyncError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
const id = z.string().trim().min(1).max(250);
const markdown = z.string().min(1).max(300000);
export const obsidianSchema = z.strictObject({
  course: id,
  markdown: markdown.optional(),
  files: z.array(z.object({ markdown })).min(1).max(500).optional(),
  action: z.enum(['import', 'export']).optional(),
});
export const notionSchema = z.strictObject({
  course: id,
  token: z.string().trim().min(1).max(4096),
  action: z.enum(['push', 'pull', 'sync']),
  targetRef: z.string().regex(/^[\w-]{1,128}$/),
  noteId: id.optional(),
});

function obsidianFilename(number: number, title: string): string {
  const padded = String(Math.max(0, Math.floor(number))).padStart(3, '0');
  const slug = title
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f#[\]^`~]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug ? `Pagewise-${padded}-${slug}.md` : `Pagewise-${padded}.md`;
}

async function courseNotes({ db, owner, origin }: SyncContext, course: string) {
  const rows = await db
    .prepare(
      `SELECT n.id,n.number,n.title,n.body,n.revision,d.id docId,
    COALESCE(s.page,t.page) page,t.id threadId FROM study_notes n
    JOIN study_note_sources s ON s.note_id=n.id AND s.owner=n.owner
    JOIN documents d ON d.id=s.doc_id AND d.owner=n.owner
    LEFT JOIN threads t ON t.id=s.thread_id AND t.doc_id=d.id AND t.owner=n.owner
    WHERE n.owner=? AND d.course=? AND COALESCE(s.page,t.page)>0
    ORDER BY n.number,d.id,page,s.source_key`,
    )
    .bind(owner, course)
    .all<SyncNote & { number: number; docId: string; threadId?: string }>();
  const notes = new Map<string, SyncNote>();
  for (const row of rows.results) {
    if (!notes.has(row.id))
      notes.set(row.id, {
        ...row,
        course,
        filename: obsidianFilename(row.number, row.title),
        deepLink: buildStudyDeepLink(row, origin),
      });
  }
  return notes;
}
async function exportFiles(ctx: SyncContext, course: string, notes: Map<string, SyncNote>) {
  const { db, owner } = ctx;
  const [edges, weak] = await Promise.all([
    db
      .prepare('SELECT source_note_id a,target_note_id b FROM study_note_edges WHERE owner=?')
      .bind(owner)
      .all<{ a: string; b: string }>(),
    db
      .prepare(
        `SELECT COALESCE(summary,topic_key) summary FROM memory_topic_state
      WHERE owner=? AND course=? AND weakness_score>0 ORDER BY weakness_score DESC LIMIT 4`,
      )
      .bind(owner, course)
      .all<{ summary: string }>(),
  ]);
  const files = await Promise.all(
    [...notes.values()].map(async (note) => {
      const links = new Set<string>();
      for (const { a, b } of edges.results) {
        const target = notes.get(a === note.id ? b : b === note.id ? a : '');
        if (target) links.add(target.filename.slice(0, -3) + '|' + target.title.replace(/[\[\]|\r\n]/g, ' '));
      }
      return {
        filename: note.filename,
        title: note.title,
        course: note.course,
        page: note.page,
        markdown: exportObsidianMarkdown(
          note,
          [...links],
          weak.results.map((w) => w.summary),
          await contentHash(note.title, note.body),
        ),
      };
    }),
  );
  return { files };
}

async function edit(ctx: SyncContext, note: SyncNote, body: string, title: string, now: number) {
  if (body.length > 250000 || title.length > 120) throw new SyncError('Note too long');
  const legacy = note.id === legacyNoteId(ctx.owner);
  const token = crypto.randomUUID();
  const action = ctx.db
    .prepare(
      `UPDATE study_notes SET body=?,title=?,revision=revision+1,updated_at=?,write_token=?
    WHERE owner=? AND id=? AND revision=?${legacy ? ' AND NOT EXISTS(SELECT 1 FROM notebooks WHERE owner=? AND revision>?)' : ''}`,
    )
    .bind(
      body,
      title,
      now,
      token,
      ctx.owner,
      note.id,
      note.revision,
      ...(legacy ? [ctx.owner, note.revision] : []),
    );
  const saved = legacy
    ? (
        await ctx.db.batch([
          action,
          ctx.db
            .prepare(
              `UPDATE notebooks SET body=?,revision=?
    WHERE owner=? AND EXISTS(SELECT 1 FROM study_notes WHERE id=? AND owner=? AND write_token=?)`,
            )
            .bind(body, note.revision + 1, ctx.owner, note.id, ctx.owner, token),
        ])
      )[0]
    : await action.run();
  if (!changed(saved)) throw new SyncError('Pagewise revision changed', 409);
  Object.assign(note, { body, title, revision: note.revision + 1 });
}

export async function notionRequest(token: string, path: string, init: RequestInit = {}, send: Send = fetch) {
  if (path !== '/users/me' && !/^\/(pages|blocks)(\/[\w-]+)*(\?.*)?$/.test(path)) throw new SyncError('Invalid Notion path');
  const response = await send('https://api.notion.com/v1' + path, {
    method: 'GET',
    ...init,
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + token,
      'Notion-Version': '2022-06-28',
      'Content-Type': 'application/json',
    },
  });
  if (response.status === 401) throw new SyncError('Notion 授权失败，请检查 Integration Token。', 401);
  if (!response.ok) throw new SyncError('Notion HTTP ' + response.status, 502);
  return response.json<{
    id: string;
    properties?: { title?: { title: { plain_text: string }[] } };
    results: NotionBlock[];
    has_more: boolean;
    next_cursor?: string;
  }>();
}
type NotionInput = z.infer<typeof notionSchema>;
async function syncPage(
  ctx: SyncContext,
  input: NotionInput,
  note: SyncNote,
  cursor: Cursor | undefined,
  now: number,
) {
  const call = (path: string, method = 'GET', data?: unknown) =>
    notionRequest(input.token, path, { method, body: JSON.stringify(data) }, ctx.fetchImpl);
  const blocks = noteToNotionBlocks(note);
  const title = { title: { title: richText(note.title) } };
  const snapshot = async (pageId: string, body: string): Promise<Cursor> => ({
    pageId,
    hash: await digest(body),
    revision: note.revision,
    title: note.title,
  });
  if (!cursor?.pageId) {
    if (input.action === 'pull') return;
    const initial = blocks.slice(0, 100);
    const page = await call('/pages', 'POST', {
      parent: { page_id: input.targetRef },
      properties: title,
      children: initial,
    });
    if (!page.id) throw new SyncError('Missing Notion page ID', 502);
    for (let i = 100; i < blocks.length; i += 100) {
      await call('/blocks/' + page.id + '/children', 'PATCH', { children: blocks.slice(i, i + 100) });
    }
    return { direction: 'push', cursor: await snapshot(page.id, notionBlocksToMarkdown(blocks)) };
  }
  const pageId = cursor.pageId;
  const localChanged = note.revision !== cursor.revision;
  if (input.action === 'push' && !localChanged) return;
  const metadata = await call('/pages/' + pageId);
  const remoteTitle = metadata.properties?.title?.title.map((part) => part.plain_text).join('');
  if (remoteTitle === undefined) throw new SyncError('Missing Notion title', 502);
  const remote: NotionBlock[] = [];
  let start: string | undefined;
  do {
    const page = await call(
      '/blocks/' +
        pageId +
        '/children?page_size=100' +
        (start ? '&start_cursor=' + encodeURIComponent(start) : ''),
    );
    remote.push(...page.results);
    if (page.has_more && (!page.next_cursor || page.next_cursor === start))
      throw new SyncError('Invalid pagination', 502);
    start = page.has_more ? page.next_cursor : undefined;
  } while (start);
  if (
    remote[0]?.type !== 'callout' ||
    !remote[0].callout?.rich_text?.some(
      (part) => part.href === note.deepLink || part.text?.link?.url === note.deepLink,
    )
  )
    throw new SyncError('Source callout changed. Original preserved.', 409);
  let body: string;
  try {
    body = notionBlocksToMarkdown(remote);
  } catch {
    throw new SyncError('Unsupported nested or rich Notion blocks. Original preserved.', 409);
  }
  const bodyChanged = (await digest(body)) !== cursor.hash;
  if (bodyChanged || remoteTitle !== cursor.title) {
    if (localChanged || input.action === 'push')
      throw new SyncError('Remote edits detected. Reconcile before pushing.', 409);
    await edit(ctx, note, bodyChanged ? body : note.body, remoteTitle, now);
    return { direction: 'pull', cursor: await snapshot(pageId, body) };
  }
  if (input.action === 'pull' || !localChanged) return;

  const append = blocks.slice(remote.length);

  const edits = [];
  for (let i = 1; i < Math.min(remote.length, blocks.length); i++) {
    const block = blocks[i];
    const old = remote[i];
    if (notionBlocksToMarkdown([block]) === notionBlocksToMarkdown([old])) continue;
    if (block.type !== old.type || !old.id) throw new SyncError('Block type changed. Original preserved.', 409);
    edits.push({ id: old.id, payload: { [block.type]: notionContent(block) } });
  }
  for (const change of edits) await call('/blocks/' + change.id, 'PATCH', change.payload);
  for (let i = 0; i < append.length; i += 100)
    await call('/blocks/' + pageId + '/children', 'PATCH', { children: append.slice(i, i + 100) });
  for (const old of remote.slice(blocks.length)) await call('/blocks/' + old.id, 'DELETE');
  if (cursor.title !== note.title) await call('/pages/' + pageId, 'PATCH', { properties: title });
  return { direction: 'push', cursor: await snapshot(pageId, notionBlocksToMarkdown(blocks)) };
}

async function executeSync(request: Request, provider: string, ctx: SyncContext) {
  const { db, owner } = ctx;
  const read = request.method === 'GET';
  if (!read && request.method !== 'POST') throw new SyncError('Method not allowed', 405);
  const raw = read
    ? Object.fromEntries(new URL(request.url).searchParams)
    : await request.json().catch(() => null);
  const isObsidian = provider === 'obsidian';
  const parsed = (isObsidian || read ? obsidianSchema : notionSchema).safeParse(raw);
  if (!parsed.success) {
    if (!read && !isObsidian && parsed.error.issues.some(issue => issue.path[0] === 'token'))
      throw new SyncError('请输入有效的 Notion Integration Token。');
    throw new SyncError('Invalid sync parameters');
  }
  const { course } = parsed.data;
  const link = await db
    .prepare('SELECT * FROM external_sync_links WHERE owner=? AND provider=? AND course=?')
    .bind(owner, provider, course)
    .first<Stored>();
  if (read && !isObsidian) return { targetRef: link?.target_ref, lastSyncedAt: link?.last_synced_at };
  const notes = await courseNotes(ctx, course);
  const now = await getLogicalNow(db, owner);
  const target = 'targetRef' in parsed.data ? parsed.data.targetRef : 'vault';
  if (link && link.target_ref !== target) throw new SyncError('Different sync target', 409);
  if ('token' in parsed.data) {
    const input = parsed.data;
    if (input.noteId && !notes.has(input.noteId)) throw new SyncError('Unknown note', 404);
    if (input.action === 'pull') {
      const mappings: Record<string, Cursor> = JSON.parse(link?.note_mappings_json ?? '{}');
      if (![...notes.keys()].some(id => (!input.noteId || id === input.noteId) && mappings[id]?.pageId)) {
        await notionRequest(input.token, '/users/me', {}, ctx.fetchImpl);
        return { pushed: 0, pulled: 0 };
      }
    }
    if (!notes.size) return { pushed: 0, pulled: 0 };
    // Reserve the destination before creating remote pages. Lease expiry uses real time even in dev.
    const lease = crypto.randomUUID();
    const deadline = () => Date.now() + 300000;
    const locked = await db
      .prepare(
        `INSERT INTO external_sync_links(id,owner,provider,course,target_ref,config_json,updated_at)
      VALUES(?,?,?,?,?,json_object('lease',?,'expires',?),?)
      ON CONFLICT(owner,provider,course) DO UPDATE SET
        config_json=json_set(config_json,'$.lease',?,'$.expires',?)
      WHERE target_ref=excluded.target_ref AND COALESCE(json_extract(config_json,'$.expires'),0)<?
      RETURNING note_mappings_json`,
      )
      .bind(
        crypto.randomUUID(),
        owner,
        provider,
        course,
        target,
        lease,
        deadline(),
        now,
        lease,
        deadline(),
        Date.now(),
      )
      .first<Stored>();
    if (!locked) throw new SyncError('Another sync is active or the target changed', 409);
    try {
      const cursors = new Map<string, Cursor>(Object.entries(JSON.parse(locked.note_mappings_json)));
      let pushed = 0,
        pulled = 0;
      for (const note of notes.values()) {
        if (input.noteId && input.noteId !== note.id) continue;
        const result = await syncPage(ctx, input, note, cursors.get(note.id), now);
        if (!result) continue;
        cursors.set(note.id, result.cursor);
        const saved = await db
          .prepare(
            `UPDATE external_sync_links SET note_mappings_json=?,last_synced_at=?,updated_at=?,
          config_json=json_set(config_json,'$.expires',?) WHERE owner=? AND course=? AND provider=? AND json_extract(config_json,'$.lease')=?`,
          )
          .bind(JSON.stringify(Object.fromEntries(cursors)), now, now, deadline(), owner, course, provider, lease)
          .run();
        if (!changed(saved)) throw new SyncError('Sync lease expired', 409);
        if (result.direction === 'push') pushed++;
        else pulled++;
      }
      return { pushed, pulled };
    } finally {
      await db
        .prepare(
          `UPDATE external_sync_links SET config_json=json_remove(config_json,'$.lease','$.expires')
        WHERE owner=? AND course=? AND provider=? AND json_extract(config_json,'$.lease')=?`,
        )
        .bind(owner, course, provider, lease)
        .run();
      await db
        .prepare(
          `DELETE FROM external_sync_links WHERE owner=? AND course=? AND provider=? AND note_mappings_json='{}'
        AND json_extract(config_json,'$.lease') IS NULL`,
        )
        .bind(owner, course, provider)
        .run();
    }
  }
  const { action, files, markdown } = parsed.data;
  if (read || action === 'export') return exportFiles(ctx, course, notes);
  const inputs = files ?? (markdown ? [{ markdown }] : []);
  if (!inputs.length) throw new SyncError('Missing Markdown');
  const changes = new Map<SyncNote, ReturnType<typeof parseObsidianMarkdownUpdate>>();
  for (const file of inputs) {
    let update;
    try {
      update = parseObsidianMarkdownUpdate(file.markdown);
    } catch {
      throw new SyncError('Invalid Obsidian document');
    }
    const note = notes.get(update.noteId);
    if (!note || update.course !== course) throw new SyncError('Unknown note', 404);
    if ((await contentHash(note.title, note.body)) === (await contentHash(update.title, update.body))) continue;
    if (update.revision !== note.revision) throw new SyncError('Conflicting note ' + note.filename, 409);
    if (changes.has(note)) throw new SyncError('Duplicate note ' + note.filename, 409);
    changes.set(note, update);
  }
  for (const [note, update] of changes) {
    await edit(ctx, note, update.body, update.title, now);
    await db
      .prepare(
        `INSERT INTO external_sync_links(id,owner,provider,course,target_ref,note_mappings_json,last_synced_at,updated_at)
      VALUES(?,?,?,?,?,json_object(?,?),?,?) ON CONFLICT(owner,provider,course) DO UPDATE SET
      note_mappings_json=json_patch(note_mappings_json,excluded.note_mappings_json),last_synced_at=excluded.last_synced_at,updated_at=excluded.updated_at`,
      )
      .bind(crypto.randomUUID(), owner, provider, course, target, note.id, note.revision, now, now)
      .run();
  }
  return { updated: changes.size };
}
export async function handleExternalSync(request: Request, path: string[] | string, ctx: SyncContext) {
  const provider = Array.isArray(path) ? path.at(-1) : path.split('/').at(-1);
  if (provider !== 'obsidian' && provider !== 'notion') return json({ error: 'Unknown provider' }, 404);
  try {
    return json(await executeSync(request, provider, ctx));
  } catch (error) {
    if (error instanceof SyncError) return json({ error: error.message }, error.status);
    if (error instanceof RangeError) return json({ error: error.message }, 400);
    throw error;
  }
}
