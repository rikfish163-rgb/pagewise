import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  buildInvalidateSignalStmt,
  recordMemorySignal,
} from '../server/memory-signals.ts';
import { handleStudy } from '../server/study-service.ts';
import { applyMigrations } from './sqlite-migrations.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-25T05:00:00Z');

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

function setupService(owner = 'alice') {
  const sql = new DatabaseSync(':memory:');
  applyMigrations(sql);
  sql.exec(
    'CREATE TABLE IF NOT EXISTS study_mastery (owner TEXT NOT NULL, thread_id TEXT NOT NULL, question TEXT NOT NULL, mastered_at INTEGER, PRIMARY KEY (owner, thread_id, question))',
  );

  const db = makeDb(sql);
  const objects = new Map();
  const bucket = {
    async put(k, v) { objects.set(k, v); },
    async delete(k) { objects.delete(k); },
    async get(k) {
      const v = objects.get(k);
      return v
        ? { body: v, async arrayBuffer() { return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength); } }
        : null;
    },
  };
  const ctx = {
    db,
    bucket,
    owner,
    key: 'test-key',
    async answer() { return { answer: '默认讲解', usage: { costUsd: 0.002 } }; },
  };
  const req = async (path, method = 'GET', value) => {
    const init = { method };
    if (value instanceof FormData) init.body = value;
    else if (value) {
      init.body = JSON.stringify(value);
      init.headers = { 'content-type': 'application/json' };
    }
    const response = await handleStudy(
      new Request('https://test/api/study/' + path, init),
      path.split('?')[0].split('/'),
      ctx,
    );
    return { status: response.status, data: await response.json() };
  };
  const doc = async (course = '信号与系统', name = 'lecture-1.pdf') => {
    const form = new FormData();
    form.set('course', course);
    form.set('file', new File(['%PDF-1.7\ntest'], name, { type: 'application/pdf' }));
    const res = await req('docs', 'POST', form);
    assert.equal(res.status, 200);
    return res.data.id;
  };
  return { sql, db, ctx, req, doc };
}

test('v5 allCaughtUp state 1: brand-new account (no docs, no history) -> allCaughtUp=false, hasStudyHistory=false', async () => {
  const s = setupService('fresh-user');
  const res = await s.req('memory/insights');
  assert.equal(res.status, 200);
  const { summary, todayQueue, recommendedBudget } = res.data;
  assert.equal(summary.allCaughtUp, false, 'brand-new account must never report allCaughtUp=true');
  assert.equal(summary.hasStudyHistory, false);
  assert.equal(summary.reviewedFlashcardsCount, 0);
  assert.equal(summary.dueTodayCount, 0);
  assert.equal(summary.dueFlashcardsCount, 0);
  assert.deepEqual(todayQueue, []);
  assert.equal(recommendedBudget, 3);
});

test('v5 allCaughtUp state 2: account with docs uploaded but zero study history -> allCaughtUp=false', async () => {
  const s = setupService('docs-only-user');
  const course = '线性代数';
  await s.doc(course, 'ch1-matrices.pdf');
  await s.doc(course, 'ch2-eigenvalues.pdf');

  const allRes = await s.req('memory/insights');
  assert.equal(allRes.status, 200);
  assert.equal(allRes.data.summary.allCaughtUp, false);
  assert.equal(allRes.data.summary.hasStudyHistory, false);
  assert.equal(allRes.data.summary.reviewedFlashcardsCount, 0);
  assert.equal(allRes.data.recommendedBudget, 3);

  const courseRes = await s.req(`memory/insights?course=${encodeURIComponent(course)}`);
  assert.equal(courseRes.status, 200);
  assert.equal(courseRes.data.summary.allCaughtUp, false);
  assert.equal(courseRes.data.summary.hasStudyHistory, false);
  assert.equal(courseRes.data.recommendedBudget, 3);
});

