import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  buildNoteGraph,
  collectClusterPracticeTopicKeys,
  layoutNoteGraph,
  makeGraphEnrichTask,
  parseGraphEnrichOutput,
} from '../lib/note-graph.ts';
import {
  makeNoteSynthesisTask,
  parseNoteSynthesisOutput,
  stripLatexForTagging,
  synthesizeNoteDeterministic,
} from '../lib/note-synthesis.ts';
import { extractNoteFlashcardPairs } from '../lib/flashcards-model.ts';
import { noteExcerpt } from '../lib/notebook-model.ts';
import { handleStudy } from '../server/study-service.ts';
import { applyMigrations } from './sqlite-migrations.mjs';

function makeDb({ toMigration } = {}) {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  applyMigrations(sql, toMigration ? { to: toMigration } : undefined);
  const db = {
    prepare(query) {
      let values = [];
      return {
        bind(...bindings) { values = bindings; return this; },
        async all() { return { results: sql.prepare(query).all(...values) }; },
        async first() { return sql.prepare(query).get(...values) ?? null; },
        async run() { return sql.prepare(query).run(...values); },
      };
    },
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
  };
  return { sql, db };
}

function setup({ toMigration, answer } = {}) {
  const { sql, db } = makeDb({ toMigration });
  const r2 = new Map();
  const bucket = {
    async get(key) {
      const value = r2.get(key);
      if (value === undefined) return null;
      return {
        httpEtag: '"etag-1"',
        async text() { return value; },
        async json() { return JSON.parse(value); },
      };
    },
    async put(key, value) { r2.set(key, typeof value === 'string' ? value : String(value)); },
    async delete(key) { r2.delete(key); },
  };
  const ctx = {
    db,
    bucket,
    owner: 'alice',
    key: 'test-site-key',
    async answer(input) {
      if (answer) return answer(input);
      throw Error('Unexpected model call');
    },
  };
  const req = async (path, method = 'GET', value) => {
    const response = await handleStudy(new Request(`https://test/api/study/${path}`, {
      method,
      ...(value === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) }),
    }), path.split('?')[0].split('/'), ctx);
    return { status: response.status, data: await response.json(), cache: response.headers.get('cache-control') };
  };
  const doc = (project = '信号与系统', name = `${project}.pdf`) => {
    const id = crypto.randomUUID();
    sql.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?,?)').run(id, ctx.owner, name, 'pdf', project, id, 100);
    return id;
  };
  const thread = (docId, page = 4, messages = [
    { role: 'user', content: '为什么采样率低于 2fm 会发生频谱混叠？', page, createdAt: 10 },
    { role: 'assistant', content: '根据奈奎斯特采样定理，当 $f_s < 2f_m$ 时，周期延拓的频谱发生重叠，低通滤波器无法分离原信号。' },
  ]) => {
    const id = crypto.randomUUID();
    sql.prepare('INSERT INTO threads(id,owner,doc_id,page,selection_text,messages,refs,created) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, ctx.owner, docId, page, '采样定理与混叠', JSON.stringify(messages), '[]', 100);
    return id;
  };
  const createNote = value => req('notes', 'POST', {
    id: crypto.randomUUID(),
    title: '未命名笔记',
    body: '笔记正文',
    sources: [],
    ...value,
  });
  return { sql, db, ctx, req, doc, thread, createNote };
}

test('buildNoteGraph detects all 4 deterministic Layer A signals, weakness levels, and merges Layer B edges', () => {
  const n1 = {
    id: 'n1', number: 1, title: '奈奎斯特采样定理',
    body: '采样频率 $f_s \\ge 2f_m$ 避免频谱混叠。详见 [[#002]] 与 [[傅里叶变换性质]]。\n\n## 核心要点\n- 奈奎斯特频率与频谱折叠',
    revision: 1, createdAt: 1, updatedAt: 100, origin: 'auto_refined',
    tags: ['奈奎斯特', '采样率', 'FFT'],
    sources: [{ key: 'thread-page:4:t1', project: '信号与系统', docId: 'd1', documentName: '采样与混叠.pdf', threadId: 't1', page: 4, available: true }],
  };
  const n2 = {
    id: 'n2', number: 2, title: '抗混叠滤波器设计',
    body: '在采样前通过低通滤波器限制最高截止频率，防止频谱混叠和频谱折叠现象。使用 FFT 观察混叠失真。',
    revision: 1, createdAt: 2, updatedAt: 110,
    tags: ['抗混叠', '采样率', 'FFT'],
    sources: [{ key: 'document-page:4:d1', project: '信号与系统', docId: 'd1', documentName: '采样与混叠.pdf', page: 4, available: true }],
  };
  const n3 = {
    id: 'n3', number: 3, title: '傅里叶变换性质',
    body: '时域卷积对应频域相乘，周期采样对应频域周期延拓。',
    revision: 1, createdAt: 3, updatedAt: 120,
    sources: [{ key: 'project:信号与系统', project: '信号与系统', available: true }],
  };
  const n4 = {
    id: 'n4', number: 4, title: '离散频谱分析与频谱折叠',
    body: '通过 FFT 分析采样率不足引起的频谱折叠与频谱混叠失真，比较汉宁窗与矩形窗的频谱泄漏。',
    revision: 1, createdAt: 4, updatedAt: 130,
    tags: ['FFT', '频谱折叠'],
    sources: [{ key: 'project:数字信号', project: '数字信号', available: true }],
  };
  const topicCards = [{
    key: 'nyquist',
    topic: '奈奎斯特采样定理',
    stage: 'review',
    count: 2,
    evidence: [
      { documentId: 'd1', threadId: 't1', file: '采样与混叠.pdf', page: 4, question: '为什么混叠', askedAt: 10, detail: '混淆 2fm 边界', kind: 'gap' },
      { documentId: 'd1', threadId: 't1', file: '采样与混叠.pdf', page: 4, question: '怎么选采样率', askedAt: 20, detail: '再次卡在截止频率', kind: 'gap' },
    ],
  }];
  const persistedEdges = [{
    id: 'edge-ai-1',
    sourceNoteId: 'n3',
    targetNoteId: 'n4',
    relation: 'prerequisite',
    label: '前置基础',
    rationale: '傅里叶周期延拓是理解离散频谱折叠的先修知识',
    weight: 84,
    origin: 'ai',
    createdAt: 50,
    updatedAt: 50,
  }];

  // Test object-style overload
  const graph = buildNoteGraph({ notes: [n1, n2, n3, n4], topicCards, persistedEdges });
  assert.equal(graph.nodes.length, 4);

  // Node 1 & Node 2 share thread/doc+page AND topic AND explicit link -> n1-n2 should be explicit_link with merged evidence
  const e12 = graph.edges.find(e => [e.sourceNoteId, e.targetNoteId].sort().join(':') === 'n1:n2');
  assert.ok(e12, 'expected edge between n1 and n2');
  assert.equal(e12.relation, 'explicit_link');
  assert.ok(e12.evidence.some(ev => ev.includes('#002')));
  assert.ok(e12.evidence.some(ev => ev.includes('第 4 页')));

  // Explicit title link [[傅里叶变换性质]] connects n1 -> n3
  const e13 = graph.edges.find(e => [e.sourceNoteId, e.targetNoteId].sort().join(':') === 'n1:n3');
  assert.ok(e13);
  assert.equal(e13.relation, 'explicit_link');

  // Concept similarity connects n2 <-> n4 (FFT, 频谱折叠, 频谱混叠, 采样率) across different projects!
  const e24 = graph.edges.find(e => [e.sourceNoteId, e.targetNoteId].sort().join(':') === 'n2:n4');
  assert.ok(e24, 'expected concept_similarity edge between n2 and n4');
  assert.equal(e24.relation, 'concept_similarity');
  assert.ok(e24.evidence.some(ev => ev.startsWith('共同概念：')));

  // Persisted AI edge connects n3 -> n4
  const e34 = graph.edges.find(e => [e.sourceNoteId, e.targetNoteId].sort().join(':') === 'n3:n4');
  assert.ok(e34);
  assert.equal(e34.id, 'edge-ai-1');
  assert.equal(e34.origin, 'ai');
  assert.equal(e34.relation, 'prerequisite');

  // Weakness level propagated from review TopicCard
  const node1 = graph.nodes.find(n => n.id === 'n1');
  assert.equal(node1.weaknessLevel, 'weak');
  assert.ok(node1.degree >= 2);

  // Positional overload + project filter
  const scoped = buildNoteGraph([n1, n2, n3, n4], { topics: topicCards, persistedEdges, project: '信号与系统' });
  assert.deepEqual(scoped.nodes.map(n => n.id).sort(), ['n1', 'n2', 'n3']);
  assert.ok(scoped.edges.every(e => e.sourceNoteId !== 'n4' && e.targetNoteId !== 'n4'));
});

