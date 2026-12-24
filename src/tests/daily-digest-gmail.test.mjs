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

import { handleDailyDigest, dispatchDueDigests } from '../server/daily-digest-service.ts';
import { setClockOffsetMs } from '../server/dev-clock.ts';
import { logicalDay } from '../lib/focus-telemetry.ts';

const recipientEmail = 'student@example.org';
const now = Date.UTC(2026,11,12,14);
const day = 86400000;
function setup(t) {
  t.mock.timers.enable({ apis:['Date'],now });
  return fixture(t,handleDailyDigest,'digest');
}
function checkMime(mime,html) {
  assert.match(mime,/From: .+\r\nTo: student@example.org\r\n/);
  const subject = mime.match(/Subject: =\?UTF-8\?B\?(.+)\?=\r\n/);
  assert.match(Buffer.from(subject[1],'base64').toString(),/页边学习日报/);
  assert.match(mime,/Content-Type: text\/html; charset=UTF-8\r\n/);
  assert.ok(mime.split('\r\n').every(l => l.length <= 998));
  assert.equal(Buffer.from(mime.split('\r\n\r\n')[1],'base64').toString(),html);
}

test('logical day deduplicates document pages, filters owner and 24h due window, links each source and delivers local MIME',async t => {
  const {ctx,sql,call}=setup(t);
  const end = Date.UTC(2026,11,12,16);
  sql.exec(`
    INSERT INTO documents VALUES('doc','alice','test.pdf','pdf','Math','key',1);
    INSERT INTO threads(id,owner,doc_id,page,created) VALUES('q','alice','doc',2,${now});
    INSERT INTO study_highlights(id,owner,doc_id,page,rects,created_at,updated_at)
      VALUES('h','alice','doc',3,'[]',${now},${now});
    INSERT INTO study_focus_sessions(id,owner,doc_id,active_seconds,afk_paused_seconds,pages_json,status,started_at,last_activity_at,ended_at)
      VALUES('s','alice','doc',125,61,'[1,2]','completed',${now-200000},${now-100000},${now});
    INSERT INTO memory_topic_state(owner,course,topic_key,mastery_score,updated_at) VALUES('alice','Math','key',95,${now});
    INSERT INTO memory_evidence(owner,thread_id,turn,topic_key,topic,asked_at) VALUES('alice','q',1,'key','topic',1);
    CREATE TABLE study_mastery(owner TEXT,thread_id TEXT,question TEXT);
    INSERT INTO study_mastery VALUES('alice','q','another question');
    INSERT INTO study_notes(id,owner,number,title,write_token,created_at,updated_at) VALUES('n','alice',1,'<script>','a',${now},${now});
    INSERT INTO study_note_sources(note_id,source_key,owner,project,doc_id,page) VALUES('n','doc','alice','Math','doc',3);
    UPDATE study_highlights SET note_id='n';
    INSERT INTO study_review_logs(id,owner,card_id,rating,reviewed_at) VALUES('a','alice','c','easy',${now}),
      ('b','alice','b','hard',1),('c','alice','b','good',${now}),('d','bob','other','again',${now});
    INSERT INTO study_flashcard_schedules(owner,card_id,doc_id,thread_id,page,next_review_at,updated_at)
      VALUES('alice','c','doc','q',2,${end},1),('alice','d','doc',NULL,3,${end+day},1),
      ('alice','e','doc',NULL,4,${end-1},1),('alice','x','removed',NULL,4,${end},1);`);
  await call('settings',{recipientEmail,enabled:true,sendHour:22});
  const {digest:d} = await call();
  assert.equal(d.digestDate,'2026-12-12');
  assert.deepEqual([d.pagesReadCount,d.validFocusMinutes,d.afkPausedMinutes,d.newFlashcardsCount,d.reviewedFlashcardsCount],[3,2,1,1,2]);
  assert.deepEqual([d.conqueredWeakSpots.length,d.newTraceableNotes.length,d.tomorrowDueQueue.length],[2,1,1]);
  assert.equal(d.deepLinkCount,4);
  for (const item of [...d.conqueredWeakSpots,...d.newTraceableNotes,...d.tomorrowDueQueue]) {
    const url = new URL(item.deepLink);
    assert.equal(url.searchParams.get('document'),'doc');
    assert.equal(url.hash,'#reader');
    assert.equal(url.searchParams.get('page'),String(item.page));
    assert.ok(d.htmlBody.includes('href="'+item.deepLink.replaceAll('&','&amp;')+'"'));
  }
  assert.match(d.tomorrowDueQueue[0].deepLink,/thread=q/);
  assert.match(d.newTraceableNotes[0].deepLink,/highlight=h/);
  assert.ok(!d.htmlBody.includes('<script>'));
  const {delivery}=await call('send',{});
  assert.equal(delivery.transport,'local_eml');
  assert.equal(delivery.status,'sent');
  const saved=(await call()).deliveries[0];
  assert.equal(saved.deepLinkCount,4);
  checkMime(saved.rawMime,d.htmlBody);
  await setClockOffsetMs(ctx.db,'alice',day);
  assert.equal((await call()).digest.pagesReadCount,0);
  ctx.owner='bob';
  assert.deepEqual((await call()).deliveries,[]);
});

