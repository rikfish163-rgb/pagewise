import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  computeTopicDiagnostics,
  mergeRerankedMemories,
} from '../lib/learning-memory.ts';
import {
  advanceTopicFsrsCard,
  bktPosterior,
  computeFsrsRetrievability,
  computeRootCauseScore,
  computeTaskPriorityScore,
  updateBktState,
} from '../lib/memory-bkt.ts';
import {
  buildFtsMatchQuery,
  extractConceptAliases,
  fuseRrfChannels,
  tokenizeForMemoryFts,
} from '../lib/memory-fts.ts';
import { ProjectMemory } from '../server/project-memory.ts';
import {
  buildCancelMemoryJobsStmt,
  buildInvalidateEvidenceStmt,
  cleanupStaleMemorySnapshots,
  ensureMemoryFts,
  rebuildMemoryFts,
  recordMemorySignal,
  retrieveMemoryForAsk,
  upsertConceptEdge,
} from '../server/memory-signals.ts';
import { handleStudy } from '../server/study-service.ts';
import { applyMigrations } from './sqlite-migrations.mjs';
import { Rating } from 'ts-fsrs';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-10T12:00:00Z');

function makeDb(sql) {
  return {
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
        bind(...v) { values = v; return this; },
        async all() { return { results: sql.prepare(query).all(...values) }; },
        async first() { return sql.prepare(query).get(...values) ?? null; },
        async run() { return sql.prepare(query).run(...values); },
      };
    },
  };
}

function setupService() {
  const sql = new DatabaseSync(':memory:');
  applyMigrations(sql);
  sql.exec('CREATE TABLE IF NOT EXISTS study_mastery (owner TEXT NOT NULL, thread_id TEXT NOT NULL, question TEXT NOT NULL, mastered_at INTEGER, PRIMARY KEY (owner, thread_id, question))');
  const db = makeDb(sql);
  const objects = new Map();
  const bucket = {
    async put(k, v) { objects.set(k, v); },
    async delete(k) { objects.delete(k); },
    async get(k) {
      const v = objects.get(k);
      return v ? { body: v, async arrayBuffer() { return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength); } } : null;
    },
  };
  const ctx = {
    db,
    bucket,
    owner: 'alice',
    key: 'test-key',
    async answer() { return { answer: '默认讲解', usage: { costUsd: 0.002 } }; },
  };
  const req = async (path, method = 'GET', value) => {
    if (value && value.source !== 'personal' && (path.endsWith('/ask') || path === 'memory/index')) {
      value = { requestId: crypto.randomUUID(), maxCredits: path === 'memory/index' ? 1 : 4, ...value };
    }
    const init = { method };
    if (value instanceof FormData) init.body = value;
    else if (value) { init.body = JSON.stringify(value); init.headers = { 'content-type': 'application/json' }; }
    const response = await handleStudy(new Request('https://test/api/study/' + path, init), path.split('?')[0].split('/'), ctx);
    return { status: response.status, data: await response.json() };
  };
  const doc = async (course = '信号与系统', name = '采样与混叠.pdf') => {
    const form = new FormData();
    form.set('course', course);
    form.set('file', new File(['%PDF-1.7\ntest'], name, { type: 'application/pdf' }));
    const res = await req('docs', 'POST', form);
    assert.equal(res.status, 200);
    return res.data.id;
  };
  const thread = async (docId, text = '采样定理', page = 4) => {
    const res = await req('threads', 'POST', { docId, page, text });
    assert.equal(res.status, 200);
    return res.data.id;
  };
  return { sql, db, ctx, req, doc, thread };
}

