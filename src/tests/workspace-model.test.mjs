import test from 'node:test';
import assert from 'node:assert/strict';
import { updateThread, documentThreads, selectionLabel, dismissSelection, discussionTitle, discussionTopic, isQuickAskTemplate, extractCleanTopic, truncateMarkdownSafe } from '../lib/workspace-model.ts';
test('Escape discards only an empty unsent selection; keeps typed drafts, in-flight and saved conversations',()=>{
 const rows=[{id:'draft-a'},{id:'draft-b'},{id:'saved'}];
 assert.deepEqual(dismissSelection(rows,'draft-a',false,''),rows.slice(1));
 assert.equal(dismissSelection(rows,'draft-a',true,''),rows);
 assert.equal(dismissSelection(rows,'draft-a',false,'保留我的问题'),rows);
 assert.equal(dismissSelection(rows,'saved',false,''),rows);
});
test('concurrent reply changes only its own discussion', () => {
 const threads = [{id:'a',docId:'d',page:1,messages:[]},{id:'b',docId:'d',page:2,messages:[]}];
 const next=updateThread(threads,'a',t=>({...t,messages:[{role:'assistant',content:'answer'}]}));
 assert.equal(next[0].messages.length,1); assert.equal(next[1],threads[1]);
});
test('document discussion list cannot leak other documents',()=> {
 assert.deepEqual(documentThreads([{id:'a',docId:'x'},{id:'b',docId:'y'}],'x').map(t=>t.id),['a']);
});
test('image-only selection receives a readable label',()=>assert.equal(selectionLabel({page:3,image:'data:image/png;base64,x'}),'第 3 页 · 框选区域'));

test('named page questions handle Chinese numerals, ranges and multiple references',async()=>{
 const {requestedPages}=await import('../components/study-context.ts');
 assert.deepEqual(requestedPages('第一页到第三页，还有第十二页我不会'),[1,2,3,12]);
 assert.deepEqual(requestedPages('第 3、5、8 页'),[3,5,8]);
 assert.throws(()=>requestedPages('第999999999999999999页'));
 assert.throws(()=>requestedPages('第1到9页'));
});

test('question source plans follow the same page, overview and follow-up priorities as sending',async()=>{
 const {planQuestionSources}=await import('../components/study-context.ts');
 assert.deepEqual(planQuestionSources('结合第2页和本页梳理讲义大纲',7,1,true,true),{pages:[2],overview:false});
 assert.deepEqual(planQuestionSources('梳理本页的大纲',7,1,true,false),{pages:[7],overview:false});
 assert.deepEqual(planQuestionSources('梳理整份讲义的大纲',7,1,true,true),{pages:[],overview:true});
 assert.deepEqual(planQuestionSources('列个大纲',7,1,false,false),{pages:[],overview:false});
 assert.deepEqual(planQuestionSources('列个大纲',7,0,true,false),{pages:[],overview:true});
 assert.deepEqual(planQuestionSources('考考我',7,0,false,false),{pages:[7],overview:false});
 assert.deepEqual(planQuestionSources('为什么',7,1,false,false),{pages:[],overview:false});
 assert.deepEqual(planQuestionSources('为什么',7,0,true,false),{pages:[],overview:false});
 assert.deepEqual(planQuestionSources('为什么',7,0,true,true),{pages:[7],overview:false});
 assert.deepEqual(planQuestionSources('给我概括这个课件',7,0,false,true),{pages:[],overview:true});
 assert.deepEqual(planQuestionSources('总结这份论文的核心观点',7,1,true,false),{pages:[],overview:true});
 // Whole-deck default attaches both full deck overview and focused current page
 assert.deepEqual(planQuestionSources('帮我讲讲核心思想',7,0,false,true,20,true),{pages:[7],overview:true});
 assert.deepEqual(planQuestionSources('给我概括这个课件',7,0,false,true,20,true),{pages:[],overview:true});
 assert.deepEqual(planQuestionSources('只看本页总结一下',7,0,false,true,20,true),{pages:[7],overview:false});
 assert.deepEqual(planQuestionSources('这个公式怎么来的',7,1,false,false,20,true),{pages:[],overview:true});
 assert.deepEqual(planQuestionSources('帮我讲讲核心思想',1,0,false,true,1,true),{pages:[1],overview:false});
});

test('source plans flag unreachable or excess pages before the learner sends', async()=>{
 const {planQuestionSources}=await import('../components/study-context.ts');
 assert.match(planQuestionSources('page 4',1,1,true,false,3).error,/共 3 页/);
 assert.match(planQuestionSources('page 2',1,12,true,false,3).error,/12 项/);
 assert.deepEqual(planQuestionSources('outline this document',1,12,true,false,3),{pages:[],overview:true});
 assert.deepEqual(planQuestionSources('page 2',1,11,true,false,3),{pages:[2],overview:false});
});

