import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildCompatFallbackModels, intersectTutorModels, TUTOR_MODELS } from '../lib/tutor-models.ts';
import { translate } from '../lib/i18n.ts';

registerHooks({resolve(specifier,context,next){
 if(specifier.endsWith('.css'))return {url:'data:text/javascript,export {};',shortCircuit:true};
 return next(specifier,context);
}});
register();
const { TutorControls }=await import('../components/TutorControls.tsx');
const { default: PersonalModelPicker }=await import('../components/PersonalModelPicker.tsx');
const { MagpieModelPicker }=await import('../components/LocalGateway.tsx');
const { default: LocaleProvider }=await import('../components/LocaleProvider.tsx');
const { resolveActiveModelLabel, resolveActiveSourceLabel }=await import('../components/Workspace.tsx');
const render=(value,availability)=>renderToStaticMarkup(React.createElement(TutorControls,{value,availability,onChange(){}}));
const available={status:'ready',models:intersectTutorModels(['gpt-6.2-astra','gpt-6-luna','gpt-5.4-mini']),message:'',ready:true,reload(){}};

function assertClosedPicker(html, label, current) {
 const trigger = html.match(/<button\b[^>]*role="combobox"[^>]*>[\s\S]*?<\/button>/)?.[0];
 assert.ok(trigger, 'the composer exposes a model picker button');
 assert.ok(trigger.includes(`aria-label="${label}"`));
 assert.ok(trigger.includes('type="button"'));
 assert.ok(trigger.includes('aria-expanded="false"'));
 assert.ok(trigger.includes('aria-haspopup="listbox"'));
 assert.ok(trigger.includes(current), 'the collapsed picker identifies the current model or status');
 return trigger;
}

test('the site model trigger shows the discovered label and distinguishes loading from an empty catalog',()=>{
 const value={model:'gpt-5.4-mini-2026-03-17',reasoningEffort:'low'};
 const models=intersectTutorModels([value.model,'gpt-5.4-nano']);
 assertClosedPicker(render(value,{...available,models}), '模型', 'GPT-5.4 mini');
 assertClosedPicker(render({...value,model:'gpt-5.4-nano'},{...available,models}), '模型', '（已弃用）');
 for(const [status,text] of [['loading','查询中…'], ['empty','暂无可用模型']]){
   const html=render(value,{...available,status,models:[],ready:false});
   assert.match(assertClosedPicker(html,'模型',text), /disabled=""/);
 }
});

test('the PPIO fallback shows the site choice and only compatible reasoning and speed options', () => {
 const model = 'qwen/qwen3-vl-plus';
 const models = buildCompatFallbackModels(model);
 const html = render({model, reasoningEffort: 'low'}, {...available, status: 'unavailable', models});
 assert.match(assertClosedPicker(html, '模型', 'Qwen3 VL Plus'), /待核实/);
 assert.match(html, /多模态 · 支持文字与图表讲解/);
 for (const value of ['low', 'medium', 'high', 'auto', 'standard']) assert.ok(html.includes(`value="${value}"`));
 assert.doesNotMatch(html, /GPT-5\.4 mini|value="(none|max|fast|ultrafast)"/);
});

test('the active site label always uses Site models and prefers discovery names, then catalog labels, then short model IDs', () => {
 const model = 'qwen/qwen3-vl-plus';
 const [preset] = buildCompatFallbackModels(model);
 assert.equal(resolveActiveSourceLabel(null, null, 'zh-CN', 'PPIO'), '站点模型');
 assert.equal(resolveActiveSourceLabel(null, null, 'en', 'PPIO'), 'Site models');
 assert.equal(resolveActiveSourceLabel(null, null, 'en'), 'Site models');
 assert.equal(resolveActiveModelLabel(null, null, undefined, model, 'en', 'PPIO', [{...preset, label: 'Provider display name'}]), 'Site models · Provider display name');
 assert.equal(resolveActiveModelLabel(null, null, undefined, model, 'en', 'PPIO'), 'Site models · Qwen3 VL Plus');
 assert.equal(resolveActiveModelLabel(null, null, undefined, 'gpt-5.4-mini', 'en'), 'Site models · GPT-5.4 mini');
 assert.equal(resolveActiveModelLabel(null, null, undefined, 'example/my-model', 'en', 'PPIO'), 'Site models · my-model');
 assert.equal(resolveActiveModelLabel({model:'local-model'}, null, undefined, model, 'en', 'PPIO'), 'Magpie · local-model');
});