test('Gmail token is encrypted and scoped, exact API request carries UTF-8 MIME, rejection stays failed',async t=>{
  const {call,ctx,sql}=setup(t);
  await call('settings',{recipientEmail,sendHour:24},400);
  await call('settings',{recipientEmail,timezone:'bad zone'},400);
  const gmailOAuth={accessToken:'token-secret',refreshToken:'refresh-secret'};
  await call('settings',{recipientEmail,gmailOAuth},503);
  ctx.env={PROVIDER_VAULT_KEY:'test-key',RESEND_API_KEY:'other-key',AUTH_EMAIL_FROM:'from@example.org'};
  await call('settings',{recipientEmail,gmailOAuth});
  assert.doesNotMatch(sql.prepare('SELECT gmail_oauth_json FROM study_digest_settings').get().gmail_oauth_json,/secret/);
  assert.doesNotMatch(JSON.stringify(await call()),/secret/);
  let request;
  ctx.fetchImpl=async (url,init)=>{request={url,...init};return Response.json({id:'gmail-id'});};
  const {delivery}=await call('send',{});
  assert.equal(request.url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  assert.equal(request.method,'POST');
  assert.equal(request.headers.Authorization,'Bearer token-secret');
  assert.equal(request.headers['Content-Type'],'application/json');
  const {raw}=JSON.parse(request.body);
  assert.match(raw,/^[a-zA-Z0-9_-]+$/);
  checkMime(Buffer.from(raw,'base64url').toString(),delivery.htmlBody);
  assert.equal(delivery.providerMessageId,'gmail-id');
  assert.equal(delivery.transport,'gmail_api');
  ctx.fetchImpl=async()=>new Response('unauthorized',{status:401});
  await call('send',{},502);
  assert.equal((await call()).deliveries[0].status,'failed');
});

test('Resend is selected without Gmail credentials, non-local origins cannot simulate delivery',async t=>{
  const {ctx,call}=setup(t);
  ctx.origin='https://study.example.org';
  await call('settings',{recipientEmail});
  await call('send',{},503);
  ctx.env={RESEND_API_KEY:'key',AUTH_EMAIL_FROM:'sender@example.org'};
  let req;
  ctx.fetchImpl=async(url,init)=>{req={url,...init};return Response.json({id:'resend-id'});};
  const {delivery}=await call('send',{});
  assert.equal(req.url,'https://api.resend.com/emails');
  assert.equal(req.headers.Authorization,'Bearer key');
  assert.deepEqual(JSON.parse(req.body),{from:ctx.env.AUTH_EMAIL_FROM,to:[recipientEmail],subject:delivery.subject,html:delivery.htmlBody});
  assert.equal(delivery.transport,'resend');
  assert.equal(delivery.providerMessageId,'resend-id');
  const {start,end}=logicalDay(Date.UTC(2026,2,8,14),'America/New_York');
  assert.equal(end-start,23*3600000);
});

test('hourly digest dispatch respects opt-in, local hour and duplicate triggers',async t => {
  const {ctx,call,sql}=setup(t);
  const count = () => sql.prepare('SELECT count(*) n FROM study_digest_deliveries').get().n;
  await call('settings',{recipientEmail,enabled:false,sendHour:22});
  await dispatchDueDigests(ctx);
  await call('settings',{enabled:true,timezone:'UTC'});
  await dispatchDueDigests(ctx);
  assert.equal(count(),0);
  await call('settings',{timezone:'Asia/Shanghai'});
  await Promise.all([dispatchDueDigests(ctx),dispatchDueDigests(ctx)]);
  assert.equal(count(),1);
});

test('digest cleans links before truncation and anchors due notes and discussions separately',async t=>{
  const {sql,call}=setup(t);
  sql.exec(`
    INSERT INTO documents VALUES('d','alice','test.pdf','pdf','Math','key',1);
    INSERT INTO threads(id,owner,doc_id,page,created) VALUES('t','alice','d',4,${now});
    INSERT INTO study_notes(id,owner,number,title,body,write_token,created_at,updated_at)
      VALUES('n','alice',1,'平方','展开 [原页](http://localhost/?document=d&highlight=h#reader) https://example.org/${'a'.repeat(200)} 保留交叉项','a',${now},${now});
    INSERT INTO study_note_sources(note_id,source_key,owner,project,doc_id,page) VALUES('n','k','alice','Math','d',4);
    INSERT INTO study_highlights(id,owner,doc_id,page,note_id,thread_id,rects,created_at,updated_at) VALUES
      ('h','alice','d',4,'n',NULL,'[]',1,1),('q','alice','d',4,NULL,'t','[]',1,1),('other','bob','d',4,'n',NULL,'[]',2,2);
    INSERT INTO study_flashcard_schedules(owner,card_id,doc_id,note_id,thread_id,page,front,next_review_at,updated_at) VALUES
      ('alice','a','d','n',NULL,NULL,'平方 [原页](https://example.org)',${now+day},1),
      ('alice','b','d',NULL,'t',4,'问题',${now+day},1);`);
  const {digest}=await call();
  assert.equal(digest.newTraceableNotes[0].detail,'展开 保留交叉项');
  assert.equal(digest.tomorrowDueQueue[0].title,'平方');
  assert.deepEqual(digest.tomorrowDueQueue.map(row=>new URL(row.deepLink).searchParams.get('highlight')),['h','q']);
  await call('settings',{recipientEmail});
  const {delivery}=await call('send',{});
  assert.equal(delivery.statusLabel,'本地已生成（未发外部邮箱）');
  assert.equal((await call()).deliveries[0].statusLabel,delivery.statusLabel);
  assert.doesNotMatch(delivery.htmlBody,/<script\b/i);
});

test('P1-4: digest items include documentName across multi-doc courses, format formulas cleanly, and keep local_eml copy consistent', async t => {
  const { sql, call } = setup(t);
  sql.exec(`
    INSERT INTO documents VALUES('doc-a','alice','信号与系统第1章.pdf','pdf','信号与系统','key-a',1);
    INSERT INTO documents VALUES('doc-b','alice','滤波器设计.pdf','pdf','信号与系统','key-b',2);
    INSERT INTO threads(id,owner,doc_id,page,created) VALUES('t-a','alice','doc-a',2,${now});
    INSERT INTO study_notes(id,owner,number,title,body,write_token,created_at,updated_at)
      VALUES('n-a','alice',1,'奈奎斯特条件','当 $f_s > 2f_{\\max}$ 且 $T_s = \\frac{1}{f_s}$ 时无混叠','tok-a',${now},${now});
    INSERT INTO study_note_sources(note_id,source_key,owner,project,doc_id,page) VALUES('n-a','k-a','alice','信号与系统','doc-a',2);
    INSERT INTO study_flashcard_schedules(owner,card_id,doc_id,note_id,thread_id,page,front,next_review_at,updated_at)
      VALUES('alice','fc-b','doc-b',NULL,NULL,5,'巴特沃斯截止频率',${now + day},1);`);
  const { digest } = await call();
  assert.equal(digest.newTraceableNotes[0].documentName, '信号与系统第1章.pdf');
  assert.equal(digest.tomorrowDueQueue[0].documentName, '滤波器设计.pdf');
  assert.match(digest.htmlBody, /《信号与系统第1章\.pdf》第 2 页/);
  assert.match(digest.htmlBody, /《滤波器设计\.pdf》第 5 页/);
  assert.match(digest.htmlBody, /已离开（分钟）/);
  assert.doesNotMatch(digest.htmlBody, /离开分钟/);
  // Email HTML formats LaTeX cleanly into readable math rather than leaking raw \frac
  assert.doesNotMatch(digest.htmlBody, /\\frac\{1\}\{f_s\}/);
  assert.match(digest.htmlBody, /1\/f_s/);
  assert.match(digest.htmlBody, /f_s &gt; 2f_max/);

  await call('settings', { recipientEmail, gmailTransport: 'local_eml' });
  const { delivery } = await call('send', {});
  assert.equal(delivery.transport, 'local_eml');
  assert.equal(delivery.statusLabel, '本地已生成（未发外部邮箱）');
});

for (const [date, midnight, hours] of [
  ['2026-03-07T17:00Z','2026-03-08T05:00Z',23],
  ['2026-10-31T16:00Z','2026-11-01T04:00Z',25],
]) test(`tomorrow's queue covers exactly the ${hours}-hour local day`, async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse(date)});
  const {call,sql}=fixture(t,handleDailyDigest,'digest');
  await call('settings',{timezone:'America/New_York'});
  const start=Date.parse(midnight),end=start+hours*3600000;
  sql.exec("INSERT INTO documents VALUES('doc','alice','notes.pdf','pdf','Math','key',1)");
  for(const time of [start-1,start,end-1,end]) sql.prepare(`INSERT INTO study_flashcard_schedules
    (owner,card_id,doc_id,page,next_review_at,updated_at) VALUES('alice',?,'doc',1,?,1)`).run(String(time),time);
  assert.deepEqual((await call()).digest.tomorrowDueQueue.map(i=>i.id),[String(start),String(end-1)]);
});

