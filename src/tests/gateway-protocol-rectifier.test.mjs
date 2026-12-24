import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeRequest,encodeRequest,convertRequest,parseReply,readStream} from '../server/gateway-protocol.ts';

const protocols=['chat','responses','anthropic','gemini'];
const chat={model:'test',reasoning_effort:'medium',max_tokens:16000,messages:[
 {role:'system',content:'teach'},
 {role:'user',content:[{type:'text',text:'formula'},{type:'image_url',image_url:{url:'data:image/png;base64,iVBORw0KGgo='}}]},
 {role:'assistant',reasoning_content:'plan',content:null,tool_calls:[{id:'a',type:'function',function:{name:'solve',arguments:'{"x":1}'}}]},
 {role:'tool',tool_call_id:'a',content:'42'},
 {role:'user',content:'explain'},
],tools:[{type:'function',function:{name:'solve',parameters:{type:'object'}}}]};

test('all 16 conversions retain system, crops, reasoning, tool schemas, IDs and results',()=>{
 for(const source of protocols)for(const target of protocols){
  const wire=convertRequest(source,target,convertRequest('chat',source,chat,'test'),'test');
  const ir=decodeRequest(target,wire,'test');
  assert.equal(ir.system,'teach');
  assert.equal(ir.effort,'medium');
  assert.equal(ir.tools[0].name,'solve');
  const blocks=ir.messages.flatMap(m=>m.blocks);
  assert.deepEqual(blocks.map(b=>b.type),['text','image','thinking','call','result','text']);
  assert.equal(blocks[1].data,'iVBORw0KGgo=');
  assert.equal(blocks[2].text,'plan');
  assert.equal(blocks[3].args.x,1);
  assert.equal(blocks[4].id,blocks[3].id);
  assert.equal(blocks[4].output,'42');
 }
});

import {CircuitBreaker,rectifyRequest,mapModel,streamHealthCheck} from '../server/gateway-rectifier.ts';
import {askPersonal,profileFrom} from '../server/personal-api.ts';

test('strip foreign state on retry, retain prompts, clamp budget and discard orphan tools',()=>{
 const body={max_tokens:2048,thinking:{type:'enabled',budget_tokens:4000},messages:[
  {role:'assistant',content:[{type:'thinking',signature:'foreign',thinking:'hidden'},{type:'text',text:'keep'}]},
  {role:'user',content:[{type:'tool_result',tool_use_id:'missing',content:'ignored'}]},
 ]};
 const fixed=rectifyRequest('anthropic',body,true);
 assert.equal(fixed.thinking.budget_tokens,2047);
 assert.doesNotMatch(JSON.stringify(fixed),/foreign|ignored|hidden/);
 assert.match(JSON.stringify(fixed),/keep/);
 assert.equal(body.thinking.budget_tokens,4000);
 assert.equal(rectifyRequest('anthropic',{...body,max_tokens:512}).thinking,undefined);
 assert.equal(mapModel('special-1',{'*':'default','special-*':'other-*'}),'other-1');
 assert.equal(mapModel('special-1',{'*':'default','special-*':'other','special-1':'exact'}),'exact');
 assert.throws(()=>decodeRequest('chat',{messages:[{role:'user',content:[{type:'image_url',image_url:{url:'http://127.0.0.1'}}]}]}));
});

test('circuit denies concurrent half-open probes and reopens after another failure',()=>{
 const breaker=new CircuitBreaker();
 for(let i=0;i<4;i++)breaker.record(false,0);
 assert.equal(breaker.state,'open');
 assert.equal(breaker.allow(59999),false);
 assert.equal(breaker.allow(60000),true);
 assert.equal(breaker.state,'half_open');
 assert.equal(breaker.allow(60000),false);
 breaker.record(false,60001);
 assert.equal(breaker.state,'open');
 for(let i=0;i<2;i++){assert.equal(breaker.allow(120002),true);breaker.record(true,120002);}
 assert.equal(breaker.state,'closed');
});

import {DatabaseSync} from 'node:sqlite';
import {migration} from './sqlite-migrations.mjs';

