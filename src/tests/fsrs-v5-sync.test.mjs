import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applyMigrations } from './sqlite-migrations.mjs';
import {
  DAY_MS,
  FSRS_V5_ALGORITHM_VERSION,
  fsrsV5Retrievability,
  parseFsrsStateJson,
  reviewCard,
  reviewCardFsrsV5,
} from '../lib/fsrs-ebbinghaus.ts';
import { handleFsrsReview } from '../server/fsrs-review-service.ts';

function createFixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  applyMigrations(sql);
  const db = {
    prepare(query) {
      const stmt = sql.prepare(query);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        first: () => stmt.get(...args) ?? null,
        all: () => ({ results: stmt.all(...args) }),
        run: () => ({ meta: stmt.run(...args) }),
      };
    },
    batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = statements.map(stmt => stmt.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const ctx = { db, owner: 'alice', origin: 'http://localhost:5173' };
  async function call(action = '', data, status = 200) {
    const path = action ? `review/fsrs/${action}` : 'review/fsrs';
    const req = new Request(`${ctx.origin}/api/study/${path}`, data === undefined ? {} : {
      method: 'POST',
      body: JSON.stringify(data),
    });
    const response = await handleFsrsReview(req, path.split('/'), ctx);
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body).slice(0, 300));
    return body;
  }
  return { ctx, sql, call };
}

test('reviewCardFsrsV5 persists official ts-fsrs v5 state while legacy reviewCard stays intact', () => {
  const t0 = Date.UTC(2026, 5, 1, 8, 0, 0);
  const legacy = reviewCard({ cardId: 'legacy-1', course: 'Signals' }, 'good', t0);
  assert.equal(legacy.scheduledDays, 1);

  const s1 = reviewCardFsrsV5({ cardId: 'v5-1', course: 'Signals' }, 'good', t0, { anchorMilestones: true });
  assert.equal(s1.algorithmVersion, FSRS_V5_ALGORITHM_VERSION);
  assert.equal(s1.scheduledDays, 1);
  assert.equal(s1.revision, 1);
  assert.ok(s1.fsrsStateJson, 'fsrsStateJson must be persisted');
  const parsed1 = parseFsrsStateJson(s1.fsrsStateJson);
  assert.ok(parsed1);
  assert.equal(parsed1.reps, 1);
  assert.ok(parsed1.stability > 0);
  assert.ok(parsed1.difficulty >= 1 && parsed1.difficulty <= 10);

  // Retrievability decays monotonically over time via ts-fsrs forgetting curve
  const rAt0 = fsrsV5Retrievability(s1.fsrsStateJson, t0);
  const rAt1d = fsrsV5Retrievability(s1.fsrsStateJson, t0 + DAY_MS);
  const rAt5d = fsrsV5Retrievability(s1.fsrsStateJson, t0 + 5 * DAY_MS);
  assert.equal(rAt0, 1);
  assert.ok(rAt1d !== null && rAt5d !== null && rAt1d > rAt5d && rAt5d > 0);

  // Pure ts-fsrs mode (unanchored) drives intervals directly from ts-fsrs v5
  const pure1 = reviewCardFsrsV5({ cardId: 'pure-1', course: 'Signals' }, 'good', t0, { anchorMilestones: false });
  const pure2 = reviewCardFsrsV5(pure1, 'good', pure1.nextReviewAt, { anchorMilestones: false });
  assert.ok(pure2.scheduledDays > pure1.scheduledDays);
  assert.equal(pure2.algorithmVersion, FSRS_V5_ALGORITHM_VERSION);
});

