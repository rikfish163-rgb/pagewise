import test from 'node:test';
import assert from 'node:assert/strict';
import {profileFrom,publicProfile,askPersonal} from '../server/personal-api.ts';
const input={base:'https://models.example.com/v1/',model:'my-model',key:'test-only',protocol:'chat',vision:false};
test('validates destination and never returns key',()=>{
 const p=profileFrom(input);assert.equal(publicProfile(p).base,'https://models.example.com/v1');assert(!JSON.stringify(publicProfile(p)).includes(input.key));
 for(const base of ['http://models.example.com','https://localhost','https://127.1','https://[::1]','https://a.local','https://user:pass@api.example.com','https://m.example.com/v1?key=x']) assert.throws(()=>profileFrom({...input,base}));
});
test('both protocols use only personal bearer, selected model and compatible parameters',async()=>{
 for(const protocol of ['chat','responses']){
 const p=profileFrom({...input,protocol});const answer=await askPersonal(p,{question:'为什么',history:[],memories:['相关'],text:'波形'},async(url,req)=>{
 assert.equal(url,p.base+(protocol==='chat'?'/chat/completions':'/responses'));assert.equal(req.headers.Authorization,'Bearer test-only');assert.equal(req.redirect,'error');const body=JSON.parse(req.body);assert.equal(body.model,'my-model');assert(!body.reasoning&&!body.service_tier);assert.match(req.body,/波形/);
 return Response.json(protocol==='chat'?{choices:[{finish_reason:'stop',message:{content:'回答'}}]}:{status:'completed',output:[{type:'message',content:[{type:'output_text',text:'回答'}]}]});
 },async()=>{});assert.equal(answer,'回答');}
});
import {assertPublicProvider} from '../server/public-provider.ts';
test('DNS validation rejects mixed public/private addresses before sending credentials',async()=>{
 const query=async()=>Response.json({Status:0,Answer:[{type:1,data:'8.8.8.8'},{type:28,data:'::1'}]});
 await assert.rejects(()=>assertPublicProvider('models.example.com',query));
});

import {probeVision} from '../server/vision-probe.ts';
import {inflateSync} from 'node:zlib';
test('vision is established by reading the random image, not by an accepted HTTP response or user declaration',async()=>{
 const p=profileFrom({...input,vision:true});assert.equal(p.vision,false);
 assert.equal(await probeVision(p,async(_p,q)=>{
  const png=Buffer.from(q.image.split(',')[1],'base64');let pos=8,rows;
  while(pos<png.length){const n=png.readUInt32BE(pos);if(png.toString('ascii',pos+4,pos+8)==='IDAT')rows=inflateSync(png.subarray(pos+8,pos+8+n));pos+=n+12;}
  return Array.from({length:6},(_,i)=>({220:'红',20:rows[2+120*i+15]===180?'绿':'蓝',250:rows[2+120*i+15]===220?'黄':'白',15:'黑'})[rows[1+120*i+15]]).join('');
 }),true);
 assert.equal(await probeVision(p,async()=>'图片已收到'),false);
 assert.equal(await probeVision(p,async()=>{throw Error('vision not supported')}),false);
});