test('layoutNoteGraph is strictly deterministic in force and radial modes and fast for 250 notes', () => {
  const notes = Array.from({ length: 12 }, (_, idx) => ({
    id: `note-${idx + 1}`,
    number: idx + 1,
    title: `概念笔记 ${idx + 1}`,
    body: idx > 0 ? `引用 [[#${String(idx).padStart(3, '0')}]]` : '基础概念',
    revision: 1, createdAt: idx, updatedAt: idx,
    sources: [{ key: `project:课程${idx % 3}`, project: `课程${idx % 3}`, available: true }],
  }));
  const graph = buildNoteGraph(notes);
  const runA = layoutNoteGraph(graph, { width: 960, height: 600, mode: 'force' });
  const runB = layoutNoteGraph(graph, { width: 960, height: 600, mode: 'force' });
  assert.deepEqual(runA, runB);

  const radialA = layoutNoteGraph(graph, { width: 960, height: 600, mode: 'radial', focusNoteId: 'note-5' });
  const radialB = layoutNoteGraph(graph, { width: 960, height: 600, mode: 'radial', centerId: 'note-5' });
  assert.deepEqual(radialA, radialB);
  assert.equal(radialA['note-5'].x, 480);
  assert.equal(radialA['note-5'].y, 300);

  // 250-note performance sanity test (< 120ms budget, typically < 25ms)
  const bigNodes = Array.from({ length: 250 }, (_, idx) => ({
    id: `big-${idx}`,
    number: idx + 1,
    title: `笔记 ${idx + 1}`,
    project: `P${idx % 6}`,
    summary: '',
    tags: [],
    sourceCount: 1,
    degree: 2,
    weaknessLevel: 'none',
    updatedAt: idx,
  }));
  const bigEdges = Array.from({ length: 300 }, (_, idx) => ({
    id: `e-${idx}`,
    sourceNoteId: `big-${idx % 250}`,
    targetNoteId: `big-${(idx * 7 + 3) % 250}`,
    relation: 'concept_similarity',
    label: '概念相似',
    weight: 50,
    origin: 'auto',
    evidence: ['共同概念：采样、滤波'],
  })).filter(e => e.sourceNoteId !== e.targetNoteId);
  const t0 = performance.now();
  const bigLayout = layoutNoteGraph({ nodes: bigNodes, edges: bigEdges }, { width: 1200, height: 800, mode: 'force' });
  const elapsed = performance.now() - t0;
  assert.equal(Object.keys(bigLayout).length, 250);
  assert.ok(elapsed < 200, `250-node force layout took ${elapsed.toFixed(1)}ms`);
});