const question={question:'why',memories:[],history:[]};
const profile=(id,protocol='chat',extra={})=>({id,...profileFrom({
 base:'https://'+id+'.example.org',key:'secret-'+id,model:'test',protocol,...extra,
})});
const verify=async()=>{};
function sse(...events){
 const data=events.map(e=>'data: '+(typeof e==='string'?e:JSON.stringify(e))+'\r\n\r\n').join('');
 return new Response(data,{headers:{'Content-Type':'text/event-stream; charset=utf-8'}});
}
const deltas={
 chat:[{choices:[{delta:{content:'答'}}]},'[DONE]'],
 responses:[{type:'response.output_text.delta',delta:'答'},{type:'response.completed',response:{status:'completed'}}],
 anthropic:[{type:'content_block_delta',delta:{type:'text_delta',text:'答'}},{type:'message_stop'}],
 gemini:[{candidates:[{content:{parts:[{text:'答'}]}}]},{candidates:[{finishReason:'STOP'}]}],
};
test('SSE handles byte-split UTF-8, partial tools and rejects incomplete answers',async()=>{
 for(const protocol of protocols){
  const bytes=new Uint8Array(await sse(...deltas[protocol]).arrayBuffer());
  const response=new Response(new ReadableStream({start(c){for(const byte of bytes)c.enqueue(Uint8Array.of(byte));c.close();}}));
  const parsed=await readStream(protocol,response);
  assert.ok(parsed.complete);
  assert.equal(parsed.answer,'答');
  assert.equal((await readStream(protocol,sse(deltas[protocol][0]))).complete,false);
 }
 const tools=await readStream('chat',sse(
  {choices:[{delta:{tool_calls:[{index:0,id:'1',function:{name:'solve',arguments:'{"x":'}}]}}]},
  {choices:[{delta:{tool_calls:[{index:0,function:{arguments:'3}'}}]},finish_reason:'tool_calls'}]},'[DONE]'));
 assert.deepEqual(tools.blocks[0].args,{x:3});
 const cut=await readStream('chat',sse({choices:[{finish_reason:'length',delta:{content:'cut'}}]},'[DONE]'));
 assert.equal(cut.complete,false);
 const answer=parseReply('gemini',{candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'private'},{text:'answer'}]}}]});
 assert.equal(answer.answer,'answer');
 const orphan=encodeRequest('chat',decodeRequest('chat',{messages:chat.messages.slice(0,3)}));
 assert.doesNotMatch(JSON.stringify(orphan),/tool_calls/);
});

test('streaming health measures only real content and stores owner-scoped D1 observations',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(migration('0014_pagewise_v3'));
 const db={prepare(stmt){
  const s=sql.prepare(stmt);
  return {bind:(...args)=>({all:()=>({results:s.all(...args)}),run:()=>s.run(...args)})};
 }};
 for(const protocol of protocols){
  const p=profile(protocol,protocol,{modelMap:{'*':'target'}});
  const result=await streamHealthCheck(p,async(url,init)=>{
   assert.equal(init.redirect,'error');
   const body=JSON.parse(init.body);
   if(protocol==='gemini')assert.match(url,/target:streamGenerateContent\?alt=sse$/);
   else {assert.equal(body.stream,true);assert.equal(body.model,'target');}
   const encoder=new TextEncoder();
   return new Response(new ReadableStream({async start(c){
    c.enqueue(encoder.encode(': heartbeat\n\n'));
    for(const event of deltas[protocol]){
     await new Promise(resolve=>setTimeout(resolve,12));
     c.enqueue(new Uint8Array(await sse(event).arrayBuffer()));
    }
    c.close();
   }}),{headers:{'Content-Type':'text/event-stream'}});
  },verify,{db,owner:'alice'});
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.ok(result.ttftMs>=8);
  assert.ok(result.totalMs-result.ttftMs>=8);
  assert.equal(result.statusCode,200);
  assert.equal(result.circuitState,'closed');
 }
 const bad=profile('denied');
 const failed=await streamHealthCheck(bad,async()=>new Response('PRIVATE',{status:401}),verify,{db,owner:'alice'});
 assert.equal(failed.statusCode,401);
 assert.equal(failed.ttftMs,null);
 const rows=sql.prepare('SELECT * FROM gateway_health_logs WHERE owner=?').all('alice');
 assert.equal(rows.length,5);
 assert.doesNotMatch(JSON.stringify(rows),/secret-|PRIVATE/);
 const html=await streamHealthCheck(bad,async()=>new Response('OK'),verify);
 assert.equal(html.ok,false);
 sql.close();
});

