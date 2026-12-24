import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { learningAccount, persistWithCredit, claimCreditRequest, reserveSiteBudget, settleSiteAnswer, releaseCreditRequest } from '../server/learning-credits.ts';
import { handleStudy, sameOriginWrite } from '../server/study-service.ts';
import { answerSelectionWithMetadata } from '../server/tutor.ts';
import { applyMigrations } from './sqlite-migrations.mjs';

function seedModelExpense(sql, milliCredits) {
  sql.prepare(`INSERT INTO model_credit_expenses(id,owner,request_id,credits_milli,created_at,study_date,source_id,detail)
    VALUES('prior','alice','prior',?,1,'2020-01-01','old','{}')`).run(-milliCredits);
}

// Inject at the Responses HTTP boundary so the real tutor parser supplies the billing metadata.
function openAIResponseFixture(input, {cost, text = '完成', status = 'completed', responseId = 'resp_test'}) {
  return answerSelectionWithMetadata(input, async url => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    return Response.json({
      id:responseId, object:'response', model:'gpt-5.4-mini-2026-03-17', status, service_tier:'default',
      output:[{type:'message', role:'assistant', content:[{type:'output_text', text}]}],
      usage:{input_tokens:1200, output_tokens:300, total_tokens:1500,
        input_tokens_details:{cached_tokens:600}, output_tokens_details:{reasoning_tokens:200},
        ...(cost === undefined ? {} : {cost:{amount:cost, currency:'USD'}})},
    });
  });
}

function auditedCalls(sql, operationId) {
  return sql.prepare(`SELECT outcome, detail FROM site_model_usage
    WHERE owner='alice' AND operation_id=? ORDER BY rowid`).all(operationId)
    .map(row => ({outcome:row.outcome, ...JSON.parse(row.detail)}));
}

function setup({beforeFractionalMigration} = {}) {
  const sql = new DatabaseSync(':memory:');
  applyMigrations(sql,{to:4});
  beforeFractionalMigration?.(sql);
  applyMigrations(sql,{from:4});
  const db = { async batch(statements) {sql.exec('BEGIN');try {const results=[];for(const statement of statements)results.push(await statement.run());sql.exec('COMMIT');return results;}catch(error){sql.exec('ROLLBACK');throw error;}}, prepare(query) { let values=[]; return { bind(...v) { values=v; return this; }, async all() { return {results:sql.prepare(query).all(...values)}; }, async first() { return sql.prepare(query).get(...values) ?? null; }, async run() { return sql.prepare(query).run(...values); } }; } };
  const objects = new Map();
  const bucket = {
    async put(key, value) {
      objects.set(key, value instanceof Blob ? await value.arrayBuffer() : value);
      return {etag:"local"};
    },
    async head(key) {
      const value = objects.get(key);
      return value ? {size:value.byteLength, etag:"local", httpEtag:'"local"'} : null;
    },
    async get(key, options) {
      const metadata = await this.head(key);
      if (!metadata) return null;
      const value = objects.get(key), range = options?.range;
      const body = range ? value.slice(range.offset, range.offset + range.length) : value;
      return {...metadata, body, async arrayBuffer() {
        return body instanceof ArrayBuffer ? body : body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
      }};
    },
    async delete(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key); },
  };
  let seen;
  const ctx = { db, bucket, probe:async()=>false, owner:'alice', key:'test-not-a-real-key', vaultSecrets:['test-vault-secret-32-bytes-minimum-key'], async answer(v) { seen=v; return '有依据的讲解'; } };
  const req = async (path, method='GET', value) => {
    if (value && value.source !== 'personal' && (path.endsWith('/ask') || path === 'memory/index')) {
      value = {requestId: crypto.randomUUID(), maxCredits: path === 'memory/index' ? 1 : 4, ...value};
    }
    const init={method};
    if(value instanceof FormData) init.body=value;
    else if(value) {init.body=JSON.stringify(value);init.headers={'content-type':'application/json'};}
    const response=await handleStudy(new Request('https://test/api/study/'+path,init),path.split('?')[0].split('/'),ctx);
    return {status:response.status, data:response.headers.get('content-type')?.includes('application/json')?await response.json():await response.text()};
  };
  const doc=async(course='信号处理')=>{ const form=new FormData();form.set('course',course);form.set('file',new File(['%PDF-1.7\ncontent'],'notes.pdf',{type:'application/pdf'}));return (await req('docs','POST',form)).data.id; };
  const thread=async(docId,text='傅里叶变换')=>(await req('threads','POST',{docId,page:1,text})).data.id;
  return {ctx,req,doc,thread,objects,sql,seen:()=>seen};
}

test('owner scoped upload, state, binary and selective deletion', async()=>{
  const s=setup();const d=await s.doc();const t=await s.thread(d);
  assert.equal((await s.req('state')).data.docs.length,1);
  assert.match((await s.req(`docs/${d}/file`)).data,/%PDF/);
  s.ctx.owner='bob';assert.deepEqual((await s.req('state')).data,{projects:[],docs:[],threads:[]});
  assert.equal((await s.req(`docs/${d}/file`)).status,404);
  assert.equal((await s.req(`threads/${t}`,'DELETE')).status,404);
  s.ctx.owner='alice';assert.equal((await s.req(`threads/${t}`,'DELETE')).status,200);
  assert.equal((await s.req('state')).data.docs.length,1);
  await s.thread(d);await s.req(`docs/${d}`,'DELETE');
  assert.deepEqual((await s.req('state')).data,{projects:[],docs:[],threads:[]});assert.equal(s.objects.size,0);
});

test('document upload reports body, validation and storage timings', async t => {
  const {ctx, sql} = setup();
  t.after(() => sql.close());
  const file = new File(['%PDF-1.7\ncontent'], 'notes.pdf', {type:'application/pdf'});
  const form = new FormData();
  form.set('course', '信号处理');
  form.set('file', file);
  const upload = new Request('https://test/api/study/docs', {method:'POST', body:form});
  const response = await handleStudy(upload, ['docs'], ctx);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Server-Timing') ?? '',
    /^body;dur=\d+\.\d, validate;dur=\d+\.\d, r2;dur=\d+\.\d, d1;dur=\d+\.\d$/);
  const {id} = await response.json();
  const read = await handleStudy(new Request(`https://test/api/study/docs/${id}/file`), ['docs', id, 'file'], ctx);
  assert.equal(await read.text(), await file.text());
});

test('private document reads support byte ranges and authenticated cache validation', async t => {
  const {ctx, doc, sql} = setup();
  t.after(() => sql.close());
  const id = await doc();
  const path = ['docs', id, 'file'];
  const read = headers => handleStudy(new Request('https://test/api/study/' + path.join('/'), {headers}), path, ctx);
  const full = await read();
  const bytes = await full.text();
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('Content-Length'), String(bytes.length));
  assert.equal(full.headers.get('Accept-Ranges'), 'bytes');
  assert.equal(full.headers.get('ETag'), '"local"');
  assert.match(full.headers.get('Cache-Control'), /private, no-cache/);

  const get = ctx.bucket.get.bind(ctx.bucket);
  const storageReads = [];
  ctx.bucket.get = (key, options) => {
    storageReads.push(options?.range);
    return get(key, options);
  };
  for (const [range, start, end] of [
    ['bytes=0-4', 0, 4], ['bytes=5-', 5, bytes.length - 1],
    ['bytes=-3', bytes.length - 3, bytes.length - 1], ['bytes=0-999', 0, bytes.length - 1],
  ]) {
    const partial = await read({Range:range});
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get('Content-Range'), `bytes ${start}-${end}/${bytes.length}`);
    assert.equal(partial.headers.get('Content-Length'), String(end - start + 1));
    assert.equal(await partial.text(), bytes.slice(start, end + 1));
    assert.deepEqual(storageReads.shift(), {offset:start,length:end - start + 1});
  }

  const unsatisfiable = await read({Range:`bytes=${bytes.length}-`});
  assert.equal(unsatisfiable.status, 416);
  assert.equal(unsatisfiable.headers.get('Content-Range'), `bytes */${bytes.length}`);
  assert.equal((await read({Range:'bytes=0-1,4-6'})).status, 200);
  assert.equal((await read({Range:'bytes=0-4', 'If-Range':'"local"'})).status, 206);
  assert.equal((await read({Range:'bytes=0-4', 'If-Range':'"stale"'})).status, 200);

  ctx.bucket.get = () => assert.fail('matching ETag should return without retrieving the object body');
  const conditional = {'If-None-Match':'"other", W/"local"'};
  const cached = await read(conditional);
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get('ETag'), '"local"');
  assert.equal(await cached.text(), '');
  ctx.owner = 'bob';
  assert.equal((await read(conditional)).status, 404);
  assert.equal((await read({Range:'bytes=0-4'})).status, 404);
  ctx.owner = '';
  assert.equal((await read(conditional)).status, 401);
});

test('only relevant same-course owner memory enters tutor; missing keys retain question', async()=>{
  const s=setup();const d=await s.doc();const t=await s.thread(d);await s.req(`threads/${t}/ask`,'POST',{question:'傅里叶变换定义'});
  const unrelated=await s.thread(d,'量化误差');await s.req(`threads/${unrelated}/ask`,'POST',{question:'量化误差'});
  const other=await s.thread(await s.doc('另一门课程'));await s.req(`threads/${other}/ask`,'POST',{question:'傅里叶变换定义'});
  const target=await s.thread(d);const result=await s.req(`threads/${target}/ask`,'POST',{question:'傅里叶变换如何理解'});
  assert.equal(result.status,200);assert.deepEqual(result.data.refs,[t]);assert.equal(s.seen().memories.length,1);
  s.ctx.key=undefined;assert.equal((await s.req(`threads/${target}/ask`,'POST',{question:'继续'})).status,503);
  const saved=(await s.req('state')).data.threads.find(x=>x.id===target);assert.equal(saved.messages.at(-1).content,'继续');
  s.ctx.key='test';s.ctx.answer=async()=>{throw Error('secret upstream detail');};
  const failed=await s.req(`threads/${target}/ask`,'POST',{question:'重试'});assert.equal(failed.status,502);assert.ok(!JSON.stringify(failed).includes('secret upstream'));
  s.ctx.answer=async()=>{throw Error('OpenAI 未完成讲解（429）：上游细节');};
  assert.match((await s.req(`threads/${target}/ask`,'POST',{question:'配额'})).data.error,/配额/);
  await s.req(`threads/${t}`,'DELETE');assert.equal((await s.req(`threads/${t}/ask`,'POST',{question:'已删除'})).status,404);
  assert.deepEqual((await s.req('state')).data.threads.find(x=>x.id===target).refs,[]);
});

test('reject anonymous, malformed selection, oversized or unsupported uploads',async()=>{
 const s=setup();s.ctx.owner='';assert.equal((await s.req('state')).status,401);s.ctx.owner='alice';
 const d=await s.doc();assert.equal((await s.req('threads','POST',{docId:d,page:0,text:'x'})).status,400);
 assert.equal((await s.req('threads','POST',{docId:d,page:1})).status,400);
 const f=new FormData();f.set('course','x');f.set('file',new File(['bad'],'bad.exe'));assert.equal((await s.req('docs','POST',f)).status,400);
 f.set('file',new File(['PKgarbage'],'bad.pptx'));assert.equal((await s.req('docs','POST',f)).status,400);
 f.set('file',new File(['%PDF-content'],'bad.pdf',{type:'text/html'}));assert.equal((await s.req('docs','POST',f)).status,400);
 const res=await handleStudy(new Request('https://test/api/study/docs',{method:'POST',headers:{'content-length':String(52*1024*1024)},body:'x'}),['docs'],s.ctx);assert.equal(res.status,413);
});

test('write origin must be exact and present',()=>{
 assert.equal(sameOriginWrite(new Request('https://test/api',{headers:{origin:'https://test'}})),true);
 for(const origin of [undefined,'https://evil','null'])assert.equal(sameOriginWrite(new Request('https://test/api',{headers:origin?{origin}:{}})),false);
});

test('model metadata route is owner-authenticated, private, and independent of document storage',async()=>{
 const s=setup();let queried=0;
 s.ctx.db=undefined;s.ctx.bucket=undefined;
 s.ctx.models=async key=>{queried++;assert.equal(key,'test-not-a-real-key');return {status:'ready',models:[{id:'gpt-6.2-astra'}],message:'已筛选'};};
 s.ctx.owner='';assert.equal((await s.req('models')).status,401);assert.equal(queried,0);
 s.ctx.owner='alice';const response=await handleStudy(new Request('https://test/api/study/models'),['models'],s.ctx);
 assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');
 assert.equal((await response.json()).models[0].id,'gpt-6.2-astra');assert.equal(queried,1);
 s.ctx.key=undefined;assert.deepEqual(await s.req('models'),{status:200,data:{status:'unconfigured',models:[],message:'站点默认模型未配置，可接入个人 API 或订阅账号。'}});assert.equal(queried,1);
});