test('synthesizeNoteDeterministic and parseNoteSynthesisOutput produce structured Markdown with anchors', () => {
  const input = {
    project: '信号与系统',
    documentName: '采样与混叠.pdf',
    docId: 'doc-123',
    threadId: 'thread-456',
    style: 'structured',
    messages: [
      { role: 'user', content: '奈奎斯特采样条件是什么？', page: 4 },
      { role: 'assistant', content: '必须满足采样频率 $f_s \\ge 2f_m$，否则频谱发生周期延拓混叠。', page: 4 },
    ],
    highlights: [
      { page: 4, color: 'amber', quote: 'Nyquist rate equals twice the highest frequency component.', annotation: '考试必考边界' },
    ],
    weaknesses: [
      { topic: '奈奎斯特采样边界', detail: '容易漏掉 2 倍系数' },
    ],
  };

  const det = synthesizeNoteDeterministic(input);
  assert.equal(det.origin, 'auto_refined');
  assert.ok(det.body.includes('## 核心要点'));
  assert.ok(det.body.includes('## 关键摘录与批注'));
  assert.ok(det.body.includes('## 问答提炼'));
  assert.ok(det.body.includes('## 来源锚点'));
  assert.ok(det.body.includes('/?document=doc-123&page=4&thread=thread-456#reader'));
  assert.ok(det.body.includes('$f_s \\ge 2f_m$'));
  assert.ok(det.tags.length >= 2);
  assert.ok(det.summary.length > 0);

  const task = makeNoteSynthesisTask(input);
  assert.ok(task.instructions.includes('JSON'));
  assert.ok(task.input.includes('doc-123'));

  // Strict JSON parse + automatic source anchor recovery when AI omits anchor section
  const aiRaw = '```json\n{"title":"采样定理精要","summary":"采样率须不低于两倍最高频率","tags":["采样定理","混叠"],"body":"## 核心要点\\n\\n- 关键条件 $f_s \\\\ge 2f_m$\\n\\n## 关键摘录与批注\\n\\n> Nyquist rate\\n\\n## 问答提炼\\n\\n- 避免频谱重叠"}\n```';
  const parsed = parseNoteSynthesisOutput(aiRaw, input);
  assert.equal(parsed.title, '采样定理精要');
  assert.equal(parsed.summary, '采样率须不低于两倍最高频率');
  assert.ok(parsed.tags.includes('采样定理'));
  assert.ok(parsed.body.includes('## 来源锚点'), 'missing anchor section should be auto-recovered');
  assert.ok(parsed.body.includes('/?document=doc-123&page=4&thread=thread-456#reader'));

  // Malformed AI output falls back cleanly to deterministic synthesis
  const fallbackParsed = parseNoteSynthesisOutput('   ', input);
  assert.equal(fallbackParsed.body, det.body);

  // Graph enrich task & parser
  const fakeNotes = [
    { id: 'a', number: 1, title: '卷积定理', body: '时域卷积', revision: 1, createdAt: 1, updatedAt: 10, sources: [] },
    { id: 'b', number: 2, title: '滤波设计', body: '频域滤波', revision: 1, createdAt: 2, updatedAt: 20, sources: [] },
  ];
  const enrichTask = makeGraphEnrichTask(fakeNotes);
  assert.ok(enrichTask.input.includes('卷积定理'));
  const parsedEdges = parseGraphEnrichOutput(
    '{"edges":[{"from":1,"to":2,"relation":"applies_to","label":"直接应用","rationale":"滤波本质是卷积定理在频域的应用","weight":82},{"from":1,"to":1,"relation":"related"}]}',
    fakeNotes,
  );
  assert.equal(parsedEdges.length, 1);
  assert.equal(parsedEdges[0].relation, 'applies_to');
  assert.equal(parsedEdges[0].weight, 82);
});

test('study-notes persists origin/summary/tags, cleans highlights/edges on delete, and works on pre-0010 DB', async () => {
  const s = setup();
  const docId = s.doc();
  const n1 = (await s.createNote({
    title: '精炼采样笔记',
    body: '## 核心要点\n\n采样定理',
    origin: 'auto_refined',
    summary: '采样定理核心结论',
    tags: ['信号', '采样定理', '信号'],
    sources: [{ project: '信号与系统', docId, page: 4 }],
  })).data.note;
  const n2 = (await s.createNote({ title: '关联目标笔记', body: '滤波' })).data.note;

  assert.equal(n1.origin, 'auto_refined');
  assert.equal(n1.summary, '采样定理核心结论');
  assert.deepEqual(n1.tags, ['信号', '采样定理']);

  // Attach a highlight and an edge to n1, then delete n1
  s.sql.prepare(`INSERT INTO study_highlights(id,owner,doc_id,page,kind,color,quote,rects,note_id,created_at,updated_at)
    VALUES('hl-1','alice',?,4,'text','amber','摘录','[[0.1,0.1,0.2,0.04]]',?,1,1)`).run(docId, n1.id);
  const edgeRes = await s.req('notes/graph/edges', 'POST', {
    sourceNoteId: n1.id, targetNoteId: n2.id, relation: 'extends', rationale: '延伸阅读',
  });
  assert.equal(edgeRes.status, 200);

  const del = await s.req(`notes/${n1.id}`, 'DELETE');
  assert.equal(del.status, 200);
  const hl = s.sql.prepare('SELECT note_id FROM study_highlights WHERE id=?').get('hl-1');
  assert.equal(hl.note_id, null, 'deleting note must preserve highlight with note_id=NULL');
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM study_note_edges').get().n, 0);

  // Pre-0010 DB: study_notes lacks origin/summary/tags and study_note_edges does not exist
  const legacy = setup({ toMigration: 9 });
  const createdOld = await legacy.createNote({
    title: '旧库兼容笔记',
    body: '旧结构下正常保存',
    origin: 'auto_refined',
    summary: '会被优雅忽略',
    tags: ['旧库'],
  });
  assert.equal(createdOld.status, 200);
  assert.equal(createdOld.data.note.title, '旧库兼容笔记');
  assert.equal((await legacy.req(`notes/${createdOld.data.note.id}`, 'DELETE')).status, 200);
});

