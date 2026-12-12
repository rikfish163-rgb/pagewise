import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({resolve(specifier,context,next){if(specifier.endsWith('.css'))return {url:'data:text/javascript,export {};',shortCircuit:true};return next(specifier,context);}});
register();
const { CitationChips, AnswerSources, documentTextExcerpts }=await import('../components/Workspace.tsx');
const { default: FocusModeCapsule }=await import('../components/FocusModeCapsule.tsx');
const { computeInspectorPosition }=await import('../components/HighlightOverlay.tsx');
const { deduplicateRoundExtracts, extractTurnRetryCitations }=await import('../lib/workspace-sources.ts');
const {default:NoteSaveDialog}=await import('../components/NoteSaveDialog.tsx');

const items=[
  {page:3,text:'傅里叶变换的定义',attachmentId:'a'},
  {page:5,text:'频谱图',image:'data:image/png;base64,YQ==',attachmentId:'b'},
];
const render=(props={})=>renderToStaticMarkup(React.createElement(CitationChips,{items,docId:'doc-a',disabled:false,onLocate(){},onRemove(){},onPreview(){},...props}));

test('every appended text citation is visible with page, locate and remove controls',()=>{
 const html=render();
 assert.equal((html.match(/class="citation-chip"/g)||[]).length,1);
 assert.match(html,/P3/);
 assert.match(html,/傅里叶变换的定义/);
 assert.match(html,/aria-label="定位第 3 页：傅里叶变换的定义"/);
 assert.match(html,/aria-label="移除引用：傅里叶变换的定义"/);
});

test('image citations keep a page-labelled preview and can be removed',()=>{
 const html=render();
 assert.equal((html.match(/class="screenshot-attachments"/g)||[]).length,1);
 assert.match(html,/aria-label="预览第 5 页截图"/);
 assert.match(html,/aria-label="删除第 5 页截图"/);
 assert.match(html,/第 5 页/);
});

test('only document text with its source page enters the excerpt preview',()=>{
 const passage={kind:'selection',page:3,text:'讲义中的原文'};
 const pageText={kind:'page',page:6,text:'另一页的文字'};
 const excluded=[
   {page:2,image:'data:image/png;base64,YQ==',text:'截图标题'},
   {kind:'attachment',page:4,text:'截图文件名'},
   {kind:'answer',page:7,text:'引自讲解：回答原句',answerIndex:1},
   {kind:'selection',page:8,text:'   '},
 ];
 assert.deepEqual(documentTextExcerpts([passage,...excluded,pageText]),[passage,pageText]);
 assert.deepEqual(documentTextExcerpts(excluded),[]);
});

test('the selection dialog previews the selected text and its source page',()=>{
 const intent={kind:'selection',title:'采样讲义',text:'> 采样点',sources:[{project:'信号',docId:'book',page:3}]};
 const html=renderToStaticMarkup(React.createElement(NoteSaveDialog,{intent,notes:[],onClose(){},onConfirm(){}}));
 assert.match(html,/所选文字/);
 assert.match(html,/<blockquote>\s*<p>采样点<\/p>\s*<\/blockquote>/);
 assert.match(html,/信号 · 第 3 页/);
 assert.doesNotMatch(html,/不改写回答/);
});

test('a failed or capped add shows an accessible status instead of silence',()=>{
 assert.match(render({notice:'已添加 1 个引用 · 共 3 个（最多 12 个）'}),/role="status"[^>]*>已添加 1 个引用/);
 assert.match(render({notice:'最多 12 个引用，请先移除部分引用再添加。'}),/最多 12 个引用/);
});

test('an excerpt preview shows clean readable text while the saved body retains its source link',()=>{
 const text='[查看第 3 页原文](https://example.test/?page=3)\n\n> 采样点';
 const intent={kind:'selection',title:'采样讲义',text,previewText:'采样点',sources:[{project:'信号',docId:'book',page:3}]};
 const html=renderToStaticMarkup(React.createElement(NoteSaveDialog,{
   intent,
   notes:[],
   noteAiSettings:{enabled:false,modelMode:'auto'},
   onClose(){},
   onConfirm(){},
 }));
 assert.match(html,/<div class="nsd-preview"><div class="markdown-answer"><p>采样点<\/p>\s*<\/div><\/div>/);
 assert.doesNotMatch(html,/example\.test/);
 assert.equal(intent.text,text);
});

test('citations cannot be removed while a reply is in flight',()=>{
 const html=render({disabled:true});
 const removeText=html.match(/<button[^>]*aria-label="移除引用：傅里叶变换的定义"[^>]*>/)?.[0]??'';
 const removeImage=html.match(/<button[^>]*aria-label="删除第 5 页截图"[^>]*>/)?.[0]??'';
 assert.match(removeText,/disabled=""/);
 assert.match(removeImage,/disabled=""/);
});