test('preview suggests the login email and ranks three distinct unresolved topics with source links',async t=>{
  const {sql,call}=setup(t);
  sql.exec(`
    INSERT INTO site_accounts(owner,display_name,email,created_at,last_seen) VALUES('alice','Alice','alice@example.org',1,1);
    INSERT INTO documents VALUES('d','alice','chapter.pdf','pdf','Math','key',1);
    INSERT INTO threads(id,owner,doc_id,page,created) VALUES('q','alice','d',4,${now});`);
  for (const [i,key] of ['low','medium','hard','hard','resolved','invalid','next'].entries()) {
    sql.prepare(`INSERT OR IGNORE INTO memory_topic_state(owner,course,topic_key,weakness_score,updated_at,resolved_at)
      VALUES('alice','Math',?,?,?,?)`).run(key,[10,30,80,80,99,98,50][i],now,key==='resolved'?now:null);
    sql.prepare(`INSERT INTO memory_evidence(owner,thread_id,turn,topic_key,topic,asked_at,invalidated_at)
      VALUES('alice','q',?,?,?,?,?)`).run(i+1,key,key,now+i,key==='invalid'?now:null);
  }
  const {settings,digest}=await call();
  assert.equal(settings.recipientEmail,'alice@example.org');
  assert.equal(settings.enabled,false);
  assert.deepEqual(digest.weakSpots.map(i=>i.title),['hard','next','medium']);
  assert.equal(digest.deepLinkCount,3);
  const {digestMarkdown}=await import('../lib/daily-digest.ts');
  const markdown=digestMarkdown(digest);
  for(const item of digest.weakSpots) {
    assert.match(item.deepLink,/document=d&page=4&thread=q#reader/);
    assert.ok(markdown.includes(']('+item.deepLink+')'));
    assert.ok(digest.htmlBody.includes(item.deepLink.replaceAll('&','&amp;')));
  }
  await call('settings',{recipientEmail});
  assert.equal((await call()).settings.recipientEmail,recipientEmail);
});

test('hourly worker reclaims a stalled queued delivery once using its original Resend key and body',async t=>{
  const {ctx,call,sql}=setup(t);
  ctx.env={RESEND_API_KEY:'key',AUTH_EMAIL_FROM:'sender@example.org'};
  await call('settings',{recipientEmail,enabled:true,sendHour:22});
  sql.prepare(`INSERT INTO study_digest_deliveries(id,owner,digest_date,recipient_email,transport,status,subject,html_body,sent_at)
    VALUES('original','alice','2026-12-12',?,'resend','queued','Original','<p>First preview</p>',?)`).run(recipientEmail,now);
  let count=0;
  ctx.fetchImpl=async (_,init)=>{
    count++;
    assert.equal(init.headers['Idempotency-Key'],'original');
    assert.equal(JSON.parse(init.body).html,'<p>First preview</p>');
    return Response.json({id:'delivered'});
  };
  await dispatchDueDigests(ctx);
  assert.equal(count,0);
  t.mock.timers.tick(3600000);
  await Promise.all([dispatchDueDigests(ctx),dispatchDueDigests(ctx)]);
  await dispatchDueDigests(ctx);
  assert.equal(count,1);
  assert.deepEqual((await call()).deliveries.map(d=>[d.id,d.status,d.providerMessageId]),[['original','sent','delivered']]);
});