test('graph CRUD enforces owner isolation, batch save, and pre-migration 503 contract', async () => {
  const s = setup();
  const docId = s.doc();
  const n1 = (await s.createNote({ title: '笔记甲', body: '参考 [[#002]]', sources: [{ project: '信号与系统', docId, page: 2 }] })).data.note;
  const n2 = (await s.createNote({ title: '笔记乙', body: '信号卷积', sources: [{ project: '信号与系统', docId, page: 2 }] })).data.note;

  // Reject self-link
  assert.equal((await s.req('notes/graph/edges', 'POST', { sourceNoteId: n1.id, targetNoteId: n1.id })).status, 400);

  // Create manual edge
  const manual = await s.req('notes/graph/edges', 'POST', {
    sourceNoteId: n1.id, targetNoteId: n2.id, relation: 'manual', label: '核心对照', rationale: '同一讲义第2页重点',
  });
  assert.equal(manual.status, 200);
  assert.equal(manual.data.edge.origin, 'manual');
  assert.equal(manual.data.edge.label, '核心对照');

  // Batch save AI edge
  const batch = await s.req('notes/graph/edges/batch', 'POST', {
    edges: [{ sourceNoteId: n2.id, targetNoteId: n1.id, relation: 'extends', label: '延伸推导', rationale: '从卷积推广到滤波', weight: 76 }],
  });
  assert.equal(batch.status, 200);
  assert.equal(batch.data.savedCount, 1);

  // GET /notes/graph returns nodes, merged edges, persistedEdges, stats
  const graph = await s.req('notes/graph?project=%E4%BF%A1%E5%8F%B7%E4%B8%8E%E7%B3%BB%E7%BB%9F');
  assert.equal(graph.status, 200);
  assert.equal(graph.data.nodes.length, 2);
  assert.equal(graph.data.persistedEdges.length, 2);
  assert.equal(graph.data.stats.noteCount, 2);

  // Owner isolation: bob cannot read, link to, or delete alice's notes/edges
  s.ctx.owner = 'bob';
  const bobNote = (await s.createNote({ title: 'Bob 笔记', body: '独立' })).data.note;
  assert.equal((await s.req('notes/graph')).data.nodes.length, 1);
  assert.equal((await s.req('notes/graph/edges', 'POST', { sourceNoteId: bobNote.id, targetNoteId: n1.id })).status, 404);
  assert.equal((await s.req('notes/graph/edges/batch', 'POST', { edges: [{ sourceNoteId: bobNote.id, targetNoteId: n1.id }] })).status, 404);
  assert.equal((await s.req(`notes/graph/edges/${manual.data.edge.id}`, 'DELETE')).status, 404);

  // Alice deletes her manual edge cleanly
  s.ctx.owner = 'alice';
  assert.equal((await s.req(`notes/graph/edges/${manual.data.edge.id}`, 'DELETE')).status, 200);
  assert.equal((await s.req(`notes/graph/edges/${manual.data.edge.id}`, 'DELETE')).status, 404);

  // Pre-migration 503 contract when study_note_edges is missing
  s.sql.exec('DROP TABLE study_note_edges');
  for (const [path, method, body] of [
    ['notes/graph', 'GET'],
    ['notes/graph/edges', 'POST', { sourceNoteId: n1.id, targetNoteId: n2.id }],
    ['notes/graph/edges/batch', 'POST', { edges: [{ sourceNoteId: n1.id, targetNoteId: n2.id }] }],
    ['notes/graph/edges/any-id', 'DELETE'],
    ['notes/graph/enrich', 'POST', { requestId: crypto.randomUUID(), maxCredits: 0.25 }],
  ]) {
    const res = await s.req(path, method, body);
    assert.equal(res.status, 503, `expected 503 for ${method} ${path}`);
    assert.equal(res.data.code, 'schema_migration_required');
  }
});

test('POST /notes/synthesize and /notes/graph/enrich settle Site billing under site_memory safely', async () => {
  let calls = 0;
  const s = setup({
    async answer(input) {
      calls += 1;
      if (input.modelTask.instructions.includes('知识网络')) {
        return {
          answer: JSON.stringify({
            edges: [{ from: 1, to: 2, relation: 'contrast', label: '概念对比', rationale: '时域与频域的对应关系', weight: 80 }],
          }),
          model: 'gpt-5.4-mini',
          costUsd: 0.0005,
        };
      }
      return {
        answer: JSON.stringify({
          title: '采样混叠精炼总结',
          summary: '阐述奈奎斯特条件与低通滤波',
          tags: ['采样定理', '混叠'],
          body: '## 核心要点\n\n- 满足 $f_s \\ge 2f_m$\n\n## 关键摘录与批注\n\n- 周期延拓\n\n## 问答提炼\n\n- 防止频谱重叠',
        }),
        model: 'gpt-5.4-mini',
        costUsd: 0.0008,
      };
    },
  });

  const docId = s.doc();
  const threadId = s.thread(docId, 6);

  // Zero-cost deterministic synthesis does not touch model or credits
  const detRes = await s.req('notes/synthesize', 'POST', { mode: 'deterministic', threadId });
  assert.equal(detRes.status, 200);
  assert.equal(detRes.data.creditsCharged, 0);
  assert.equal(calls, 0);
  assert.ok(detRes.data.draft.body.includes('## 来源锚点'));

  // Under-quoted maxCredits is rejected before calling the model
  const underQuoted = await s.req('notes/synthesize', 'POST', {
    threadId, style: 'structured', requestId: crypto.randomUUID(), maxCredits: 0.25,
  });
  assert.equal(underQuoted.status, 409);
  assert.equal(underQuoted.data.code, 'quote_changed');
  assert.equal(calls, 0);

  // Site-billed AI synthesis with idempotent requestId replay
  const synthReqId = crypto.randomUUID();
  const aiRes = await s.req('notes/synthesize', 'POST', {
    threadId, style: 'structured', requestId: synthReqId, maxCredits: 1,
  });
  assert.equal(aiRes.status, 200);
  assert.equal(aiRes.data.draft.title, '采样混叠精炼总结');
  assert.ok(aiRes.data.draft.body.includes(`/?document=${docId}&page=6&thread=${threadId}#reader`));
  assert.equal(calls, 1);

  const synthReplay = await s.req('notes/synthesize', 'POST', {
    threadId, style: 'structured', requestId: synthReqId, maxCredits: 1,
  });
  assert.equal(synthReplay.status, 200);
  assert.deepEqual(synthReplay.data, aiRes.data);
  assert.equal(calls, 1, 'replayed requestId must not re-invoke model');

  const synthExpense = s.sql.prepare("SELECT kind, detail FROM model_credit_expenses WHERE request_id=?").get(synthReqId);
  assert.equal(synthExpense.kind, 'site_memory');
  assert.equal(JSON.parse(synthExpense.detail).operation, 'note_synthesize');

  // Site-billed AI graph enrichment + idempotent replay returns full `edges`
  await s.createNote({ title: '时域卷积', body: '线性时不变系统响应', sources: [{ project: '信号与系统', docId }] });
  await s.createNote({ title: '频域相乘', body: '频谱乘积分析', sources: [{ project: '信号与系统', docId }] });
  const enrichReqId = crypto.randomUUID();
  const enrichRes = await s.req('notes/graph/enrich', 'POST', {
    project: '信号与系统', requestId: enrichReqId, maxCredits: 1,
  });
  assert.equal(enrichRes.status, 200);
  assert.equal(enrichRes.data.savedCount, 1);
  assert.equal(enrichRes.data.edges.length, 1);
  assert.equal(enrichRes.data.edges[0].relation, 'contrast');

  const enrichReplay = await s.req('notes/graph/enrich', 'POST', {
    project: '信号与系统', requestId: enrichReqId, maxCredits: 1,
  });
  assert.equal(enrichReplay.status, 200);
  assert.deepEqual(enrichReplay.data, enrichRes.data);
  assert.equal(calls, 2, 'replayed graph enrich requestId must not re-invoke model');

  const enrichExpense = s.sql.prepare("SELECT kind, detail FROM model_credit_expenses WHERE request_id=?").get(enrichReqId);
  assert.equal(enrichExpense.kind, 'site_memory');
  assert.equal(JSON.parse(enrichExpense.detail).operation, 'note_graph_enrich');
});

