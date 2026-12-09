import test from 'node:test';
import assert from 'node:assert/strict';
import { TUTOR_MODELS, PPIO_FALLBACK_MODELS, buildCompatFallbackModels, intersectTutorModels, isOpenAiCatalogModel, resolveTutorSettings, reconcileTutorSettings, siteProviderNameFromBaseUrl } from '../lib/tutor-models.ts';
import { discoverTutorModels } from '../server/tutor-models.ts';

const ppio = { baseUrl: 'https://api.ppio.com/openai/v1', defaultModel: 'qwen/qwen3-vl-plus' };

test('PPIO discovery uses display names and explicit image input metadata', async () => {
 const result = await discoverTutorModels('fixture', async url => {
  assert.equal(url, ppio.baseUrl + '/models');
  return Response.json({data: [
   {id: 'zai-org/glm-5.4'},
   {id: 'example/vision-text-only', display_name: 'Text Only', input_modalities: ['text']},
   {id: 'example/chart-model', display_name: 'Chart Tutor', input_modalities: ['text', 'image']},
   {id: 'example/vision-model', display_name: '   ', input_modalities: 'image'},
   {id: ppio.defaultModel, display_name: 'Qwen3 VL Plus', input_modalities: ['text', 'image']},
  ]});
 }, ppio);
 assert.equal(result.status, 'ready');
 assert.deepEqual(result.models.map(({id, label, description}) => [id, label, description]), [
  [ppio.defaultModel, 'Qwen3 VL Plus', '多模态 · 支持文字与图表讲解'],
  ['zai-org/glm-5.4', 'GLM 5.4', '多模态 · 综合能力均衡'],
  ['example/vision-text-only', 'Text Only', '通用讲解模型'],
  ['example/chart-model', 'Chart Tutor', '多模态 · 支持文字与图表讲解'],
  ['example/vision-model', 'vision-model', '多模态 · 支持文字与图表讲解'],
 ]);
});

test('PPIO discovery supplies presets for failed and unusable upstream responses', async () => {
 const senders = [
  async () => new Response('PRIVATE', {status: 503}),
  async () => { throw new Error('PRIVATE'); },
  async () => new Response('not JSON'),
  async () => Response.json({data: [{id: 123}]}),
  async () => Response.json({data: []}),
  async () => Response.json({data: [{id: 'example/embed-only'}]}),
 ];
 for (const send of senders) {
  const result = await discoverTutorModels('fixture', send, ppio);
  assert.equal(result.status, 'ready');
  assert.equal(result.message, '已载入本站 PPIO 预设模型列表。');
  assert.equal(result.models[0].id, ppio.defaultModel);
  assert.equal(result.models[0].label, 'Qwen3 VL Plus');
  assert.equal(result.models.length, 10);
  assert.doesNotMatch(JSON.stringify(result), /gpt-5\.4-mini|PRIVATE|fixture/);
 }
 const missingKey = await discoverTutorModels('', () => assert.fail('no network'), ppio);
 assert.equal(missingKey.status, 'unavailable');
 assert.deepEqual(missingKey.models, []);
});

test('successful custom discovery caches for five minutes per base and default and bypasses injected senders', async t => {
 let now = 1000;
 t.mock.method(Date, 'now', () => now);
 const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json({
  data: [{id: ppio.defaultModel}, {id: 'zai-org/glm-5.4'}],
 }));
 const first = await discoverTutorModels('fixture', undefined, ppio);
 assert.equal(first.models[0].id, ppio.defaultModel);
 now += 5 * 60 * 1000 - 1;
 assert.deepEqual(await discoverTutorModels('fixture', undefined, {...ppio, baseUrl: ppio.baseUrl + '/'}), first);
 assert.equal(fetchMock.mock.callCount(), 1);

 const injected = await discoverTutorModels('fixture', async () => Response.json({data: [{id: 'mock/model'}]}), ppio);
 assert.deepEqual(injected.models.map(item => item.id), ['mock/model']);
 assert.deepEqual(await discoverTutorModels('fixture', undefined, ppio), first);

 now++;
 await discoverTutorModels('fixture', undefined, ppio);
 assert.equal(fetchMock.mock.callCount(), 2);
 const reordered = await discoverTutorModels('fixture', undefined, {...ppio, defaultModel: 'zai-org/glm-5.4'});
 assert.equal(reordered.models[0].id, 'zai-org/glm-5.4');
 await discoverTutorModels('fixture', undefined, {...ppio, baseUrl: ppio.baseUrl + '/other'});
 assert.equal(fetchMock.mock.callCount(), 4);
});