test('the English composer examples and current-page prompts work with a selection',async()=>{
 const {planQuestionSources}=await import('../components/study-context.ts');
 const plan=question=>planQuestionSources(question,7,1,true,false);
 assert.deepEqual(plan('How are pages 3 and 5 related?'),{pages:[3,5],overview:false});
 assert.deepEqual(plan('Outline this document.'),{pages:[],overview:true});
 assert.deepEqual(plan('Outline the current page.'),{pages:[7],overview:false});
 assert.deepEqual(plan('What does this page say?'),{pages:[7],overview:false});
 assert.deepEqual(plan('梳理这一页'),{pages:[7],overview:false});
 assert.deepEqual(plan('Outline this selection.'),{pages:[],overview:false});
 assert.deepEqual(plan('Why are steps 3 and 5 related?'),{pages:[],overview:false});
});

test('page mentions keep their first-mentioned order and count distinct pages across languages',async()=>{
 const {requestedPages}=await import('../components/study-context.ts');
 assert.deepEqual(requestedPages('Compare page 5, 第三页, and PAGES 2 through 4.'),[5,3,2,4]);
 assert.deepEqual(requestedPages('See page 2 to page 4, then pages 7, 8, and 9.'),[2,3,4,7,8,9]);
 assert.deepEqual(requestedPages('第1到8页，also pages 3–5.'),[1,2,3,4,5,6,7,8]);
 assert.deepEqual(requestedPages('第2至第4页'),[2,3,4]);
 assert.deepEqual(requestedPages('Use page 3 to explain the answer.'),[3]);
});

test('ordinary numbers and mentions of a document do not expand a selected passage',async()=>{
 const {planQuestionSources}=await import('../components/study-context.ts');
 const plan=question=>planQuestionSources(question,7,1,true,false);
 assert.deepEqual(plan('步骤2和第5页有什么关系？'),{pages:[5],overview:false});
 assert.deepEqual(plan('Compare step 2 and 第三页.'),{pages:[3],overview:false});
 assert.deepEqual(plan('Explain the whole formula in this document.'),{pages:[],overview:false});
 assert.deepEqual(plan('Outline this selection from the document.'),{pages:[],overview:false});
});

test('invalid page ranges return a plan error without any partial or fallback pages',async()=>{
 const {planQuestionSources,requestedPages}=await import('../components/study-context.ts');
 for(const question of [
   '第4到2页', '第4到第2页', '第1到9页', '第-1页', 'pages 7 to 4', 'pages 1 through 9', 'pages 1.5–2',
   '第3至页', 'pages 4-', 'pages 4 to page',
   'page 0', 'pages 3-5-7', 'page 9007199254740992', '第1到8页，再看 page 9',
 ]){
   const plan=planQuestionSources(question,4,0,false,true);
   assert.deepEqual(plan.pages,[],question);
   assert.equal(plan.overview,false,question);
   assert.ok(plan.error,question);
   assert.throws(()=>requestedPages(question),{message:plan.error});
 }
});

test('short follow-ups keep the discussion topic instead of renaming it to 1/q',()=>{
 const at=(hour)=>Date.UTC(2026,10,25,hour);
 const thread={id:'t',docId:'d',page:1,messages:[
   {role:'user',content:'傅里叶变换为什么能分解信号？',createdAt:at(1)},
   {role:'assistant',content:'因为它把信号投影到正交基上。',createdAt:at(1)},
 ]};
 const before=discussionTitle(thread);
 assert.match(before,/傅里叶变换为什么能分解信号/);
 const followUp={...thread,messages:[...thread.messages,{role:'user',content:'1',createdAt:at(2)}]};
 const after=discussionTitle(followUp);
 assert.match(after,/傅里叶变换为什么能分解信号/);
 assert.doesNotMatch(after,/· 1$/);
 assert.match(after,/11\/25|11月25日|25\/11/);
 const answerMarker={...thread,messages:[...thread.messages,{role:'user',content:'1/q',createdAt:at(2)}]};
 assert.match(discussionTitle(answerMarker),/傅里叶变换为什么能分解信号/);
 const qOnly={...thread,messages:[{role:'user',content:'q',createdAt:at(3)}]};
 assert.match(discussionTitle({...qOnly,text:'采样定理的适用条件'}),/采样定理的适用条件/);
 assert.match(discussionTitle({...qOnly,text:undefined}),/q/);
 assert.equal(discussionTitle({id:'empty',docId:'d',page:2,messages:[]}),'未发送的问题');
});

test('overview uses page-labelled excerpts and samples pages without text for vision',async()=>{
 const {documentOverview,isOverview,requestedPages}=await import('../components/study-context.ts');
 assert.equal(isOverview('梳理整份课件的大纲'),true);
 assert.deepEqual(requestedPages('2页到4页的公式'),[2,3,4]);
 const reader={count:4,async read(page,image=true){return {page,text:page===2?'':`内容${page}`,image:image?'image':undefined}}};
 const result=await documentOverview(reader);
 assert.match(result.text,/第 4 页：内容4/);assert.deepEqual(result.images.map(s=>s.page),[2]);
});