test('each answer lists its own referenced pages instead of one discussion start',()=>{
 const stored=renderToStaticMarkup(React.createElement(AnswerSources,{sources:[
   {docId:'doc-a',page:2,text:'感受野定义',kind:'page'},
   {docId:'doc-a',page:5,text:'池化层图示',kind:'page'},
 ],legacy:false,onLocate(){}}));
 assert.match(stored,/本轮引用页/);
 assert.match(stored,/P2/);assert.match(stored,/P5/);
 assert.match(stored,/感受野定义/);assert.match(stored,/池化层图示/);
 assert.doesNotMatch(stored,/本轮起点/);
 const legacy=renderToStaticMarkup(React.createElement(AnswerSources,{sources:[{docId:'doc-a',page:4}],legacy:true,onLocate(){}}));
 assert.match(legacy,/本轮起点页/);
 assert.match(legacy,/P4/);
 assert.doesNotMatch(legacy,/P1/);
});

test('draft and sent answer quotes identify the discussion answer and keep an unlocatable quote readable',()=>{
 const quote={kind:'answer',page:2,text:'引自讲解：等间隔采样。',answerIndex:3};
 const legacy={kind:'answer',page:3,text:'引自讲解：旧引文。'};
 const chips=render({items:[{...quote,attachmentId:'a'},{...legacy,attachmentId:'b'}]});
 const sent=renderToStaticMarkup(React.createElement(AnswerSources,{sources:[
   {...quote,docId:'doc-a'},{...legacy,docId:'doc-a'},
 ],legacy:false,onLocate(){}}));
 for(const html of [chips,sent]){
   assert.match(html,/<small>回答 · 第 2 页<\/small><span>等间隔采样。<\/span>/);
   assert.match(html,/<button[^>]*disabled=""[^>]*><small>回答<\/small><span>旧引文。<\/span>/);
   assert.doesNotMatch(html,/定位第 [23] 页|引自讲解：/);
 }
 assert.match(chips,/aria-label="移除引用：旧引文。"/);
});

test('edit and resend reconstruct extra multi-page citations without duplicating primary selection',()=>{
  const thread={
    docId:'doc-a',
    page:1,
    messages:[
      {role:'user',content:'比较 P1 和 P3',page:1},
      {
        role:'assistant',
        content:'对比结果',
        sources:[
          {docId:'doc-a',page:1,text:'P1 核心定义',kind:'selection'},
          {docId:'doc-a',page:3,text:'P3 拓展定理',kind:'selection',rect:[0.1,0.2,0.4,0.1]},
          {docId:'doc-a',page:3,text:'整页摘录',kind:'page'},
        ],
      },
    ],
  };
  const retry=extractTurnRetryCitations(thread,0,{primaryText:'P1 核心定义',hasPrimaryImage:false});
  assert.deepEqual(retry,[{page:3,text:'P3 拓展定理',rect:[0.1,0.2,0.4,0.1],kind:'selection'}]);
});

test('round citation extracts and AnswerSources deduplicate generic page pills already covered by selections',()=>{
  const manual=[
    {page:1,kind:'selection',text:'P1 选区'},
    {page:3,kind:'attachment',rect:[0.1,0.2,0.3,0.2]},
  ];
  const extracts=[
    {page:1,text:'第 1 页全文'},
    {page:3,text:'第 3 页全文'},
    {page:4,text:'第 4 页全文'},
  ];
  assert.deepEqual(deduplicateRoundExtracts(manual,extracts),[{page:4,text:'第 4 页全文'}]);

  const html=renderToStaticMarkup(React.createElement(AnswerSources,{
    sources:[
      {docId:'doc-a',page:1,text:'P1 选区',kind:'selection'},
      {docId:'doc-a',page:3,text:'P3 选区',kind:'selection'},
      {docId:'doc-a',page:1,text:'第 1 页全文',kind:'page'},
      {docId:'doc-a',page:3,text:'第 3 页全文',kind:'page'},
    ],
    legacy:false,
    onLocate(){},
  }));
  assert.equal((html.match(/<small>P1<\/small>/g)||[]).length,1);
  assert.equal((html.match(/<small>P3<\/small>/g)||[]).length,1);
});

test('FocusModeCapsule defaults to non-overlapping bottom-left dock and HighlightInspector avoids covering diagrams',()=>{
  const html=renderToStaticMarkup(React.createElement(FocusModeCapsule,{open:true,immersiveFocus:true}));
  assert.match(html,/data-dock="bottom-left"/);
  assert.doesNotMatch(html,/data-dock="top-right"/);
  assert.doesNotMatch(html,/data-dock="bottom-right"/);

  // Diagram centered in viewport with room to the right, tight top/bottom
  const viewport={left:0,top:0,right:900,bottom:500};
  const diagram={left:120,top:100,right:440,bottom:390};
  const pos=computeInspectorPosition(diagram,viewport,{width:300,height:220});
  assert.ok(pos.left>=diagram.right,'places inspector beside diagram instead of covering it');
  assert.ok(pos.left+300<=viewport.right&&pos.top>=viewport.top&&pos.top+220<=viewport.bottom,'stays strictly inside viewport');

  // Very narrow viewport clamps safely inside bounds
  const narrow={left:0,top:0,right:360,bottom:600};
  const clamped=computeInspectorPosition({left:20,top:150,right:340,bottom:260},narrow,{width:300,height:200});
  assert.ok(clamped.left>=8&&clamped.left+300<=narrow.right-8);
  assert.ok(clamped.top>=260,'places below highlight when vertical space exists');
});