test('failover is opt-in, ordered, rechecks DNS and never reuses primary credentials',async()=>{
 const primary=profile('primary');
 const profiles=[profile('later','chat',{backupEnabled:true,failoverPriority:8}),profile('disabled'),
  profile('first','chat',{backupEnabled:true,failoverPriority:1}),primary];
 const hosts=[],tokens=[];
 const send=async(url,init)=>{
  tokens.push(init.headers.Authorization);
  return url.includes('later')?Response.json({choices:[{message:{content:'answer'}}]}):new Response('',{status:503});
 };
 const answer=await askPersonal(primary,question,send,async h=>hosts.push(h),{profiles});
 assert.equal(answer,'answer');
 assert.deepEqual(hosts,['primary.example.org','first.example.org','later.example.org']);
 assert.deepEqual(tokens,['Bearer secret-primary','Bearer secret-first','Bearer secret-later']);
 tokens.length=0;
 await assert.rejects(askPersonal(primary,question,send,async h=>{if(h==='first.example.org')throw Error();},{profiles}),/公网/);
 assert.deepEqual(tokens,['Bearer secret-primary']);
 let requests=0;
 await assert.rejects(askPersonal(primary,question,async()=>{requests++;return new Response('private',{status:401});},verify,{profiles}),/认证/);
 assert.equal(requests,1);
});

test('Codex retries a rejected opaque-state request exactly once, with fresh host validation',async()=>{
 const p=profile('codex','responses');
 p.base='https://chatgpt.com/backend-api/codex';
 const bodies=[],checks=[];
 assert.equal(await askPersonal(p,question,async(_url,init)=>{
  bodies.push(JSON.parse(init.body));
  if(bodies.length===1)return new Response('invalid encrypted_content',{status:400});
  return sse(...deltas.responses);
 },async host=>checks.push(host)),'答');
 assert.equal(bodies.length,2);
 assert.deepEqual(checks,['chatgpt.com','chatgpt.com']);
 assert.deepEqual(bodies[0].include,['reasoning.encrypted_content']);
 assert.ok(!bodies[1].include);
 assert.deepEqual(bodies[1].input,bodies[0].input);
});

test('repeated authentication and DNS refusals never turn into a transient failover',async()=>{
 for(const refused of ['auth','dns']){
  const primary=profile(refused);
  const profiles=[profile('other','chat',{backupEnabled:true})];
  const destinations=[];
  for(let i=0;i<6;i++){
   await assert.rejects(askPersonal(primary,question,async()=>new Response('secret',{status:401}),async host=>{
    destinations.push(host);
    if(refused==='dns')throw Error();
   },{profiles}),refused==='dns'?/公网/:/认证/);
  }
  assert.deepEqual([...new Set(destinations)],[refused+'.example.org']);
 }
});

test('Responses completion-only summary is usable for answers but cannot establish streaming TTFT',async()=>{
 const p=profile('only','responses');
 const send=async()=>sse({type:'response.completed',response:{status:'completed',output:[
  {type:'message',content:[{type:'output_text',text:'first'},{type:'output_text',text:'second'}]},
 ]}});
 const check=await streamHealthCheck(p,send,verify);
 assert.equal(check.ttftMs,null);
 assert.equal(check.ok,false);
 assert.equal(await askPersonal(p,question,send,verify),'first\nsecond');
});

test('parallel Responses calls convert to a single assistant tool batch with contiguous results',()=>{
 const input=[
  {role:'user',content:'compute'},
  {type:'reasoning',summary:[{type:'summary_text',text:'plan'}]},
  ...['a','b'].map(call_id=>({type:'function_call',call_id,name:'solve',arguments:'{}'})),
  {type:'function_call_output',call_id:'a',output:'one'},
  {role:'assistant',content:'running'},
  {type:'function_call_output',call_id:'b',output:'two'},
 ];
 const {messages}=convertRequest('responses','chat',{input,model:'test'});
 assert.deepEqual(messages.map(m=>m.role),['user','assistant','tool','tool','assistant']);
 assert.equal(messages[1].reasoning_content,'plan');
 assert.deepEqual(messages[1].tool_calls.map(t=>t.id),['a','b']);
 assert.deepEqual(messages.slice(2,4).map(t=>t.content),['one','two']);
});