test('per-question model settings are validated before persistence and forwarded without sticky state',async()=>{
 const s=setup();const t=await s.thread(await s.doc());
 for(const settings of [{model:'arbitrary'},{model:''},{model:null},{reasoningEffort:'minimal'},{reasoningEffort:42},{reasoningEffort:null}]) {
  assert.equal((await s.req(`threads/${t}/ask`,'POST',{question:'解释',...settings})).status,400);
 }
 assert.deepEqual((await s.req('state')).data.threads[0].messages,[]);assert.equal(s.seen(),undefined);
 assert.equal((await s.req(`threads/${t}/ask`,'POST',{question:'推导',model:'gpt-5.4',reasoningEffort:'xhigh'})).status,200);
 assert.equal(s.seen().model,'gpt-5.4');assert.equal(s.seen().reasoningEffort,'xhigh');
 assert.equal((await s.req(`threads/${t}/ask`,'POST',{question:'翻译'})).status,200);
 assert.equal(s.seen().model,'gpt-5.4-mini');assert.equal(s.seen().reasoningEffort,'low');
});

test('ask forwards explicit speed and persists actual processing tier without breaking legacy string adapters',async()=>{
 const s=setup();const t=await s.thread(await s.doc());let seen;
 const processing={requestedSpeed:'fast',serviceTier:'default',fallback:true,message:'请求 Fast，API 实际使用标准档位（已回落）。'};
 s.ctx.answer=async input=>{seen=input;return {answer:'真实讲解',processing};};
 assert.equal((await s.req(`threads/${t}/ask`,'POST',{question:'解释',speed:'invalid'})).status,400);
 assert.deepEqual((await s.req('state')).data.threads[0].messages,[]);
 const result=await s.req(`threads/${t}/ask`,'POST',{question:'解释',speed:'fast'});
 assert.equal(result.status,200);assert.equal(seen.speed,'fast');assert.equal(result.data.answer,'真实讲解');assert.deepEqual(result.data.processing,processing);
 assert.deepEqual((await s.req('state')).data.threads[0].messages.at(-1).processing,processing);
 s.ctx.answer=async()=> '旧适配器';
 const legacy=await s.req(`threads/${t}/ask`,'POST',{question:'继续'});
 assert.equal(legacy.data.answer,'旧适配器');assert.equal(legacy.data.processing,undefined);
});

test('another owner cannot contribute memory; stale response never resurrects deleted thread',async()=>{
 const s=setup();const aliceDoc=await s.doc();const t=await s.thread(aliceDoc);
 s.ctx.owner='bob';const b=await s.thread(await s.doc());await s.req(`threads/${b}/ask`,'POST',{question:'傅里叶变换'});
 s.ctx.owner='alice';await s.req(`threads/${t}/ask`,'POST',{question:'傅里叶变换'});assert.deepEqual(s.seen().memories,[]);
 let finish;let entered;const started=new Promise(r=>{entered=r;});
 s.ctx.answer=async()=>{entered();return new Promise(r=>{finish=r;});};
 const asking=s.req(`threads/${t}/ask`,'POST',{question:'还在回答'});await started;
 await s.req(`threads/${t}`,'DELETE');finish('不会复活');assert.equal((await asking).status,409);
 assert.equal((await s.req('state')).data.threads.length,0);
});

test('selection images live in R2, authorized image URL serves bytes, tutor alone gets data URI',async()=>{
 const s=setup();const d=await s.doc();
 const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6zHkAAAAASUVORK5CYII=';
 const id=(await s.req('threads','POST',{docId:d,page:1,image,text:'傅里叶图形'})).data.id;
 const stored=s.sql.prepare('SELECT image FROM threads WHERE id=?').get(id).image;
 assert.ok(stored.startsWith('selections/'));assert.ok(!stored.includes('base64'));
 const state=(await s.req('state')).data;
 assert.equal(state.threads[0].image,`/api/study/threads/${id}/image`);
 assert.ok(!JSON.stringify(state).includes('base64'));assert.ok(s.objects.has(stored));
 const response=await handleStudy(new Request(`https://test/api/study/threads/${id}/image`),['threads',id,'image'],s.ctx);
 assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');
 assert.equal(Buffer.from(await response.arrayBuffer()).toString('base64'),image.split(',')[1]);
 s.ctx.owner='bob';assert.equal((await s.req(`threads/${id}/image`)).status,404);s.ctx.owner='alice';
 assert.equal((await s.req(`threads/${id}/ask`,'POST',{question:'傅里叶图形如何看'})).status,200);
 assert.equal(s.seen().image,image);
 const other=await s.thread(d,'傅里叶图形');await s.req(`threads/${other}/ask`,'POST',{question:'傅里叶图形'});
 assert.ok(s.seen().memories.length);assert.ok(!s.seen().memories.join('').includes('base64'));assert.equal(s.seen().image,undefined);
 await s.req(`threads/${id}`,'DELETE');assert.ok(!s.objects.has(stored));assert.equal((await s.req(`threads/${id}/image`)).status,404);
 const next=(await s.req('threads','POST',{docId:d,page:1,image})).data.id;
 const nextKey=s.sql.prepare('SELECT image FROM threads WHERE id=?').get(next).image;
 await s.req(`docs/${d}`,'DELETE');assert.ok(!s.objects.has(nextKey));assert.equal(s.objects.size,0);
});

test('personal configurations cannot cross accounts or silently fall back when changed',async()=>{
 const s=setup(),t=await s.thread(await s.doc());
 const config={base:'https://api.example.com/v1',model:'example',protocol:'chat',key:'not-a-real-secret',vision:false};
 const saved=await s.req('personal-api','POST',config);assert.equal(saved.status,200);assert.equal(saved.data.profile.key,undefined);
 assert.deepEqual((await s.req('personal-api')).data,saved.data);
 const changed=await s.req('personal-api','POST',config);assert.notEqual(changed.data.profile.revision,saved.data.profile.revision);
 assert.equal((await s.req('threads/'+t+'/ask','POST',{question:'解释',source:'personal',revision:saved.data.profile.revision})).status,409);
 s.ctx.owner='bob';assert.equal((await s.req('personal-api')).data.profile,null);await s.req('personal-api','DELETE');
 s.ctx.owner='alice';assert.deepEqual((await s.req('personal-api')).data,changed.data);
 await s.req('personal-api','DELETE');assert.equal((await s.req('personal-api')).data.profile,null);assert.equal(s.seen(),undefined);
});

test('personal ask uses saved owner configuration when site key is absent, persists answer, never uses site adapter',async(t)=>{
 const s=setup(),id=await s.thread(await s.doc());s.ctx.key=undefined;
 const {data:{profile}}=await s.req('personal-api','POST',{base:'https://api.openai.com/v1',model:'personal-model',models:['personal-model','alternate'],protocol:'chat',key:'test-private-bearer'});
 let calls=0;
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  if(url.startsWith('https://cloudflare-dns.com/'))return Response.json({Status:0,Answer:[{type:1,data:'8.8.8.8'}]});
  calls++;assert.equal(url,'https://api.openai.com/v1/chat/completions');assert.equal(init.headers.Authorization,'Bearer test-private-bearer');
  assert.equal(JSON.parse(init.body).model,calls===1?'personal-model':'alternate');
  return Response.json({choices:[{message:{content:'个人回复'},finish_reason:'stop'}]});
 });
 const reply=await s.req('threads/'+id+'/ask','POST',{source:'personal',revision:profile.revision,question:'解释'});
 assert.equal(reply.data.answer,'个人回复');assert.equal(calls,1);assert.equal(s.seen(),undefined);
 assert.equal((await s.req('state')).data.threads[0].messages.at(-1).content,'个人回复');
 const next=await s.req('threads/'+id+'/ask','POST',{source:'personal',revision:profile.revision,model:'alternate',question:'换个模型讲一次'});
 assert.equal(next.data.answer,'个人回复');assert.equal(calls,2);
 assert.equal(reply.data.creditsCharged,0);assert.equal(next.data.creditsCharged,0);
 assert.equal((await s.req('account')).data.totalSpent,0);
 assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n,0);
 assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM site_model_usage').get().n,0);
});

test('vision flag is probed on save and can be rechecked using own stored key',async()=>{
 const s=setup();let success=false;
 s.ctx.probe=async(p)=>{assert.equal(p.key,'fixture-key');return success;};
 const {data:{profile}}=await s.req('personal-api','POST',{model:'my-vision',base:'https://api.example.com/v1',protocol:'responses',key:'fixture-key',vision:true});
 assert.equal(profile.vision,false);
 success=true;const result=await s.req('personal-api/vision','POST',{revision:profile.revision});assert.equal(result.data.profile.vision,true);
 s.ctx.owner='other';assert.equal((await s.req('personal-api/vision','POST',{revision:profile.revision})).status,404);
});

test('reuse saved key only for same owner, exact base and revision; draft tests do not save it',async()=>{
 const s=setup();const v={name:'个人模型',key:'test-a',base:'https://api.example.com/v1',protocol:'chat',model:'m'};
 const {data:{profile}}=await s.req('personal-api','POST',v);
 const body={...v,key:'',revision:profile.revision,kind:'model'};
 let seen;s.ctx.diagnose=async(p,kind)=>{seen={key:p.key,kind};return {results:[{protocol:'chat',ok:true,message:'成功'}]};};
 assert.equal((await s.req('personal-api/probe','POST',body)).status,200);
 assert.deepEqual(seen,{key:'test-a',kind:'model'});
 assert.equal((await s.req('personal-api/probe','POST',{...body,base:'https://other.example.com/v1'})).status,400);
 assert.equal((await s.req('personal-api/probe','POST',{...body,base:v.base+'/proxy'})).status,400);
 assert.equal((await s.req('personal-api/probe','POST',{...body,revision:'old'})).status,409);
 assert.deepEqual((await s.req('personal-api')).data.profile,profile);
 s.ctx.owner='bob';assert.notEqual((await s.req('personal-api/probe','POST',body)).status,200);
});
test('image verdict belongs to one selected model, never another; unknown model cannot be billed',async()=>{
 const s=setup();const d=await s.doc();const t=(await s.req('threads','POST',{docId:d,page:1,image:'data:image/png;base64,AAAA'})).data.id;
 s.ctx.probe=async p=>p.model==='camera';
 const v={base:'https://api.example.com/v1',key:'test-b',model:'text',models:['text','camera'],protocol:'chat'};
 const {data:{profile}}=await s.req('personal-api','POST',v);
 const {data:{profile:p}}=await s.req('personal-api/vision','POST',{revision:profile.revision,model:'camera'});
 assert.deepEqual(p.visionModels,['camera']);assert.equal(p.vision,false);
 const ask=model=>s.req('threads/'+t+'/ask','POST',{source:'personal',revision:p.revision,model,question:'读图'});
 assert.match((await ask('other')).data.error,/未选/);assert.match((await ask('text')).data.error,/图片/);
});

test('show key is explicit, owner scoped, never cached, and cannot reveal a site key',async()=>{
 const s=setup();const saved=await s.req('personal-api','POST',{key:'test-user-only',base:'https://api.example.com/v1',model:'text',protocol:'chat'});
 const revision=saved.data.profile.revision;
 assert.equal((await s.req('personal-api/reveal')).status,404);
 assert.equal((await s.req('personal-api/reveal','POST',{revision:'stale'})).status,409);
 const response=await handleStudy(new Request('https://test/api/study/personal-api/reveal',{method:'POST',body:JSON.stringify({revision})}),['personal-api','reveal'],s.ctx);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.deepEqual(await response.json(),{key:'test-user-only'});
 s.ctx.owner='other';assert.equal((await s.req('personal-api/reveal','POST',{revision})).status,404);
});

test('editing a v8 root endpoint does not move it under /v1',async()=>{
 const s=setup();const old={base:'https://api.example.com',name:'old',key:'fixture-only',model:'old-model',protocol:'chat',revision:'v8',vision:false};
 s.objects.set('personal-api/alice.json',new TextEncoder().encode(JSON.stringify(old)));
 const result=await s.req('personal-api','POST',{...old,model:'new-model',key:''});
 assert.equal(result.status,200);assert.equal(result.data.profile.base,old.base);
 assert.equal(JSON.parse(new TextDecoder().decode(s.objects.get('personal-api/alice.json'))).endpointVersion,undefined);
});

test('private notebook survives document deletion and rejects stale saves',async()=>{
 const s=setup();const d=await s.doc();
 assert.equal((await s.req('notebook','POST',{body:'我的公式 $x^2$',revision:0})).status,200);
 assert.equal((await s.req('notebook','POST',{body:'旧草稿',revision:0})).status,409);
 s.ctx.owner='bob';assert.deepEqual((await s.req('notebook')).data,{body:'',revision:0});
 s.ctx.owner='alice';await s.req('docs/'+d,'DELETE');assert.equal((await s.req('notebook')).data.body,'我的公式 $x^2$');
});