test('v5 allCaughtUp state 3a: active mastered topic history + nothing due -> allCaughtUp=true', async () => {
  const s = setupService('mastered-topic-user');
  const course = '信号与系统';
  const docId = await s.doc(course, 'fourier.pdf');

  await recordMemorySignal(
    s.db,
    'mastered-topic-user',
    {
      course,
      topicKey: 'fourier_shift',
      topic: '傅里叶时移性质',
      docId,
      page: 4,
      sourceKind: 'drill',
      outcome: 'positive',
      dedupeKey: 'sig:fourier:drill-1',
      occurredAt: Date.now() - 2000,
    },
    Date.now() - 2000,
  );

  await recordMemorySignal(
    s.db,
    'mastered-topic-user',
    {
      course,
      topicKey: 'fourier_shift',
      topic: '傅里叶时移性质',
      docId,
      page: 4,
      sourceKind: 'feedback',
      outcome: 'positive',
      dedupeKey: 'sig:fourier:mastered',
      payload: { action: 'confirm_mastered' },
      occurredAt: Date.now() - 1000,
    },
    Date.now(),
  );

  const res = await s.req(`memory/insights?course=${encodeURIComponent(course)}`);
  assert.equal(res.status, 200);
  assert.equal(res.data.summary.hasStudyHistory, true);
  assert.equal(res.data.summary.allCaughtUp, true);
  assert.equal(res.data.summary.reviewedFlashcardsCount, 0);
  assert.equal(res.data.todayQueue.length, 0);
  assert.equal(res.data.recommendedBudget, 3);
});

test('v5 allCaughtUp state 3b: study_review_logs history + nothing due -> allCaughtUp=true (and course-scoped)', async () => {
  const s = setupService('flashcard-history-user');
  await s.doc('高等数学', 'limits.pdf');
  await s.doc('概率论', 'bayes.pdf');

  const now = Date.now();
  // Insert a review log ONLY for 高等数学, and a future (not due) flashcard schedule.
  s.sql
    .prepare(
      `INSERT INTO study_review_logs(id, owner, card_id, course, kind, rating, scheduled_days, forgetting_risk, reviewed_at)
       VALUES(?, ?, ?, ?, 'flashcard', 'good', 4, 15, ?)`,
    )
    .run('rev-1', 'flashcard-history-user', 'card-1', '高等数学', now - 3600_000);
  s.sql
    .prepare(
      `INSERT INTO study_flashcard_schedules(owner, card_id, course, stability, difficulty, reps, lapses, last_rating, last_reviewed_at, next_review_at, updated_at)
       VALUES(?, ?, ?, 4, 5, 1, 0, 'good', ?, ?, ?)`,
    )
    .run('flashcard-history-user', 'card-1', '高等数学', now - 3600_000, now + 4 * DAY_MS, now);

  // Course with review history and nothing due -> allCaughtUp=true
  const calcRes = await s.req(`memory/insights?course=${encodeURIComponent('高等数学')}`);
  assert.equal(calcRes.status, 200);
  assert.equal(calcRes.data.summary.hasStudyHistory, true);
  assert.equal(calcRes.data.summary.reviewedFlashcardsCount, 1);
  assert.equal(calcRes.data.summary.dueFlashcardsCount, 0);
  assert.equal(calcRes.data.summary.allCaughtUp, true);

  // Other course with docs but NO study history -> allCaughtUp=false
  const probRes = await s.req(`memory/insights?course=${encodeURIComponent('概率论')}`);
  assert.equal(probRes.status, 200);
  assert.equal(probRes.data.summary.hasStudyHistory, false);
  assert.equal(probRes.data.summary.reviewedFlashcardsCount, 0);
  assert.equal(probRes.data.summary.allCaughtUp, false);

  // Global view across all courses sees the review log -> allCaughtUp=true
  const globalRes = await s.req('memory/insights');
  assert.equal(globalRes.status, 200);
  assert.equal(globalRes.data.summary.hasStudyHistory, true);
  assert.equal(globalRes.data.summary.reviewedFlashcardsCount, 1);
  assert.equal(globalRes.data.summary.allCaughtUp, true);
});