test('D1: evidence binds turn_id + question_snapshot and invalidation enables clean re-indexing after edit', async () => {
  const s = setupService();
  const course = '信号与系统';
  const docId = await s.doc(course);
  const t1 = await s.thread(docId, '采样频率与带宽', 4);
  await s.req(`threads/${t1}/ask`, 'POST', { question: '我分不清采样频率和带宽' });

  // Index turn 1
  const started1 = (await s.req('memory/start', 'POST', { course })).data;
  assert.ok(started1.job);
  await s.req('memory/finish', 'POST', {
    course,
    token: started1.job.token,
    output: JSON.stringify({
      records: [{ n: 1, kind: 'gap', topic: '频谱混叠', detail: '混淆采样频率和带宽', errorType: 'concept', confidence: 90 }],
    }),
  });

  // Verify turn_id & question_snapshot were persisted
  const evBefore = s.sql.prepare('SELECT turn_id, question_snapshot, invalidated_at, source_kind FROM memory_evidence WHERE owner=? AND thread_id=? AND turn=1').get('alice', t1);
  assert.ok(evBefore.turn_id, 'turn_id must be stored');
  assert.equal(evBefore.question_snapshot, '我分不清采样频率和带宽');
  assert.equal(evBefore.invalidated_at, null);
  assert.equal(evBefore.source_kind, 'qa');

  // Simulate edit/resend of turn 1: invalidate old evidence + cancel jobs + rewrite messages
  await s.db.batch([
    buildInvalidateEvidenceStmt(s.db, 'alice', t1, 1, NOW),
    buildCancelMemoryJobsStmt(s.db, 'alice', course),
  ]);
  s.sql.prepare('UPDATE threads SET messages=? WHERE id=?').run(JSON.stringify([
    { role: 'user', content: '单位冲激的面积怎么求？', createdAt: NOW + 1000, page: 4, turnId: 'turn-edited-2' },
    { role: 'assistant', content: '单位冲激函数在全实轴上的积分为 1。' },
  ]), t1);

  // Stale diagnosis must vanish and remaining must become 1!
  const afterEdit = (await s.req(`memory?course=${encodeURIComponent(course)}`)).data;
  assert.equal(afterEdit.cards.length, 0, 'invalidated evidence must not pollute active topics');
  assert.equal(afterEdit.remaining, 1, 'edited turn must re-enter unindexed queue');
  assert.equal(afterEdit.indexed, 0, 'invalidated turn must not count as active indexed');

  // Re-index the edited turn at the same (owner, thread_id, turn=1)
  const started2 = (await s.req('memory/start', 'POST', { course })).data;
  assert.ok(started2.job);
  const finish2 = await s.req('memory/finish', 'POST', {
    course,
    token: started2.job.token,
    output: JSON.stringify({
      records: [{ n: 1, kind: 'practice', topic: '单位冲激函数', detail: '求单位冲激面积', confidence: 85 }],
    }),
  });
  assert.equal(finish2.status, 200);

  const afterReindex = (await s.req(`memory?course=${encodeURIComponent(course)}`)).data;
  assert.equal(afterReindex.remaining, 0);
  assert.equal(afterReindex.cards.length, 1);
  assert.equal(afterReindex.cards[0].topic, '单位冲激函数');
  assert.equal(afterReindex.cards[0].evidence[0].question, '单位冲激的面积怎么求？');
  assert.equal(afterReindex.cards[0].evidence[0].turnId, 'turn-edited-2');
});