test('personal and Magpie triggers identify the chosen ID and keep per-model image and destination feedback',()=>{
 const profile={base:'https://study.example/v1',model:'vision-1',models:['vision-1','text-2'],vision:true,visionModels:['vision-1']};
 const personal=(profile,model,image)=>renderToStaticMarkup(React.createElement(PersonalModelPicker,{profile,model,image,choose(){}}));
 const textModel=personal(profile,'text-2',true);
 assertClosedPicker(textModel,'本次提问使用的自带模型','text-2');
 assert.match(textModel,/未验证看图，请在模型来源中测试此型号或切换模型。 · 发送至 study\.example/);
 assert.match(personal(profile,'text-2',false),/仅文字 · 发送至 study\.example/);
 const legacy=personal({base:profile.base,model:'legacy',vision:true},'legacy',true);
 assertClosedPicker(legacy,'本次提问使用的自带模型','legacy');
 assert.match(legacy,/图片已验证 · 发送至 study\.example/);
 const gateway={model:'local-b',models:['local-a','local-b'],key:'never-display-this-key',base:'http://127.0.0.1:3425/v1'};
 const magpie=renderToStaticMarkup(React.createElement(MagpieModelPicker,{gateway,choose(){}}));
 assertClosedPicker(magpie,'本次提问使用的 Magpie 模型','local-b');
 assert.doesNotMatch(magpie,/never-display-this-key/);
});

test('every catalog description appears in English when that model is selected',()=>{
 for(const model of TUTOR_MODELS){
   const description=translate('en',model.description);
   assert.doesNotMatch(description,/\p{Script=Han}/u,model.id);
   const html=renderToStaticMarkup(React.createElement(LocaleProvider,{initialLocale:'en'},
     React.createElement(TutorControls,{value:{model:model.id,reasoningEffort:'low'},availability:{...available,models:TUTOR_MODELS},onChange(){}})));
   assert.ok(html.includes(description),model.id);
 }
});

test('actual controls display only project choices and selected-model reasoning strengths',()=>{
 const astra=render({model:'gpt-6.2-astra',reasoningEffort:'low'},available);
 assert.match(astra,/GPT-6.2 Astra/);assert.doesNotMatch(astra,/GPT-5.4 nano|value="none"/);assert.match(astra,/value="max"/);
 const mini=render({model:'gpt-5.4-mini',reasoningEffort:'none'},available);
 assert.match(mini,/value="none"/);assert.doesNotMatch(mini,/value="max"/);
});

test('empty and restricted metadata have distinct accessible states and do not submit retry',()=>{
 const value={model:'gpt-5.4-mini',reasoningEffort:'low'};
 const empty=render(value,{...available,status:'empty',models:[],message:'无兼容型号',ready:false});
 assert.match(empty,/暂无可用模型/);assert.match(empty,/disabled=""/);assert.match(empty,/role="status"/);assert.match(empty,/type="button"/);
 const restricted=render(value,{...available,status:'unavailable',message:'模型列表查询受限'});
 assert.match(restricted,/待核实/);assert.match(restricted,/模型列表查询受限/);assert.doesNotMatch(restricted,/disabled=""/);
});

test('speed selector is independent, model-specific, and discloses premium billing without promising access',()=>{
 const standard=render({model:'gpt-5.4-mini',reasoningEffort:'low'},available);
 assert.match(standard,/aria-label="速度"/);assert.match(standard,/value="fast"/);assert.doesNotMatch(standard,/value="ultrafast"/);
 const astra=render({model:'gpt-6.2-astra',reasoningEffort:'high',speed:'ultrafast'},available);
 assert.match(astra,/value="ultrafast"/);assert.match(astra,/title="[^"]*加价/);assert.doesNotMatch(astra,/tutor-speed-note/);
 assert.match(astra,/>Fast<\/option>/);assert.match(astra,/>Ultrafast<\/option>/);
});