test('compatible fallback puts the configured model first and deduplicates presets', () => {
 assert.deepEqual(buildCompatFallbackModels(), PPIO_FALLBACK_MODELS);
 const id = 'deepseek/deepseek-v4.1-flash';
 const ordered = buildCompatFallbackModels('  ' + id + '  ');
 assert.equal(ordered[0], PPIO_FALLBACK_MODELS.find(item => item.id === id));
 assert.equal(new Set(ordered.map(item => item.id)).size, PPIO_FALLBACK_MODELS.length);
 const [custom, ...presets] = buildCompatFallbackModels('example/my-vision-model');
 assert.deepEqual(custom, {
  id: 'example/my-vision-model', label: 'my-vision-model', description: '多模态 · 支持文字与图表讲解',
  reasoningEfforts: ['low', 'medium', 'high'], speeds: ['auto', 'standard'], documentation: '', snapshots: [],
 });
 assert.deepEqual(presets, PPIO_FALLBACK_MODELS);
});

test('provider name uses the hostname and recognizes PPIO', () => {
 assert.equal(siteProviderNameFromBaseUrl('  ' + ppio.baseUrl + '  '), 'PPIO');
 assert.equal(siteProviderNameFromBaseUrl('https://models.example:8080/ppio/v1'), 'models.example');
 assert.equal(siteProviderNameFromBaseUrl('https://api.openai.com/v1'), 'api.openai.com');
 for (const value of [undefined, '', '  ', 'api.ppio.com']) {
  assert.equal(siteProviderNameFromBaseUrl(value), undefined);
 }
});

test('legacy OpenAI model normalization requires an opted-in non-OpenAI default', () => {
 const options = {allowCustomModel: true, defaultModel: '  ' + ppio.defaultModel + '  '};
 for (const model of ['gpt-5.4-mini', 'gpt-5.4-mini-2026-03-17']) {
  assert.equal(isOpenAiCatalogModel(model), true);
  assert.equal(resolveTutorSettings({model}, {...options, preferDefaultForLegacyOpenAi: true}).model, ppio.defaultModel);
  assert.equal(resolveTutorSettings({model}, options).model, model);
  assert.equal(resolveTutorSettings({model}, {preferDefaultForLegacyOpenAi: true, defaultModel: 'gpt-6-luna'}).model, model);
  assert.equal(resolveTutorSettings({model}, {preferDefaultForLegacyOpenAi: true}).model, model);
 }
 const model = 'deepseek/deepseek-v4-pro';
 assert.equal(isOpenAiCatalogModel(model), false);
 assert.equal(resolveTutorSettings({model}, {...options, preferDefaultForLegacyOpenAi: true}).model, model);
});

test('official multimodal catalog includes current flagship, efficient tiers, mini and nano, with model-specific efforts',()=>{
 for(const id of ['gpt-6.2-astra','gpt-6.2-sol','gpt-6.1-terra','gpt-6-luna','gpt-5.4-mini','gpt-5.4-nano'])assert.ok(TUTOR_MODELS.some(m=>m.id===id),id);
 assert.throws(()=>resolveTutorSettings({model:'gpt-6.2-astra',reasoningEffort:'none'}),/思考强度/);
 assert.throws(()=>resolveTutorSettings({model:'gpt-5.4-mini',reasoningEffort:'max'}),/思考强度/);
 assert.equal(resolveTutorSettings({model:'gpt-6-luna',reasoningEffort:'max'}).reasoningEffort,'max');
 assert.equal(resolveTutorSettings({model:'gpt-6.2-sol',reasoningEffort:'high'}).model,'gpt-6.2-sol');
});

