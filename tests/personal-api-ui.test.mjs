import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({resolve(specifier,context,next){if(specifier.endsWith('.css'))return {url:'data:text/javascript,export {};',shortCircuit:true};return next(specifier,context);}});
register();
const {PersonalApiEditor,default:PersonalApi}=await import('../components/PersonalApi.tsx');
const render=(profile,extra={})=>renderToStaticMarkup(React.createElement(PersonalApiEditor,{profile,onSave(){},onRemove(){},onProfileChange(){},...extra}));
const saved={name:'学习模型',base:'https://api.example.com/v1',protocol:'responses',models:['model-a','model-b'],model:'model-a',vision:true,visionModels:['model-a'],revision:'fixture'};

test('actual editor renders clean protocol controls (no System One), selected model chips and a current default',()=>{
 const html=render(saved);
 for(const name of ['OpenAI 兼容','OpenAI Responses','Anthropic','Gemini'])assert.ok(html.includes(name));
 assert.doesNotMatch(html, /System One/);
 assert.equal((html.match(/class="personal-model-chip"/g)||[]).length,2);
 assert.match(html,/value="model-a" selected=""/);
 assert.match(html,/aria-label="显示密钥"/);
 assert.match(html,/type="password"/);
 assert.match(html,/使用已保存配置/);
 assert.match(html,/不重复测试或计费/);
 assert.match(html,/class="personal-advanced"/);
 assert.match(html,/连接测试与高级选项/);
});

test('Step 1 preset picker renders cleanly without stacking form or footer below it',()=>{
 const fresh=render(null);
 assert.match(fresh,/noValidate=""/i);
 assert.match(fresh,/class="preset-picker is-fullstep"/);
 assert.doesNotMatch(fresh,/class="personal-fields"/);
 assert.doesNotMatch(fresh,/class="personal-footer"/);
});

test('OpenAI preset separates OAuth vs API Key cleanly and omits duplicate protocol-only variant chips',()=>{
 const apiHtml=render({...saved,name:'OpenAI',presetId:'openai',base:'https://api.openai.com/v1',protocol:'responses'});
 assert.match(apiHtml,/aria-pressed="false">账号登录 \(OAuth\)/);
 assert.match(apiHtml,/aria-pressed="true">API Key/);
 assert.doesNotMatch(apiHtml,/class="preset-variants"/);
 assert.match(apiHtml,/href="https:\/\/platform\.openai\.com"/);

 const oauthHtml=render({...saved,name:'OpenAI ChatGPT (OAuth)',presetId:'openai',base:'https://chatgpt.com/backend-api/codex',protocol:'responses',authType:'oauth',oauthProvider:'openai_codex'});
 assert.match(oauthHtml,/aria-pressed="true">账号登录 \(OAuth\)/);
 assert.match(oauthHtml,/ChatGPT \/ Codex 账号授权/);
 assert.doesNotMatch(oauthHtml,/id="personal-key"/);
 assert.doesNotMatch(oauthHtml,/id="personal-base"/);
 assert.match(oauthHtml,/id="personal-name"/);
 assert.match(oauthHtml,/id="personal-default-model"/);
});

test('saved secrets are not accidentally rendered; explicit tests and per-action billing remain available in advanced options',()=>{
 const html=render({...saved,key:'server-secret-must-not-render'});
 assert.doesNotMatch(html,/server-secret-must-not-render/);
 for(const text of ['连通性','最多发送 4 次文字请求','当前模型测试发送 1 次文字请求','每次测试产生 1 次图片请求费用','重测图片'])assert.ok(html.includes(text));
 const creating=render(saved,{createNew:true});
 assert.match(creating,/保存时实测默认模型的图片输入/);
 assert.match(creating,/1 次随机色卡请求/);
 assert.match(creating,/noValidate=""/i);
});