test('D3: pure-TS BKT, ts-fsrs retrievability, sustained recovery graduation, and mastered_at breaking', async () => {
  // 1. Pure BKT monotonicity and behavioral cue neutrality
  const kUp = bktPosterior(0.35, true);
  const kDown = bktPosterior(0.35, false);
  assert.ok(kUp > 0.35, `correct answer should lift K, got ${kUp}`);
  assert.ok(kDown < 0.35, `incorrect answer should lower K, got ${kDown}`);

  const afterDwell = updateBktState({ pKnown: 0.6, confidence: 0.4 }, { sourceKind: 'dwell', outcome: 'friction' });
  assert.equal(afterDwell.pKnown, 0.6, 'dwell/highlight friction must not directly penalize BKT capability K');
  assert.ok(afterDwell.confidence > 0.4, 'behavioral signal nudges coverage confidence slightly');

  // 2. Official ts-fsrs@5.4.2 monotonic retrievability decay
  const card = advanceTopicFsrsCard(null, Rating.Good, NOW - 10 * DAY_MS);
  const rDay1 = computeFsrsRetrievability(card, NOW - 9 * DAY_MS);
  const rDay10 = computeFsrsRetrievability(card, NOW);
  assert.ok(rDay1 > rDay10 && rDay10 > 0 && rDay1 <= 1, `expected monotonic ts-fsrs decay: ${rDay1} -> ${rDay10}`);

  // 3. D3: 1 gap + 6 consecutive progress turns graduates OUT of permanent shaky!
  const recoveredEvidence = [
    ...Array.from({ length: 6 }, (_, i) => ({
      documentId: 'doc-1',
      threadId: `t-p-${i}`,
      file: '讲义.pdf',
      page: 2,
      question: `独立解答第 ${i + 1} 题`,
      askedAt: NOW - (6 - i) * 3600_000,
      detail: '独立完成正确推导',
      kind: 'progress',
      confidence: 90,
    })),
    {
      documentId: 'doc-1',
      threadId: 't-gap',
      file: '讲义.pdf',
      page: 2,
      question: '一开始没搞懂',
      askedAt: NOW - 3 * DAY_MS,
      detail: '初次遇到卡点',
      kind: 'gap',
      confidence: 80,
    },
  ];
  const recovered = computeTopicDiagnostics(recoveredEvidence, false, NOW);
  assert.equal(recovered.band, 'developing', '1 gap + 6 progress must graduate out of permanent shaky');
  assert.equal(recovered.memoryBand, 'solid');
  assert.ok(recovered.weaknessScore < 15, `expected low weakness after 6 progress, got ${recovered.weaknessScore}`);
  assert.ok((recovered.bktMastery ?? 0) >= 0.78);

  // 4. D3: manual mastery with masteredAt is BROKEN by a newer gap!
  const masteredAt = NOW - 2 * DAY_MS;
  const brokenDiag = computeTopicDiagnostics([
    {
      documentId: 'doc-1',
      threadId: 't-new-gap',
      file: '讲义.pdf',
      page: 5,
      question: '这里又算错了',
      askedAt: NOW - 1 * DAY_MS,
      detail: '再次出现边界错误',
      kind: 'gap',
      errorType: 'boundary',
      confidence: 90,
    },
    {
      documentId: 'doc-1',
      threadId: 't-old-gap',
      file: '讲义.pdf',
      page: 4,
      question: '之前的卡点',
      askedAt: NOW - 5 * DAY_MS,
      detail: '历史卡点',
      kind: 'gap',
    },
  ], true, NOW, { masteredAt });
  assert.equal(brokenDiag.masteryBroken, true);
  assert.notEqual(brokenDiag.band, 'mastered');
  assert.ok(brokenDiag.masteryScore < 95);
  assert.ok(brokenDiag.weaknessScore >= 25);

  // 5. Same masteredAt with NO newer gap keeps manual mastery intact
  const intactDiag = computeTopicDiagnostics([
    {
      documentId: 'doc-1',
      threadId: 't-old-gap',
      file: '讲义.pdf',
      page: 4,
      question: '之前的卡点',
      askedAt: NOW - 5 * DAY_MS,
      detail: '历史卡点',
      kind: 'gap',
    },
  ], true, NOW, { masteredAt });
  assert.equal(intactDiag.masteryBroken, undefined);
  assert.equal(intactDiag.band, 'mastered');
  assert.equal(intactDiag.masteryScore, 95);
});