test('overview evidence lists the pages whose excerpts are sent, up to the shared preview limit', async () => {
 const {documentOverview} = await import('../components/study-context.ts');
 const {MAX_OVERVIEW_PAGES} = await import('../lib/workspace-sources.ts');
 const read = async page => ({page, text: `excerpt ${page}`});
 const short = await documentOverview({count: 3, read});
 assert.deepEqual(short.evidencePages, [1, 2, 3]);
 const long = await documentOverview({count: 239, read});
 const oddPages = Array.from({length: 120}, (_, index) => index * 2 + 1);
 assert.deepEqual(long.evidencePages, oddPages);
 assert.deepEqual([...long.text.matchAll(/第 (\d+) 页：excerpt/g)].map(match => Number(match[1])), oddPages);
 assert.equal(MAX_OVERVIEW_PAGES, 120);
});

test('a mixed overview credits only text and representative scan images actually attached', async () => {
 const {documentOverview} = await import('../components/study-context.ts');
 const result = await documentOverview({
   count: 10,
   async read(page, includeImage = true) {
     const text = page === 3 || page === 9 ? `excerpt ${page}` : ' ';
     return {page, text, image: includeImage && page !== 1 ? `scan-${page}` : undefined};
   },
 });
 assert.deepEqual(result.images.map(item => item.page), [2, 5, 6, 8, 10]);
 assert.deepEqual(result.evidencePages, [2, 3, 5, 6, 8, 9, 10]);
 assert.match(result.text, /附代表页：2、5、6、8、10/);
 const empty = await documentOverview({count: 3, read: async page => ({page})});
 assert.deepEqual(empty.images, []);
 assert.deepEqual(empty.evidencePages, []);
 assert.doesNotMatch(empty.text, /附代表页/);
});

test('quick-ask templates are detected and stripped in favor of selection or answer concepts', () => {
 const templates = [
  '请结合讲义上下文，解释这个选区的内容，并给出直观例子。',
  '请把选区内容翻译成中文；如果原文已经是中文，请翻译成英文。保留公式与术语。',
  '请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。',
  '请逐元素解读这张图表/示意图的坐标轴、曲线变化或结构关系，用直观语言总结核心结论。',
  '请将框选内容与本讲义中容易混淆的相关概念做结构化对比辨析（定义、条件、适用场景与典型区别）。',
  '请基于框选区域（第 3 页）出一道中等难度的期末自测题。先只给题目，等我作答后再逐步讲解。',
  '请梳理第 2 页的核心概念，并解释它们之间的关系。',
  'Derive the formula or theorem in the selected region step by step, explaining every symbol, assumption, and boundary condition.',
 ];
 for (const tpl of templates) {
  assert.equal(isQuickAskTemplate(tpl), true, tpl);
 }
 assert.equal(isQuickAskTemplate('为什么矩阵乘法不满足交换律？'), false);

 // Recovers selection text first
 const fromSelection = extractCleanTopic(
  templates[0],
  '雅可比矩阵 $J = \\partial y / \\partial x$ 与多元链式法则',
  '### 推导过程\n详细展开',
  4,
 );
 assert.match(fromSelection, /雅可比矩阵/);
 assert.equal(isQuickAskTemplate(fromSelection), false);

 // Recovers concrete heading/bold concept from answer when selection is image-only
 const fromAnswer = extractCleanTopic(
  templates[2],
  undefined,
  '### 推导过程\n下面我们来分析 **多变量链式法则与雅可比矩阵** 的关系。',
  5,
 );
 assert.equal(fromAnswer, '多变量链式法则与雅可比矩阵');

 // Falls back cleanly when neither selection nor answer exists
 const fallback = extractCleanTopic(templates[2], undefined, undefined, 5);
 assert.equal(fallback, '第 5 页选区概念 · 公式推导');

 // discussionTopic uses extracted concept instead of raw template
 const imageThread = {
  id: 't-img',
  docId: 'd1',
  page: 2,
  image: '/api/study/threads/t-img/image',
  messages: [
   { role: 'user', content: templates[2] },
   { role: 'assistant', content: '### 向量求导与雅可比矩阵\n逐项展开偏导数。' },
  ],
 };
 assert.equal(discussionTopic(imageThread), '向量求导与雅可比矩阵');

 // truncateMarkdownSafe never slices inside LaTeX math spans
 const mathText = `${'前缀说明文字'.repeat(20)}核心不等式为 $f_s > 2 f_{\\max}$ 且必须满足严格大于条件。`;
 const clipped = truncateMarkdownSafe(mathText, 128);
 assert.equal((clipped.match(/\$/g) ?? []).length % 2, 0);
 assert.doesNotMatch(clipped, /\$f_s[^$]*$/);
});