test('project moves, pins and page context are owner scoped',async()=>{
 const s=setup();const d=await s.doc(),t=await s.thread(d);
 await s.req('docs/'+d+'/organize','POST',{pinned:true,course:'复习',visit:true});
 assert.equal((await s.req('state')).data.docs[0].pinned,1);
 assert.equal((await s.req('state')).data.docs[0].course,'复习');
 s.ctx.owner='bob';assert.equal((await s.req('docs/'+d+'/organize','POST',{course:'其他'})).status,404);
 s.ctx.owner='alice';await s.req('threads/'+t+'/ask','POST',{question:'第 2 页和第 3 页怎么理解？',context:'第 2 页 单位圆\n第 3 页 正弦',attachment:'data:image/jpeg;base64,YQ=='});
 assert.match(s.seen().text,/第 3 页 正弦/);assert.match(s.seen().image,/^data:image/);
});

test('an earlier stated difficulty can be reinforced in a later question on the same document',async()=>{
 const s=setup(),d=await s.doc(),a=await s.thread(d,'抽样定理');
 await s.req('threads/'+a+'/ask','POST',{question:'这个定义我不懂'});
 const b=await s.thread(d,'复习题');const r=await s.req('threads/'+b+'/ask','POST',{question:'怎么开始解题'});
 assert.deepEqual(r.data.refs,[a]);assert.match(s.seen().memories[0],/不懂/);
});

test('only model-produced answers can be saved and concurrent edits fence stale replies',async()=>{
 const s=setup(),d=await s.doc(),id=await s.thread(d);
 const path='threads/'+id;
 const forged={question:'怎么推导？',answer:'客户端回答'};
 assert.equal((await s.req(path+'/local-answer','POST',forged)).status,404);
 s.ctx.answer=async()=>{
   s.sql.prepare("UPDATE threads SET messages='[]' WHERE id=?").run(id);
   return '过期的回答';
 };
 assert.equal((await s.req(path+'/ask','POST',forged)).status,409);
 assert.deepEqual((await s.req('state')).data.threads[0].messages,[]);
 s.ctx.owner='bob';
 assert.equal((await s.req(path+'/ask','POST',forged)).status,404);
});

test('each answer persists validated per-round sources and rejects forged evidence before inference',async()=>{
 const s=setup(),doc=await s.doc(),thread=await s.thread(doc,'傅里叶变换');
 const sources=[{docId:doc,page:1,text:'傅里叶变换',kind:'selection'},{docId:doc,page:2,text:'频谱',kind:'page'}];
 const result=await s.req('threads/'+thread+'/ask','POST',{question:'解释',sources});
 assert.equal(result.status,200);
 assert.deepEqual(result.data.sources,sources);
 const saved=(await s.req('state')).data.threads.find(item=>item.id===thread);
 assert.deepEqual(saved.messages.at(-1).sources,sources);
 assert.equal(saved.messages.at(-2).sources,undefined);
 const before=(await s.req('state')).data.threads.find(item=>item.id===thread).messages.length;
 for(const forged of [
   [{docId:'another-document',page:1}],
   [{docId:doc,page:0}],
   [{docId:doc,page:2.5}],
   [{docId:doc,page:1,text:'x'.repeat(701)}],
   Array.from({length:13},(_,i)=>({docId:doc,page:i+1})),
 ]) {
   assert.equal((await s.req('threads/'+thread+'/ask','POST',{question:'伪造',sources:forged})).status,400);
 }
 assert.equal((await s.req('state')).data.threads.find(item=>item.id===thread).messages.length,before);
 const followup=await s.req('threads/'+thread+'/ask','POST',{question:'追问',sources:[sources[0]]});
 assert.equal(followup.status,200);
 assert.deepEqual(followup.data.sources,[sources[0]]);
 const after=(await s.req('state')).data.threads.find(item=>item.id===thread);
 assert.deepEqual(after.messages.at(-1).sources,[sources[0]]);
 assert.equal((await s.req('threads/'+thread+'/ask','POST',{question:'坏来源',sources:[{docId:'x',page:1}]})).status,400);
});

test('legacy answers without stored sources still load unchanged',async()=>{
 const s=setup(),doc=await s.doc(),thread=await s.thread(doc);
 const sql=s.sql;
 sql.prepare('UPDATE threads SET messages=? WHERE id=?').run(JSON.stringify([
   {role:'user',content:'旧问题',createdAt:1,page:4},
   {role:'assistant',content:'旧回答',createdAt:2},
 ]),thread);
 const saved=(await s.req('state')).data.threads.find(item=>item.id===thread);
 assert.equal(saved.messages.at(-1).content,'旧回答');
 assert.equal(saved.messages.at(-1).sources,undefined);
});

test('removing the primary quotation sends only the remaining context',async()=>{
 const s=setup(),doc=await s.doc(),thread=await s.thread(doc,'第一段选文');
 await s.req('threads/'+thread+'/ask','POST',{question:'请解释',omitPrimaryText:true,context:'第二段选文'});
 assert.equal(s.seen().text,'第二段选文');
 const fresh=await s.req('threads','POST',{docId:doc,page:1,unanchored:true});
 assert.equal(fresh.status,200);
 await s.req('threads/'+fresh.data.id+'/ask','POST',{question:'请解释'});
 assert.equal(s.seen().text,undefined);
});

test('omitting the first crop preserves the remaining references independently',async()=>{
 const s=setup(),doc=await s.doc(),original='data:image/png;base64,YQ==',extra='data:image/jpeg;base64,Yg==';
 const {id}= (await s.req('threads','POST',{docId:doc,page:1,text:'保留文字',image:original})).data;
 const ask=(attachment)=>s.req('threads/'+id+'/ask','POST',{question:'比较',omitPrimaryImage:true,attachment,context:'追加文字'});
 assert.equal((await ask(extra)).status,200);assert.equal(s.seen().image,extra);assert.match(s.seen().text,/保留文字\n追加文字/);
 assert.equal((await ask()).status,200);assert.equal(s.seen().image,undefined);
});

test('site and project memory get the same project context even without a shared keyword',async()=>{
 const s=setup(), first=await s.doc('化学'), second=await s.doc('化学'), other=await s.doc('其他');
 const earlier=await s.thread(first,'亲核体'), unrelated=await s.thread(other,'不相关资料');
 await s.req('threads/'+earlier+'/ask','POST',{question:'我分不清谁提供电子对'});
 await s.req('threads/'+unrelated+'/ask','POST',{question:'这个概念我没懂'});
 const current=await s.thread(second,'路易斯碱');
 const question='这个反应从哪里开始';
 const local=await s.req('threads/'+current+'/project-memory','POST',{question});
 assert.equal(local.status,200);
 assert.deepEqual(local.data.learningContext.map(entry=>entry.曾表示困惑),['我分不清谁提供电子对']);
 await s.req('threads/'+current+'/ask','POST',{question});
 assert.deepEqual(s.seen().learningContext,local.data.learningContext);
 s.ctx.owner='bob';assert.equal((await s.req('threads/'+current+'/project-memory','POST',{question})).status,404);
});

test('a mastered difficulty persists and stops being a project review cue',async()=>{
 const s=setup(),d=await s.doc(),t=await s.thread(d),next=await s.thread(d,'另一个概念');
 const question='这一步我分不清';
 await s.req('threads/'+t+'/ask','POST',{question});
 assert.equal((await s.req('threads/'+t+'/mastery','POST',{question,mastered:true})).status,200);
 assert.deepEqual((await s.req('state')).data.threads.find(row=>row.id===t).mastered,[question]);
 const getMemory=()=>s.req('threads/'+next+'/project-memory','POST',{question:'请讲解'});
 assert.equal((await getMemory()).data.learningContext[0].曾表示困惑,undefined);
 assert.equal((await getMemory()).data.learningContext[0].已掌握,true);
 await s.req('threads/'+t+'/mastery','POST',{question,mastered:false});
 assert.equal((await getMemory()).data.learningContext[0].曾表示困惑,question);
});

test('model index groups learning evidence across files and semantic search supplies source links',async()=>{
 const s=setup(),first=await s.doc('信号'),second=await s.doc('信号'),other=await s.doc('另一个项目');
 const a=await s.thread(first,'采样'),b=await s.thread(second,'数字频谱'),c=await s.thread(other,'线性代数');
 const q='为什么取样之后不同频率看起来一样？';
 const modelTasks=[];
 s.ctx.answer=async input=>{
   if(!input.modelTask)return '先比较它们在离散时间上的相位增量。';
   const task=JSON.parse(input.modelTask.input);
   modelTasks.push(task);
   if(task.samples)return JSON.stringify({records:task.samples.map(sample=>({
     n:sample.n,topic:'频谱混叠',detail:'把离散采样结果相同误当作原信号相同',kind:'gap',
   }))});
   return JSON.stringify({matches:[1]});
 };
 const ask=(id,question)=>s.req('threads/'+id+'/ask','POST',{question,sourcePage:4});
 await ask(a,q);
 await ask(c,'推导特征向量');
 const course='信号';
 assert.equal((await s.req('memory?course='+encodeURIComponent(course))).data.remaining,1);
 const indexed=await s.req('memory/index','POST',{course});
 assert.equal(indexed.status,200);assert.equal(indexed.data.indexed,true);
 const view=()=>s.req('memory?course='+encodeURIComponent(course));
 const [card]=(await view()).data.cards;
 assert.equal(card.stage,'review');assert.equal(card.evidence[0].page,4);assert.equal(card.evidence[0].question,q);
 assert.equal((await view()).data.remaining,0);
 assert.equal((await s.req('memory/index','POST',{course})).data.indexed,false);
 const answer=await ask(b,'低频和高频在这里为什么分不出来？');
 assert.deepEqual(answer.data.memorySources,[{topic:'频谱混叠',page:4,threadId:a}]);
 assert.equal(modelTasks.at(-1).candidates.length,1);
 assert.equal(modelTasks.at(-1).candidates[0].topic,'频谱混叠');
 assert.equal((await s.req('memory/status','POST',{course,topic:card.key,mastered:true})).status,200);
 assert.equal((await view()).data.cards[0].stage,'mastered');
 const local=await s.req('threads/'+b+'/project-memory','POST',{question:'重复谱线'});
 assert.equal(local.data.catalog[0].stage,'mastered');
 s.ctx.owner='bob';assert.deepEqual((await view()).data,{cards:[],remaining:0,indexed:0});
 assert.equal((await s.req('memory/status','POST',{course,topic:card.key,mastered:false})).status,404);
});

test('Leased memory batches are indexed once and merge progress into an existing topic',async()=>{
 const s=setup(),course='电路',d1=await s.doc(course),d2=await s.doc(course);
 const a=await s.thread(d1),b=await s.thread(d2);
 const save=(id,question)=>s.req('threads/'+id+'/ask','POST',{question});
 await save(a,'输出相位是不是永远一样？');
 const start=()=>s.req('memory/start','POST',{course});
 const finish=(job,record)=>s.req('memory/finish','POST',{course,token:job.token,output:JSON.stringify({records:[record]})});
 const view=()=>s.req('memory?course='+encodeURIComponent(course));
 let first=(await start()).data.job;
 assert.equal((await start()).data.busy,true);
 assert.equal((await finish(first,{n:2,kind:'skip'})).status,422);
 assert.equal((await view()).data.remaining,1);
 first=(await start()).data.job;
 assert.equal((await finish(first,{n:1,kind:'gap',topic:'相位差',detail:'把不同频率的相位差看作常数'})).status,200);
 assert.equal((await finish(first,{n:1,kind:'skip'})).status,422);
 await save(b,'我用角频率差乘时间算相位差，这样推对吗？');
 const second=(await start()).data.job;
 const existing=JSON.parse(second.task.input).existing;
 assert.equal(existing[0].topic,'相位差');
 assert.equal((await finish(second,{n:1,kind:'progress',existing:1,detail:'能自己用角频率之差算相位差'})).status,200);
 const {cards,remaining,indexed}=(await view()).data;
 assert.equal(remaining,0);assert.equal(indexed,2);assert.equal(cards.length,1);
 assert.equal((await s.req('account')).data.totalSpent,0);
 // The two seed answers have receipts. Finishing the leases must add none.
 assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n,2);
 assert.equal(s.sql.prepare("SELECT COUNT(*) n FROM site_model_usage WHERE json_extract(detail,'$.purpose')='index'").get().n,0);
 assert.equal(cards[0].stage,'practice');
 assert.deepEqual(new Set(cards[0].evidence.map(item=>item.threadId)),new Set([a,b]));
});