test('security & billing edge cases: PersonalError/settings 400, LLM failure releases holds, concurrent delete atomic 409, >100 batch IDs', async () => {
  // 1. Invalid source (PersonalError without status) & invalid tutor settings -> 400 (never 200 or 503)
  const s = setup({
    async answer() {
      throw new Error('Upstream provider timeout');
    },
  });
  const docId = s.doc();
  const threadId = s.thread(docId, 2);

  const bogusSource = await s.req('notes/synthesize', 'POST', { rawText: 'hello', source: 'bogus' });
  assert.equal(bogusSource.status, 400);
  assert.ok(bogusSource.data.error);

  const badSettings = await s.req('notes/synthesize', 'POST', {
    rawText: 'hello', requestId: crypto.randomUUID(), maxCredits: 1, reasoningEffort: 'impossible_level',
  });
  assert.equal(badSettings.status, 400);

  // 2. LLM failure during /synthesize and /graph/enrich releases holds with 0 credits charged
  const synthFailId = crypto.randomUUID();
  const synthFail = await s.req('notes/synthesize', 'POST', {
    threadId, requestId: synthFailId, maxCredits: 1,
  });
  assert.equal(synthFail.status, 502);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n, 0);
  const synthHold = s.sql.prepare('SELECT reserved_milli FROM credit_requests WHERE request_id=?').get(synthFailId);
  assert.equal(synthHold.reserved_milli, 0);

  await s.createNote({ title: '笔记A', body: '内容A', sources: [{ project: '信号与系统', docId }] });
  await s.createNote({ title: '笔记B', body: '内容B', sources: [{ project: '信号与系统', docId }] });
  const enrichFailId = crypto.randomUUID();
  const enrichFail = await s.req('notes/graph/enrich', 'POST', {
    project: '信号与系统', requestId: enrichFailId, maxCredits: 1,
  });
  assert.equal(enrichFail.status, 502);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n, 0);
  const enrichHold = s.sql.prepare('SELECT reserved_milli FROM credit_requests WHERE request_id=?').get(enrichFailId);
  assert.equal(enrichHold.reserved_milli, 0);

  // 3. Concurrent note deletion during /graph/enrich LLM call aborts cleanly with 409 and 0 charge
  let deleteDuringCall = null;
  const race = setup({
    async answer() {
      if (deleteDuringCall) deleteDuringCall();
      return {
        answer: JSON.stringify({
          edges: [{ from: 1, to: 2, relation: 'extends', label: '延伸', rationale: '关联说明', weight: 75 }],
        }),
        model: 'gpt-5.4-mini',
        costUsd: 0.0005,
      };
    },
  });
  const rDoc = race.doc();
  const rn1 = (await race.createNote({ title: '并发笔记1', body: '正文1', sources: [{ project: '信号与系统', docId: rDoc }] })).data.note;
  await race.createNote({ title: '并发笔记2', body: '正文2', sources: [{ project: '信号与系统', docId: rDoc }] });
  deleteDuringCall = () => {
    race.sql.prepare('DELETE FROM study_notes WHERE id=?').run(rn1.id);
  };
  const raceReqId = crypto.randomUUID();
  const raceRes = await race.req('notes/graph/enrich', 'POST', {
    project: '信号与系统', requestId: raceReqId, maxCredits: 1,
  });
  assert.equal(raceRes.status, 409);
  assert.equal(race.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n, 0);
  assert.equal(race.sql.prepare('SELECT COUNT(*) n FROM study_note_edges').get().n, 0);

  // 4. Batch edge save with > 100 distinct note IDs (chunked safely under D1 100-var limit)
  const manyIds = [];
  for (let i = 0; i < 110; i += 1) {
    const id = crypto.randomUUID();
    race.sql.prepare(
      "INSERT INTO study_notes(id,owner,number,title,body,revision,write_token,created_at,updated_at) VALUES(?,?,?,?,'body',1,'tok',1,1)",
    ).run(id, 'alice', i + 100, `Batch Note ${i}`);
    manyIds.push(id);
  }
  const bigBatchEdges = Array.from({ length: 55 }, (_, i) => ({
    sourceNoteId: manyIds[i * 2],
    targetNoteId: manyIds[i * 2 + 1],
    relation: 'related',
    label: '批量关联',
    weight: 60,
  }));
  const bigBatchRes = await race.req('notes/graph/edges/batch', 'POST', { edges: bigBatchEdges });
  assert.equal(bigBatchRes.status, 200);
  assert.equal(bigBatchRes.data.savedCount, 55);
});