test('POST /review/fsrs writes ts-fsrs-v5 state, review log with event_id, memory signal, and deduplicates replays', async (t) => {
  const { call, sql } = createFixture(t);
  const eventId = 'evt-replay-001';
  const payload = {
    cardId: 'fc:weak:Signals::aliasing',
    course: 'Signals',
    topicKey: 'aliasing',
    topic: '频谱混叠',
    docId: 'doc-1',
    threadId: 'thread-1',
    turnId: 'turn-abc',
    page: 12,
    front: '为什么会发生混叠？',
    rating: 'again',
    errorType: 'concept',
    eventId,
  };

  const first = await call('', payload);
  assert.equal(first.eventId, eventId);
  assert.equal(first.schedule.algorithmVersion, FSRS_V5_ALGORITHM_VERSION);
  assert.equal(first.schedule.topicKey, 'aliasing');
  assert.ok(parseFsrsStateJson(first.schedule.fsrsStateJson));

  const schedRow = sql.prepare(
    'SELECT algorithm_version, fsrs_state_json, topic_key, revision, reps, lapses FROM study_flashcard_schedules WHERE owner=? AND card_id=?',
  ).get('alice', payload.cardId);
  assert.equal(schedRow.algorithm_version, 'ts-fsrs-v5');
  assert.equal(schedRow.topic_key, 'aliasing');
  assert.equal(schedRow.revision, 1);
  assert.equal(schedRow.reps, 1);
  assert.equal(schedRow.lapses, 1);
  assert.ok(parseFsrsStateJson(schedRow.fsrs_state_json));

  const logRow = sql.prepare(
    'SELECT event_id, topic_key, error_type, algorithm_version FROM study_review_logs WHERE owner=? AND event_id=?',
  ).get('alice', eventId);
  assert.equal(logRow.event_id, eventId);
  assert.equal(logRow.topic_key, 'aliasing');
  assert.equal(logRow.error_type, 'concept');
  assert.equal(logRow.algorithm_version, 'ts-fsrs-v5');

  const signalRow = sql.prepare(
    'SELECT source_kind, outcome, topic_key, turn_id, error_type, dedupe_key FROM memory_signal_events WHERE owner=? AND dedupe_key=?',
  ).get('alice', `flashcard:${eventId}`);
  assert.equal(signalRow.source_kind, 'flashcard');
  assert.equal(signalRow.outcome, 'negative');
  assert.equal(signalRow.topic_key, 'aliasing');
  assert.equal(signalRow.turn_id, 'turn-abc');
  assert.equal(signalRow.error_type, 'concept');

  // Replaying the exact same eventId must be strictly idempotent (no duplicate logs or reps)
  const replay = await call('', payload);
  assert.equal(replay.deduplicated, true);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM study_review_logs WHERE owner=?').get('alice').n, 1);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM memory_signal_events WHERE owner=?').get('alice').n, 1);
  assert.equal(sql.prepare('SELECT reps FROM study_flashcard_schedules WHERE owner=? AND card_id=?').get('alice', payload.cardId).reps, 1);
});

test('E17 / QA P1-05: offline /sync with event_id writes review logs + memory signals idempotently without double counting', async (t) => {
  const { call, sql } = createFixture(t);
  const t0 = Date.UTC(2026, 5, 1, 10, 0, 0);
  const syncPayload = {
    events: [
      {
        eventId: 'offline-evt-1',
        cardId: 'fc:note:n1:inline-fp-nyquist',
        course: 'Signals',
        topicKey: 'nyquist',
        topic: '奈奎斯特采样定理',
        docId: 'doc-1',
        page: 5,
        front: '采样定理',
        rating: 'good',
        reviewedAt: t0,
      },
      {
        eventId: 'offline-evt-2',
        cardId: 'fc:note:n1:inline-fp-nyquist',
        course: 'Signals',
        topicKey: 'nyquist',
        topic: '奈奎斯特采样定理',
        docId: 'doc-1',
        page: 5,
        front: '采样定理',
        rating: 'again',
        errorType: 'recall',
        reviewedAt: t0 + DAY_MS,
      },
    ],
  };

  const first = await call('sync', syncPayload);
  assert.equal(first.eventsProcessed, 2);
  assert.equal(first.eventsDeduplicated, 0);
  assert.equal(first.schedules.length, 1);
  assert.equal(first.schedules[0].algorithmVersion, FSRS_V5_ALGORITHM_VERSION);
  assert.equal(first.schedules[0].reps, 2);
  assert.equal(first.schedules[0].lapses, 1);

  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM study_review_logs WHERE owner=?').get('alice').n, 2);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM memory_signal_events WHERE owner=?').get('alice').n, 2);

  // Re-syncing the same offline batch must not duplicate logs, reps, or memory signals
  const second = await call('sync', syncPayload);
  assert.equal(second.eventsProcessed, 0);
  assert.equal(second.eventsDeduplicated, 2);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM study_review_logs WHERE owner=?').get('alice').n, 2);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM memory_signal_events WHERE owner=?').get('alice').n, 2);
  assert.equal(
    sql.prepare('SELECT reps FROM study_flashcard_schedules WHERE owner=? AND card_id=?')
      .get('alice', 'fc:note:n1:inline-fp-nyquist').reps,
    2,
  );
});