test('historical page mentions override the old reader position in memory evidence and citation links',async()=>{
 const s=setup(),course='页码回归',oldDoc=await s.doc(course),newDoc=await s.doc(course);
 const old=await s.thread(oldDoc),current=await s.thread(newDoc);
 await s.req('threads/'+old+'/ask','POST',{question:'第八页和第 12 页怎么看？'});
 const {job}= (await s.req('memory/start','POST',{course})).data;
 assert.equal(JSON.parse(job.task.input).samples[0].page,8);
 await s.req('memory/finish','POST',{course,token:job.token,output:JSON.stringify({records:[{n:1,kind:'practice',topic:'对照',detail:'比较两页'}]})});
 const card=(await s.req('memory?course='+encodeURIComponent(course))).data.cards[0];
 assert.deepEqual(card.evidence[0].pages,[8,12]);
 assert.equal(card.evidence[0].page,8);
 s.ctx.answer=async input=>input.modelTask?'{"matches":[1]}':'回答';
 const reply=await s.req('threads/'+current+'/ask','POST',{question:'怎么联系起来？'});
 assert.equal(reply.data.memorySources[0].page,8);
});

test('learning credits reward persisted actions once per owner and day without model access checks',async()=>{
 const s=setup(),d=await s.doc(),id=await s.thread(d);
 assert.equal((await s.req('account')).data.balance,200);
 s.ctx.displayName='学习者';
 assert.equal((await s.req('account?owner=bob&displayName=forged')).data.displayName,'学习者');
 s.ctx.key=undefined;
 assert.equal((await s.req(`threads/${id}/ask`,'POST',{question:'保存失败的问答'})).status,503);
 assert.equal((await s.req('account')).data.balance,200);
 s.ctx.key='fixture';
 const save=async (requestId=crypto.randomUUID(),question='真实问题')=>s.req(`threads/${id}/ask`,'POST',{requestId,question});
 const requestId=crypto.randomUUID();
 assert.equal((await save(requestId)).status,200);
 assert.equal((await save(requestId,'其他问题')).status,409);
 assert.equal((await save()).status,200);
 assert.equal((await s.req('account')).data.balance,205);
 assert.equal((await s.req('notebook','POST',{body:'   ',revision:0})).status,200);
 assert.equal((await s.req('account')).data.balance,205);
 assert.equal((await s.req('notebook','POST',{body:'我的笔记',revision:1})).status,200);
 assert.equal((await s.req('notebook','POST',{body:'过期笔记',revision:1})).status,409);
 assert.equal((await s.req('notebook','POST',{body:'我的笔记',revision:2})).status,200);
 const account=(await s.req('account')).data;
 assert.equal(account.balance,207);assert.equal(account.today.earned,7);
 assert.equal(account.ledger.filter(row=>row.kind!=='site_answer').length,3);
 assert.deepEqual(account.ledger.filter(row=>row.kind==='site_answer').map(row=>row.credits),[0,0]);
 assert.ok(account.rules.every(rule=>rule.earnedToday));assert.ok(account.ledger.every(row=>row.label&&row.createdAt&&row.studyDate));
 assert.equal(account.modelAccess,'credits');
 s.ctx.owner='bob';assert.equal((await save()).status,404);assert.equal((await s.req('account?owner=alice')).data.balance,200);
 await s.req('notebook','POST',{body:'另一个人的笔记',revision:0});assert.equal((await s.req('account')).data.balance,202);
 s.ctx.owner='alice';await s.req(`docs/${d}`,'DELETE');assert.equal((await s.req('account')).data.balance,207);
 s.ctx.bucket=undefined;assert.equal((await s.req('account')).status,200);
 s.ctx.owner='';assert.equal((await s.req('account')).status,401);
});

test('credits use Shanghai midnight, reject unchanged notes on next day and preserve lifetime totals',async(t)=>{
 const s=setup();let now=Date.parse('2026-11-21T15:59:59.999Z');t.mock.method(Date,'now',()=>now);
 await s.req('notebook','POST',{body:'笔记',revision:0});
 assert.equal((await s.req('account')).data.today.date,'2026-11-21');
 now++;
 assert.equal((await s.req('account')).data.today.date,'2026-11-22');
 await s.req('notebook','POST',{body:'笔记',revision:1});
 assert.equal((await s.req('account')).data.today.earned,0);
 await s.req('notebook','POST',{body:'新笔记',revision:2});
 const account=(await s.req('account')).data;
 assert.equal(account.balance,204);assert.equal(account.today.earned,2);
 assert.deepEqual(account.ledger.filter(row=>row.kind!=='initial_grant').map(row=>row.studyDate),['2026-11-22','2026-11-21']);
});

test('credit uniqueness survives repeated database statements and rolls back failed reward writes',async()=>{
 const s=setup(),db=s.ctx.db;
 const action=()=>db.prepare('INSERT OR REPLACE INTO notebooks(owner,body,revision) VALUES(?,?,?)').bind('alice','saved',1);
 await s.req('notebook');
 const now=Date.parse('2026-11-21T16:00:00Z');
 await persistWithCredit(db,action(),'alice','note_saved','notebook',true,now);
 // Sequential retry also proves the database uniqueness independently of application checks.
 await persistWithCredit(db,action(),'alice','note_saved','notebook',true,now);
 assert.equal((await learningAccount(db,'alice',now)).balance,202);
 s.sql.exec("CREATE TRIGGER fail_credit BEFORE INSERT ON learning_credits WHEN NEW.kind='discussion_completed' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
 await assert.rejects(persistWithCredit(db,db.prepare("UPDATE notebooks SET body='must roll back' WHERE owner='alice'"),'alice','discussion_completed','thread',true,now));
 assert.equal(s.sql.prepare("SELECT body FROM notebooks WHERE owner='alice'").get().body,'saved');
});

test('credit migration can follow a pre-existing compatible table and can be rerun',()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE learning_credits(id TEXT PRIMARY KEY,owner TEXT NOT NULL,kind TEXT NOT NULL,credits INTEGER NOT NULL CHECK(credits>0),study_date TEXT NOT NULL,created_at INTEGER NOT NULL,source_id TEXT NOT NULL,UNIQUE(owner,study_date,kind))');
 const migration=readFileSync(new URL('../drizzle/0002_sharp_sunset_bain.sql',import.meta.url),'utf8');
 sql.exec(migration);sql.exec(migration);
 sql.prepare('INSERT INTO learning_credits VALUES(?,?,?,?,?,?,?)').run('one','alice','note_saved',2,'2026-11-21',1,'notebook');
 assert.throws(()=>sql.prepare('INSERT INTO learning_credits VALUES(?,?,?,?,?,?,?)').run('two','alice','note_saved',2,'2026-11-21',1,'notebook'));
});

test('discussion rewards reset at Shanghai midnight and lifetime balance includes older ledger pages',async(t)=>{
 const s=setup();let now=Date.parse('2026-11-21T15:59:59.999Z');t.mock.method(Date,'now',()=>now);
 const id=await s.thread(await s.doc());
 s.ctx.answer=async()=>({answer:'回答',usage:{costUsd:0.01}});
 const ask=()=>s.req(`threads/${id}/ask`,'POST',{question:'问题'});
 assert.equal((await ask()).status,200);now++;
 assert.equal((await ask()).status,200);
 assert.equal((await s.req('account')).data.balance,208);
 for(let i=1;i<=30;i++){
  const date=new Date(now-i*86400000).toISOString().slice(0,10);
  s.sql.prepare('INSERT OR IGNORE INTO learning_credits VALUES(?,?,?,?,?,?,?)').run('old'+i,'alice','note_saved',2,date,now-i*86400000,'notebook');
  s.sql.prepare('INSERT OR IGNORE INTO learning_credits VALUES(?,?,?,?,?,?,?)').run('discussion'+i,'alice','discussion_completed',5,date,now-i*86400000,'old-thread');
 }
 const response=await handleStudy(new Request('https://test/api/study/account'),['account'],s.ctx);
 assert.match(response.headers.get('cache-control'),/private, no-store/);
 const account=await response.json();
 assert.equal(account.ledger.length,50);assert.equal(account.balance,418);assert.equal(account.totalEarned,420);
 assert.equal(account.today.earned,5);assert.equal(account.rules[0].earnedToday,true);
});

test('site answer charges once, replays lost response, binds request payload, and stores safe provenance',async()=>{
 const s=setup(),id=await s.thread(await s.doc());let calls=0;
 s.ctx.answer=async()=>{calls++;return {answer:'完成',usage:{costUsd:0.01234}};};
 const body={question:'为什么',requestId:crypto.randomUUID()};
 const first=await s.req(`threads/${id}/ask`,'POST',body);
 assert.equal(first.status,200);assert.equal(first.data.creditsCharged,1.234);
 const replay=await s.req(`threads/${id}/ask`,'POST',body);assert.deepEqual(replay,first);assert.equal(calls,1);
 assert.equal((await s.req(`threads/${id}/ask`,'POST',{...body,question:'改问题'})).status,409);
 const account=(await s.req('account')).data;
 assert.equal(account.balance,203.766);assert.equal(account.totalEarned,205);assert.equal(account.totalSpent,1.234);
 const expense=account.ledger.find(row=>row.kind==='site_answer');assert.equal(expense.credits,-1.234);
 assert.partialDeepStrictEqual(expense.detail,{course:'信号处理',documentId:(await s.req('state')).data.docs[0].id,documentName:'notes.pdf',threadId:id,question:'为什么',page:1,model:'gpt-5.4-mini',source:'site'});
 assert.ok(!JSON.stringify(account).includes('test-not-a-real-key'));
 assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n,1);
 assert.equal((await s.req('state')).data.threads[0].messages.filter(m=>m.role==='assistant').length,1);
 s.ctx.owner='bob';assert.equal((await s.req('account')).data.balance,200);assert.equal((await s.req('account')).data.totalSpent,0);
});

test('failure and empty answer release hold; same key retries without duplicate saved question',async()=>{
 const s=setup(),id=await s.thread(await s.doc()),body={question:'重试',requestId:crypto.randomUUID()};
 s.ctx.answer=async()=>{throw Error('private');};assert.equal((await s.req(`threads/${id}/ask`,'POST',body)).status,502);
 assert.equal((await s.req('account')).data.balance,200);
 s.ctx.answer=async()=>'';assert.equal((await s.req(`threads/${id}/ask`,'POST',body)).status,502);
 assert.equal((await s.req('account')).data.totalSpent,0);
 s.ctx.answer=async()=>({answer:'完整',usage:{costUsd:0.01}});assert.equal((await s.req(`threads/${id}/ask`,'POST',body)).status,200);
 const messages=(await s.req('state')).data.threads[0].messages;
 assert.equal(messages.length,2);assert.equal(messages[1].content,'完整');
 assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n,1);
});

test('a fractional remaining balance is held before inference and caps the debit across concurrent requests',async()=>{
 const s=setup(),d=await s.doc(),a=await s.thread(d),b=await s.thread(d);await s.req('account');
 seedModelExpense(s.sql,199789);
 const partial=(await s.req('account?view=quote')).data;
 assert.equal(partial.availableBalance,0.211);
 let finish,started,calls=0;const entered=new Promise(resolve=>{started=resolve;});
 s.ctx.answer=async()=>{calls++;started();return new Promise(resolve=>{finish=resolve;});};
 const body={question:'竞争',requestId:crypto.randomUUID(),maxCredits:partial.availableBalance};
 const first=s.req(`threads/${a}/ask`,'POST',body);await entered;
 assert.equal((await s.req('account')).data.availableBalance,0);
 assert.equal((await s.req('account?view=quote')).data.availableBalance,0);
 assert.equal((await s.req('account?view=quote')).data.balance,0.211);
 assert.equal((await s.req(`threads/${a}/ask`,'POST',body)).status,409);
 const rejected=await s.req(`threads/${b}/ask`,'POST',{question:'第二个'});
 assert.equal(rejected.status,402);assert.equal(rejected.data.code,'insufficient_credits');assert.equal(calls,1);
 finish({answer:'完成',usage:{costUsd:0.04}});
 const settled=await first;assert.equal(settled.status,200);assert.equal(settled.data.creditsCharged,0.211);
 assert.equal((await s.req('account')).data.balance,5);
 assert.equal(s.sql.prepare("SELECT COUNT(*) n FROM model_credit_expenses WHERE request_id NOT LIKE 'prior%'").get().n,1);
});

test('answer CAS conflict and ledger write failure never charge or persist an assistant',async()=>{
 for(const mode of ['conflict','debit','receipt','reward']){
  const s=setup(),id=await s.thread(await s.doc());
  if(mode!=='conflict')s.sql.exec(mode==='debit'?"CREATE TRIGGER fail BEFORE INSERT ON model_credit_expenses BEGIN SELECT RAISE(ABORT,'failure'); END":mode==='receipt'?"CREATE TRIGGER fail BEFORE UPDATE OF response ON credit_requests WHEN NEW.response IS NOT NULL BEGIN SELECT RAISE(ABORT,'failure'); END":"CREATE TRIGGER fail BEFORE INSERT ON learning_credits BEGIN SELECT RAISE(ABORT,'failure'); END");
  s.ctx.answer=async()=>{if(mode==='conflict')s.sql.prepare('UPDATE threads SET messages=? WHERE id=?').run('[]',id);return {answer:'完整回答',usage:{costUsd:0.01}};};
  const reply=await s.req(`threads/${id}/ask`,'POST',{question:'原子提交'});
  assert.equal(reply.status,mode==='conflict'?409:502);
  assert.equal((await s.req('account')).data.balance,200);assert.equal((await s.req('account')).data.totalSpent,0);
  assert.ok(!(await s.req('state')).data.threads[0].messages.some(m=>m.role==='assistant'));
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM credit_requests WHERE response IS NOT NULL').get().n,0);
 }
});