test('D2: four-channel zero-cost hybrid retrieval (exact/alias + FTS5/BM25 + 1-2 hop graph + chapter context) & RRF', async () => {
  const s = setupService();
  const course = '数字信号处理';
  const doc1 = await s.doc(course, 'ch3-sampling.pdf');
  const tDft = await s.thread(doc1, '离散傅里叶变换（DFT）', 10);
  const tOmega = await s.thread(doc1, '角频率换算', 3);
  const tBw = await s.thread(doc1, '最高频率与带宽', 5);
  const tSampling = await s.thread(doc1, '采样定理与混叠', 6);
  const tCurrent = await s.thread(doc1, '当前讨论', 7);

  for (const [tid, q] of [
    [tDft, '离散傅里叶变换的频域离散化怎么理解？'],
    [tOmega, '角频率和普通频率 Hz 怎么换算？'],
    [tBw, '信号最高频率与带宽怎么确定？'],
    [tSampling, '采样定理条件是什么？'],
  ]) {
    await s.req(`threads/${tid}/ask`, 'POST', { question: q });
  }

  // Index all 4 topics
  const started = (await s.req('memory/start', 'POST', { course })).data;
  const samples = JSON.parse(started.job.task.input).samples;
  const topicByQ = (q) => q.includes('离散傅里叶') ? '离散傅里叶变换（DFT）'
    : q.includes('角频率') ? '角频率换算'
      : q.includes('带宽') ? '最高频率与带宽'
        : '采样定理';
  await s.req('memory/finish', 'POST', {
    course,
    token: started.job.token,
    output: JSON.stringify({
      records: samples.map(sample => ({
        n: sample.n,
        kind: 'gap',
        topic: topicByQ(sample.question),
        detail: `${topicByQ(sample.question)}核心易错步骤`,
        errorType: 'concept',
        confidence: 88,
      })),
    }),
  });

  // Add 2-hop directed prerequisite chain: 角频率换算 -> 最高频率与带宽 -> 采样定理
  const pm = new ProjectMemory(s.db, 'alice');
  const cards = await pm.topics(course, NOW);
  const keyOf = (prefix) => cards.find(c => c.topic.includes(prefix)).key;
  await upsertConceptEdge(s.db, {
    owner: 'alice',
    course,
    fromTopicKey: keyOf('角频率'),
    toTopicKey: keyOf('带宽'),
    relation: 'prerequisite',
    weight: 0.9,
    confidence: 0.9,
    now: NOW,
  });
  await upsertConceptEdge(s.db, {
    owner: 'alice',
    course,
    fromTopicKey: keyOf('带宽'),
    toTopicKey: keyOf('采样定理'),
    relation: 'prerequisite',
    weight: 0.9,
    confidence: 0.9,
    now: NOW,
  });

  // Verify FTS5 table is rebuildable from memory_search_docs
  assert.equal(await ensureMemoryFts(s.db), true);
  const rebuilt = await rebuildMemoryFts(s.db, 'alice', course);
  assert.ok(rebuilt >= 4, `expected >= 4 FTS docs rebuilt, got ${rebuilt}`);

  // 1. Short abbreviation / math symbol recall: "DFT" matches "离散傅里叶变换（DFT）"
  const dftHit = await retrieveMemoryForAsk({
    db: s.db,
    owner: 'alice',
    course,
    threadId: tCurrent,
    question: 'DFT 为什么会出现频谱泄漏？',
  });
  assert.ok(dftHit.topicKeys.includes(keyOf('离散傅里叶')), `DFT alias must match, got ${dftHit.topicKeys}`);
  assert.ok(dftHit.snippets.length >= 1);

  // 2. Math symbol "ω" matches "角频率换算"
  const omegaHit = await retrieveMemoryForAsk({
    db: s.db,
    owner: 'alice',
    course,
    threadId: tCurrent,
    question: 'cos(ωt) 里的 ω 怎么转成 Hz？',
  });
  assert.ok(omegaHit.topicKeys.includes(keyOf('角频率')), `ω symbol must match 角频率换算, got ${omegaHit.topicKeys}`);

  // 3. 1–2 hop directed graph diffusion: querying "采样定理" pulls both 1-hop ("带宽") and 2-hop ("角频率")!
  const graphHit = await retrieveMemoryForAsk({
    db: s.db,
    owner: 'alice',
    course,
    threadId: tCurrent,
    question: '采样定理为什么要求两倍以上？',
  });
  assert.ok(graphHit.topicKeys.includes(keyOf('采样定理')));
  assert.ok(graphHit.topicKeys.includes(keyOf('带宽')), `1-hop prereq must diffuse, got ${graphHit.topicKeys}`);
  assert.ok(graphHit.topicKeys.includes(keyOf('角频率')), `2-hop prereq must diffuse, got ${graphHit.topicKeys}`);

  // 4. Generic boilerplate query must abstain (zero pollution!)
  const genericHit = await retrieveMemoryForAsk({
    db: s.db,
    owner: 'alice',
    course,
    threadId: tCurrent,
    question: '请结合讲义上下文，解释这个选区的内容，并给出直观例子。',
  });
  assert.deepEqual(genericHit.topicKeys, []);
  assert.deepEqual(genericHit.snippets, []);

  // 5. Cross-owner isolation: bob sees nothing from alice's FTS5/aliases
  const bobHit = await retrieveMemoryForAsk({
    db: s.db,
    owner: 'bob',
    course,
    threadId: tCurrent,
    question: 'DFT 和 采样定理',
  });
  assert.deepEqual(bobHit.topicKeys, []);

  // 6. Optional LLM rerank returning [] NEVER clobbers primary retrieval results
  const kept = mergeRerankedMemories(cards.slice(0, 3), []);
  assert.equal(kept.length, 3);
  assert.equal(kept[0].key, cards[0].key);

  // 7. Utility checks for FTS query builder, alias extractor & RRF fusion
  assert.equal(buildFtsMatchQuery('请结合讲义上下文解释一下这个选区的内容'), null);
  assert.ok(extractConceptAliases('离散傅里叶变换（DFT）').includes('DFT'));
  assert.ok(tokenizeForMemoryFts('∇f 梯度计算').includes('sym_nabla'));
  const fused = fuseRrfChannels([
    { channel: 'exact', weight: 1.5, keys: ['a', 'b'] },
    { channel: 'fts', weight: 1.2, keys: ['b', 'c'] },
  ]);
  assert.equal(fused[0].key, 'b', 'item in both channels must rank first under RRF');
});

