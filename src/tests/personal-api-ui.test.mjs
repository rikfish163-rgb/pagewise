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
 for(const label of ['测试响应速度','模型名映射','备用线路优先级','保存备用设置'])assert.ok(html.includes(label));
 assert.doesNotMatch(html,/本地网关|magpie/i);
 const card=renderToStaticMarkup(React.createElement(VaultSync,{profiles:[{...saved,key:'hidden-secret'}],disabled:false,onBusyChange(){}}));
 assert.match(card,/AES-256-GCM/);
 assert.match(card,/下载并解锁/);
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
 assert.match(html,/Backup priority/);
 assert.match(html,/Model name mapping/);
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
  for (const label of ['发现反例','涉及变量','<code>a</code>','<code>b</code>','变量取值','左式结果','右式结果','差值'])
    assert.ok(bad.split('<details>')[0].includes(label));
  assert.match(bad,/<details><summary>查看详细验算记录<\/summary><pre>/);
  assert.match(card('x=x'),/验算通过/);
  const panel=renderToStaticMarkup(React.createElement(AcademicMcpPanel,{course:'数学',initialFormula:'a=a',autoRunFormulaKey:2}));
  assert.match(panel,/>a=a<\/textarea>/);
});

test('SiteDefaultPanel shows honest empty guidance, credentials validate HTTPS inline, and model-source CTAs wire cleanly', async () => {
  const {
    SiteDefaultPanel,
    validatePersonalCredentials,
    OPEN_MODEL_SOURCE_EVENT,
  } = await import('../components/PersonalApi.tsx');
  const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
  const { TutorControls } = await import('../components/TutorControls.tsx');
  const { CommandPalette } = await import('../components/CommandPalette.tsx');
  const { default: StudyAccount } = await import('../components/StudyAccount.tsx');
  const { default: StudyHome, OPEN_COMMAND_PALETTE_EVENT } = await import('../components/StudyHome.tsx');

  assert.equal(OPEN_MODEL_SOURCE_EVENT, 'pagewise:open-model-source');
  assert.equal(OPEN_COMMAND_PALETTE_EVENT, 'pagewise:open-command-palette');

  // Empty site default status does NOT promise "无需填写密钥" and provides one-click jump to personal models
  const emptyDefaultZh = renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: 'zh-CN' },
      React.createElement(SiteDefaultPanel, {
        siteModelStatus: 'empty',
        hasActivePersonal: false,
        onUseSiteDefault() {},
        onGoPersonal() {},
      }),
    ),
  );
  assert.match(emptyDefaultZh, /当前环境未配置站点默认模型，建议在“我的模型”中添加个人 API 供应商。/);
  assert.match(emptyDefaultZh, /前往配置我的模型/);
  assert.doesNotMatch(emptyDefaultZh, /无需填写密钥/);

  const emptyDefaultEn = renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: 'en' },
      React.createElement(SiteDefaultPanel, {
        siteModelStatus: 'empty',
        hasActivePersonal: false,
        onUseSiteDefault() {},
        onGoPersonal() {},
      }),
    ),
  );
  assert.match(emptyDefaultEn, /No site default model is configured in this environment/);
  assert.match(emptyDefaultEn, /Configure my models/);

  // Credential validation flags HTTP / missing URL / missing API key cleanly for inline errors
  assert.deepEqual(validatePersonalCredentials({ base: '', key: 'sk-1', canReuseKey: false }), {
    field: 'base',
    message: '填写完整的 HTTPS Base URL。',
  });
  const httpErr = validatePersonalCredentials({ base: 'http://localhost:11434/v1', key: 'sk-1', canReuseKey: false });
  assert.equal(httpErr?.field, 'base');
  assert.equal(httpErr?.message, 'Base URL 需要以 https:// 开头。');
  assert.equal(httpErr?.hint, '云端连接仅支持公网 https:// 接口地址。');
  assert.deepEqual(validatePersonalCredentials({ base: 'https://api.example.com/v1', key: '', canReuseKey: false }), {
    field: 'key',
    message: '填写 API Key；已保存的密钥仅能用于原地址。',
  });
  assert.equal(validatePersonalCredentials({ base: 'https://api.example.com/v1', key: '', canReuseKey: true }), null);

  // TutorControls shows "配置模型来源" CTA when site models are empty
  const emptyTutor = renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: 'zh-CN' },
      React.createElement(TutorControls, {
        value: { model: 'gpt-5.4-mini', reasoningEffort: 'low' },
        onChange() {},
        availability: { status: 'empty', models: [], message: '站点默认模型未配置', ready: false, reload() {} },
      }),
    ),
  );
  assert.match(emptyTutor, /class="tutor-model-cta"[^>]*>配置模型来源<\/button>/);

  // CommandPalette and StudyAccount expose Model Source discovery entries
  const paletteHtml = renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: 'zh-CN' },
      React.createElement(CommandPalette, {
        open: true,
        onClose() {},
        docs: [],
        threads: [],
        notes: [],
        reading: false,
        resolvedTheme: 'light',
        onToggleTheme() {},
        onOpenDoc() {},
        onOpenNote() {},
        onOpenNotebook() {},
        onOpenNetwork() {},
        onOpenReview() {},
        onOpenImport() {},
        onOpenExport() {},
        onOpenShortcuts() {},
      }),
    ),
  );
  assert.match(paletteHtml, /<strong>模型来源<\/strong>/);

  const accountHtml = renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: 'zh-CN' },
      React.createElement(StudyAccount, { onClose() {} }),
    ),
  );
  assert.match(accountHtml, /学习积分/);
  assert.doesNotMatch(accountHtml, /配置模型来源|调整外观/);
  assert.doesNotMatch(accountHtml, /北京时间 · 新到旧/);

  // Empty StudyHome omits bloated review/duplicate Daily Digest strip and uses MB unit
  const emptyHomeHtml = renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: 'zh-CN' },
      React.createElement(StudyHome, {
        docs: [],
        active: true,
        backgroundPaused: true,
        onCreateProject: async (n) => n,
        onManageProject: async () => {},
        onMoveDoc() {},
        onPinDoc() {},
        onRemoveDoc() {},
        onOpenDoc() {},
        onImport() {},
      }),
    ),
  );
  assert.doesNotMatch(emptyHomeHtml, /class="sh-review-strip"/);
  assert.doesNotMatch(emptyHomeHtml, /学习日报/);
  assert.match(emptyHomeHtml, /最多 50 MB/);
  assert.doesNotMatch(emptyHomeHtml, /MiB/);
});

test('model source shows budget ratios, route units, and explicit browser and proxy boundaries', async()=>{
 const {SiteDefaultPanel,VaultSync}=await import('../components/PersonalApi.tsx');
 const panel=renderToStaticMarkup(React.createElement(SiteDefaultPanel,{siteModelStatus:'ready'}));
 for(const label of ['学习积分','思考强度与输出预算','4.55×','13.89×','没有固定扣分倍率'])assert.ok(panel.includes(label));
 const sync=renderToStaticMarkup(React.createElement(VaultSync,{profiles:[],disabled:false}));
 for(const label of ['浏览器端备份','服务端代理调用','显示口令','0 个字符','正在检查云端备份','OAuth 凭据不参与备份'])assert.ok(sync.includes(label));
 const gallery=render(null);
 assert.match(gallery,/OAuth<\/small>.*?个推荐模型.*?条线路/s);
 assert.match(gallery,/自动故障转移/);
 const editor=render({...saved,unsupportedVisionModels:['model-b']});
 assert.match(editor,/不支持图片输入/);
 assert.match(editor,/课程记忆、学习偏好和工具上传内容/);
});