test('model settings have a named dialog trigger when the toolbar renders only icons', () => {
 const html=renderToStaticMarkup(React.createElement(PersonalApi,{active:null,onChange(){}}));
 assert.match(html,/<button[^>]+aria-haspopup="dialog"[^>]+aria-label="模型来源"/);
 assert.match(html,/<span>模型来源<\/span>/);
});

test('saved provider controls and the encrypted sync panel keep secrets out of markup',async()=>{
 const {VaultSync}=await import('../components/PersonalApi.tsx');
 const html=render(saved);
 for(const label of ['流式健康检查','TTFT','模型映射','故障转移顺序','保存路由'])assert.ok(html.includes(label));
 assert.doesNotMatch(html,/本地网关|magpie/i);
 const card=renderToStaticMarkup(React.createElement(VaultSync,{profiles:[{...saved,key:'hidden-secret'}],disabled:false,onBusyChange(){}}));
 assert.match(card,/AES-256-GCM · PBKDF2 310k/);
 assert.match(card,/拉取并解锁/);
 assert.match(card,/type="password"/);
 assert.doesNotMatch(card,/hidden-secret/);
});

test('English vault and gateway controls are localized',async()=>{
 const {default:LocaleProvider}=await import('../components/LocaleProvider.tsx');
 const {VaultSync}=await import('../components/PersonalApi.tsx');
 const html=renderToStaticMarkup(React.createElement(LocaleProvider,{initialLocale:'en'},
  React.createElement(VaultSync,{profiles:[],disabled:false}),
  React.createElement(PersonalApiEditor,{profile:saved}),
 ));
 assert.match(html,/Download and unlock/);
 assert.match(html,/Failover priority/);
 assert.match(html,/Model map/);
});

test('personal choice restores only against the authenticated revision and selected models',async t=>{
 const {rememberPersonalSelection,restorePersonalSelection}=await import('../components/PersonalApi.tsx');
 const memory=new Map();
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
   setItem:(k,v)=>memory.set(k,v), getItem:k=>memory.get(k)??null, removeItem:k=>memory.delete(k)
 }});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;});
 let profile=saved;
 t.mock.method(globalThis,'fetch',async (url,init)=>{
   assert.equal(url,'/api/study/personal-api');
   assert.equal(init.cache,'no-store');
   return Response.json({profile});
 });
 rememberPersonalSelection({...saved,key:'fake-secret'},'model-b');
 assert.doesNotMatch(JSON.stringify([...memory]),/fake-secret|api.example.com/);
 const restored=await restorePersonalSelection();
 assert.equal(restored.model,'model-b');
 assert.equal(restored.vision,false);
 profile={...saved,revision:'another-account'};
 assert.equal(await restorePersonalSelection(),null);
 profile={...saved,models:['model-a']};
 assert.equal((await restorePersonalSelection()).model,'model-a');
 rememberPersonalSelection(null);
 assert.equal(await restorePersonalSelection(),null);
});

test('formula results show symbols and numeric comparison before collapsed raw data',async()=>{
  const {FormulaCard,AcademicMcpPanel}=await import('../components/AcademicMcpPanel.tsx');
  const {verifyFormula}=await import('../server/academic-mcp.ts');
  const card=expression=>renderToStaticMarkup(React.createElement(FormulaCard,{result:verifyFormula({expression}),en:false}));
  const bad=card('(a+b)^2=a^2+b^2');
  for (const label of ['❌ 发现反例','符号表','<code>a</code>','<code>b</code>','变量取值','左式结果','右式结果','差值'])
    assert.ok(bad.split('<details>')[0].includes(label));
  assert.match(bad,/<details><summary>查看原始验算数据<\/summary><pre>/);
  assert.match(card('x=x'),/✅ 推导成立/);
  const panel=renderToStaticMarkup(React.createElement(AcademicMcpPanel,{course:'数学',initialFormula:'a=a',autoRunFormulaKey:2}));
  assert.match(panel,/>a=a<\/textarea>/);
});