test('D5: recordMemorySignal is idempotent, fuses multi-source signals, breaks mastery on new failure, returns TopicMasteryDelta', async () => {
  const s = setupService();
  const course = '概率论';
  const docId = await s.doc(course, 'bayes.pdf');

  // First negative exam signal
  const d1 = await recordMemorySignal(s.db, 'alice', {
    course,
    topicKey: 'bayes_rule',
    topic: '贝叶斯公式',
    docId,
    page: 3,
    sourceKind: 'exam',
    outcome: 'negative',
    errorType: 'derivation',
    dedupeKey: 'exam:attempt-1:bayes_rule',
    payload: { misconception: '混淆条件概率分子与分母' },
    occurredAt: NOW - 3 * DAY_MS,
  }, NOW - 3 * DAY_MS);
  assert.ok(d1);
  assert.equal(d1.topicKey, 'bayes_rule');
  assert.ok(d1.masteryPct < d1.prevMasteryPct, `negative exam signal must lower mastery: ${d1.prevMasteryPct} -> ${d1.masteryPct}`);
  assert.ok(d1.band === 'weak' || d1.band === 'shaky');

  // Idempotent replay with same dedupeKey must NOT double-count or increment revision
  const revBefore = s.sql.prepare('SELECT revision, gap_count FROM memory_topic_state WHERE owner=? AND course=? AND topic_key=?').get('alice', course, 'bayes_rule');
  const d1Replay = await recordMemorySignal(s.db, 'alice', {
    course,
    topicKey: 'bayes_rule',
    sourceKind: 'exam',
    outcome: 'negative',
    dedupeKey: 'exam:attempt-1:bayes_rule',
    occurredAt: NOW - 3 * DAY_MS,
  }, NOW - 3 * DAY_MS);
  assert.equal(d1Replay.prevMasteryPct, d1Replay.masteryPct);
  const revAfter = s.sql.prepare('SELECT revision, gap_count FROM memory_topic_state WHERE owner=? AND course=? AND topic_key=?').get('alice', course, 'bayes_rule');
  assert.equal(revAfter.revision, revBefore.revision);
  assert.equal(revAfter.gap_count, revBefore.gap_count);

  // Confirm mastered via feedback signal
  const dMastered = await recordMemorySignal(s.db, 'alice', {
    course,
    topicKey: 'bayes_rule',
    sourceKind: 'feedback',
    outcome: 'positive',
    dedupeKey: 'feedback:confirm-1',
    payload: { action: 'confirm_mastered' },
    occurredAt: NOW - 2 * DAY_MS,
  }, NOW - 2 * DAY_MS);
  assert.equal(dMastered.band, 'mastered');
  assert.equal(dMastered.masteryPct, 95);

  // Newer negative flashcard/drill signal strictly after mastered_at BREAKS manual mastery!
  const dBroken = await recordMemorySignal(s.db, 'alice', {
    course,
    topicKey: 'bayes_rule',
    docId,
    page: 3,
    sourceKind: 'flashcard',
    outcome: 'negative',
    errorType: 'recall',
    dedupeKey: 'fc:lapse-after-mastery',
    occurredAt: NOW - 1 * DAY_MS,
  }, NOW - 1 * DAY_MS);
  assert.notEqual(dBroken.band, 'mastered', 'newer failure after mastered_at must break manual mastery');
  assert.ok(dBroken.masteryPct < 95);
  const masteryRow = s.sql.prepare('SELECT 1 FROM memory_mastery WHERE owner=? AND course=? AND topic_key=?').get('alice', course, 'bayes_rule');
  assert.equal(masteryRow, undefined, 'broken manual mastery row should be cleared');

  // Verify signal_counts_json tracks multi-source counts
  const stateRow = s.sql.prepare('SELECT signal_counts_json, fsrs_state_json FROM memory_topic_state WHERE owner=? AND course=? AND topic_key=?').get('alice', course, 'bayes_rule');
  const counts = JSON.parse(stateRow.signal_counts_json);
  assert.equal(counts.exam, 1);
  assert.equal(counts.feedback, 1);
  assert.equal(counts.flashcard, 1);
  assert.ok(stateRow.fsrs_state_json, 'official ts-fsrs state must be persisted');
});

