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
import { decodeVaultBytes, encodeVaultBytes } from './vault-crypto.ts';

type Send = (url: string, init: RequestInit) => Promise<Response>;
export type SyncContext = {
  db: D1Database;
  owner: string;
  origin: string;
  env?: Record<string, unknown>;
  vaultSecrets?: readonly string[];
  fetchImpl?: Send;
};
type Cursor = { pending?: boolean; pageId?: string; revision: number; hash: string; title: string };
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
  course: z.string().trim().max(250),
  markdown: markdown.optional(),
  files: z.array(z.object({ markdown })).min(1).max(500).optional(),
  action: z.enum(['import', 'export']).optional(),
});
export const notionSchema = z.strictObject({
  course: z.string().trim().max(250),
  token: z.string().trim().min(1).max(4096).optional(),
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
    LEFT JOIN study_note_sources s ON s.note_id=n.id AND s.owner=n.owner
    LEFT JOIN documents d ON d.id=s.doc_id AND d.owner=n.owner
    LEFT JOIN threads t ON t.id=s.thread_id AND t.doc_id=d.id AND t.owner=n.owner
    WHERE n.owner=? AND COALESCE(d.course,s.project,'')=?
    ORDER BY n.number, (d.id IS NULL OR COALESCE(s.page,t.page,0)<1),d.id,page,s.source_key`,
    )
    .bind(owner, course)
    .all<SyncNote & { number: number; docId: string; threadId?: string }>();
  const notes = new Map<string, SyncNote & {number:number}>();
  for (const row of rows.results) {
    if (!notes.has(row.id))
      notes.set(row.id, {
        ...row,
        course,
        filename: obsidianFilename(row.number, row.title),
        page: row.docId && row.page > 0 ? row.page : 0,
        deepLink: row.docId && row.page > 0 ? buildStudyDeepLink(row, origin) : origin + '/#notebook',
      });
  }
  return notes;
}
async function exportFiles(ctx: SyncContext, course: string, notes: Map<string, SyncNote & {number:number}>) {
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
  const byNumber = new Map([...notes.values()].map(note => [note.number, note]));
  const files = await Promise.all(
    [...notes.values()].map(async (note) => {
      const links = new Set<string>();
      for (const match of note.body.matchAll(/\[\[#(\d+)\]\]/g)) {
        const target = byNumber.get(Number(match[1]));
        if (target) links.add(target.filename.slice(0, -3) + '|#' + match[1]);
      }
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
  if (path !== '/users/me' && path !== '/search' && !/^\/(pages|blocks)(\/[\w-]+)*(\?.*)?$/.test(path)) {
    throw new SyncError('Invalid Notion path');
  }
  const response = await send('https://api.notion.com/v1' + path, {
    method: 'GET',
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: 'Bearer ' + token,
      'Notion-Version': '2022-06-28',
      'Content-Type': 'application/json',
    },
  });
  if (response.status === 401) throw new SyncError('Notion 授权失败，请重新授权或检查密钥。', 401);
  if (!response.ok) throw new SyncError('Notion HTTP ' + response.status, 502);
  return response.json<{
    id: string;
    name?: string;
    bot?: { workspace_name?: string };
    properties?: { title?: { title: { plain_text: string }[] } };
    results: NotionBlock[];
    has_more: boolean;
    next_cursor?: string;
  }>();
}
type NotionInput = Omit<z.infer<typeof notionSchema>, 'token'> & { token: string };
async function syncPage(
  ctx: SyncContext,
  input: NotionInput,
  note: SyncNote,
  cursor: Cursor | undefined,
  now: number,
  checkpoint: (cursor: Cursor) => Promise<void>,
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
    if (blocks.length > initial.length) {
      await checkpoint({ ...await snapshot(page.id, notionBlocksToMarkdown(initial)), pending: true });
    }
    for (let i = 100; i < blocks.length; i += 100) {
      await call('/blocks/' + page.id + '/children', 'PATCH', { children: blocks.slice(i, i + 100) });
    }
    return { direction: 'push', cursor: await snapshot(page.id, notionBlocksToMarkdown(blocks)) };
  }
  const pageId = cursor.pageId;
  const localChanged = note.revision !== cursor.revision;
  if (input.action === 'push' && !localChanged && !cursor.pending) return;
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
  // A lost PATCH response can leave more blocks on Notion than we acknowledged.
  // Resume only from an exact prefix of the original upload, never pull a partial page.
  if (cursor.pending) {
    if (input.action === 'pull' || localChanged || remoteTitle !== cursor.title ||
        remote.length > blocks.length || body !== notionBlocksToMarkdown(blocks.slice(0, remote.length)))
      throw new SyncError('Incomplete Notion upload. Reconcile edits before retrying.', 409);
    for (let i = remote.length; i < blocks.length; i += 100)
      await call('/blocks/' + pageId + '/children', 'PATCH', { children: blocks.slice(i, i + 100) });
    return { direction: 'push', cursor: await snapshot(pageId, notionBlocksToMarkdown(blocks)) };
  }
  const bodyChanged = (await digest(body)) !== cursor.hash;
  if (bodyChanged || remoteTitle !== cursor.title) {
    if (localChanged || input.action === 'push')
      throw new SyncError('Remote edits detected. Reconcile before pushing.', 409);
    if (body.length > 250000 || remoteTitle.length > 120) throw new SyncError('Note too long');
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
  if (!isObsidian && !read) {
    const rawNotion = parsed.data as z.infer<typeof notionSchema>;
    let resolvedToken = rawNotion.token;
    if (!resolvedToken) {
      const savedConn = await loadSyncConnection(ctx, 'notion');
      if (!savedConn) throw new SyncError('请先授权连接 Notion 工作区。', 401);
      resolvedToken = savedConn.token;
    }
    const input: NotionInput = { ...rawNotion, token: resolvedToken };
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
      const save = async (noteId: string, cursor: Cursor) => {
        cursors.set(noteId, cursor);
        const saved = await db
          .prepare(
            `UPDATE external_sync_links SET note_mappings_json=?,last_synced_at=CASE WHEN ? THEN last_synced_at ELSE ? END,updated_at=?,
          config_json=json_set(config_json,'$.expires',?) WHERE owner=? AND course=? AND provider=? AND json_extract(config_json,'$.lease')=?`,
          )
          .bind(JSON.stringify(Object.fromEntries(cursors)), cursor.pending ? 1 : 0, now, now, deadline(), owner, course, provider, lease)
          .run();
        if (!changed(saved)) throw new SyncError('Sync lease expired', 409);
      };
      for (const note of notes.values()) {
        if (input.noteId && input.noteId !== note.id) continue;
        const result = await syncPage(ctx, input, note, cursors.get(note.id), now, cursor => save(note.id, cursor));
        if (!result) continue;
        await save(note.id, result.cursor);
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
  const { action, files, markdown } = parsed.data as z.infer<typeof obsidianSchema>;
  if (read || action === 'export') return exportFiles(ctx, course, notes);
  const inputs = files ?? (markdown ? [{ markdown }] : []);
  if (!inputs.length) throw new SyncError('Missing Markdown');
  const changes = new Map<SyncNote, ReturnType<typeof parseObsidianMarkdownUpdate>>();
  const seen = new Set<string>();
  for (const file of inputs) {
    let update;
    try {
      update = parseObsidianMarkdownUpdate(file.markdown);
    } catch {
      throw new SyncError('Invalid Obsidian document');
    }
    const note = notes.get(update.noteId);
    if (!note || update.course !== course) throw new SyncError('Unknown note', 404);
    if (update.body.length > 250000) throw new SyncError('Note too long');
    if (seen.has(note.id)) throw new SyncError('Duplicate note ' + note.filename, 409);
    seen.add(note.id);
    if ((await contentHash(note.title, note.body)) === (await contentHash(update.title, update.body))) continue;
    if (update.revision !== note.revision) throw new SyncError('Conflicting note ' + note.filename, 409);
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

type ConnectionRow = {
  workspace_name: string;
  workspace_icon: string | null;
  token_enc: string;
  default_target_id: string | null;
  default_target_title: string | null;
  updated_at: number;
};

type NotionConnection = {
  workspaceName: string;
  workspaceIcon?: string;
  token: string;
  defaultTargetId?: string;
  defaultTargetTitle?: string;
};

function notionOAuthCredentials(ctx: SyncContext) {
  const clientId = typeof ctx.env?.NOTION_OAUTH_CLIENT_ID === 'string' ? ctx.env.NOTION_OAUTH_CLIENT_ID.trim() : '';
  const clientSecret =
    typeof ctx.env?.NOTION_OAUTH_CLIENT_SECRET === 'string' ? ctx.env.NOTION_OAUTH_CLIENT_SECRET.trim() : '';
  return { clientId, clientSecret, configured: Boolean(clientId && clientSecret) };
}

async function saveSyncConnection(
  ctx: SyncContext,
  provider: 'notion',
  conn: NotionConnection,
) {
  const encoded = new TextDecoder().decode(await encodeVaultBytes({ token: conn.token }, ctx.vaultSecrets));
  const now = Date.now();
  await ctx.db
    .prepare(
      `INSERT INTO external_sync_connections
        (owner, provider, workspace_name, workspace_icon, token_enc, default_target_id, default_target_title, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(owner, provider) DO UPDATE SET
        workspace_name=excluded.workspace_name,
        workspace_icon=excluded.workspace_icon,
        token_enc=excluded.token_enc,
        default_target_id=COALESCE(excluded.default_target_id, external_sync_connections.default_target_id),
        default_target_title=COALESCE(excluded.default_target_title, external_sync_connections.default_target_title),
        updated_at=excluded.updated_at`,
    )
    .bind(
      ctx.owner,
      provider,
      conn.workspaceName,
      conn.workspaceIcon ?? null,
      encoded,
      conn.defaultTargetId ?? null,
      conn.defaultTargetTitle ?? null,
      now,
    )
    .run();
}

async function loadSyncConnection(ctx: SyncContext, provider: 'notion'): Promise<NotionConnection | null> {
  const row = await ctx.db
    .prepare('SELECT * FROM external_sync_connections WHERE owner=? AND provider=?')
    .bind(ctx.owner, provider)
    .first<ConnectionRow>();
  if (!row) return null;
  try {
    const { raw } = await decodeVaultBytes(new TextEncoder().encode(row.token_enc), ctx.vaultSecrets);
    const token =
      raw && typeof raw === 'object' && typeof (raw as { token?: unknown }).token === 'string'
        ? (raw as { token: string }).token
        : '';
    if (!token) throw new Error('Invalid stored credential');
    return {
      workspaceName: row.workspace_name || 'Notion',
      ...(row.workspace_icon ? { workspaceIcon: row.workspace_icon } : {}),
      token,
      ...(row.default_target_id ? { defaultTargetId: row.default_target_id } : {}),
      ...(row.default_target_title ? { defaultTargetTitle: row.default_target_title } : {}),
    };
  } catch {
    throw new SyncError('Notion 凭据解密失败，请重新授权。', 500);
  }
}

async function listNotionPages(token: string, send: Send = fetch): Promise<Array<{ id: string; title: string; url?: string }>> {
  const res = await notionRequest(
    token,
    '/search',
    {
      method: 'POST',
      body: JSON.stringify({
        filter: { property: 'object', value: 'page' },
        sort: { direction: 'descending', timestamp: 'last_edited_time' },
        page_size: 30,
      }),
    },
    send,
  );
  const rawResults = (res.results ?? []) as unknown as Array<{
    id?: string;
    url?: string;
    properties?: Record<string, { type?: string; title?: Array<{ plain_text?: string }> }>;
  }>;
  return rawResults
    .filter((item) => typeof item.id === 'string' && item.id)
    .map((item) => {
      let title = '';
      for (const prop of Object.values(item.properties ?? {})) {
        if (prop?.type === 'title' && Array.isArray(prop.title)) {
          title = prop.title.map((t) => t.plain_text ?? '').join('').trim();
          if (title) break;
        }
      }
      return {
        id: item.id!,
        title: title || '未命名 Notion 页面',
        ...(item.url ? { url: item.url } : {}),
      };
    });
}

async function handleNotionSubroute(request: Request, sub: string[], ctx: SyncContext): Promise<Response> {
  const oauth = notionOAuthCredentials(ctx);
  const action = sub.join('/');

  if (action === 'status' && request.method === 'GET') {
    const conn = await loadSyncConnection(ctx, 'notion');
    return json({
      oauthConfigured: oauth.configured,
      connected: Boolean(conn),
      workspaceName: conn?.workspaceName ?? '',
      workspaceIcon: conn?.workspaceIcon ?? '',
      defaultTargetId: conn?.defaultTargetId ?? '',
      defaultTargetTitle: conn?.defaultTargetTitle ?? '',
    });
  }

  if (action === 'pages' && request.method === 'GET') {
    const conn = await loadSyncConnection(ctx, 'notion');
    if (!conn) throw new SyncError('尚未连接 Notion，请先授权。', 401);
    const pages = await listNotionPages(conn.token, ctx.fetchImpl);
    return json({ pages, workspaceName: conn.workspaceName });
  }

  if (action === 'connect' && request.method === 'POST') {
    const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    if (!token) throw new SyncError('请输入有效的 Notion 授权密钥。', 400);
    const me = await notionRequest(token, '/users/me', {}, ctx.fetchImpl);
    const pages = await listNotionPages(token, ctx.fetchImpl);
    const workspaceName = me.bot?.workspace_name || me.name || 'Notion Workspace';
    await saveSyncConnection(ctx, 'notion', {
      workspaceName,
      token,
      defaultTargetId: pages[0]?.id,
      defaultTargetTitle: pages[0]?.title,
    });
    return json({ connected: true, workspaceName, pages });
  }

  if (action === 'disconnect' && (request.method === 'POST' || request.method === 'DELETE')) {
    await ctx.db
      .prepare('DELETE FROM external_sync_connections WHERE owner=? AND provider=?')
      .bind(ctx.owner, 'notion')
      .run();
    return json({ disconnected: true });
  }

  if (action === 'oauth/start' && request.method === 'GET') {
    if (!oauth.configured) {
      return json({ error: '服务端尚未配置 Notion OAuth 应用凭据。', code: 'notion_oauth_unconfigured' }, 503);
    }
    const state = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '').slice(0, 12);
    const returnTo = new URL(request.url).searchParams.get('returnTo') || '/#reader';
    const safeReturn = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/#reader';
    await ctx.db
      .prepare('INSERT INTO external_oauth_states(state, owner, provider, return_to, expires_at) VALUES(?,?,?,?,?)')
      .bind(state, ctx.owner, 'notion', safeReturn, Date.now() + 10 * 60 * 1000)
      .run();
    const redirectUri = `${ctx.origin.replace(/\/+$/, '')}/api/study/sync/notion/oauth/callback`;
    const authUrl = new URL('https://api.notion.com/v1/oauth/authorize');
    authUrl.searchParams.set('client_id', oauth.clientId);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('owner', 'user');
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('state', state);
    return Response.redirect(authUrl.toString(), 302);
  }

  if (action === 'oauth/callback' && request.method === 'GET') {
    if (!oauth.configured) return Response.redirect(`${ctx.origin}/#reader`, 302);
    const url = new URL(request.url);
    const code = url.searchParams.get('code') ?? '';
    const state = url.searchParams.get('state') ?? '';
    const oauthErr = url.searchParams.get('error');
    if (oauthErr || !code || !state) {
      return Response.redirect(`${ctx.origin}/?sync=notion_cancelled#reader`, 302);
    }
    const stored = await ctx.db
      .prepare('SELECT owner, return_to, expires_at FROM external_oauth_states WHERE state=? AND provider=?')
      .bind(state, 'notion')
      .first<{ owner: string; return_to: string; expires_at: number }>();
    await ctx.db.prepare('DELETE FROM external_oauth_states WHERE state=?').bind(state).run();
    if (!stored || stored.owner !== ctx.owner || stored.expires_at < Date.now()) {
      return Response.redirect(`${ctx.origin}/?sync=notion_expired#reader`, 302);
    }
    const redirectUri = `${ctx.origin.replace(/\/+$/, '')}/api/study/sync/notion/oauth/callback`;
    const basic = btoa(`${oauth.clientId}:${oauth.clientSecret}`);
    const send = ctx.fetchImpl ?? fetch;
    const tokenRes = await send('https://api.notion.com/v1/oauth/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    });
    if (!tokenRes.ok) {
      return Response.redirect(`${ctx.origin}/?sync=notion_failed#reader`, 302);
    }
    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      workspace_name?: string;
      workspace_icon?: string;
      duplicated_template_id?: string;
    };
    if (!tokenData.access_token) {
      return Response.redirect(`${ctx.origin}/?sync=notion_failed#reader`, 302);
    }
    await saveSyncConnection(ctx, 'notion', {
      workspaceName: tokenData.workspace_name || 'Notion Workspace',
      workspaceIcon: tokenData.workspace_icon,
      token: tokenData.access_token,
      defaultTargetId: tokenData.duplicated_template_id,
    });
    const dest = new URL(ctx.origin + stored.return_to);
    dest.searchParams.set('sync', 'notion_connected');
    return Response.redirect(dest, 302);
  }

  return json({ error: 'Not found' }, 404);
}

export async function handleExternalSync(request: Request, path: string[] | string, ctx: SyncContext) {
  const segments = (Array.isArray(path) ? path : path.split('/')).filter(Boolean);
  const syncIdx = segments.indexOf('sync');
  const rest = syncIdx >= 0 ? segments.slice(syncIdx + 1) : segments;
  const provider = rest[0];
  if (provider !== 'obsidian' && provider !== 'notion') return json({ error: 'Unknown provider' }, 404);
  try {
    if (provider === 'notion' && rest.length > 1) {
      return await handleNotionSubroute(request, rest.slice(1), ctx);
    }
    return json(await executeSync(request, provider, ctx));
  } catch (error) {
    if (error instanceof SyncError) return json({ error: error.message }, error.status);
    if (error instanceof RangeError) return json({ error: error.message }, 400);
    throw error;
  }
}