test('account initialization and full ledger pagination preserve legacy rewards and owner isolation',async()=>{
 const s=setup();const initial=await Promise.all([s.req('account'),s.req('account'),s.req('account')]);
 for(const result of initial){
  assert.equal(result.status,200);
  assert.equal(result.data.balance,200);
  assert.deepEqual(result.data.ledger.map(row=>[row.kind,row.credits]),[['initial_grant',200]]);
 }
 assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM credit_income').get().n,1);
 for(let i=0;i<125;i++)s.sql.prepare('INSERT INTO learning_credits VALUES(?,?,?,?,?,?,?)').run('row'+String(i).padStart(3,'0'),'alice','note_saved',2,'day'+i,100,'notebook');
 const ids=[];let cursor;do{const page=await s.req('account'+(cursor?'?cursor='+encodeURIComponent(cursor):''));assert.equal(page.status,200);assert.equal(page.data.balance,450);ids.push(...page.data.ledger.map(x=>x.id));cursor=page.data.nextCursor;}while(cursor);
 assert.equal(ids.length,126);assert.equal(new Set(ids).size,126);
 assert.equal((await s.req('account?cursor=bad')).status,400);
 s.ctx.owner='bob';const other=(await s.req('account')).data;
 assert.equal(other.balance,200);assert.equal(other.ledger.length,1);
});

test('creation request UUID survives lost response and rejects changed payload',async()=>{
 const s=setup(),docId=await s.doc(),body={docId,page:1,text:'选区',requestId:crypto.randomUUID()};
 const first=await s.req('threads','POST',body),replay=await s.req('threads','POST',body);
 assert.equal(first.status,200);assert.deepEqual(replay,first);
 assert.equal((await s.req('state')).data.threads.length,1);
 assert.equal((await s.req('threads','POST',{...body,text:'changed'})).status,409);
 const ask=await s.req(`threads/${first.data.id}/ask`,'POST',{question:'解释',requestId:body.requestId});assert.equal(ask.status,200);
});

test('generated credit migration upgrades populated previous schema without changing rewards',()=>{
 const sql=new DatabaseSync(':memory:');
 for(const name of ['0000_study','0001_project_memory','0002_sharp_sunset_bain'])sql.exec(readFileSync(new URL('../drizzle/'+name+'.sql',import.meta.url),'utf8'));
 sql.prepare('INSERT INTO learning_credits VALUES(?,?,?,?,?,?,?)').run('old','alice','note_saved',2,'2026-11-21',1,'notebook');
 sql.exec(readFileSync(new URL('../drizzle/0003_spendable_credits.sql',import.meta.url),'utf8'));
 assert.equal(sql.prepare('SELECT credits FROM learning_credits').get().credits,2);
 assert.throws(()=>sql.prepare('INSERT INTO learning_credits VALUES(?,?,?,?,?,?,?)').run('negative','alice','note_saved',-1,'other',2,'notebook'));
 assert.throws(()=>sql.prepare('INSERT INTO credit_expenses VALUES(?,?,?,?,?,?,?,?)').run('bad','alice','bad',-2,1,'day','thread','{}'));
 const journal=JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json',import.meta.url),'utf8'));
 assert.equal(journal.entries.find(entry=>entry.idx===3).tag,'0003_spendable_credits');
 const snapshot=JSON.parse(readFileSync(new URL('../drizzle/meta/0003_snapshot.json',import.meta.url),'utf8'));
 for(const table of ['credit_income','credit_requests','credit_expenses'])assert.ok(snapshot.tables[table]);
});

test('quote is small, authenticated, private, and excludes ledger/provenance and forged owner',async()=>{
 const s=setup();s.ctx.displayName='私密姓名';
 const result=await s.req('account?view=quote&owner=bob');
 assert.deepEqual(result.data,{balance:200,availableBalance:200,pricing:{creditsPerUsd:100,answerCap:4,memoryCap:1}});
 s.ctx.owner='';assert.equal((await s.req('account?view=quote')).status,401);
});

test('invalid UUID and exhausted accounts cannot run site inference',async()=>{
 const s=setup(),id=await s.thread(await s.doc());let calls=0;s.ctx.answer=async()=>{calls++;return '回答';};
 for(const requestId of [null,'',12,'not-uuid'])assert.equal((await s.req(`threads/${id}/ask`,'POST',{question:'解释',requestId})).status,400);
 assert.equal(calls,0);await s.req('account');
 seedModelExpense(s.sql,200000);
 const rejected=await s.req(`threads/${id}/ask`,'POST',{question:'没余额'});assert.equal(rejected.status,402);assert.equal(calls,0);
 assert.equal((await s.req('state')).data.threads[0].messages.length,0);
 assert.equal((await s.req('account')).data.totalSpent,200);assert.equal((await s.req('account')).data.balance,0);
});

test('expired claims release holds and fence old workers; only current token can settle once',async(t)=>{
 const s=setup(),id=await s.thread(await s.doc());let now=Date.parse('2026-11-21T00:00:00Z');t.mock.method(Date,'now',()=>now);
 const requestId=crypto.randomUUID(),db=s.ctx.db;
 const old=await claimCreditRequest(db,'alice',requestId,'fingerprint');assert.equal(await reserveSiteBudget(db,'alice',requestId,old.token,4),4);
 assert.equal((await s.req('account?view=quote')).data.availableBalance,196);
 now+=600000;
 const fresh=await claimCreditRequest(db,'alice',requestId,'fingerprint');assert.notEqual(fresh.token,old.token);assert.equal(fresh.busy,false);
 assert.equal(await reserveSiteBudget(db,'alice',requestId,fresh.token,4),4);
 const args={owner:'alice',requestId,token:old.token,threadId:id,pending:'[]',messages:'[{"role":"assistant","content":"完成"}]',refs:'[]',response:'{"answer":"完成","creditsCharged":1.003}',charge:1.003,detail:{}};
 assert.equal(await settleSiteAnswer(db,args),false);
 await releaseCreditRequest(db,'alice',requestId,old.token);
 assert.equal((await s.req('account?view=quote')).data.availableBalance,196);
 assert.equal(await settleSiteAnswer(db,{...args,token:fresh.token}),true);
 assert.equal(await settleSiteAnswer(db,{...args,token:fresh.token,pending:args.messages}),false);
 assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n,1);
 assert.equal((await s.req('account?view=quote')).data.availableBalance,203.997);
});

test('OpenAI Responses with identical token counts debit only the reported USD amount', async () => {
  const s = setup(), id = await s.thread(await s.doc());
  for (const [cost, milli] of [[0.00123,123], [0.01678,1678], [undefined,0], [0.09123,4000]]) {
    const requestId = crypto.randomUUID();
    s.ctx.answer = input => openAIResponseFixture(input, {cost, responseId:'resp_' + requestId});
    const reply = await s.req(`threads/${id}/ask`, 'POST', {question:'解释', requestId});
    assert.equal(reply.status, 200);
    assert.equal(reply.data.creditsCharged, milli / 1000);
    const expense = s.sql.prepare('SELECT credits_milli,detail FROM model_credit_expenses WHERE request_id=?').get(requestId);
    assert.equal(expense.credits_milli, milli === 0 ? 0 : -milli);
    const [ledgerCall] = JSON.parse(expense.detail).calls;
    const audit = auditedCalls(s.sql, requestId);
    assert.equal(audit.length, 1);
    for (const call of [ledgerCall, audit[0]]) {
      assert.equal(call.totalTokens, 1500);
      assert.equal(call.costUsd, cost);
      assert.equal(call.purpose, 'answer');
      assert.equal(call.provider, 'openai');
      assert.equal(call.responseId, 'resp_' + requestId);
      assert.equal(call.model, 'gpt-5.4-mini-2026-03-17');
      assert.equal(call.meteredCredits, (cost ?? 0) * 100);
    }
    assert.equal(audit[0].outcome, 'completed');
  }
  const account = (await s.req('account')).data;
  assert.equal(account.totalSpent, 5.801);
  assert.equal(account.balance, 199.199);
});

test('site asks and index jobs reject missing, arbitrary and stale caps before inference', async () => {
  const s = setup(), course = '物理', id = await s.thread(await s.doc(course));
  await s.req(`threads/${id}/ask`, 'POST', {question:'索引'});
  seedModelExpense(s.sql, 204789);
  const quoteBeforeReward = (await s.req('account?view=quote')).data;
  assert.equal(quoteBeforeReward.availableBalance, 0.211);
  assert.equal((await s.req('notebook','POST',{body:'新笔记', revision:0})).status, 200);
  const ask = `threads/${id}/ask`, index = 'memory/index';
  let calls = 0;
  s.ctx.answer = async () => { calls++; throw Error('unexpected inference'); };
  for (const [path, payload, cap] of [[ask, {question:'解释'}, 4], [index, {course}, 1]]) {
    const post = overrides => s.req(path, 'POST', {...payload, ...overrides});
    assert.equal((await post({requestId:undefined})).status, 400);
    assert.equal((await post({requestId:'malformed'})).status, 400);
    assert.equal((await post({maxCredits:undefined})).status, 428);
    for (const maxCredits of [null, '1', 0, -1, cap + 1, 0.0101]) {
      assert.equal((await post({maxCredits})).status, 400);
    }
    const stale = await post({maxCredits:quoteBeforeReward.availableBalance});
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, 'quote_changed');
  }
  assert.equal(calls, 0);
  assert.equal((await s.req('account?view=quote')).data.availableBalance, 2.211);
  assert.equal((await s.req('state')).data.threads[0].messages.length, 2);
  assert.equal((await s.req('memory?course=' + encodeURIComponent(course))).data.remaining, 1);
});

test('fractional migration preserves old holds, debits, rewards and an uncapped ask receipt', async () => {
  const id = crypto.randomUUID(), requestId = crypto.randomUUID(), question = '历史问题';
  // Hash the actual pre-0004 payload independently of the current service fingerprint.
  const legacyParts = [id, question, null, null, false, false, null, {model:'gpt-5.4-mini', reasoningEffort:'low'}];
  const fingerprint = createHash('sha256').update(JSON.stringify(legacyParts)).digest('hex');
  const receipt = {answer:'原回复', refs:[], creditsCharged:1};
  const s = setup({beforeFractionalMigration(sql) {
    sql.exec(`INSERT INTO documents VALUES('doc','alice','notes.pdf','pdf','物理','key',1);
      INSERT INTO credit_income VALUES('grant','alice',10,1);
      INSERT INTO learning_credits VALUES('reward','alice','discussion_completed',5,'2020-01-01',1,'old');`);
    sql.prepare("INSERT INTO threads(id,owner,doc_id,page,created) VALUES(?,'alice','doc',1,1)").run(id);
    sql.prepare('INSERT INTO credit_expenses VALUES(?,?,?,?,?,?,?,?)')
      .run('old','alice',requestId,-1,1,'2020-01-01',id,'{}');
    const claim = sql.prepare('INSERT INTO credit_requests VALUES(?,?,?,?,?,?,?)');
    claim.run('alice', requestId, fingerprint, 1, 'done', 1, JSON.stringify(receipt));
    claim.run('alice', crypto.randomUUID(), 'another', 1, 'live', Date.now()+600000, null);
  }});
  assert.equal(s.sql.prepare('SELECT credits FROM credit_income').get().credits, 10);
  assert.equal(s.sql.prepare('SELECT credits FROM learning_credits').get().credits, 5);
  assert.equal(s.sql.prepare('SELECT credits FROM credit_expenses').get().credits, -1);
  const hold = s.sql.prepare('SELECT reserved, reserved_milli FROM credit_requests WHERE token=?');
  assert.deepEqual({...hold.get('live')}, {reserved:1, reserved_milli:0});
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n, 0);
  assert.deepEqual(await s.req(`threads/${id}/ask`, 'POST', {question, requestId, maxCredits:undefined}),
    {status:200, data:receipt});
  assert.equal(s.seen(), undefined);
  const account = (await s.req('account')).data;
  assert.equal(account.balance, 204);
  assert.equal(account.availableBalance, 203);
  assert.equal(account.totalSpent, 1);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM site_model_usage').get().n, 0);

  const newId = crypto.randomUUID();
  let pendingHold, pendingQuote;
  s.ctx.answer = async () => {
    pendingHold = s.sql.prepare('SELECT reserved,reserved_milli FROM credit_requests WHERE request_id=?').get(newId);
    pendingQuote = (await s.req('account?view=quote')).data;
    return {answer:'新回答', usage:{costUsd:0.01234}};
  };
  const answer = await s.req(`threads/${id}/ask`, 'POST', {question:'新问题', requestId:newId});
  assert.equal(answer.status, 200);
  assert.equal(answer.data.creditsCharged, 1.234);
  assert.deepEqual({...pendingHold}, {reserved:0, reserved_milli:4000});
  assert.equal(pendingQuote.availableBalance, 199);
  assert.deepEqual({...hold.get('live')}, {reserved:1, reserved_milli:0});
  assert.deepEqual(s.sql.prepare('SELECT credits FROM credit_expenses').all().map(row => row.credits), [-1]);
  const debit = s.sql.prepare('SELECT credits_milli FROM model_credit_expenses WHERE request_id=?').get(newId);
  assert.equal(debit.credits_milli, -1234);
  const mixed = (await s.req('account')).data;
  assert.equal(mixed.totalSpent, 2.234);
  assert.equal(mixed.balance, 207.766);
  assert.equal(mixed.availableBalance, 206.766);
  assert.deepEqual(mixed.ledger.filter(row => row.kind === 'site_answer').map(row => row.credits), [-1.234,-1]);
});

