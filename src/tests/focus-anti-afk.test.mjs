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

import { startFocus, advanceFocus } from '../lib/focus-telemetry.ts';
import { handleFocus } from '../server/focus-service.ts';

test('idle deadline splits a delayed heartbeat exactly and only study events auto-resume', () => {
  let s = startFocus({ id:'one', mode:'countup', course:'', page:2, afkThresholdMs:3000 }, 0);
  const step = (now, activity, page, action) => s = advanceFocus(s, now, { activity, page, action });
  step(1250,'scroll',2);
  step(4250);
  assert.equal(s.status, 'paused_afk');
  step(9250);
  assert.equal(s.activeSeconds, 4);
  assert.equal(s.afkPausedSeconds, 5);
  step(10000,'page_turn',3);
  assert.equal(s.resumed, true);
  step(11750,'selection',3,'pause');
  assert.equal(s.activeSeconds, 6);
  step(30000,'note_edit');
  assert.equal(s.status,'paused_manual');
  assert.deepEqual(s.pagesVisited,[2,3]);
  step(31000,undefined,undefined,'resume');
  step(33000,'ask');
  assert.equal(s.activeSeconds,8);
  assert.equal(s.afkPausedSeconds,5);
});

test('pomodoro ends at target and break never earns focus credit', () => {
  for (const targetMinutes of [25,45,50]) {
    let s = startFocus({ id:'p', mode:'pomodoro', targetMinutes, course:'' },0);
    for (let m=1; m<=targetMinutes; m++) s = advanceFocus(s,m*60000,{activity:'highlight'});
    assert.equal(s.status,'completed');
    assert.equal(s.breakUntil,s.endedAt + 300000);
    assert.equal(advanceFocus(s,s.breakUntil).activeSeconds,targetMinutes*60);
  }
});

test('D1 heartbeats ignore submitted counters and conserve seconds across reload, pause and resume', async t => {
  t.mock.timers.enable({ apis:['Date'], now: Date.UTC(2026,1,1,4) });
  const {call,ctx,sql} = fixture(t,handleFocus,'focus');
  const {session} = await call('start',{mode:'countup',docId:'a',page:1,afkThresholdMs:2000});
  const body = {sessionId:session.id};
  await call('start',{},409);
  await call('heartbeat',{...body,activity:'mouse_move'},400);
  t.mock.timers.tick(1500);
  await call('heartbeat',{...body, activity:'flashcard_flip',page:2});
  t.mock.timers.tick(5500);
  const idle = (await call()).session;
  assert.equal(idle.status,'paused_afk');
  assert.equal(idle.activeSeconds,3);
  assert.equal(idle.afkPausedSeconds,3);
  assert.deepEqual(idle.pagesVisited,[1,2]);
  t.mock.timers.tick(500);
  const {session:active} = await call('heartbeat',{...body,activity:'ask',activeSeconds:900});
  assert.ok(active.resumed);
  t.mock.timers.tick(500);
  await call('pause',body);
  t.mock.timers.tick(10000);
  await call('resume',body);
  t.mock.timers.tick(1000);
  await call('complete',body);
  const state = await call();
  assert.equal(state.session,null);
  assert.equal(state.today.activeSeconds,5);
  assert.equal(sql.prepare('SELECT afk_paused_seconds FROM study_focus_sessions').get().afk_paused_seconds,4);
  ctx.owner='other';
  assert.equal((await call()).today.activeSeconds,0);
});

test('crossing midnight splits active and idle spans, repeated pages are counted on both days', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,1,1,15,59,30)});
  const {call}=fixture(t,handleFocus,'focus');
  const {session}=await call('start',{mode:'countup',docId:'d',page:2});
  t.mock.timers.tick(105000);
  const {today}=await call();
  assert.equal(today.activeSeconds,60);
  assert.equal(today.afkPausedSeconds,15);
  await call('heartbeat',{sessionId:session.id,activity:'scroll',page:2});
  assert.equal((await call()).today.pagesReadCount,1);
});

test('every focus action includes current day totals from persisted sessions', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,1,1,4)});
  const {call}=fixture(t,handleFocus,'focus');
  const started=await call('start',{mode:'countup',afkThresholdMs:2000});
  assert.equal(started.today.sessions,1);
  for(const [action,active,afk] of [['heartbeat',2,1],['pause',2,4],['resume',2,4],['complete',4,5]]) {
    t.mock.timers.tick(3000);
    const {today}=await call(action,{sessionId:started.session.id});
    assert.deepEqual([today.activeSeconds,today.afkPausedSeconds,today.sessions],[active,afk,1]);
    assert.deepEqual(today,(await call()).today);
  }
  assert.equal((await call('start',{})).today.sessions,2);
});

test('completed document focus records active dwell once, without counting idle heartbeats',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,1,1,4)});
  const {call,ctx}=fixture(t,handleFocus,'focus');
  const {getLearnerProfile}=await import('../server/learner-profile-service.ts');
  const {session}=await call('start',{mode:'countup',docId:'d'});
  t.mock.timers.tick(21000);
  await call('heartbeat',{sessionId:session.id});
  const before=await getLearnerProfile(ctx);
  assert.equal(before.interactionCount,0);
  await call('complete',{sessionId:session.id});
  await call();
  const after=await getLearnerProfile(ctx);
  assert.equal(after.interactionCount,1);
  assert.deepEqual(after.slots,before.slots);
});