test('D8: last_gap_at uses full evidence (>6 items) and moving/deleting documents cleans up stale snapshots', async () => {
  const s = setupService();
  const courseA = '课程A';
  const courseB = '课程B';
  const docId = await s.doc(courseA, 'lecture1.pdf');

  // Create 7 turns on the same topic: oldest (7th) is a gap, newest 6 are practice
  const threads = [];
  for (let i = 0; i < 7; i++) {
    const tid = await s.thread(docId, `采样问题 ${i}`, i + 1);
    await s.req(`threads/${tid}/ask`, 'POST', { question: `关于采样的问题 ${i}` });
    threads.push(tid);
  }
  const oldestGapTs = NOW - 10 * DAY_MS;
  for (let i = 0; i < 7; i++) {
    const ts = i === 0 ? oldestGapTs : NOW - (7 - i) * 3600_000;
    const rawMsgs = s.sql.prepare('SELECT messages FROM threads WHERE id=?').get(threads[i])?.messages;
    const parsedMsgs = rawMsgs ? JSON.parse(rawMsgs) : [];
    const actualTurnId = parsedMsgs[0]?.turnId ?? `tid-${i}`;
    s.sql.prepare(
      `INSERT INTO memory_evidence (owner, thread_id, turn, topic_key, topic, detail, kind, asked_at, turn_id, question_snapshot, source_kind)
       VALUES ('alice', ?, 1, 'sampling', '采样定理', '细节', ?, ?, ?, ?, 'qa')`,
    ).run(threads[i], i === 0 ? 'gap' : 'practice', ts, actualTurnId, `关于采样的问题 ${i}`);
  }

  const pm = new ProjectMemory(s.db, 'alice');
  await pm.syncTopicStates(courseA, undefined, undefined, NOW);

  const row = s.sql.prepare('SELECT gap_count, last_gap_at FROM memory_topic_state WHERE owner=? AND course=? AND topic_key=?').get('alice', courseA, 'sampling');
  assert.equal(row.gap_count, 1);
  assert.equal(row.last_gap_at, oldestGapTs, '7th-item historical gap must populate last_gap_at (not null!)');

  // Move the sole document from Course A to Course B
  const moveRes = await s.req(`docs/${docId}/organize`, 'POST', { course: courseB });
  assert.equal(moveRes.status, 200);

  // Reading Course A view (or running cleanupStaleMemorySnapshots) must remove stale Course A snapshot!
  const viewA = (await s.req(`memory?course=${encodeURIComponent(courseA)}`)).data;
  assert.equal(viewA.cards.length, 0);
  const staleInA = s.sql.prepare('SELECT COUNT(*) AS n FROM memory_topic_state WHERE owner=? AND course=?').get('alice', courseA).n;
  assert.equal(staleInA, 0, 'moved document must leave zero stale memory_topic_state rows in original course');

  // Sync Course B, then delete the document -> Course B snapshot must also clean up!
  await pm.syncTopicStates(courseB, undefined, undefined, NOW);
  assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM memory_topic_state WHERE owner=? AND course=?').get('alice', courseB).n, 1);
  assert.equal((await s.req(`docs/${docId}`, 'DELETE')).status, 200);
  const removed = await cleanupStaleMemorySnapshots(s.db, 'alice', courseB);
  assert.equal(removed, 1);
  assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM memory_topic_state WHERE owner=? AND course=?').get('alice', courseB).n, 0);
});