test('cold worker respects persisted circuit state, isolation and cooldown',async()=>{
 const p=profile('restored');
 const sql=new DatabaseSync(':memory:');
 sql.exec(migration('0014_pagewise_v3'));
 const db={prepare(stmt){
  const s=sql.prepare(stmt);
  return {bind:(...args)=>({all:()=>({results:s.all(...args)}),run:()=>s.run(...args)})};
 }};
 let requests=0;
 const check=(owner)=>streamHealthCheck({...p,revision:crypto.randomUUID()},async()=>{
  requests++;
  return requests<=4?new Response('',{status:503}):sse(...deltas.chat);
 },verify,{db,owner});
 for(let i=0;i<4;i++)await check('a');
 assert.equal((await check('a')).circuitState,'open');
 assert.equal(requests,4);
 assert.equal((await check('b')).ok,true);
 sql.exec("UPDATE gateway_health_logs SET checked_at=checked_at-61000 WHERE owner='a'");
 assert.equal((await check('a')).circuitState,'half_open');
 assert.equal((await check('a')).circuitState,'closed');
 sql.close();
});

test('mapped model circuits are isolated in memory and after D1 restore',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(migration('0014_pagewise_v3'));
 const db={prepare(stmt){
  const s=sql.prepare(stmt);
  return {bind:(...args)=>({all:()=>({results:s.all(...args)}),run:()=>s.run(...args)})};
 }};
 const ctx={db,owner:'per-model'};
 const p=profile('multi','chat',{modelMap:{alias:'test'}});
 const down=async()=>new Response('',{status:503});
 const ok=async()=>sse(...deltas.chat);
 for(let i=0;i<4;i++)await streamHealthCheck(p,down,verify,ctx);
 assert.equal((await streamHealthCheck({...p,model:'alias'},ok,verify,ctx)).ok,false);
 assert.equal((await streamHealthCheck({...p,model:'second'},ok,verify,ctx)).ok,true);
 const cold={...p,revision:crypto.randomUUID()};
 assert.equal((await streamHealthCheck({...cold,model:'third'},ok,verify,ctx)).ok,true);
 assert.equal((await streamHealthCheck(cold,ok,verify,ctx)).ok,false);
 sql.close();
});

test('failed OAuth refresh skips that backup without sending it the question',async()=>{
 const primary=profile('source');
 const expired={...profile('expired'),backupEnabled:true,authType:'oauth',oauth:{provider:'qwen',expiresAt:1,refreshToken:'expired'}};
 const last={...profile('last'),backupEnabled:true};
 const profiles=[primary,expired,last];
 const bucket={get:async()=>({arrayBuffer:async()=>new TextEncoder().encode(JSON.stringify({profiles})).buffer})};
 const hosts=[];
 const answer=await askPersonal(primary,question,async(url,init)=>{
  const host=new URL(url).hostname;
  hosts.push(host);
  if(host==='chat.qwen.ai'){
   assert.doesNotMatch(String(init.body),/why/);
   return Response.json({error:'invalid_grant'},{status:401});
  }
  return host==='source.example.org'?new Response('',{status:503}):sse(...deltas.chat);
 },verify,{owner:'test',bucket,profiles,vaultSecrets:['test-only']});
 assert.equal(answer,'答');
 assert.deepEqual(hosts,['source.example.org','chat.qwen.ai','last.example.org']);
});

test('slow or failed health inserts never delay a completed answer',async t=>{
 const log=t.mock.method(console,'warn',()=>{});
 const pending=Promise.withResolvers();
 const db={prepare:()=>({bind:()=>({all:()=>({results:[]}),run:()=>pending.promise})})};
 const result=askPersonal(profile('telemetry'),question,async()=>sse(...deltas.chat),verify,{db,owner:'test'});
 const delivered=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve('blocked')))]);
 pending.reject(Error('database unavailable'));
 await Promise.allSettled([result]);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(delivered,'答');
 assert.equal(log.mock.callCount(),1);
});

test('truncated streams cannot be rescued by a later stop or a bare Responses terminator',async()=>{
 const chat=await readStream('chat',sse({choices:[{delta:{content:'partial'},finish_reason:'length'}]},
  {choices:[{finish_reason:'stop'}]},'[DONE]'));
 assert.equal(chat.complete,false);
 assert.equal((await readStream('responses',sse(deltas.responses[0],'[DONE]'))).complete,false);
});