test('metadata intersection drops unknown, audio, fine-tuned models and deduplicates documented snapshots',()=>{
 const models=intersectTutorModels(['gpt-6.2-astra','gpt-5.4-mini-2026-03-17','gpt-5.4-mini','gpt-audio-1.5','ft:gpt-5.4:private','gpt-unpublished']);
 assert.deepEqual(models.map(m=>m.id),['gpt-6.2-astra','gpt-5.4-mini']);
 assert.equal(intersectTutorModels(['gpt-5.4-mini-2026-03-17'])[0].id,'gpt-5.4-mini-2026-03-17');
 assert.equal(resolveTutorSettings({model:'gpt-5.4-mini-2026-03-17'}).model,'gpt-5.4-mini-2026-03-17');
});

test('reconcile saved settings against actual choices and reset only unsupported effort',()=>{
 const models=intersectTutorModels(['gpt-6.2-astra','gpt-6-luna']);
 assert.deepEqual(reconcileTutorSettings({model:'gpt-6.2-astra',reasoningEffort:'none'},models),{model:'gpt-6.2-astra',reasoningEffort:'low'});
 assert.equal(reconcileTutorSettings({model:'gpt-5.4-mini',reasoningEffort:'low'},models).model,'gpt-6.2-astra');
 assert.equal(reconcileTutorSettings({model:'gpt-6-luna',reasoningEffort:'max'},models).reasoningEffort,'max');
 assert.equal(reconcileTutorSettings({model:'gpt-5.4-mini',reasoningEffort:'low'},[]),null);
});

test('speed is independent of reasoning, opt-in, and constrained to documented model tiers',()=>{
 assert.deepEqual(resolveTutorSettings({model:'gpt-5.4-mini',reasoningEffort:'high'}),{model:'gpt-5.4-mini',reasoningEffort:'high'});
 assert.equal(resolveTutorSettings({model:'gpt-5.4-mini',speed:'fast',reasoningEffort:'none'}).speed,'fast');
 assert.equal(resolveTutorSettings({model:'gpt-6.2-sol',speed:'ultrafast',reasoningEffort:'low'}).speed,'ultrafast');
 for(const settings of [{model:'gpt-5.4-nano',speed:'fast'},{model:'gpt-6-luna',speed:'ultrafast'},{speed:null},{speed:'priority'}])assert.throws(()=>resolveTutorSettings(settings),/速度/);
 const nano=intersectTutorModels(['gpt-5.4-nano']);
 assert.deepEqual(reconcileTutorSettings({model:'gpt-5.4-mini',reasoningEffort:'high',speed:'fast'},nano),{model:'gpt-5.4-nano',reasoningEffort:'high',speed:'standard'});
});

test('server requests official metadata with only server authorization and exposes curated fields',async()=>{
 const result=await discoverTutorModels('fixture-secret',async(url,options)=>{
  assert.equal(url,'https://api.openai.com/v1/models');assert.equal(options.method,'GET');
  assert.equal(options.headers.Authorization,'Bearer fixture-secret');
  return Response.json({object:'list',data:[{id:'gpt-6.2-astra',owned_by:'PRIVATE OWNER'},{id:'gpt-5.4-nano'},{id:'gpt-audio-1.5'}]});
 });
 assert.equal(result.status,'ready');assert.deepEqual(result.models.map(m=>m.id),['gpt-6.2-astra','gpt-5.4-nano']);
 assert.doesNotMatch(JSON.stringify(result),/fixture-secret|PRIVATE OWNER|gpt-audio/);
});

test('empty intersection differs from restricted, malformed and failed metadata; no secret or upstream details leak',async()=>{
 assert.equal((await discoverTutorModels('fixture',async()=>Response.json({data:[{id:'gpt-audio-1.5'}]}))).status,'empty');
 for(const send of [async()=>new Response('PRIVATE',{status:403}),async()=>Response.json({private:'PRIVATE'}),async()=>{throw Error('PRIVATE');}]) {
  const result=await discoverTutorModels('fixture-secret',send);assert.equal(result.status,'unavailable');
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|fixture-secret/);
 }
 assert.equal((await discoverTutorModels('',()=>assert.fail('no network'))).status,'unavailable');
});