test('Stage 2E: LaTeX-aware tagging, clean noteExcerpt, 4 distinct templates, and clean raw Q&A parsing', () => {
  const rawQa = [
    '### 问题',
    '我明白了：时域乘以周期冲激串 $p(t) = \\sum_{n=-\\infty}^{\\infty} \\delta(t-nT_s)$ 等价于频域卷积，采样信号 $x_s(t) = x(t)\\sum \\delta(t-nT_s)$ 的频谱是什么？',
    '',
    '### 回答',
    '根据**卷积定理**与**奈奎斯特采样定理**，采样后的频谱为 $$X_s(f) = \\frac{1}{T_s} \\sum_{k=-\\infty}^{\\infty} X(f - k f_s)$$。使用 FFT 观察频谱混叠时，必须保证 $f_s > 2B$。',
    '',
    '#### 本轮引用（本轮起点页）',
    '[查看第 1 页原文](/?document=doc-sig&page=1&discussion=th-1#reader)',
  ].join('\n');

  const baseInput = {
    project: '信号与系统',
    documentName: '采样与混叠.pdf',
    docId: 'doc-sig',
    threadId: 'th-1',
    rawText: rawQa,
    sources: [{ project: '信号与系统', docId: 'doc-sig', threadId: 'th-1', page: 1 }],
  };

  // 1. Auto-tagger strips LaTeX math and never emits sum / frac / delta / x_s / T_s / t-nT_s / sum_
  const structured = synthesizeNoteDeterministic({ ...baseInput, style: 'structured' });
  const forbiddenTags = new Set(['sum', 'frac', 'delta', 'x_s', 'T_s', 't-nT_s', 'sum_', 'infty']);
  for (const tag of structured.tags) {
    assert.ok(!forbiddenTags.has(tag), `LaTeX token leaked into tags: ${tag}`);
  }
  assert.ok(structured.tags.includes('信号与系统'));
  assert.ok(structured.tags.includes('卷积定理') || structured.tags.includes('FFT'));
  assert.ok(!stripLatexForTagging('$x_s(t) = \\frac{1}{T_s}\\sum$ 卷积定理').includes('frac'));

  // 2. Raw Q&A Markdown headings & link-less citation noise are cleaned, empty excerpt section omitted
  assert.ok(!structured.body.includes('> ### 问题'), 'must not produce blockquote heading');
  assert.ok(!structured.body.includes('- ### 回答'), 'must not nest heading in bullet');
  assert.ok(!structured.body.includes('本轮引用'), 'must strip citation heading boilerplate');
  assert.ok(!structured.body.includes('## 关键摘录与批注'), 'must omit empty excerpt section when no highlights exist');
  assert.ok(structured.body.includes('## 核心要点'));
  assert.ok(structured.body.includes('## 问答提炼'));
  assert.ok(structured.body.includes('/?document=doc-sig&page=1&thread=th-1#reader'));

  // 3. All 4 template styles produce genuinely distinct layouts
  const weakness = synthesizeNoteDeterministic({ ...baseInput, style: 'weakness_review' });
  const feynman = synthesizeNoteDeterministic({ ...baseInput, style: 'feynman' });
  const flashcards = synthesizeNoteDeterministic({ ...baseInput, style: 'flashcards' });

  assert.ok(weakness.body.includes('## 易错点与卡点定位'));
  assert.ok(weakness.body.includes('## 自测检查清单'));
  assert.ok(feynman.body.includes('## 一句话讲明白'));
  assert.ok(feynman.body.includes('## 核心直觉与机制'));
  assert.ok(flashcards.body.includes('## 速记问答卡'));
  assert.ok(flashcards.body.includes('### Q1：'));
  assert.ok(flashcards.body.includes('A：'));
  assert.equal(new Set([structured.body, weakness.body, feynman.body, flashcards.body]).size, 4);

  // 4. noteExcerpt cleans LaTeX cleanly without broken braces or \sum / \frac fragments
  const excerpt = noteExcerpt(
    '## 核心要点\n\n采样频谱 $$x_s(t) = x(t)\\sum_{n=-\\infty}^{\\infty} \\delta(t-nT_s)$$ 与 $X_s(f) = \\frac{1}{T_s}\\sum_k X(f-kf_s)$，需满足 $f_s > 2B$，参考 [[#001]]。',
  );
  assert.ok(!excerpt.includes('\\sum') && !excerpt.includes('\\frac') && !excerpt.includes('$$'));
  assert.ok(!excerpt.includes('{') && !excerpt.includes('}'));
  assert.ok(excerpt.includes('[公式]'));
  assert.ok(excerpt.includes('#001'));
});

test('Stage 2E: radial & force layouts keep 5 interconnected note cards non-overlapping and merge manual+auto labels', () => {
  const notes = Array.from({ length: 5 }, (_, i) => ({
    id: `n-${i + 1}`,
    number: i + 1,
    title: `信号与系统专题笔记 ${i + 1}`,
    body: i === 4 ? '详见 [[#004]] 与 [[#001]]' : '采样定理、频谱混叠与抗混叠滤波',
    revision: 1,
    createdAt: i + 1,
    updatedAt: i + 1,
    sources: [{ key: 'document-page:1:d1', project: '信号与系统', docId: 'd1', documentName: '采样与混叠.pdf', page: 1, available: true }],
  }));
  const persistedEdges = [{
    id: 'manual-edge-5-4',
    sourceNoteId: 'n-5',
    targetNoteId: 'n-4',
    relation: 'prerequisite',
    label: '前置基础',
    rationale: '先掌握第 4 条再理解第 5 条',
    weight: 90,
    origin: 'manual',
    createdAt: 10,
    updatedAt: 10,
  }];

  const graph = buildNoteGraph(notes, { persistedEdges });
  // Manual edge merging onto explicit_link displays both labels cleanly
  const e54 = graph.edges.find(e => [e.sourceNoteId, e.targetNoteId].sort().join(':') === 'n-4:n-5');
  assert.ok(e54);
  assert.equal(e54.origin, 'manual');
  assert.equal(e54.label, '前置基础 · 正文引用');

  // Verify zero 148x44 card overlaps in both radial and force layouts
  for (const mode of ['radial', 'force']) {
    const pts = layoutNoteGraph(graph, { width: 920, height: 560, mode, focusNoteId: 'n-5' });
    const list = Object.values(pts);
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const dx = Math.abs(list[i].x - list[j].x);
        const dy = Math.abs(list[i].y - list[j].y);
        const overlaps = dx < 148 && dy < 44;
        assert.ok(
          !overlaps,
          `${mode} layout cards ${list[i].id} and ${list[j].id} overlap (dx=${dx.toFixed(1)}, dy=${dy.toFixed(1)})`,
        );
      }
    }
  }
});