test('D6 & Routes: GET /api/study/memory/insights (rootCause, pageHighlights, allCaughtUp) and POST /api/study/memory/feedback', async () => {
  const s = setupService();
  const course = '信号与系统';
  const doc1 = await s.doc(course, 'lecture-a.pdf');
  const doc2 = await s.doc(course, 'lecture-b.pdf');

  // Seed 3 concepts via recordMemorySignal:
  // 1) omega_conv (weak prerequisite on doc1 p.2)
  // 2) spectral_ext (mastered prerequisite on doc1 p.3)
  // 3) aliasing (weak downstream on doc1 p.6 & doc2 p.2)
  await recordMemorySignal(s.db, 'alice', {
    course,
    topicKey: 'omega_conv',
    topic: '角频率换算',
    docId: doc1,
    page: 2,
    sourceKind: 'exam',
    outcome: 'negative',
    errorType: 'boundary',
    dedupeKey: 'sig:omega:1',
    payload: { misconception: '多次把 rad/s 直接当作 Hz 代入' },
    occurredAt: NOW - 2 * DAY_MS,
  }, NOW - 2 * DAY_MS);

  await recordMemorySignal(s.db, 'alice', {
    course,
    topicKey: 'spectral_ext',
    topic: '频谱周期延拓',
    docId: doc1,
    page: 3,
    sourceKind: 'feedback',
    outcome: 'positive',
    dedupeKey: 'sig:ext:mastered',
    payload: { action: 'confirm_mastered' },
    occurredAt: NOW - 1 * DAY_MS,
  }, NOW - 1 * DAY_MS);

  await recordMemorySignal(s.db, 'alice', {
    course,
    topicKey: 'aliasing',
    topic: '频谱混叠',
    docId: doc1,
    page: 6,
    sourceKind: 'drill',
    outcome: 'negative',
    errorType: 'application',
    dedupeKey: 'sig:alias:1',
    payload: { misconception: '混淆混叠后的折叠频率位置' },
    occurredAt: NOW - 1 * DAY_MS,
  }, NOW - 1 * DAY_MS);

  await recordMemorySignal(s.db, 'alice', {
    course,
    topicKey: 'aliasing',
    topic: '频谱混叠',
    docId: doc2,
    page: 2,
    sourceKind: 'flashcard',
    outcome: 'negative',
    dedupeKey: 'sig:alias:2',
    occurredAt: NOW - 12 * 3600_000,
  }, NOW - 12 * 3600_000);

  // Add directed prerequisite edges to aliasing
  await upsertConceptEdge(s.db, {
    owner: 'alice',
    course,
    fromTopicKey: 'omega_conv',
    toTopicKey: 'aliasing',
    relation: 'prerequisite',
    weight: 0.9,
    confidence: 0.9,
    now: NOW,
  });
  await upsertConceptEdge(s.db, {
    owner: 'alice',
    course,
    fromTopicKey: 'spectral_ext',
    toTopicKey: 'aliasing',
    relation: 'prerequisite',
    weight: 0.9,
    confidence: 0.9,
    now: NOW,
  });

  // Query insights filtered by course and doc1
  const res1 = await s.req(`memory/insights?course=${encodeURIComponent(course)}&docId=${encodeURIComponent(doc1)}`);
  assert.equal(res1.status, 200);
  const insights = res1.data;
  assert.equal(insights.course, course);
  assert.equal(insights.summary.allCaughtUp, false);
  assert.equal(insights.summary.urgentTopicsCount, 2);
  assert.ok(insights.todayQueue.length >= 2 && insights.todayQueue.length <= 3);

  const aliasItem = insights.todayQueue.find(item => item.topicKey === 'aliasing');
  assert.ok(aliasItem, 'aliasing must be in todayQueue');
  assert.equal(aliasItem.taskKind, 'repair');
  assert.ok(aliasItem.rootCause, 'aliasing must surface weak prerequisite rootCause');
  assert.equal(aliasItem.rootCause.topicKey, 'omega_conv', 'must pick weak prerequisite omega_conv, NOT mastered spectral_ext');
  assert.ok(aliasItem.actions.drillPrompt.includes('频谱混叠'));
  assert.ok(aliasItem.actions.sourceDeepLink?.includes('#reader'));

  // pageHighlights must be filtered strictly to doc1
  assert.ok(insights.pageHighlights.length >= 2);
  assert.ok(insights.pageHighlights.every(h => h.docId === doc1));

  // Verify rootCause & task priority helpers
  assert.ok(computeRootCauseScore({ pKnown: 0.2, confidence: 0.8, pathWeight: 0.9, downstreamImpact: 0.8 }) >
    computeRootCauseScore({ pKnown: 0.85, confidence: 0.8, pathWeight: 0.9, downstreamImpact: 0.8 }));
  assert.ok(computeTaskPriorityScore({ weakness: 0.9, impact: 0.8, decay: 0.7, friction: 0.5, uncertainty: 0.3, estimatedMinutes: 3 }) > 50);

  // Feedback: snooze aliasing -> drops out of todayQueue
  const snoozeRes = await s.req('memory/feedback', 'POST', { course, topicKey: 'aliasing', action: 'snooze', snoozeDays: 5 });
  assert.equal(snoozeRes.status, 200);
  assert.equal(snoozeRes.data.ok, true);
  assert.ok(snoozeRes.data.delta);
  const afterSnooze = (await s.req(`memory/insights?course=${encodeURIComponent(course)}`)).data;
  assert.ok(!afterSnooze.todayQueue.some(item => item.topicKey === 'aliasing'), 'snoozed topic must leave todayQueue');

  // Feedback: dismiss_false_positive on omega_conv -> hides from todayQueue and pageHighlights, triggering allCaughtUp!
  const dismissRes = await s.req('memory/feedback', 'POST', { course, topicKey: 'omega_conv', action: 'dismiss_false_positive', note: '已熟练' });
  assert.equal(dismissRes.status, 200);
  const afterDismiss = (await s.req(`memory/insights?course=${encodeURIComponent(course)}`)).data;
  assert.equal(afterDismiss.todayQueue.length, 0, 'allCaughtUp must never stuff mastered/dismissed cards into todayQueue');
  assert.equal(afterDismiss.summary.allCaughtUp, true);
  assert.ok(!afterDismiss.pageHighlights.some(h => h.topicKey === 'omega_conv'));

  // Feedback: confirm_mastered & invalid payload validation
  const confirmRes = await s.req('memory/feedback', 'POST', { course, topicKey: 'aliasing', action: 'confirm_mastered' });
  assert.equal(confirmRes.status, 200);
  assert.equal(confirmRes.data.delta.band, 'mastered');
  assert.equal(confirmRes.data.delta.masteryPct, 95);

  const badRes = await s.req('memory/feedback', 'POST', { course, topicKey: 'aliasing', action: 'invalid_action' });
  assert.equal(badRes.status, 400);
});
