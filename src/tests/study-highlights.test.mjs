import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleStudy } from '../server/study-service.ts';
import {
  HIGHLIGHT_COLORS,
  highlightBounds,
  hitTestHighlights,
} from '../lib/highlights-model.ts';
import { mergeSelectionRects, rectsBounds } from '../components/reader-geometry.ts';
import { parseWorkspaceRoute, workspaceRouteUrl } from '../lib/workspace-route.ts';
import { applyMigrations } from './sqlite-migrations.mjs';

function setup({ preMigration = false, to } = {}) {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys = ON');
  applyMigrations(sql, preMigration ? { to: 10 } : { to });

  const db = {
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
    prepare(query) {
      let values = [];
      return {
        bind(...v) {
          values = v;
          return this;
        },
        async all() {
          return { results: sql.prepare(query).all(...values) };
        },
        async first() {
          return sql.prepare(query).get(...values) ?? null;
        },
        async run() {
          return sql.prepare(query).run(...values);
        },
      };
    },
  };

  const objects = new Map();
  const bucket = {
    async put(key, value) {
      objects.set(key, value instanceof Blob ? await value.arrayBuffer() : value);
      return { etag: 'local' };
    },
    async head(key) {
      const value = objects.get(key);
      return value ? { size: value.byteLength, etag: 'local', httpEtag: '"local"' } : null;
    },
    async get(key) {
      const value = objects.get(key);
      if (!value) return null;
      return {
        size: value.byteLength,
        etag: 'local',
        httpEtag: '"local"',
        body: value,
        async arrayBuffer() {
          return value instanceof ArrayBuffer ? value : value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
        },
      };
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
  };

  const ctx = {
    db,
    bucket,
    probe: async () => false,
    owner: 'alice',
    key: 'test-key',
    async answer() {
      return '讲解';
    },
  };

  const req = async (path, method = 'GET', value) => {
    const init = { method };
    if (value instanceof FormData) init.body = value;
    else if (value !== undefined) {
      init.body = JSON.stringify(value);
      init.headers = { 'content-type': 'application/json' };
    }
    const response = await handleStudy(
      new Request('https://test/api/study/' + path, init),
      path.split('?')[0].split('/'),
      ctx,
    );
    return {
      status: response.status,
      data: response.headers.get('content-type')?.includes('application/json')
        ? await response.json()
        : await response.text(),
    };
  };

  const createDoc = async (course = '信号处理', name = 'lecture.pdf') => {
    const form = new FormData();
    form.set('course', course);
    form.set('file', new File(['%PDF-1.7\ncontent'], name, { type: 'application/pdf' }));
    const res = await req('docs', 'POST', form);
    assert.equal(res.status, 200);
    return res.data.id;
  };

  const createThread = async (docId, page = 1, text = '奈奎斯特采样定理') => {
    const res = await req('threads', 'POST', { docId, page, text });
    assert.equal(res.status, 200);
    return res.data.id;
  };

  const createNote = async (docId, course = '信号处理', title = '采样笔记') => {
    const res = await req('notes', 'POST', {
      title,
      body: '核心结论',
      sources: [{ project: course, docId, page: 1 }],
    });
    assert.equal(res.status, 200);
    return res.data.note.id;
  };

  return { ctx, req, sql, createDoc, createThread, createNote };
}

test('highlights full CRUD lifecycle across all 5 colors, text and area kinds', async t => {
  const s = setup();
  t.after(() => s.sql.close());

  const docId = await s.createDoc();
  const threadId = await s.createThread(docId, 2);
  const noteId = await s.createNote(docId);

  const clientId = crypto.randomUUID();
  const created = await s.req('highlights', 'POST', {
    id: clientId,
    docId,
    page: 2,
    kind: 'text',
    color: 'amber',
    quote: '采样频率必须大于信号最高频率的两倍',
    prefix: '根据定理，',
    suffix: '否则会发生混叠。',
    rects: [
      [0.1, 0.2, 0.75, 0.03],
      [0.1, 0.24, 0.42, 0.03],
    ],
    annotation: '考试重点',
    threadId,
    noteId,
  });
  assert.equal(created.status, 200);
  assert.equal(created.data.highlight.id, clientId);
  assert.equal(created.data.highlight.color, 'amber');
  assert.equal(created.data.highlight.kind, 'text');
  assert.equal(created.data.highlight.rects.length, 2);
  assert.equal(created.data.highlight.threadId, threadId);
  assert.equal(created.data.highlight.noteId, noteId);
  assert.equal(created.data.highlight.annotation, '考试重点');

  // Idempotent replay with same client UUID returns the same highlight.
  const replay = await s.req('highlights', 'POST', {
    id: clientId,
    docId,
    page: 2,
    kind: 'text',
    color: 'amber',
    quote: '采样频率必须大于信号最高频率的两倍',
    prefix: '根据定理，',
    suffix: '否则会发生混叠。',
    rects: [
      [0.1, 0.2, 0.75, 0.03],
      [0.1, 0.24, 0.42, 0.03],
    ],
    annotation: '考试重点',
    threadId,
    noteId,
  });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data.highlight, created.data.highlight);

  // Conflicting payload on same client UUID returns 409.
  const conflict = await s.req('highlights', 'POST', {
    id: clientId,
    docId,
    page: 2,
    color: 'coral',
    rects: [[0.1, 0.2, 0.5, 0.03]],
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.code, 'highlight_exists');

  // Create area highlights for remaining semantic colors.
  for (const [idx, color] of HIGHLIGHT_COLORS.slice(1).entries()) {
    const res = await s.req('highlights', 'POST', {
      docId,
      page: idx + 3,
      kind: 'area',
      color,
      rects: [[0.15, 0.25, 0.4, 0.3]],
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.highlight.color, color);
    assert.equal(res.data.highlight.kind, 'area');
  }

  // List filtered by docId and by docId + page.
  const allForDoc = await s.req(`highlights?docId=${encodeURIComponent(docId)}`);
  assert.equal(allForDoc.status, 200);
  assert.equal(allForDoc.data.highlights.length, 5);

  const page2 = await s.req(`highlights?docId=${encodeURIComponent(docId)}&page=2`);
  assert.equal(page2.status, 200);
  assert.equal(page2.data.highlights.length, 1);
  assert.equal(page2.data.highlights[0].id, clientId);

  // PATCH updates color, annotation, rects, and unlinks threadId/noteId via null.
  const patched = await s.req(`highlights/${clientId}`, 'PATCH', {
    color: 'sky',
    annotation: '已补充推导过程',
    rects: [[0.12, 0.21, 0.65, 0.035]],
    threadId: null,
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.highlight.color, 'sky');
  assert.equal(patched.data.highlight.annotation, '已补充推导过程');
  assert.equal(patched.data.highlight.threadId, undefined);
  assert.equal(patched.data.highlight.noteId, noteId);
  assert.deepEqual(patched.data.highlight.rects, [[0.12, 0.21, 0.65, 0.035]]);

  // POST /:id alias also works and clears annotation/noteId via null.
  const posted = await s.req(`highlights/${clientId}`, 'POST', {
    color: 'lavender',
    annotation: null,
    noteId: null,
  });
  assert.equal(posted.status, 200);
  assert.equal(posted.data.highlight.color, 'lavender');
  assert.equal(posted.data.highlight.annotation, undefined);
  assert.equal(posted.data.highlight.noteId, undefined);

  // DELETE removes highlight and second DELETE returns 404.
  const deleted = await s.req(`highlights/${clientId}`, 'DELETE');
  assert.equal(deleted.status, 200);
  assert.deepEqual(deleted.data, { ok: true });
  assert.equal((await s.req(`highlights/${clientId}`, 'DELETE')).status, 404);
  assert.equal((await s.req(`highlights/${clientId}`, 'GET')).status, 404);
});

test('highlights enforce strict owner isolation and FK/document ownership', async t => {
  const s = setup();
  t.after(() => s.sql.close());

  const aliceDoc1 = await s.createDoc('信号处理', 'a1.pdf');
  const aliceDoc2 = await s.createDoc('信号处理', 'a2.pdf');
  const aliceThreadDoc1 = await s.createThread(aliceDoc1, 1);
  const aliceThreadDoc2 = await s.createThread(aliceDoc2, 1);
  const aliceNote = await s.createNote(aliceDoc1);

  s.ctx.owner = 'bob';
  const bobDoc = await s.createDoc('信号处理', 'b1.pdf');
  const bobThread = await s.createThread(bobDoc, 1);
  const bobNote = await s.createNote(bobDoc);

  // Bob cannot create a highlight on Alice's document.
  const bobOnAliceDoc = await s.req('highlights', 'POST', {
    docId: aliceDoc1,
    page: 1,
    rects: [[0.1, 0.1, 0.3, 0.05]],
  });
  assert.equal(bobOnAliceDoc.status, 404);

  // Alice creates a valid highlight.
  s.ctx.owner = 'alice';
  const hId = crypto.randomUUID();
  const created = await s.req('highlights', 'POST', {
    id: hId,
    docId: aliceDoc1,
    page: 1,
    rects: [[0.1, 0.1, 0.3, 0.05]],
    threadId: aliceThreadDoc1,
    noteId: aliceNote,
  });
  assert.equal(created.status, 200);

  // Cross-document threadId is rejected on both create and patch.
  const crossDocCreate = await s.req('highlights', 'POST', {
    docId: aliceDoc1,
    page: 1,
    rects: [[0.2, 0.2, 0.3, 0.05]],
    threadId: aliceThreadDoc2,
  });
  assert.equal(crossDocCreate.status, 400);

  const crossDocPatch = await s.req(`highlights/${hId}`, 'PATCH', {
    threadId: aliceThreadDoc2,
  });
  assert.equal(crossDocPatch.status, 400);

  // Alice cannot attach Bob's thread or Bob's note.
  assert.equal((await s.req(`highlights/${hId}`, 'PATCH', { threadId: bobThread })).status, 404);
  assert.equal((await s.req(`highlights/${hId}`, 'PATCH', { noteId: bobNote })).status, 404);

  // Bob cannot see, read, update, overwrite by UUID, or delete Alice's highlight.
  s.ctx.owner = 'bob';
  assert.deepEqual((await s.req('highlights')).data.highlights, []);
  assert.deepEqual((await s.req(`highlights?docId=${encodeURIComponent(aliceDoc1)}`)).data.highlights, []);
  assert.equal((await s.req(`highlights/${hId}`)).status, 404);
  assert.equal((await s.req(`highlights/${hId}`, 'PATCH', { color: 'coral' })).status, 404);
  assert.equal((await s.req(`highlights/${hId}`, 'DELETE')).status, 404);
  const bobReuseUuid = await s.req('highlights', 'POST', {
    id: hId,
    docId: bobDoc,
    page: 1,
    rects: [[0.1, 0.1, 0.3, 0.05]],
  });
  assert.equal(bobReuseUuid.status, 409);
  assert.equal(bobReuseUuid.data.code, 'highlight_exists');

  // Deleting thread preserves highlight with threadId cleared; deleting doc deletes highlights.
  s.ctx.owner = 'alice';
  assert.equal((await s.req(`threads/${aliceThreadDoc1}`, 'DELETE')).status, 200);
  const afterThreadDelete = await s.req(`highlights/${hId}`);
  assert.equal(afterThreadDelete.status, 200);
  assert.equal(afterThreadDelete.data.highlight.threadId, undefined);

  assert.equal((await s.req(`docs/${aliceDoc1}`, 'DELETE')).status, 200);
  assert.equal((await s.req(`highlights/${hId}`)).status, 404);
});

test('highlights validate rects, colors, kinds, page and text length bounds', async t => {
  const s = setup();
  t.after(() => s.sql.close());
  const docId = await s.createDoc();

  const cases = [
    { docId, page: 0, rects: [[0.1, 0.1, 0.2, 0.05]] },
    { docId, page: 1, rects: [] },
    { docId, page: 1, rects: Array.from({ length: 65 }, (_, i) => [0.05, i * 0.01, 0.2, 0.008]) },
    { docId, page: 1, rects: [[-0.1, 0.1, 0.2, 0.05]] },
    { docId, page: 1, rects: [[0.8, 0.1, 0.3, 0.05]] },
    { docId, page: 1, rects: [[0.1, 0.1, 0, 0.05]] },
    { docId, page: 1, color: 'neon', rects: [[0.1, 0.1, 0.2, 0.05]] },
    { docId, page: 1, kind: 'polygon', rects: [[0.1, 0.1, 0.2, 0.05]] },
    { id: 'not-a-uuid', docId, page: 1, rects: [[0.1, 0.1, 0.2, 0.05]] },
    { docId, page: 1, rects: [[0.1, 0.1, 0.2, 0.05]], quote: 'x'.repeat(4001) },
    { docId, page: 1, rects: [[0.1, 0.1, 0.2, 0.05]], prefix: 'x'.repeat(121) },
    { docId, page: 1, rects: [[0.1, 0.1, 0.2, 0.05]], suffix: 'x'.repeat(121) },
    { docId, page: 1, rects: [[0.1, 0.1, 0.2, 0.05]], annotation: 'x'.repeat(4001) },
  ];

  for (const payload of cases) {
    const res = await s.req('highlights', 'POST', payload);
    assert.equal(res.status, 400, `expected 400 for payload ${JSON.stringify(payload).slice(0, 120)}`);
  }

  assert.equal((await s.req('highlights?page=abc')).status, 400);
  assert.equal((await s.req('highlights?page=0')).status, 400);
});

test('pre-migration database returns 503 schema_migration_required on highlight routes', async t => {
  const s = setup({ preMigration: true });
  t.after(() => s.sql.close());

  const docId = await s.createDoc();
  const id = crypto.randomUUID();

  const getRes = await s.req(`highlights?docId=${encodeURIComponent(docId)}`);
  assert.equal(getRes.status, 503);
  assert.equal(getRes.data.code, 'schema_migration_required');

  const postRes = await s.req('highlights', 'POST', {
    id,
    docId,
    page: 1,
    rects: [[0.1, 0.1, 0.3, 0.05]],
  });
  assert.equal(postRes.status, 503);
  assert.equal(postRes.data.code, 'schema_migration_required');

  const patchRes = await s.req(`highlights/${id}`, 'PATCH', { color: 'sage' });
  assert.equal(patchRes.status, 503);
  assert.equal(patchRes.data.code, 'schema_migration_required');

  const delRes = await s.req(`highlights/${id}`, 'DELETE');
  assert.equal(delRes.status, 503);
  assert.equal(delRes.data.code, 'schema_migration_required');
});

test('mergeSelectionRects merges same-line runs, strips wrappers/zero-area, keeps columns & caps at 64', () => {
  const pageBox = { left: 100, top: 50, width: 1000, height: 1000 };
  const box = (l, t, w, h) => ({ left: 100 + l, top: 50 + t, right: 100 + l + w, bottom: 50 + t + h, width: w, height: h });

  // Multi-line selection with adjacent words, overlapping spans, zero-area noise, and a multi-line wrapper rect.
  const rects = mergeSelectionRects([
    box(80, 100, 620, 70), // multi-line wrapper box that encloses line 1 & line 2
    box(100, 100, 0, 20),  // zero-width noise
    box(100, 100, 1, 20),  // tiny sub-1.5px noise
    box(100, 102, 120, 20), // line 1 word 1
    box(228, 103, 150, 20), // line 1 word 2 (8px space -> merged!)
    box(370, 102, 110, 20), // line 1 word 3 (overlaps word 2 -> merged!)
    box(100, 140, 200, 20), // line 2 word 1
    box(308, 140, 180, 20), // line 2 word 2
  ], pageBox);

  assert.equal(rects.length, 2);
  assert.deepEqual(rects[0], [0.1, 0.102, 0.38, 0.021]);
  assert.deepEqual(rects[1], [0.1, 0.14, 0.388, 0.02]);

  const bounds = rectsBounds(rects);
  assert.deepEqual(bounds, [0.1, 0.102, 0.388, 0.058]);

  // Two-column layout: wide horizontal gutter (100px = 0.10) must NOT merge across columns.
  const columns = mergeSelectionRects([
    box(80, 200, 320, 20),
    box(520, 200, 320, 20),
  ], pageBox);
  assert.equal(columns.length, 2);

  // Cap at 64 rects even when 80 distinct lines are passed.
  const eightyLines = Array.from({ length: 80 }, (_, i) => box(50, i * 12, 400, 8));
  const capped = mergeSelectionRects(eightyLines, pageBox);
  assert.equal(capped.length, 64);
  for (const [x, y, w, h] of capped) {
    assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 && y + h <= 1);
  }
});

test('hitTestHighlights and highlightBounds resolve nested highlights cleanly', () => {
  const outer = {
    id: 'h-outer',
    docId: 'd1',
    page: 1,
    kind: 'area',
    color: 'sky',
    rects: [[0.1, 0.1, 0.5, 0.4]],
    createdAt: 1,
    updatedAt: 1,
  };
  const inner = {
    id: 'h-inner',
    docId: 'd1',
    page: 1,
    kind: 'text',
    color: 'amber',
    rects: [[0.15, 0.2, 0.2, 0.03]],
    createdAt: 2,
    updatedAt: 2,
  };
  assert.equal(hitTestHighlights([outer, inner], 0.2, 0.21)?.id, 'h-inner');
  assert.equal(hitTestHighlights([outer, inner], 0.5, 0.45)?.id, 'h-outer');
  assert.equal(hitTestHighlights([outer, inner], 0.9, 0.9), undefined);
  assert.deepEqual(highlightBounds([[0.1, 0.2, 0.3, 0.05], [0.1, 0.3, 0.5, 0.05]]), [0.1, 0.2, 0.5, 0.15]);
});

test('workspace route supports optional ?highlight=<id> while ignoring hostile values', () => {
  const route = parseWorkspaceRoute('?document=doc-1&discussion=t-2&page=4&highlight=hl-9a8b');
  assert.deepEqual(route, { document: 'doc-1', discussion: 't-2', page: 4, highlight: 'hl-9a8b' });

  const url = workspaceRouteUrl({ pathname: '/', hash: '#reader' }, route);
  assert.match(url, /document=doc-1/);
  assert.match(url, /thread=t-2/);
  assert.match(url, /page=4/);
  assert.match(url, /highlight=hl-9a8b/);
  assert.deepEqual(parseWorkspaceRoute(url.split('?')[1]), route);

  // Without highlight param, existing route object shape is unchanged.
  assert.deepEqual(parseWorkspaceRoute('?document=doc-1&page=2'), { document: 'doc-1', page: 2 });

  // Hostile or overly long highlight param is ignored.
  assert.deepEqual(
    parseWorkspaceRoute('?document=doc-1&highlight=' + encodeURIComponent('<script>alert(1)</script>')),
    { document: 'doc-1' },
  );
  assert.deepEqual(
    parseWorkspaceRoute('?document=doc-1&highlight=' + 'a'.repeat(101)),
    { document: 'doc-1' },
  );
});

test('highlights persist and update Obsidian pen styles (penType, strokeWidth, 8-color palette, freehand points)', async t => {
  const s = setup();
  t.after(() => s.sql.close());
  const docId = await s.createDoc();

  const created = await s.req('highlights', 'POST', {
    docId,
    page: 1,
    kind: 'area',
    color: 'amber',
    style: {
      penType: 'freehand',
      strokeWidth: 'thick',
      paletteColor: 'terracotta',
      points: [[0.1, 0.2], [0.25, 0.28], [0.4, 0.35]],
    },
    rects: [[0.09, 0.19, 0.32, 0.17]],
  });
  assert.equal(created.status, 200);
  assert.equal(created.data.highlight.style?.penType, 'freehand');
  assert.equal(created.data.highlight.style?.strokeWidth, 'thick');
  assert.equal(created.data.highlight.style?.paletteColor, 'terracotta');
  assert.equal(created.data.highlight.style?.points?.length, 3);

  const patched = await s.req(`highlights/${created.data.highlight.id}`, 'PATCH', {
    style: { penType: 'squiggly', strokeWidth: 'thin', paletteColor: 'teal' },
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.highlight.style?.penType, 'squiggly');
  assert.equal(patched.data.highlight.style?.strokeWidth, 'thin');
  assert.equal(patched.data.highlight.style?.paletteColor, 'teal');
});

test('concurrent highlight patches merge disjoint fields and reject stale writes to the same field', async t => {
  const s = setup();
  t.after(() => s.sql.close());
  const docId = await s.createDoc();
  const id = crypto.randomUUID();
  const payload = { id, docId, page: 2, rects: [[0, 0, 0.5, 0.1]] };
  const path = 'highlights/' + id;
  assert.equal((await s.req('highlights', 'POST', payload)).status, 200);
  const patch = value => s.req(path, 'PATCH', value);
  const edits = await Promise.all([patch({ annotation: 'new' }), patch({ color: 'sky' })]);
  assert.deepEqual(edits.map(r => r.status), [200, 200]);
  const { data: { highlight } } = await s.req(path);
  assert.equal(highlight.annotation, 'new');
  assert.equal(highlight.color, 'sky');

  const writes = await Promise.all([patch({ annotation: null }), patch({ annotation: 'other' })]);
  assert.deepEqual(writes.map(r => r.status).sort(), [200, 409]);
  assert.equal(writes.find(r => r.status === 409).data.code, 'highlight_conflict');
  const winner = writes.find(r => r.status === 200).data.highlight;
  assert.equal((await s.req(path)).data.highlight.annotation, winner.annotation);
});

test('highlight create retries record one friction event for the owned course and page', async t => {
  const s = setup();
  t.after(() => s.sql.close());
  const docId = await s.createDoc();
  const id = crypto.randomUUID();
  const payload = { id, docId, course: 'other', page: 3, rects: [[0, 0, 0.5, 0.1]] };
  for (let i = 0; i < 2; i++) assert.equal((await s.req('highlights', 'POST', payload)).status, 200);
  const events = s.sql.prepare("SELECT * FROM memory_signal_events WHERE source_kind='highlight'").all();
  assert.equal(events.length, 1);
  const [event] = events;
  assert.equal(event.owner, 'alice');
  assert.equal(event.course, '信号处理');
  assert.equal(event.doc_id, docId);
  assert.equal(event.page, 3);
  assert.equal(event.outcome, 'friction');
  assert.equal(event.dedupe_key, 'highlight:' + id);
});

test('0015 accepts highlights and patches base fields before style_json and memory tables exist', async t => {
  const s = setup({ to: 16 });
  t.after(() => s.sql.close());
  const docId = await s.createDoc();
  const style = { penType: 'underline', strokeWidth: 'medium', color: 'sky' };
  const created = await s.req('highlights', 'POST', { docId, page: 1, rects: [[0, 0, 0.5, 0.1]], style });
  assert.equal(created.status, 200);
  const saved = await s.req('highlights/' + created.data.highlight.id, 'PATCH', { annotation: 'legacy', style });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.highlight.annotation, 'legacy');
  assert.equal(saved.data.highlight.style, undefined);
});