test('P0-8: noteExcerpt preserves math operators, mergeEdge prioritizes manual rationale, and adjacent pages label accurately', () => {
  // 1. Math operators (>, <, =, /, _) stay intact instead of becoming fs2fmax
  const excerpt1 = noteExcerpt('采样条件：$f_s > 2f_{\\max}$，且 $f_s = 1 / T_s$，临界 $f < f_s / 2$。');
  assert.match(excerpt1, /f_s > 2f_max/);
  assert.match(excerpt1, /f_s = 1 \/ T_s/);
  assert.match(excerpt1, /f < f_s \/ 2/);
  assert.ok(!excerpt1.includes('fs2fmax'));

  const excerpt2 = noteExcerpt('> 引用内容 ==重点== 与 fs>2f_max');
  assert.match(excerpt2, /引用内容 重点 与 fs>2f_max/);

  // 2. Manual edge rationale takes priority over auto shared_source evidence
  const nA = {
    id: 'nA', number: 1, title: '信号采样', body: '采样定理 $f_s > 2f_{\\max}$',
    revision: 1, createdAt: 1, updatedAt: 10,
    sources: [{ key: 'doc:d1:p1', project: '信号与系统', docId: 'd1', documentName: '信号与系统.pdf', page: 1, available: true }],
  };
  const nB = {
    id: 'nB', number: 2, title: '重建滤波', body: '低通重建滤波器',
    revision: 1, createdAt: 2, updatedAt: 20,
    sources: [{ key: 'doc:d1:p1', project: '信号与系统', docId: 'd1', documentName: '信号与系统.pdf', page: 1, available: true }],
  };
  const nC = {
    id: 'nC', number: 3, title: '窗函数截断', body: '矩形窗与汉宁窗',
    revision: 1, createdAt: 3, updatedAt: 30,
    sources: [{ key: 'doc:d1:p2', project: '信号与系统', docId: 'd1', documentName: '信号与系统.pdf', page: 2, available: true }],
  };
  const graph = buildNoteGraph([nA, nB, nC], {
    persistedEdges: [{
      id: 'manual-ab',
      sourceNoteId: 'nA',
      targetNoteId: 'nB',
      relation: 'manual',
      label: '手动关联',
      rationale: '采样后的重建步骤必须配合低通滤波器',
      weight: 85,
      origin: 'manual',
      createdAt: 10,
      updatedAt: 10,
    }],
  });

  const edgeAB = graph.edges.find(e => [e.sourceNoteId, e.targetNoteId].sort().join(':') === 'nA:nB');
  assert.ok(edgeAB);
  assert.equal(edgeAB.origin, 'manual');
  assert.equal(edgeAB.rationale, '采样后的重建步骤必须配合低通滤波器');
  assert.equal(edgeAB.evidence[0], '手动标注：采样后的重建步骤必须配合低通滤波器');
  assert.ok(edgeAB.evidence.some(ev => ev.includes('共同来源：《信号与系统》第 1 页')));

  // 3. Adjacent pages (1, 2) produce 相邻页来源 instead of misattributing page 1 to both
  const edgeAC = graph.edges.find(e => [e.sourceNoteId, e.targetNoteId].sort().join(':') === 'nA:nC');
  assert.ok(edgeAC);
  assert.equal(edgeAC.evidence[0], '相邻页来源：《信号与系统》第 1–2 页');
});

test('W7 P1-03: synthesized flashcards split cleanly into independent cards in W2 flashcard parser', () => {
  const weaknessDraft = synthesizeNoteDeterministic({
    project: '信号与系统',
    style: 'flashcards',
    weaknesses: [
      { topic: '奈奎斯特采样定理', detail: '必须满足采样频率 fs >= 2fm，否则频谱发生混叠。' },
      { topic: '卷积积分上下限', detail: '根据两信号支撑区间交集确定有效积分上下限。' },
    ],
    sources: [{ project: '信号与系统' }],
  });
  const pairsFromWeakness = extractNoteFlashcardPairs({
    id: 'n-fc-1',
    number: 1,
    title: weaknessDraft.title,
    body: weaknessDraft.body,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    sources: [],
  });
  assert.equal(pairsFromWeakness.length, 2, 'two weaknesses must split into 2 independent cards');
  assert.ok(pairsFromWeakness[0].front.includes('奈奎斯特采样定理'));
  assert.ok(pairsFromWeakness[1].front.includes('卷积积分上下限'));

  // Legacy AI markdown output (`### 卡片 N` / 正面 / 背面) is normalized into Q/A blocks
  const parsedLegacyAi = parseNoteSynthesisOutput(JSON.stringify({
    title: '混叠速记卡',
    summary: '混叠与滤波速记',
    tags: ['混叠', '滤波'],
    body: [
      '## 速记问答卡',
      '',
      '### 卡片 1',
      '- **正面（提问）**：什么条件下会发生频谱混叠？',
      '- **背面（要点）**：当采样频率低于信号最高频率两倍时发生频谱混叠。',
      '',
      '### 卡片 2',
      '- **正面（提问）**：抗混叠滤波器的作用是什么？',
      '- **背面（要点）**：在采样前滤除高于奈奎斯特频率的高频分量。',
    ].join('\n'),
  }), { project: '信号与系统', style: 'flashcards', sources: [{ project: '信号与系统' }] });
  const pairsFromAi = extractNoteFlashcardPairs({
    id: 'n-fc-2',
    number: 2,
    title: parsedLegacyAi.title,
    body: parsedLegacyAi.body,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    sources: [],
  });
  assert.equal(pairsFromAi.length, 2, 'normalized AI flashcard output must split into 2 cards');
  assert.ok(pairsFromAi[0].front.includes('频谱混叠'));
  assert.ok(pairsFromAi[1].front.includes('抗混叠滤波器'));
});

