import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  computeProjectDiagnostics,
  computeTopicDiagnostics,
  makeIndexTask,
  weaknessDrillPrompt,
} from '../lib/learning-memory.ts';
import {
  detectPendingFriction,
  difficultyQuestions,
  hasDifficultySignal,
} from '../server/memory-retrieval.ts';
import { ProjectMemory, readEvidence } from '../server/project-memory.ts';
import { handleStudy } from '../server/study-service.ts';
import { applyMigrations } from './sqlite-migrations.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-01T12:00:00Z');

function makeEvidence(overrides = {}) {
  return {
    documentId: 'doc-1',
    threadId: 'thread-1',
    file: '采样与混叠.pdf',
    page: 4,
    question: '为什么采样后会混叠？',
    askedAt: NOW - 2 * 60 * 60 * 1000,
    detail: '把离散采样相同误当作原信号相同',
    kind: 'practice',
    ...overrides,
  };
}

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

function setupService({ migrateTo } = {}) {
  const sql = new DatabaseSync(':memory:');
  if (migrateTo !== undefined) applyMigrations(sql, { to: migrateTo });
  else applyMigrations(sql);
  // Ensure legacy study_mastery table exists when calling ProjectMemory directly.
  sql.exec('CREATE TABLE IF NOT EXISTS study_mastery (owner TEXT NOT NULL, thread_id TEXT NOT NULL, question TEXT NOT NULL, PRIMARY KEY (owner, thread_id, question))');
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
    async answer() { return { answer: '默认回答', usage: { costUsd: 0.002 } }; },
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

test('computeTopicDiagnostics enforces practice-only ceiling and never auto-masters', () => {
  const evidence = Array.from({ length: 8 }, (_, i) => makeEvidence({
    threadId: `t-${i}`,
    kind: 'practice',
    askedAt: NOW - i * 3600_000,
  }));
  const diag = computeTopicDiagnostics(evidence, false, NOW);
  assert.equal(diag.band, 'developing');
  assert.ok(diag.masteryScore <= 55, `practice-only masteryScore must be <= 55, got ${diag.masteryScore}`);
  assert.equal(diag.weaknessScore, 0);
  assert.equal(diag.gapCount, 0);
  assert.equal(diag.practiceCount, 8);
  assert.equal(diag.recommendedAction, 'drill');
  assert.equal(diag.nextReviewAt, evidence[0].askedAt + 7 * DAY_MS);
  assert.equal(diag.dueForReview, false);
});

test('computeTopicDiagnostics applies recurrence, cross-thread multipliers, decay, and spaced-repetition due state', () => {
  const singleOldGap = computeTopicDiagnostics([
    makeEvidence({
      kind: 'gap',
      askedAt: NOW - 4 * DAY_MS,
      errorType: 'concept',
      misconception: '混淆角频率与普通频率',
    }),
  ], false, NOW);
  assert.equal(singleOldGap.band, 'shaky');
  assert.equal(singleOldGap.gapCount, 1);
  assert.equal(singleOldGap.latestErrorType, 'concept');
  assert.equal(singleOldGap.latestMisconception, '混淆角频率与普通频率');
  assert.equal(singleOldGap.recommendedAction, 'revisit_source');
  assert.equal(singleOldGap.dueForReview, true); // 4 days old > 3 day interval

  const recurringCrossThread = computeTopicDiagnostics([
    makeEvidence({
      threadId: 't-2',
      documentId: 'doc-2',
      kind: 'gap',
      askedAt: NOW - 26 * 3600_000,
      errorType: 'boundary',
      misconception: '遗漏 2 倍截止频率边界',
    }),
    makeEvidence({
      threadId: 't-1',
      documentId: 'doc-1',
      kind: 'gap',
      askedAt: NOW - 3 * DAY_MS,
      errorType: 'concept',
    }),
  ], false, NOW);
  assert.equal(recurringCrossThread.band, 'weak');
  assert.ok(recurringCrossThread.weaknessScore >= 75, `expected high weaknessScore, got ${recurringCrossThread.weaknessScore}`);
  assert.equal(recurringCrossThread.recommendedAction, 'drill');
  assert.equal(recurringCrossThread.dueForReview, true); // 26h > 24h interval for weak
  assert.equal(recurringCrossThread.latestErrorType, 'boundary');

  // Progress after latest gap reduces weakness and lifts mastery (capped at 85 unless manually mastered).
  const improving = computeTopicDiagnostics([
    makeEvidence({ threadId: 't-3', kind: 'progress', askedAt: NOW - 1000 }),
    makeEvidence({ threadId: 't-2', kind: 'progress', askedAt: NOW - 2000 }),
    makeEvidence({ threadId: 't-1', kind: 'gap', askedAt: NOW - 2 * DAY_MS }),
  ], false, NOW);
  assert.ok(improving.weaknessScore < singleOldGap.weaknessScore);
  assert.ok(improving.masteryScore <= 85);
  assert.equal(improving.band, 'shaky');

  // Manual mastery pins masteryScore to 95, drops weakness <= 10, sets 21-day review cadence.
  const mastered = computeTopicDiagnostics([
    makeEvidence({ threadId: 't-1', kind: 'gap', askedAt: NOW - 2 * DAY_MS }),
    makeEvidence({ threadId: 't-2', kind: 'gap', askedAt: NOW - 3 * DAY_MS }),
  ], true, NOW);
  assert.equal(mastered.band, 'mastered');
  assert.equal(mastered.masteryScore, 95);
  assert.ok(mastered.weaknessScore <= 10);
  assert.equal(mastered.recommendedAction, 'verify_mastery');
  assert.equal(mastered.nextReviewAt, NOW - 2 * DAY_MS + 21 * DAY_MS);
  assert.equal(mastered.dueForReview, false);
});

test('computeProjectDiagnostics ranks topWeaknesses and aggregates band counts accurately', () => {
  const cards = [
    {
      key: 'alias',
      topic: '频谱混叠',
      stage: 'review',
      count: 2,
      evidence: [
        makeEvidence({ threadId: 't1', kind: 'gap', askedAt: NOW - 2 * DAY_MS, misconception: '混叠条件漏掉 2 倍', errorType: 'boundary' }),
        makeEvidence({ threadId: 't2', kind: 'gap', askedAt: NOW - 3 * DAY_MS }),
      ],
    },
    {
      key: 'phase',
      topic: '相位差',
      stage: 'review',
      count: 1,
      evidence: [makeEvidence({ threadId: 't3', kind: 'gap', askedAt: NOW - 4 * DAY_MS, errorType: 'concept' })],
    },
    {
      key: 'dft',
      topic: '离散傅里叶变换',
      stage: 'practice',
      count: 1,
      evidence: [makeEvidence({ threadId: 't4', kind: 'practice', askedAt: NOW - 1 * DAY_MS })],
    },
    {
      key: 'nyquist',
      topic: '奈奎斯特速率',
      stage: 'mastered',
      count: 1,
      evidence: [makeEvidence({ threadId: 't5', kind: 'progress', askedAt: NOW - 1 * DAY_MS })],
    },
  ];
  const diag = computeProjectDiagnostics(cards, [], NOW);
  assert.equal(diag.weakCount, 1);
  assert.equal(diag.shakyCount, 1);
  assert.equal(diag.developingCount, 1);
  assert.equal(diag.masteredCount, 1);
  assert.equal(diag.dueCount, 2);
  assert.deepEqual(diag.topWeaknesses.map(w => w.topicKey), ['alias', 'phase']);
  assert.equal(diag.topWeaknesses[0].misconception, '混叠条件漏掉 2 倍');
  assert.equal(diag.topWeaknesses[0].errorType, 'boundary');
});

test('makeIndexTask requests optional v2 fields and weaknessDrillPrompt builds rich bilingual prompts', () => {
  const card = {
    key: 'alias',
    topic: '频谱混叠',
    stage: 'review',
    count: 1,
    evidence: [
      makeEvidence({
        kind: 'gap',
        file: '第3讲.pdf',
        page: 6,
        misconception: '把采样频率等于截止频率误认为不混叠',
        errorType: 'boundary',
      }),
    ],
  };
  const task = makeIndexTask([{
    threadId: 't1',
    turn: 1,
    file: '第3讲.pdf',
    page: 6,
    question: '采样率等于最高频率会怎样？',
    answer: '会发生混叠',
    excerpt: '采样定理',
    previous: '',
    askedAt: NOW,
  }], [card]);
  assert.match(task.instructions, /misconception/);
  assert.match(task.instructions, /errorType/);
  assert.match(task.instructions, /confidence/);
  const parsedInput = JSON.parse(task.input);
  assert.equal(parsedInput.existing[0].topic, '频谱混叠');
  assert.equal(parsedInput.samples[0].page, 6);

  const zhPrompt = weaknessDrillPrompt(card, 'zh-CN');
  assert.match(zhPrompt, /频谱混叠/);
  assert.match(zhPrompt, /把采样频率等于截止频率误认为不混叠/);
  assert.match(zhPrompt, /边界条件/);
  assert.match(zhPrompt, /第3讲\.pdf/);

  const enPrompt = weaknessDrillPrompt(card, 'en');
  assert.match(enPrompt, /频谱混叠/);
  assert.match(enPrompt, /boundary condition oversight/);
  assert.match(enPrompt, /Page 6/);
});

test('expanded difficultySignal and detectPendingFriction catch CN/EN cues and multi-turn friction', () => {
  for (const cue of ['我还是搞混了这两个概念', '这一步我算错了，推不出来', '为什么还是不对？', "I'm still confused here", "I don't understand why", 'I got stuck on step 2', 'I keep getting them mixed up', 'Why does it still diverge?']) {
    assert.equal(hasDifficultySignal(cue), true, `expected cue to match: ${cue}`);
  }
  assert.deepEqual(difficultyQuestions([
    { role: 'user', content: 'Please explain this theorem.' },
    { role: 'assistant', content: 'Here is the proof.' },
    { role: 'user', content: 'I am stuck on the boundary step.' },
  ]), ['I am stuck on the boundary step.']);

  const signals = detectPendingFriction([
    {
      threadId: 't-unanswered',
      docId: 'd1',
      file: 'a.pdf',
      page: 2,
      messages: [{ role: 'user', content: '我完全没懂' }],
    },
    {
      threadId: 't-cue',
      docId: 'd1',
      file: 'a.pdf',
      page: 3,
      messages: JSON.stringify([
        { role: 'user', content: '为什么这里还是推不出来？', page: 5 },
        { role: 'assistant', content: '因为缺少归一化系数。' },
      ]),
    },
    {
      threadId: 't-multi',
      docId: 'd2',
      file: 'b.pdf',
      page: 8,
      messages: [
        { role: 'user', content: '先看第一行' },
        { role: 'assistant', content: '解释 1' },
        { role: 'user', content: '再看第二行' },
        { role: 'assistant', content: '解释 2' },
        { role: 'user', content: '第三步变换怎么过来的？' },
        { role: 'assistant', content: '解释 3' },
      ],
    },
    {
      threadId: 't-normal',
      docId: 'd2',
      file: 'b.pdf',
      page: 1,
      messages: [
        { role: 'user', content: '请概括这一页的要点。' },
        { role: 'assistant', content: '要点如下。' },
      ],
    },
  ]);

  assert.equal(signals.length, 2);
  assert.deepEqual(signals[0], {
    threadId: 't-cue',
    docId: 'd1',
    file: 'a.pdf',
    page: 5,
    excerpt: '为什么这里还是推不出来？',
    reason: 'difficulty_cue',
  });
  assert.deepEqual(signals[1], {
    threadId: 't-multi',
    docId: 'd2',
    file: 'b.pdf',
    page: 8,
    excerpt: '第三步变换怎么过来的？',
    reason: 'multi_turn_friction',
  });
});

test('readEvidence tolerates partial batches while strictly rejecting malformed or empty records', () => {
  const snapshot = {
    samples: [
      { threadId: 't1', turn: 1, askedAt: 100 },
      { threadId: 't2', turn: 1, askedAt: 200 },
      { threadId: 't3', turn: 1, askedAt: 300 },
    ],
    existing: [{ key: '频谱混叠', topic: '频谱混叠' }],
  };

  // Partial batch (2 of 3 samples returned) succeeds and preserves rich metadata.
  const partial = readEvidence(JSON.stringify({
    records: [
      {
        n: 1,
        kind: 'gap',
        existing: 1,
        detail: '混淆采样率下界',
        misconception: '误以为 fs = fm 即可重建',
        errorType: 'boundary',
        confidence: 92.4,
      },
      { n: 3, kind: 'skip' },
    ],
  }), snapshot);
  assert.equal(partial.length, 2);
  assert.equal(partial[0].threadId, 't1');
  assert.equal(partial[0].topic, '频谱混叠');
  assert.equal(partial[0].confidence, 92);
  assert.equal(partial[0].misconception, '误以为 fs = fm 即可重建');
  assert.equal(partial[0].errorType, 'boundary');
  assert.equal(partial[1].threadId, 't3');
  assert.equal(partial[1].topicKey, undefined);

  // Malformed optional fields are sanitized without failing valid records.
  const sanitized = readEvidence(JSON.stringify({
    records: [{ n: 2, kind: 'practice', topic: '相位', detail: '追问相位定义', confidence: 999, errorType: 'invalid_type' }],
  }), snapshot);
  assert.equal(sanitized[0].confidence, 100);
  assert.equal(sanitized[0].errorType, null);

  // Strict rejections preserved.
  for (const invalid of [
    JSON.stringify({ records: [] }),
    JSON.stringify({ records: [{ n: 1, kind: 'skip' }, { n: 1, kind: 'skip' }] }),
    JSON.stringify({ records: [{ n: 0, kind: 'skip' }] }),
    JSON.stringify({ records: [{ n: 4, kind: 'skip' }] }),
    JSON.stringify({ records: [{ n: 1, kind: 'unknown', topic: 'a', detail: 'b' }] }),
    JSON.stringify({ records: [{ n: 1, kind: 'gap', topic: '   ', detail: '缺少主题' }] }),
    JSON.stringify({ records: [{ n: 1, kind: 'gap', topic: '主题', detail: '   ' }] }),
  ]) {
    assert.throws(() => readEvidence(invalid, snapshot));
  }
});

test('partial-batch finish leaves omitted turns queued, persists memory_topic_state, and updates on setMastered', async () => {
  const s = setupService();
  const course = '信号与系统';
  const docId = await s.doc(course);
  const t1 = await s.thread(docId, '混叠', 4);
  const t2 = await s.thread(docId, '量化', 6);
  await s.req(`threads/${t1}/ask`, 'POST', {question:'为什么还是搞混了混叠条件？'});
  await s.req(`threads/${t2}/ask`, 'POST', {question:'量化误差怎么算？'});

  // Before indexing, pendingSignals surfaces instant friction with zero LLM cost!
  const before = (await s.req(`memory?course=${encodeURIComponent(course)}`)).data;
  assert.equal(before.remaining, 2);
  assert.equal(before.cards.length, 0);
  assert.equal(before.diagnostics.pendingSignals.length, 1);
  assert.equal(before.diagnostics.pendingSignals[0].threadId, t1);
  assert.equal(before.diagnostics.pendingSignals[0].reason, 'difficulty_cue');

  // Index only 1 of the 2 samples in this batch (partial batch tolerance).
  const started = (await s.req('memory/start', 'POST', { course, threadId: t1 })).data;
  assert.equal(JSON.parse(started.job.task.input).samples.length, 2);
  const finishRes = await s.req('memory/finish', 'POST', {
    course,
    token: started.job.token,
    output: JSON.stringify({
      records: [{
        n: 1,
        kind: 'gap',
        topic: '频谱混叠',
        detail: '遗漏 2 倍最高频率条件',
        misconception: '以为采样率等于最高频率就不会混叠',
        errorType: 'boundary',
        confidence: 88,
      }],
    }),
  });
  assert.equal(finishRes.status, 200);

  // Omitted sample t2 remains queued (remaining === 1); t1 is indexed with full diagnostics and pendingSignal cleared!
  const mid = (await s.req(`memory?course=${encodeURIComponent(course)}`)).data;
  assert.equal(mid.remaining, 1);
  assert.equal(mid.indexed, 1);
  assert.equal(mid.cards.length, 1);
  assert.equal(mid.cards[0].diagnostics.band, 'shaky');
  assert.equal(mid.cards[0].diagnostics.latestMisconception, '以为采样率等于最高频率就不会混叠');
  assert.equal(mid.cards[0].diagnostics.latestErrorType, 'boundary');
  assert.equal(mid.cards[0].evidence[0].confidence, 88);
  assert.equal(mid.diagnostics.pendingSignals.length, 0);

  // Verify memory_topic_state was persisted in D1.
  const stateRow = s.sql.prepare('SELECT mastery_score, weakness_score, gap_count, summary FROM memory_topic_state WHERE owner=? AND course=? AND topic_key=?')
    .get('alice', course, mid.cards[0].key);
  assert.ok(stateRow, 'memory_topic_state row should be persisted on finish');
  assert.equal(stateRow.gap_count, 1);
  assert.ok(stateRow.weakness_score > 0);
  assert.equal(stateRow.summary, '以为采样率等于最高频率就不会混叠');

  // Marking as mastered updates memory_topic_state immediately.
  assert.equal((await s.req('memory/status', 'POST', { course, topic: mid.cards[0].key, mastered: true })).status, 200);
  const masteredRow = s.sql.prepare('SELECT mastery_score, weakness_score, last_reviewed_at FROM memory_topic_state WHERE owner=? AND course=? AND topic_key=?')
    .get('alice', course, mid.cards[0].key);
  assert.equal(masteredRow.mastery_score, 95);
  assert.ok(masteredRow.weakness_score <= 10);
  assert.ok(masteredRow.last_reviewed_at > 0);
});

test('site-model memory/index path also persists memory_topic_state cleanly', async () => {
  const s = setupService();
  const course = '线性代数';
  const docId = await s.doc(course, '矩阵.pdf');
  const t1 = await s.thread(docId, '特征值', 2);
  await s.req(`threads/${t1}/ask`, 'POST', {question:'特征值为什么不能是零？'});

  s.ctx.answer = async () => ({
    answer: JSON.stringify({
      records: [{
        n: 1,
        kind: 'gap',
        topic: '特征值与可逆性',
        detail: '误以为任何矩阵特征值都非零',
        misconception: '把不可逆矩阵的零特征值排除在外',
        errorType: 'concept',
        confidence: 91,
      }],
    }),
    usage: { costUsd: 0.003 },
  });

  const indexed = await s.req('memory/index', 'POST', { course });
  assert.equal(indexed.status, 200);
  assert.equal(indexed.data.indexed, true);

  const row = s.sql.prepare('SELECT topic_key, gap_count, weakness_score, summary FROM memory_topic_state WHERE owner=? AND course=?')
    .get('alice', course);
  assert.ok(row, 'site model index path must sync memory_topic_state');
  assert.equal(row.gap_count, 1);
  assert.ok(row.weakness_score >= 25);
  assert.equal(row.summary, '把不可逆矩阵的零特征值排除在外');
});

test('ProjectMemory gracefully tolerates pre-Pagewise 2.0 DBs lacking memory_topic_state and v2 evidence columns', async () => {
  const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8')).entries;
  const pagewiseV2Index = journal.findIndex(entry => entry.tag === '0013_pagewise_v2');
  assert.ok(pagewiseV2Index > 0, 'Pagewise 2.0 migration must exist in journal');

  const s = setupService({ migrateTo: pagewiseV2Index });
  const course = '旧库课程';
  const docId = await s.doc(course, 'legacy.pdf');
  const t1 = await s.thread(docId, '旧概念', 1);
  await s.req(`threads/${t1}/ask`, 'POST', {question:'这个定义我不懂'});

  const pm = new ProjectMemory(s.db, 'alice');
  const before = await pm.view(course);
  assert.equal(before.remaining, 1);
  assert.equal(before.diagnostics.pendingSignals.length, 1);

  const { job } = await pm.start(course, t1);
  assert.ok(job);
  await pm.finish(course, job.token, JSON.stringify({
    records: [{
      n: 1,
      kind: 'gap',
      topic: '旧概念',
      detail: '定义混淆',
      misconception: '把充分条件当成必要条件',
      errorType: 'concept',
      confidence: 80,
    }],
  }));

  const after = await pm.view(course);
  assert.equal(after.remaining, 0);
  assert.equal(after.cards.length, 1);
  assert.equal(after.cards[0].stage, 'review');
  assert.equal(after.cards[0].diagnostics.band, 'shaky');

  const updated = await pm.setMastered(course, after.cards[0].key, true);
  assert.equal(updated, true);
  const masteredView = await pm.view(course);
  assert.equal(masteredView.cards[0].stage, 'mastered');
  assert.equal(masteredView.cards[0].diagnostics.band, 'mastered');
});

test('computeTopicDiagnostics differentiates errorType severity, FSRS retrievability decay, and diagnosticSummary', () => {
  const recallGap = computeTopicDiagnostics([
    makeEvidence({ kind: 'gap', askedAt: NOW - 1 * DAY_MS, errorType: 'recall' }),
  ], false, NOW);
  const conceptGap = computeTopicDiagnostics([
    makeEvidence({ kind: 'gap', askedAt: NOW - 1 * DAY_MS, errorType: 'concept' }),
  ], false, NOW);
  assert.ok(conceptGap.weaknessScore > recallGap.weaknessScore, 'concept gap should outweigh recall gap');
  assert.equal(conceptGap.dominantErrorType, 'concept');
  assert.ok(typeof conceptGap.retrievability === 'number' && conceptGap.retrievability > 0 && conceptGap.retrievability <= 100);
  assert.ok(typeof conceptGap.stabilityDays === 'number' && conceptGap.stabilityDays > 0);
  assert.match(conceptGap.diagnosticSummary ?? '', /概念混淆/);

  const staleGap = computeTopicDiagnostics([
    makeEvidence({ kind: 'gap', askedAt: NOW - 10 * DAY_MS, errorType: 'concept' }),
  ], false, NOW);
  assert.ok((staleGap.retrievability ?? 100) < (conceptGap.retrievability ?? 0), 'older unreviewed gap must have lower retrievability');
});