test('v5 recommendedBudget: 3 for light/cold-start load, 10 for heavier load, never 25', async () => {
  const s = setupService('budget-user');
  const course = '信号与系统';
  const docId = await s.doc(course, 'dsp.pdf');
  const now = Date.now();

  // 1 urgent topic + 0 due flashcards -> recommendedBudget = 3
  await recordMemorySignal(
    s.db,
    'budget-user',
    {
      course,
      topicKey: 'topic_1',
      topic: '冲激响应',
      docId,
      page: 2,
      sourceKind: 'exam',
      outcome: 'negative',
      dedupeKey: 'budget:sig:1',
      occurredAt: now - 2000,
    },
    now,
  );
  const lightRes = await s.req(`memory/insights?course=${encodeURIComponent(course)}`);
  assert.equal(lightRes.data.summary.urgentTopicsCount, 1);
  assert.equal(lightRes.data.recommendedBudget, 3);

  // Add a 2nd urgent topic -> urgentTopicsCount = 2 -> recommendedBudget = 10 (never 25)
  await recordMemorySignal(
    s.db,
    'budget-user',
    {
      course,
      topicKey: 'topic_2',
      topic: '卷积积分',
      docId,
      page: 5,
      sourceKind: 'exam',
      outcome: 'negative',
      dedupeKey: 'budget:sig:2',
      occurredAt: now - 1000,
    },
    now,
  );
  const heavyRes = await s.req(`memory/insights?course=${encodeURIComponent(course)}`);
  assert.equal(heavyRes.data.summary.urgentTopicsCount, 2);
  assert.equal(heavyRes.data.recommendedBudget, 10);
  assert.notEqual(heavyRes.data.recommendedBudget, 25);

  // Even with many due flashcards, recommendedBudget stays 10 and never 25
  for (let i = 0; i < 12; i += 1) {
    s.sql
      .prepare(
        `INSERT INTO study_flashcard_schedules(owner, card_id, course, stability, difficulty, reps, lapses, last_rating, last_reviewed_at, next_review_at, updated_at)
         VALUES(?, ?, ?, 1, 6, 1, 1, 'again', ?, ?, ?)`,
      )
      .run('budget-user', `fc-${i}`, course, now - 2 * DAY_MS, now - DAY_MS, now);
  }
  const veryHeavyRes = await s.req(`memory/insights?course=${encodeURIComponent(course)}`);
  assert.equal(veryHeavyRes.data.summary.dueFlashcardsCount, 12);
  assert.equal(veryHeavyRes.data.recommendedBudget, 10);
});

test('buildInvalidateSignalStmt: invalidates target (owner, dedupe_key) and preserves earlier invalidated_at via COALESCE', async () => {
  const s = setupService('alice');
  const course = '操作系统';
  const t0 = NOW - 5000;
  const t1 = NOW - 2000;
  const t2 = NOW;

  await recordMemorySignal(
    s.db,
    'alice',
    {
      course,
      topicKey: 'deadlock',
      topic: '死锁四条件',
      sourceKind: 'qa',
      outcome: 'negative',
      dedupeKey: 'qa:thread-1:turn-2',
      occurredAt: t0,
    },
    t0,
  );
  await recordMemorySignal(
    s.db,
    'alice',
    {
      course,
      topicKey: 'paging',
      topic: '页表映射',
      sourceKind: 'qa',
      outcome: 'negative',
      dedupeKey: 'qa:thread-1:turn-3',
      occurredAt: t0,
    },
    t0,
  );
  await recordMemorySignal(
    s.db,
    'bob',
    {
      course,
      topicKey: 'deadlock',
      topic: '死锁四条件',
      sourceKind: 'qa',
      outcome: 'negative',
      dedupeKey: 'qa:thread-1:turn-2',
      occurredAt: t0,
    },
    t0,
  );

  // Invalidate alice's turn-2 signal atomically via batch
  await s.db.batch([
    buildInvalidateSignalStmt(s.db, 'alice', 'qa:thread-1:turn-2', t1),
  ]);

  const readInv = (owner, dedupeKey) =>
    s.sql
      .prepare('SELECT invalidated_at FROM memory_signal_events WHERE owner = ? AND dedupe_key = ?')
      .get(owner, dedupeKey)?.invalidated_at;

  assert.equal(readInv('alice', 'qa:thread-1:turn-2'), t1);
  assert.equal(readInv('alice', 'qa:thread-1:turn-3'), null, 'other dedupeKey for same owner must remain active');
  assert.equal(readInv('bob', 'qa:thread-1:turn-2'), null, 'same dedupeKey for other owner must remain active');

  // Re-running with a later timestamp must NOT overwrite the original invalidated_at (COALESCE)
  await buildInvalidateSignalStmt(s.db, 'alice', 'qa:thread-1:turn-2', t2).run();
  assert.equal(readInv('alice', 'qa:thread-1:turn-2'), t1);
});