test('W7 P1-09 & Review View: strict cross-course isolation, review status overlay, and cluster practice keys', async () => {
  const courseANote = {
    id: 'na', number: 1, title: '拉普拉斯收敛域',
    body: '讨论系统函数的收敛域（ROC）与因果稳定性。',
    revision: 1, createdAt: 1, updatedAt: 100,
    sources: [{ key: 'document-page:3:doc-a', project: '信号与系统', docId: 'doc-a', documentName: '信号.pdf', page: 3, available: true }],
  };
  const courseBNote = {
    id: 'nb', number: 2, title: '拉普拉斯收敛域与概率母函数',
    body: '概率论中探讨拉普拉斯变换与收敛域的矩母函数性质。',
    revision: 1, createdAt: 2, updatedAt: 110,
    sources: [{ key: 'document-page:5:doc-b', project: '概率论', docId: 'doc-b', documentName: '概率.pdf', page: 5, available: true }],
  };
  const dueNote = {
    id: 'nc', number: 3, title: '傅里叶平移性质',
    body: '参见 [[#001]]，时域平移引入频域线性相位因子。',
    revision: 1, createdAt: 3, updatedAt: 120,
    sources: [{ key: 'document-page:8:doc-a', project: '信号与系统', docId: 'doc-a', documentName: '信号.pdf', page: 8, available: true }],
  };
  const probeNote = {
    id: 'nd', number: 4, title: '零极点分布判断',
    body: '仅看一次讲义尚未独立做题验证。',
    revision: 1, createdAt: 4, updatedAt: 130,
    sources: [{ key: 'document-page:10:doc-a', project: '信号与系统', docId: 'doc-a', documentName: '信号.pdf', page: 10, available: true }],
  };

  const topics = [{
    key: 'roc',
    topic: '拉普拉斯收敛域',
    course: '信号与系统',
    stage: 'review',
    count: 2,
    evidence: [
      { documentId: 'doc-a', threadId: 't-a', file: '信号.pdf', page: 3, question: 'ROC 边界', askedAt: 10, detail: '混淆左边与右边信号收敛域', kind: 'gap' },
      { documentId: 'doc-a', threadId: 't-a', file: '信号.pdf', page: 3, question: '因果性判据', askedAt: 20, detail: '忽略虚轴包含条件', kind: 'gap' },
    ],
  }];

  const insights = {
    generatedAt: 1000,
    summary: {
      dueTodayCount: 2,
      dueFlashcardsCount: 2,
      allCaughtUp: false,
      urgentTopicsCount: 1,
      estimatedMinutes: 5,
      overallMasteryPct: 62,
      pendingSignalsCount: 0,
    },
    todayQueue: [
      {
        topicKey: 'roc',
        topic: '拉普拉斯收敛域',
        course: '信号与系统',
        taskKind: 'repair',
        urgencyScore: 92,
        masteryPct: 34,
        retrievabilityPct: 48,
        confidence: 0.85,
        band: 'weak',
        humanSummary: '连续两次混淆因果系统的收敛域边界',
        estimatedMinutes: 3,
        recommendedAction: 'drill',
        evidenceBadges: ['2 次卡点'],
        actions: { drillPrompt: '请辨析 ROC', sourceDeepLink: '/?document=doc-a&page=3#reader' },
      },
      {
        topicKey: 'fourier-shift',
        topic: '傅里叶平移性质',
        course: '信号与系统',
        taskKind: 'retain',
        urgencyScore: 70,
        masteryPct: 78,
        retrievabilityPct: 62,
        confidence: 0.75,
        band: 'solid',
        humanSummary: '已到间隔复测时间',
        estimatedMinutes: 2,
        recommendedAction: 'flashcard',
        evidenceBadges: ['今日到期'],
        actions: { drillPrompt: '复习平移性质', sourceDeepLink: '/?document=doc-a&page=8#reader' },
      },
    ],
    extraRecommended: [
      {
        topicKey: 'pole-zero',
        topic: '零极点分布判断',
        course: '信号与系统',
        taskKind: 'probe',
        urgencyScore: 45,
        masteryPct: 50,
        retrievabilityPct: 80,
        confidence: 0.3,
        band: 'unverified',
        humanSummary: '证据不足，建议用一道小题验证',
        estimatedMinutes: 2,
        recommendedAction: 'drill',
        evidenceBadges: ['待验证'],
        actions: { drillPrompt: '判断零极点稳定性', sourceDeepLink: '/?document=doc-a&page=10#reader' },
      },
    ],
    pageHighlights: [],
  };

  const graph = buildNoteGraph({
    notes: [courseANote, courseBNote, dueNote, probeNote],
    topicCards: topics,
    insights,
  });

  const nodeA = graph.nodes.find(n => n.id === 'na');
  const nodeB = graph.nodes.find(n => n.id === 'nb');
  const nodeC = graph.nodes.find(n => n.id === 'nc');
  const nodeD = graph.nodes.find(n => n.id === 'nd');

  // Strict cross-course isolation: Course A weakness must NOT bleed into Course B note!
  assert.equal(nodeA.reviewStatus, 'weak');
  assert.equal(nodeA.isDueToday, true);
  assert.equal(nodeB.reviewStatus, 'stable', 'Course B note must not inherit Course A weakness by text');
  assert.equal(nodeB.weaknessLevel, 'none');
  assert.equal(nodeB.matchedTopicKeys.length, 0);

  // Review view statuses for due & unverified
  assert.equal(nodeC.reviewStatus, 'due');
  assert.equal(nodeD.reviewStatus, 'unverified');

  // Cluster practice collects topic keys across 1-hop neighbors (na <-> nc via [[#001]])
  const clusterKeys = collectClusterPracticeTopicKeys(graph, 'na');
  assert.ok(clusterKeys.includes('roc'));
  assert.ok(clusterKeys.includes('fourier-shift'));

  // Server synthesis endpoint rejects cross-course project + docId mismatch
  const s = setup();
  const docA = s.doc('信号与系统', 'sig.pdf');
  const mismatchRes = await s.req('notes/synthesize', 'POST', {
    mode: 'deterministic',
    project: '概率论',
    docId: docA,
  });
  assert.equal(mismatchRes.status, 400);
});