test('site index settles once; retrieval and answer share one charge only on a saved answer', async () => {
  const s = setup(), course = '信号', doc = await s.doc(course);
  const earlier = await s.thread(doc, '相位'), current = await s.thread(doc, '相位差');
  await s.req(`threads/${earlier}/ask`, 'POST', {question:'相位'});
  let failAnswer = true, failRetrieval = false;
  s.ctx.answer = input => {
    if (input.modelTask) {
      const task = JSON.parse(input.modelTask.input);
      if (task.samples) return openAIResponseFixture(input, {responseId:'resp_index', cost:0.02012,
        text:JSON.stringify({records:[{n:1, kind:'gap', topic:'相位', detail:'区分相位差'}]})});
      return openAIResponseFixture(input, {responseId:'resp_search', cost:0.005004, text:'{"matches":[1]}',
        status:failRetrieval ? 'incomplete' : 'completed'});
    }
    return openAIResponseFixture(input, {responseId:'resp_answer', cost:0.002004, status:failAnswer ? 'incomplete' : 'completed'});
  };
  const indexId = crypto.randomUUID();
  const index = () => s.req('memory/index', 'POST', {course, requestId:indexId});
  const indexed = await index();
  assert.deepEqual(indexed, {status:200, data:{indexed:true, creditsCharged:1}});
  assert.deepEqual(await index(), indexed);
  const audit = auditedCalls(s.sql, indexId);
  assert.equal(audit.length, 1);
  assert.partialDeepStrictEqual(audit[0], {outcome:'completed', purpose:'index', costUsd:0.02012});
  const expense = s.sql.prepare('SELECT kind,credits_milli,detail FROM model_credit_expenses WHERE request_id=?');
  const indexRow = expense.get(indexId);
  assert.equal(indexRow.kind, 'site_memory');
  assert.equal(indexRow.credits_milli, -1000);
  assert.partialDeepStrictEqual(JSON.parse(indexRow.detail), {cap:1, meteredCredits:2.012, sponsoredCredits:1.012});
  const requestId = crypto.randomUUID();
  const ask = () => s.req(`threads/${current}/ask`, 'POST', {requestId, question:'怎么计算相位差？'});
  assert.equal((await ask()).status, 502);
  const failed = auditedCalls(s.sql, requestId);
  assert.deepEqual(failed.map(call => [call.purpose, call.outcome, call.costUsd, call.responseId]), [
    ['retrieval','completed',0.005004,'resp_search'], ['answer','failed',0.002004,'resp_answer'],
  ]);
  assert.equal(expense.get(requestId), undefined);
  assert.equal((await s.req('account?view=quote')).data.availableBalance, 204);

  failAnswer = false;
  const saved = await ask();
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.memorySources, [{topic:'相位', page:1, threadId:earlier}]);
  // 0.5004 + 0.2004 is rounded once to 0.701 points.
  assert.equal(saved.data.creditsCharged, 0.701);
  assert.deepEqual(await ask(), saved);
  const answerRow = expense.get(requestId);
  assert.equal(answerRow.credits_milli, -701);
  assert.deepEqual(JSON.parse(answerRow.detail).calls.map(call => call.purpose), ['retrieval','answer']);
  assert.equal(auditedCalls(s.sql, requestId).length, 4);
  const account = (await s.req('account')).data;
  assert.equal(account.totalSpent, 1.701);
  assert.equal(account.balance, 203.299);

  failRetrieval = true;
  const fallbackId = crypto.randomUUID();
  const fallback = await s.req(`threads/${current}/ask`, 'POST', {requestId:fallbackId, question:'再解释一次'});
  assert.equal(fallback.status, 200);
  assert.equal(fallback.data.creditsCharged, 0.200);
  assert.deepEqual(auditedCalls(s.sql, fallbackId).map(call => [call.purpose,call.outcome,call.costUsd]), [
    ['retrieval','failed',0.005004], ['answer','completed',0.002004],
  ]);
});

test('invalid index output and failed index settlement leave evidence pending and release the hold', async () => {
  const s = setup(), course = '信号', id = await s.thread(await s.doc(course));
  await s.req(`threads/${id}/ask`, 'POST', {question:'相位'});
  const requestId = crypto.randomUUID();
  const index = () => s.req('memory/index', 'POST', {requestId, course});
  let output = '{"records":[]}';
  s.ctx.answer = async () => ({answer:output, usage:{costUsd:0.00456}});
  for (const reason of ['invalid output', 'ledger failure']) {
    if (reason === 'ledger failure') {
      output = '{"records":[{"n":1,"kind":"skip"}]}';
      s.sql.exec("CREATE TRIGGER fail_index BEFORE INSERT ON model_credit_expenses BEGIN SELECT RAISE(ABORT,'fixture'); END");
    }
    assert.equal((await index()).status, 502);
    assert.equal((await s.req('memory?course=' + encodeURIComponent(course))).data.remaining, 1);
    assert.equal((await s.req('account?view=quote')).data.availableBalance, 205);
    assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses WHERE request_id=?').get(requestId).n, 0);
  }
  assert.deepEqual(auditedCalls(s.sql, requestId).map(call => call.costUsd), [0.00456, 0.00456]);
  s.sql.exec('DROP TRIGGER fail_index');
  assert.deepEqual((await index()).data, {indexed:true, creditsCharged:0.456});
  assert.equal((await s.req('memory?course=' + encodeURIComponent(course))).data.remaining, 0);
  assert.equal((await s.req('account')).data.totalSpent, 0.456);
});

test('personal indexing, retrieval and answer work at zero available credits', async t => {
  const s = setup(), course = '物理', doc = await s.doc(course), first = await s.thread(doc), next = await s.thread(doc);
  const profile = (await s.req('personal-api','POST',{base:'https://api.openai.com/v1', model:'mine', protocol:'chat', key:'fixture'})).data.profile;
  const own = {source:'personal', revision:profile.revision};
  const responses = ['角度', '{"records":[{"n":1,"kind":"gap","topic":"相位","detail":"相位差"}]}', '{"matches":[1]}', '个人回答'];
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.startsWith('https://cloudflare-dns.com/')) return Response.json({Status:0, Answer:[{type:1,data:'8.8.8.8'}]});
    return Response.json({choices:[{finish_reason:'stop',message:{content:responses.shift()}}], usage:{cost:1}});
  });
  s.ctx.key = undefined;
  assert.equal((await s.req(`threads/${first}/ask`, 'POST', {...own,question:'相位'})).status,200);
  seedModelExpense(s.sql, 205000);
  assert.equal((await s.req('account?view=quote')).data.availableBalance, 0);
  assert.deepEqual((await s.req('memory/index','POST',{...own, course})).data, {indexed:true, creditsCharged:0});
  const answer = await s.req(`threads/${next}/ask`, 'POST', {...own, question:'怎么理解相位？'});
  assert.equal(answer.status, 200);
  assert.equal(answer.data.answer, '个人回答');
  assert.equal(answer.data.creditsCharged, 0);
  assert.deepEqual(answer.data.memorySources, [{topic:'相位', threadId:first, page:1}]);
  assert.deepEqual(responses, []);
  assert.equal((await s.req('account')).data.totalSpent, 205);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM site_model_usage').get().n, 0);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n, 1);
});

test('paused site model rejects new answers and indexing before inference and preserves settled replays', async () => {
  const s=setup(), doc=await s.doc(), thread=await s.thread(doc);
  const path=`threads/${thread}/ask`;
  const first={requestId:crypto.randomUUID(),question:'已结算的问题'};
  const settled=await s.req(path,'POST',first);
  assert.equal(settled.status,200);
  s.ctx.siteModelPause='站点模型暂时停用。';
  s.ctx.answer=()=>assert.fail('paused site model must not invoke Responses');
  s.ctx.models=()=>assert.fail('paused catalog must not call the provider');
  assert.deepEqual((await s.req('models')).data,{status:'empty',models:[],message:s.ctx.siteModelPause});
  assert.deepEqual(await s.req(path,'POST',first),settled);
  const next=await s.req(path,'POST',{requestId:crypto.randomUUID(),question:'新问题'});
  assert.equal(next.status,503);
  assert.equal(next.data.code,'site_model_paused');
  const index=await s.req('memory/index','POST',{course:'信号处理',threadId:thread,requestId:crypto.randomUUID()});
  assert.equal(index.status,503);
  assert.equal(index.data.code,'site_model_paused');
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM memory_jobs').get().n,0);
  assert.equal((await s.req('state')).data.threads[0].messages.length,2);
});

test('OpenAI token billing uses returned tier and caches, settles atomically, and replays once', async () => {
  const s=setup(), thread=await s.thread(await s.doc()), route=`threads/${thread}/ask`;
  s.ctx.siteUsagePricing=true;
  let calls=0;
  s.ctx.answer=input=>answerSelectionWithMetadata(input,async (_url,options)=>{
    calls++;
    assert.equal(JSON.parse(options.body).service_tier,'fast');
    return Response.json({
      object:'response',id:'resp_token_billing',status:'completed',
      model:'gpt-6.1-sol',service_tier:'default',
      output:[{type:'message',content:[{type:'output_text',text:'完成'}]}],
      usage:{input_tokens:2_000,output_tokens:400,total_tokens:2_400,
        input_tokens_details:{cached_tokens:400,cache_write_tokens:500,
          cache_write_tokens_details:{ttl_30m_tokens:300,ttl_12h_tokens:200}},
        output_tokens_details:{reasoning_tokens:200}},
    });
  });
  const body={requestId:crypto.randomUUID(),question:'按实际用量',model:'gpt-6.1-sol',speed:'fast'};
  const response=await s.req(route,'POST',body);
  assert.equal(response.status,200,JSON.stringify(response.data));
  // 1,100 regular at $2; 400 cached at $0.10; writes at $2.50/$5; 400 output at $10.
  assert.equal(response.data.creditsCharged,.799);
  assert.deepEqual(await s.req(route,'POST',body),response);
  assert.equal(calls,1);
  const account=(await s.req('account')).data;
  const ledger=account.ledger.find(row=>row.kind==='site_answer');
  assert.equal(ledger.credits,-.799);
  assert.equal(ledger.detail.calls[0].costUsd,undefined);
  assert.equal(ledger.detail.calls[0].usagePricing.tier,'default');
  assert.equal(ledger.detail.calls[0].usagePricing.usd,.00799);
  assert.equal(account.balance,204.201);
  assert.equal(auditedCalls(s.sql,body.requestId)[0].usagePricing.usd,.00799);
});

test('completed site response with no verifiable cost does not produce a free answer or a debit',async()=>{
  const s=setup(), thread=await s.thread(await s.doc());
  s.ctx.siteUsagePricing=true;
  s.ctx.answer=async()=>({answer:'缺少用量的答案',model:'gpt-6.1-sol',serviceTier:'default'});
  const requestId=crypto.randomUUID();
  const result=await s.req(`threads/${thread}/ask`,'POST',{requestId,question:'调用没有用量'});
  assert.equal(result.status,502);
  assert.match(result.data.error,/无法核算用量/);
  assert.equal((await s.req('account')).data.totalSpent,0);
  assert(!JSON.stringify((await s.req('state')).data).includes('缺少用量的答案'));
  assert.equal(auditedCalls(s.sql,requestId).length,1);
});

test('an empty project persists for its owner and repeated creation keeps one entry',async()=>{
  const s=setup();
  assert.equal((await s.req('projects','POST',{name:'  '})).status,400);
  assert.deepEqual((await s.req('projects','POST',{name:'  数字信号处理  '})).data,{name:'数字信号处理'});
  assert.equal((await s.req('projects','POST',{name:'数字信号处理'})).status,200);
  assert.deepEqual((await s.req('state')).data,{projects:['数字信号处理'],docs:[],threads:[]});
  s.ctx.owner='bob';
  assert.deepEqual((await s.req('state')).data.projects,[]);
});

