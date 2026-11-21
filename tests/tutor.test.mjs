import test from 'node:test';
import assert from 'node:assert/strict';
import { answerSelection, projectKey } from '../server/tutor.ts';

test('the hosted Secret and the standard local binding both supply the tutor',()=>{
 assert.equal(projectKey({hts01:'host-fixture'}),'host-fixture');
 assert.equal(projectKey({OPENAI_API_KEY:'local-fixture'}),'local-fixture');
 assert.equal(projectKey({}),undefined);
});

const base={text:'sampling',question:'翻译',key:'fixture',history:[],memories:[]};
test('only the selected material, bounded conversation and course memories enter Responses',async()=>{
 let sent;
 const answer=await answerSelection({...base, unselectedPage:'PRIVATE REMAINDER', image:'data:image/png;base64,AAAA', memories:['sample frequency']},async(url,options)=>{
  assert.equal(url,'https://api.openai.com/v1/responses');sent=JSON.parse(options.body);return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'采样'}]}]});
 });
 assert.equal(answer,'采样');assert.equal(sent.store,false);assert.doesNotMatch(JSON.stringify(sent),/PRIVATE REMAINDER|fixture/);assert.match(JSON.stringify(sent),/input_image/);assert.match(JSON.stringify(sent),/sample frequency/);
});
test('incomplete and unavailable upstream do not become explanations or leak upstream text',async()=>{
 await assert.rejects(answerSelection(base,async()=>Response.json({status:'incomplete',output:[]})),/不完整/);
 await assert.rejects(answerSelection(base,async()=>new Response('PRIVATE',{status:401})),/密钥/);
 await assert.rejects(answerSelection({...base,key:''},()=>assert.fail('no network')),/密钥/);
});
