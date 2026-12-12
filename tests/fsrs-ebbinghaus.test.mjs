import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applyMigrations } from './sqlite-migrations.mjs';

function fixture(t, handler, route) {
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
      } catch (error) { sql.exec('ROLLBACK'); throw error; }
    },
  };
  const ctx = { db, owner: 'alice', origin: 'http://localhost:5173' };
  async function call(action = '', data, status = 200) {
    const path = action ? route + '/' + action : route;
    const req = new Request(ctx.origin + '/api/study/' + path, data === undefined ? {} :
      { method: 'POST', body: JSON.stringify(data) });
    const response = await handler(req, path.split('/'), ctx);
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body).slice(0, 200));
    return body;
  }
  return { ctx, sql, call };
}

import { EBBINGHAUS_MILESTONE_DAYS, reviewCard, forgettingRisk, duePriority } from '../lib/fsrs-ebbinghaus.ts';
import { handleFsrsReview } from '../server/fsrs-review-service.ts';
import { setClockOffsetMs } from '../server/dev-clock.ts';
import { getClientLogicalNow, setClientClockOffsetMs } from '../lib/dev-clock.ts';
import { emptyFlashcardStore, applyFlashcardRating, buildFlashcards, previewNextIntervalLabel } from '../lib/flashcards-model.ts';

const day = 86400000;
test('good follows all anchors, other ratings adjust retention, difficulty and due dates', () => {
  assert.deepEqual(EBBINGHAUS_MILESTONE_DAYS, [1, 2, 4, 7, 15, 30]);
  let card = { cardId: 'a', course: '' }, now = 0;
  for (const days of EBBINGHAUS_MILESTONE_DAYS) {
    const [again, hard, good, easy] = ['again','hard','good','easy'].map(r => reviewCard(card, r, now));
    assert.equal(good.nextReviewAt, now + days * day);
    assert.equal(again.nextReviewAt, now + 600000);
    assert.equal(again.ebbinghausStep, 0);
    assert.ok(hard.scheduledDays < days && easy.scheduledDays > days);
    assert.ok(again.stability < hard.stability && hard.stability < (card.stability ?? 1));
    assert.ok(again.difficulty >= hard.difficulty && easy.difficulty <= good.difficulty);
    card = good;
    now = card.nextReviewAt;
  }
  assert.equal(forgettingRisk(0, 2), 0);
  assert.ok(Math.abs(forgettingRisk(2, 2) - 0.1) < 1e-10);
  assert.ok(forgettingRisk(4, 2) > forgettingRisk(2, 2));
  assert.ok(duePriority(card, now, 'weak') > duePriority(card, now, 'mastered'));
  assert.ok(duePriority(card, now + day) > duePriority(card, now));
});

test('logical clock drives card due state and previews independently of legacy intervalDays', t => {
  t.after(() => setClientClockOffsetMs(0));
  const notes = [{id:'n', title:'title', body:'A concept :: definition', sources:[]}];
  const id = 'fc:note:n:inline-0';
  const store = applyFlashcardRating(emptyFlashcardStore(), id, 'good');
  const card = () => buildFlashcards({ reviewDocs:[], notes, store })[0];
  assert.equal(card().due, false);
  assert.equal(previewNextIntervalLabel(card().schedule, id, 'good'), '2 天后');
  setClientClockOffsetMs(day);
  assert.ok(getClientLogicalNow() >= store.schedules[id].nextReviewAt);
  assert.equal(card().due, true);
  assert.ok(card().forgettingRisk >= 0.099);
  assert.equal(card().milestoneBadge, 'Day 1');
});

test('owner scoped D1 schedule advances through logical dates and rejects stale sync', async t => {
  const { call, ctx, sql } = fixture(t, handleFsrsReview, 'review/fsrs');
  const card = { cardId: 'a', course:'Math', docId:'doc', page:3 };
  let days = 0, first;
  for (const interval of [1,2,4,7]) {
    const { schedule } = await call('', { ...card, rating:'good' });
    first ??= schedule;
    assert.equal(schedule.scheduledDays, interval);
    assert.equal((await call()).dueQueue.length, 0);
    days += interval;
    await setClockOffsetMs(ctx.db, ctx.owner, days * day);
    assert.equal((await call()).dueQueue[0].cardId, 'a');
  }
  const hydrated = (await call()).schedules[0];
  await call('sync', { schedules:[first, { ...hydrated, cardId:'b' }] });
  assert.equal((await call()).schedules.find(s => s.cardId === 'a').reps, 4);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM study_review_logs').get().n, 4);
  await call('', {...card,rating:'invalid'}, 400);
  ctx.owner = 'bob';
  assert.deepEqual((await call()).schedules, []);
});

test('all ratings serialize across the API, including cards with no source metadata', async t => {
  const {call,sql} = fixture(t,handleFsrsReview,'review/fsrs');
  let previous;
  for (const rating of ['again','hard','good','easy']) {
    await call('', {cardId:'n', rating, previous});
    previous = (await call()).schedules[0];
    assert.equal(previous.lastRating,rating);
  }
  assert.equal(previous.reps,4);
  assert.equal(sql.prepare('SELECT count(*) n FROM study_review_logs').get().n,4);
});