test('renaming a legacy project preserves its material and moving is required before deleting it',async()=>{
  const s=setup();
  const doc=await s.doc('原有项目');
  await s.req('projects','POST',{name:'目标项目'});
  const manage=body=>s.req('projects/manage','POST',body);
  assert.equal((await manage({action:'rename',project:'原有项目',target:'目标项目'})).status,409);
  assert.equal((await manage({action:'rename',project:'原有项目',target:'新项目名'})).status,200);
  assert.equal((await s.req('state')).data.docs[0].course,'新项目名');
  assert.equal((await manage({action:'delete',project:'新项目名'})).status,409);
  assert.equal((await manage({action:'delete',project:'新项目名',target:'不存在'})).status,409);
  assert.equal((await manage({action:'delete',project:'新项目名',target:'目标项目'})).status,200);
  const state=(await s.req('state')).data;
  assert.deepEqual(state.projects,['目标项目']);
  assert.equal(state.docs[0].id,doc);
  assert.equal(state.docs[0].course,'目标项目');
  await s.req('projects','POST',{name:'空项目'});
  assert.equal((await manage({action:'delete',project:'空项目'})).status,200);
  assert.deepEqual((await s.req('state')).data.projects,['目标项目']);
  s.ctx.owner='bob';
  assert.equal((await manage({action:'delete',project:'目标项目'})).status,404);
});

test('moving one document into an empty project keeps its original project and discussion',async()=>{
  const s=setup();
  const doc=await s.doc('原项目');
  const thread=await s.thread(doc);
  const route='docs/'+doc+'/organize';
  assert.equal((await s.req(route,'POST',{course:'已移除的目标',existingProject:true})).status,409);
  assert.deepEqual((await s.req('state')).data.projects,[]);
  await s.req('projects','POST',{name:'目标项目'});
  assert.equal((await s.req(route,'POST',{course:'目标项目',existingProject:true})).status,200);
  const state=(await s.req('state')).data;
  assert.deepEqual(state.projects.sort(),['原项目','目标项目'].sort());
  assert.equal(state.docs[0].course,'目标项目');
  assert.deepEqual(state.threads.map(t=>[t.id,t.docId]),[[thread,doc]]);
});

test('empty accounts land without a guide and previous clients can still dismiss their own guide',async()=>{
 const s=setup();
 s.sql.exec("INSERT INTO site_accounts(owner,display_name,created_at,last_seen) VALUES('alice','A',1,1),('bob','B',1,1)");
 assert.deepEqual((await s.req('state')).data,{projects:[],docs:[],threads:[]});
 for(let i=0;i<2;i++)assert.equal((await s.req('guide/dismiss','POST',{owner:'bob'})).status,200);
 assert.equal((await s.req('state')).data.showGuide,undefined);
 assert.ok(s.sql.prepare("SELECT guide_dismissed_at FROM site_accounts WHERE owner='alice'").get().guide_dismissed_at);
 s.ctx.owner='bob';
 assert.equal(s.sql.prepare("SELECT guide_dismissed_at FROM site_accounts WHERE owner='bob'").get().guide_dismissed_at,null);
 assert.deepEqual((await s.req('state')).data,{projects:[],docs:[],threads:[]});
 await s.doc();
 assert.equal((await s.req('state')).data.showGuide,undefined);
});

test('sample document upload reuses the existing sample instead of creating duplicates', async () => {
  const s = setup();
  const makeSampleForm = () => {
    const form = new FormData();
    form.set('course', '信号与系统');
    form.set('sample', '1');
    form.set('file', new File(['%PDF-1.7\nsample'], '采样与混叠.pdf', { type: 'application/pdf' }));
    return form;
  };
  const first = await s.req('docs', 'POST', makeSampleForm());
  assert.equal(first.status, 200);
  const second = await s.req('docs', 'POST', makeSampleForm());
  assert.equal(second.status, 200);
  assert.equal(second.data.id, first.data.id);
  const state = (await s.req('state')).data;
  assert.equal(state.docs.length, 1);
  assert.equal(s.objects.size, 1);
});

test('study router bounds encrypted PUTs and exposes owner-scoped v3 reads', async () => {
  const s = setup();
  for (const route of ['skills', 'profile', 'mcp/tools', 'review/fsrs', 'focus', 'digest', 'dev/clock']) {
    assert.equal((await s.req(route)).status, 200, route);
  }
  assert.equal((await s.req('vault-e2ee','PUT',{key:'plaintext'})).status,400);
  assert.equal((await s.req('vault-e2ee','PUT',{data:'x'.repeat(3100001)})).status,413);
});

test('ask applies independent learning context, records follow-ups and tolerates unmigrated profiles', async () => {
  const s = setup();
  const course = '数学';
  const id = await s.thread(await s.doc(course));
  const background = [];
  s.ctx.waitUntil = task => background.push(task);
  assert.equal((await s.req('skills','POST',{course,skillId:'stem_first_principles'})).status,201);
  const ask = question => s.req('threads/'+id+'/ask','POST',{question});
  assert.equal((await ask('怎么来的？请推导')).status,200);
  assert.ok(s.seen().skillInstruction);
  assert.ok(s.seen().learnerProfileInstruction);
  await Promise.all(background);
  assert.equal((await s.req('profile')).data.profile.interactionCount,1);
  s.sql.exec('DROP TABLE learner_profiles');
  assert.equal((await ask('严格证明')).status,200);
  await Promise.all(background);
});

test('logical study dates, mastery and real interactions survive retries without a model', async t => {
  const start = Date.UTC(2026, 4, 10, 4), day = 86400000;
  t.mock.timers.enable({apis:['Date'],now:start});
  const {req,doc,thread,ctx,sql} = setup();
  t.after(() => sql.close());
  sql.exec('CREATE TABLE study_mastery(owner TEXT,thread_id TEXT,question TEXT, PRIMARY KEY(owner,thread_id,question))');
  await req('dev/clock','POST',{advanceDays:1});
  const docId = await doc(), threadId = await thread(docId), question='这一步我分不清';
  ctx.key=undefined;
  await req('threads/'+threadId+'/ask','POST',{question});
  const discussion=(await req('state')).data.threads[0];
  assert.equal(discussion.createdAt,start+day);
  assert.equal(discussion.messages[0].createdAt,start+day);
  assert.equal((await req('state')).data.docs[0].visited,start+day);
  const profile = async () => (await req('profile')).data.profile;
  const original = await profile();
  const note = {id:crypto.randomUUID(),body:'定义',sources:[{project:'信号处理',docId,page:1}]};
  for(let i=0;i<2;i++) assert.equal((await req('notes','POST',note)).data.note.createdAt,start+day);
  const mark={id:crypto.randomUUID(),docId,page:1,noteId:note.id,rects:[[0.1,0.2,0.3,0.1]]};
  for(let i=0;i<2;i++) assert.equal((await req('highlights','POST',mark)).data.highlight.createdAt,start+day);
  const digest=async () => (await req('digest')).data.digest;
  assert.equal((await digest()).newTraceableNotes[0].highlightId,mark.id);
  assert.equal((await profile()).interactionCount,2);
  await req('dev/clock','POST',{advanceDays:3});
  assert.equal((await req('highlights/'+mark.id,'PATCH',{annotation:'边界'})).data.highlight.updatedAt,start+4*day);
  assert.equal((await req('notes/'+note.id,'POST',{body:'定义与证明',revision:1})).data.note.updatedAt,start+4*day);
  const append={mode:'append',text:'条件',requestId:crypto.randomUUID()};
  for(let i=0;i<2;i++) await req('notes/'+note.id,'POST',append);
  assert.equal((await profile()).interactionCount,5);
  assert.equal((await req('threads/'+threadId+'/mastery','POST',{question,mastered:true})).status,200);
  assert.equal((await digest()).conqueredWeakSpots[0].title,question);
  await req('dev/clock','POST',{advanceDays:3});
  assert.equal((await digest()).conqueredWeakSpots.length,0);
  for(const rating of ['again','hard','good','easy']) {
    const before=await profile();
    assert.equal((await req('review/fsrs','POST',{cardId:'one',rating,front:'变量定义'})).status,200);
    const after=await profile();
    assert.equal(after.interactionCount,before.interactionCount+1);
    if (rating==='good') assert.deepEqual(after.slots,before.slots);
    if (rating==='easy') assert.ok(after.slots.socraticTolerance>before.slots.socraticTolerance);
  }
  const p=await profile();
  assert.equal(p.interactionCount,9);
  assert.equal(p.updatedAt,start+7*day);
  assert.notEqual(p.slots.rigorPreference,original.slots.rigorPreference);
  assert.ok(p.tokenCount<=480);
  sql.exec('DROP TABLE learner_profiles');
  assert.equal((await req('notes','POST',{body:'offline'})).status,200);
});

test('simulating a study day cannot expire a live credit reservation',async t=>{
  const {ctx,req,sql}=setup();
  t.after(()=>sql.close());
  const requestId=crypto.randomUUID();
  const {token}=await claimCreditRequest(ctx.db,ctx.owner,requestId,'ask');
  assert.equal(await reserveSiteBudget(ctx.db,ctx.owner,requestId,token,4),4);
  await req('dev/clock','POST',{advanceDays:7});
  const {data:account}=await req('account');
  assert.equal(account.availableBalance,account.balance-4);
});

test('guide, visit and course mastery use the logical day of the action',async t=>{
  const now=Date.UTC(2026,3,20,4);
  t.mock.timers.enable({apis:['Date'],now});
  const {req,doc,thread,sql}=setup();
  t.after(()=>sql.close());
  const docId=await doc('Math'), threadId=await thread(docId);
  await req('threads/'+threadId+'/ask','POST',{question:'定义'});
  sql.exec("INSERT INTO site_accounts(owner,display_name,created_at,last_seen) VALUES('alice','A',1,1)");
  sql.prepare("INSERT INTO memory_evidence(owner,thread_id,turn,topic_key,topic,kind,detail,asked_at) VALUES('alice',?,1,'k','极限','gap','定义',?)").run(threadId,now);
  const {data:{logicalNow}}=await req('dev/clock','POST',{advanceDays:7});
  await req('guide/dismiss','POST',{});
  await req('docs/'+docId+'/organize','POST',{visit:true});
  assert.equal((await req('state')).data.docs[0].visited,logicalNow);
  assert.equal(sql.prepare('SELECT guide_dismissed_at FROM site_accounts').get().guide_dismissed_at,logicalNow);
  const change=mastered=>req('memory/status','POST',{course:'Math',topic:'k',mastered});
  assert.equal((await change(true)).status,200);
  assert.deepEqual((await req('digest')).data.digest.conqueredWeakSpots.map(item=>item.title),['极限']);
  await change(false);
  assert.deepEqual((await req('digest')).data.digest.conqueredWeakSpots,[]);
});

test('W3 edit keeps history until success, fences stale versions and invalidates only replaced turns',async()=>{
  const s=setup(), course='电路', id=await s.thread(await s.doc(course));
  const ask=body=>s.req('threads/'+id+'/ask','POST',body);
  const snapshot=()=>s.sql.prepare('SELECT messages,version,page,refs FROM threads WHERE id=?').get(id);
  await ask({question:'第一问'});
  await ask({question:'旧问题'});
  const before=snapshot(), original=JSON.parse(before.messages);
  const insert=s.sql.prepare("INSERT INTO memory_evidence(owner,thread_id,turn,asked_at,topic_key,topic,kind) VALUES('alice',?,?,1,'topic','相位','gap')");
  insert.run(id,1);insert.run(id,3);
  s.sql.prepare("INSERT INTO memory_jobs VALUES('alice',?,'lease',?,'[]')").run(course,Date.now()+60000);
  const active=()=>s.sql.prepare('SELECT turn FROM memory_evidence WHERE invalidated_at IS NULL ORDER BY turn').all().map(r=>r.turn);
  const leased=()=>s.sql.prepare('SELECT count(*) n FROM memory_jobs').get().n;
  const body={question:'新问题',replaceFromIndex:2};
  let during;
  s.ctx.answer=async()=>{during=snapshot();throw Error('timeout');};
  assert.equal((await ask(body)).status,502);
  assert.deepEqual(during,before);
  assert.deepEqual(snapshot(),before);
  s.ctx.answer=async()=>{s.sql.prepare('UPDATE threads SET version=version+1 WHERE id=?').run(id);return '过时回答';};
  assert.equal((await ask(body)).status,409);
  assert.deepEqual(active(),[1,3]);assert.equal(leased(),1);
  assert.equal(snapshot().messages,before.messages);
  s.ctx.answer=async()=> '替换成功';
  s.sql.exec("CREATE TRIGGER fail_cancel BEFORE DELETE ON memory_jobs BEGIN SELECT RAISE(ABORT,'rollback'); END");
  assert.equal((await ask(body)).status,502);
  assert.equal(snapshot().messages,before.messages);assert.deepEqual(active(),[1,3]);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM model_credit_expenses').get().n,2);
  s.sql.exec('DROP TRIGGER fail_cancel');
  assert.equal((await ask(body)).status,200);
  assert.equal(snapshot().version,before.version+2);
  const saved=JSON.parse(snapshot().messages);
  assert.deepEqual(saved.slice(0,2),original.slice(0,2));
  assert.ok(saved[0].turnId && saved[2].turnId);
  assert.equal(saved[0].turnId,saved[1].turnId);
  assert.equal(saved[2].turnId,saved[3].turnId);
  assert.notEqual(saved[2].turnId,original[2].turnId);
  assert.deepEqual(active(),[1]);assert.equal(leased(),0);
  assert.equal((await s.req('memory?course='+encodeURIComponent(course))).data.remaining,1);
});

test('W3 stop during inference then regenerate debits once and replays the operation across request IDs',async()=>{
  const s=setup(), id=await s.thread(await s.doc()), path='threads/'+id+'/ask';
  const controller=new AbortController(), question='电路', operationId=crypto.randomUUID();
  const body={question,requestId:crypto.randomUUID(),maxCredits:4};
  const paid={answer:'有效答案',usage:{costUsd:0.001}};
  s.ctx.answer=async()=>{controller.abort();return paid;};
  const stopped=await handleStudy(new Request('https://test/'+path,{method:'POST',signal:controller.signal,body:JSON.stringify(body)}),path.split('/'),s.ctx);
  assert.equal(stopped.status,499);
  assert.equal((await s.req('account?view=quote')).data.availableBalance,200);
  assert.equal(s.sql.prepare('SELECT count(*) n FROM model_credit_expenses').get().n,0);
  let calls=0;s.ctx.answer=async()=>{calls++;return paid;};
  const retry=()=>s.req(path,'POST',{question,operationId,replaceFromIndex:0});
  const result=await retry();
  assert.equal(result.status,200);assert.deepEqual(await retry(),result);
  assert.equal(calls,1);
  assert.equal((await s.req(path,'POST',{question:'篡改',operationId,replaceFromIndex:0})).status,409);
  assert.deepEqual(s.sql.prepare('SELECT credits_milli FROM model_credit_expenses').all().map(r=>r.credits_milli),[-100]);
  assert.equal((await s.req('state')).data.threads[0].messages.length,2);
});

test('W3 partial indexing and empty semantic matches keep only the unanswered indexing backlog in local retrieval',async()=>{
  const s=setup(), doc=await s.doc(), a=await s.thread(doc), b=await s.thread(doc);
  for(const question of ['已经索引','尚未索引'])await s.req('threads/'+a+'/ask','POST',{question});
  s.sql.prepare("INSERT INTO memory_evidence(owner,thread_id,turn,asked_at,topic_key,topic,kind,detail) VALUES('alice',?,1,1,'topic','相位','gap','相位差')").run(a);
  let input, searches=0;
  s.ctx.answer=async v=>{if(v.modelTask){searches++;return '{"matches":[]}';}input=v;return '完成';};
  const result=await s.req('threads/'+b+'/ask','POST',{question:'傅里叶变换'});
  assert.equal(searches,1);assert.deepEqual(result.data.refs,[a]);
  assert.match(input.memories[0],/尚未索引/);assert.doesNotMatch(input.memories[0],/已经索引/);
  assert.equal(input.learningContext[0].问过,'尚未索引');
});

test('W3 rename preserves owner-scoped v4 state, bindings and every course column',async()=>{
  const s=setup(),doc=await s.doc('A');
  s.sql.exec(`
    INSERT INTO course_skill_bindings(owner,course,skill_id,discipline,title,updated_at) VALUES
      ('alice','A','cs_systems_trace','cs','原规则',1),('bob','A','cs_systems_trace','cs','他人规则',1);
    INSERT INTO external_sync_links(id,owner,provider,course,target_ref,updated_at) VALUES('link','alice','notion','A','ref',1);
    INSERT INTO study_flashcard_schedules(owner,card_id,course,next_review_at,updated_at) VALUES('alice','card','A',1,1);
    INSERT INTO study_review_logs(id,owner,card_id,course,rating,reviewed_at) VALUES('log','alice','card','A','good',1);
    INSERT INTO study_focus_sessions(id,owner,course,started_at,last_activity_at) VALUES('focus','alice','A',1,1);
    INSERT INTO study_exam_papers(id,owner,course,title,paper_json,tex_blank,tex_solution,created_at,updated_at)
      VALUES('exam','alice','A','title','{}','','',1,1);
    INSERT INTO memory_mastery VALUES('alice','A','t',42);
    INSERT INTO memory_topic_state(owner,course,topic_key,updated_at,bkt_mastery,revision) VALUES('alice','A','t',1,0.9,7);
    INSERT INTO memory_concept_aliases(owner,course,alias_norm,topic_key,canonical_name,updated_at) VALUES('alice','A','alias','t','name',1);
    INSERT INTO memory_topic_edges(owner,course,from_topic_key,to_topic_key,relation,updated_at) VALUES('alice','A','t','u','extends',1);
    INSERT INTO memory_signal_events(id,owner,course,source_kind,outcome,dedupe_key,occurred_at) VALUES('event','alice','A','qa','positive','dedupe',1);
    INSERT INTO study_diagnostic_sessions VALUES('session','alice','A','[]',1,2);
    INSERT INTO memory_search_docs VALUES('key','alice','A','t','tokens',1);
    INSERT INTO memory_jobs VALUES('alice','A','token',123,'[]');
  `);
  const rename=()=>s.req('projects/manage','POST',{action:'rename',project:'A',target:'B'});
  assert.equal((await rename()).status,200);
  for(const table of ['documents','course_skill_bindings','external_sync_links','study_flashcard_schedules','study_review_logs',
    'study_focus_sessions','study_exam_papers','memory_mastery','memory_topic_state','memory_concept_aliases','memory_topic_edges',
    'memory_signal_events','study_diagnostic_sessions','memory_search_docs']){
    assert.deepEqual(s.sql.prepare("SELECT course FROM "+table+" WHERE owner='alice'").all().map(x=>x.course),['B'],table);
  }
  assert.equal(s.sql.prepare("SELECT course FROM course_skill_bindings WHERE owner='bob'").get().course,'A');
  assert.equal(s.sql.prepare('SELECT revision FROM memory_topic_state').get().revision,7);
  assert.equal(s.sql.prepare('SELECT mastered_at FROM memory_mastery').get().mastered_at,42);
  assert.equal(s.sql.prepare('SELECT count(*) n FROM memory_jobs').get().n,0);
  assert.equal((await s.req('state')).data.docs[0].id,doc);
  s.sql.exec('DROP TABLE memory_topic_edges; DROP TABLE course_skill_bindings; DROP TABLE external_sync_links');
  assert.equal((await s.req('projects/manage','POST',{action:'rename',project:'B',target:'C'})).status,200);
});

test('W3 document deletion rolls back before R2 and fences a selection uploaded during deletion',async()=>{
  const s=setup(),docId=await s.doc(),path='docs/'+docId;
  const selection=()=>s.req('threads','POST',{docId,page:1,image:'data:image/png;base64,AAAA'});
  await selection();
  s.sql.exec("CREATE TRIGGER fail_doc BEFORE DELETE ON documents BEGIN SELECT RAISE(ABORT,'db failure'); END");
  assert.equal((await s.req(path,'DELETE')).status,503);
  assert.equal(s.objects.size,2);
  assert.equal((await s.req(path+'/file')).status,200);
  assert.equal((await s.req('state')).data.threads.length,1);
  s.sql.exec('DROP TRIGGER fail_doc');
  const put=s.ctx.bucket.put.bind(s.ctx.bucket);
  let deletion;
  s.ctx.bucket.put=async(k,v)=>{await put(k,v);deletion=await s.req(path,'DELETE');};
  const late=await selection();
  assert.equal(deletion.status,200);assert.ok([404,409].includes(late.status));
  assert.equal(s.objects.size,0);
  assert.equal(s.sql.prepare('SELECT count(*) n FROM threads').get().n,0);
});

test('W3 upload rejects truncated magic and deduplicates identical retries within each owner and course',async()=>{
  const s=setup();
  const upload=(text,course='A')=>{
    const form=new FormData();form.set('course',course);form.set('file',new File([text],'lecture.pdf',{type:'application/pdf'}));
    return s.req('docs','POST',form);
  };
  assert.equal((await upload('%PDF-')).status,400);
  assert.equal((await upload('%PDF-1.7\n')).status,400);
  const pdf='%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF';
  const first=await upload(pdf);
  assert.equal(first.status,200);
  assert.equal((await upload(pdf)).data.id,first.data.id);
  assert.notEqual((await upload(pdf,'B')).data.id,first.data.id);
  s.ctx.owner='bob';assert.notEqual((await upload(pdf)).data.id,first.data.id);
  assert.equal(s.objects.size,3);
});

test('W3 PPIO base URL reports unmatched pricing to the caller and ledger without a fabricated rate',async()=>{
  const s=setup(),id=await s.thread(await s.doc()),model='qwen/qwen3.5-plus';
  Object.assign(s.ctx,{baseUrl:'https://api.ppio.com/v1',defaultModel:model,siteUsagePricing:false,
    answer:async()=>({model,answer:'已回答',usage:{inputTokens:5000,outputTokens:1000}})});
  const result=await s.req('threads/'+id+'/ask','POST',{question:'报价',model});
  assert.equal(result.status,200);
  assert.equal(result.data.pricingStatus,'unmatched');assert.equal(result.data.creditsCharged,0);
  const expense=(await s.req('account')).data.ledger.find(row=>row.kind==='site_answer');
  assert.equal(expense.detail.pricingStatus,'unmatched');
  assert.equal(expense.detail.calls[0].chargeable,false);
});

test('W3 a real outstanding memory lease cannot attach old evidence after regeneration',async()=>{
  const s=setup(),course='电路',id=await s.thread(await s.doc(course)),path='threads/'+id+'/ask';
  await s.req(path,'POST',{question:'混叠'});
  const start=()=>s.req('memory/start','POST',{course});
  const {job}=(await start()).data;
  assert.ok(job.token);
  assert.equal((await s.req(path,'POST',{question:'牛顿第二定律',replaceFromIndex:0})).status,200);
  const late=await s.req('memory/finish','POST',{course,token:job.token,
    output:JSON.stringify({records:[{n:1,kind:'gap',topic:'混叠',detail:'采样频率不足'}]})});
  assert.equal(late.status,422);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM memory_evidence').get().n,0);
  assert.match((await start()).data.job.task.input,/牛顿第二定律/);
});

test('W3 competing sample uploads keep the winning R2 object only',async()=>{
  const s=setup();
  const upload=()=>{
    const form=new FormData();form.set('course','信号');form.set('sample','1');
    form.set('file',new File(['%PDF-1.7\nlecture'],'sample.pdf',{type:'application/pdf'}));
    return s.req('docs','POST',form);
  };
  const put=s.ctx.bucket.put.bind(s.ctx.bucket);
  let second;
  s.ctx.bucket.put=async(k,v)=>{
    await put(k,v);
    s.ctx.bucket.put=put;
    second=await upload();
  };
  const first=await upload();
  assert.equal(first.status,200);assert.deepEqual(first,second);
  assert.equal((await s.req('state')).data.docs.length,1);
  assert.equal(s.objects.size,1);
  assert.equal((await s.req('docs/'+first.data.id+'/file')).status,200);
});

test('W3 stop frees an in-flight hold before the supplier returns and the same operation can regenerate',async()=>{
  const s=setup(), id=await s.thread(await s.doc()), path='threads/'+id+'/ask';
  const requestId=crypto.randomUUID(), question='请解释相位', controller=new AbortController();
  const started=Promise.withResolvers(),supplier=Promise.withResolvers();
  s.ctx.answer=async()=>{started.resolve();return supplier.promise;};
  const first=handleStudy(new Request('https://test/'+path,{method:'POST',signal:controller.signal,
    body:JSON.stringify({question,requestId,maxCredits:4})}),path.split('/'),s.ctx);
  await started.promise;
  assert.equal((await s.req('account?view=quote')).data.availableBalance,196);
  controller.abort();
  assert.equal((await s.req('account?view=quote')).data.availableBalance,200);
  const body={operationId:requestId,question,replaceFromIndex:0};
  s.ctx.answer=async()=>({answer:'第二次回答',usage:{costUsd:0.001}});
  const retry=await s.req(path,'POST',body);
  supplier.resolve({answer:'迟到的回答',usage:{costUsd:0.002}});
  assert.equal((await first).status,499);
  assert.equal(retry.status,200);
  assert.deepEqual(await s.req(path,'POST',body),retry);
  assert.equal((await s.req('state')).data.threads[0].messages.at(-1).content,'第二次回答');
  assert.deepEqual(s.sql.prepare('SELECT credits_milli FROM model_credit_expenses').all().map(r=>r.credits_milli),[-100]);
});
