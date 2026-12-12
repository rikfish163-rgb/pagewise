import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answerQuotePage, draftStorageKey, emptyDraftBook, parseDraftBook, restoreAnswerCitation, saveDraft, removeDraft, draftsForDoc, draftForThread,
} from '../lib/workspace-drafts.ts';
import { parseWorkspaceRoute, workspaceReaderStart, workspaceRouteUrl } from '../lib/workspace-route.ts';
import { pickDocumentDraftTarget, resolveQuestionSourcePage } from '../lib/workspace-sources.ts';

const draft={
  docId:'doc-a',threadId:'draft-1',text:'我还没想明白的问题',
  selection:{page:3,text:'傅里叶变换'},
  citations:[{page:3,text:'傅里叶变换',kind:'selection'},{page:5,text:'频谱图',kind:'page'}],
  omitPrimary:false,omitImage:false,imageLost:false,updatedAt:10,
};

test('drafts are namespaced by account, so two accounts never share unsent text',()=>{
  assert.notEqual(draftStorageKey('alice'),draftStorageKey('bob'));
  assert.match(draftStorageKey('alice'),/^pagewise:drafts:v1:/);
  assert.ok(!draftStorageKey('alice').includes('cookie'));
});

test('a stored draft keeps text, selection, pages and an explicit image limitation',()=>{
  const book=saveDraft(emptyDraftBook(),{...draft,imageLost:true});
  const parsed=parseDraftBook(JSON.stringify(book));
  assert.deepEqual(draftForThread(parsed,'draft-1'),{...draft,imageLost:true});
  assert.deepEqual(draftsForDoc(parsed,'doc-a').map(item=>item.threadId),['draft-1']);
  assert.deepEqual(draftsForDoc(parsed,'doc-b'),[]);
});

test('answer quotations survive a draft round trip with their full text and original message index',()=>{
  const quote='引自讲解：'+'相邻采样点'.repeat(1000);
  const citation={kind:'answer',page:2,answerIndex:3,text:quote};
  const stored=saveDraft(emptyDraftBook(),{...draft,citations:[citation]});
  assert.deepEqual(draftForThread(parseDraftBook(JSON.stringify(stored)),draft.threadId).citations,[citation]);
});

test('a document selection cannot inherit a message index, and an invalid answer index leaves its quote readable',()=>{
  const source={page:2,text:'同一段摘录'};
  const citations=[{...source,kind:'selection',answerIndex:1},{...source,kind:'answer',answerIndex:-1}];
  const result=draftForThread(saveDraft(emptyDraftBook(),{...draft,citations}),draft.threadId);
  assert.deepEqual(result.citations,[{...source,kind:'selection'},{...source,kind:'answer'}]);
});

test('a legacy quote resolves against the original answer in this discussion, including formatted text',()=>{
  const thread={docId:'doc-a',page:1,messages:[
    {role:'user',page:1,content:'第一次提问'}, {role:'assistant',content:'相邻采样点。'},
    {role:'user',page:2,content:'第二轮'}, {role:'assistant',content:'讨论**相邻**采样点。',sources:[{docId:'doc-a',page:4}]},
  ]};
  const old={kind:'selection',page:3,text:'引自讲解：讨论相邻采样点。'};
  assert.deepEqual(restoreAnswerCitation(old,thread),{...old,kind:'answer',page:2,answerIndex:3});
  assert.equal(restoreAnswerCitation({...old,rect:[0,0,1,1]},thread).kind,'selection');
  assert.equal(restoreAnswerCitation({...old,text:'引自讲解：讲义本身的文字'},thread).kind,'selection');
  const repeated={...old,text:'引自讲解：相邻采样点。'};
  assert.deepEqual(restoreAnswerCitation(repeated,thread),{...repeated,kind:'answer'});
  assert.equal(restoreAnswerCitation({...repeated,kind:'answer'},thread,3).answerIndex,1);
  assert.equal(restoreAnswerCitation({...old,kind:'answer',answerIndex:2},thread).answerIndex,undefined);
  assert.equal(restoreAnswerCitation({...old,kind:'answer',answerIndex:3},thread,3).answerIndex,undefined);
});

test('when a legacy question has no page, its answer uses its own document evidence or the discussion start',()=>{
  const thread={docId:'doc-a',page:1,messages:[
    {role:'user',content:'怎样判断？'},
    {role:'assistant',sources:[{docId:'doc-a',kind:'answer',page:8},{docId:'doc-b',page:7},{docId:'doc-a',page:2}]},
    {role:'user',content:'继续'}, {role:'assistant',content:'没有来源信息'},
  ]};
  assert.equal(answerQuotePage(thread,1),2);
  assert.equal(answerQuotePage(thread,3),1);
});

test('image data URLs and credentials never enter draft storage',()=>{
  const raw=JSON.stringify({version:1,drafts:{
    'draft-1':{...draft,selection:{page:3,image:'data:image/png;base64,secret'},citations:[
      {page:3,text:'x',image:'data:image/png;base64,secret'},
    ],token:'session-secret'},
  }});
  const parsed=parseDraftBook(raw);
  const stored=JSON.stringify(parsed);
  assert.ok(!stored.includes('base64'));
  assert.ok(!stored.includes('session-secret'));
  assert.deepEqual(draftForThread(parsed,'draft-1').selection,{page:3});
  assert.deepEqual(draftForThread(parsed,'draft-1').citations,[]);
});

test('drafts already saved with stripped attachments still warn after reopening and editing',()=>{
  const stored={...draft,citations:[draft.citations[0],{page:3,text:'截图',kind:'attachment'}]};
  const parsed=parseDraftBook(JSON.stringify({version:1,drafts:{'draft-1':stored}}));
  const restored=draftForThread(parsed,'draft-1');
  assert.equal(restored.imageLost,true);
  assert.deepEqual(restored.citations,[draft.citations[0]]);
  const edited=saveDraft(parsed,{...restored,text:'修改后的问题'});
  assert.equal(draftForThread(edited,'draft-1').imageLost,true);
});

test('a removed primary image does not leave a missing-image warning',()=>{
  const book=saveDraft(emptyDraftBook(),{
    ...draft,omitImage:true,selection:{page:3,image:'data:image/png;base64,removed'},
  });
  assert.equal(draftForThread(book,'draft-1').imageLost,false);
});

test('malformed drafts and empty drafts are discarded instead of resurrecting stale state',()=>{
  assert.deepEqual(parseDraftBook('not json'),emptyDraftBook());
  assert.deepEqual(parseDraftBook(null),emptyDraftBook());
  assert.deepEqual(parseDraftBook(JSON.stringify({version:2,drafts:{}})),emptyDraftBook());
  const empty=saveDraft(emptyDraftBook(),{...draft,text:'  ',citations:[],selection:undefined});
  assert.deepEqual(empty.drafts,{});
  const removed=removeDraft(saveDraft(emptyDraftBook(),draft),'draft-1');
  assert.deepEqual(removed.drafts,{});
});

test('newer drafts sort first and drafts from another document stay separate',()=>{
  let book=saveDraft(emptyDraftBook(),{...draft,updatedAt:5});
  book=saveDraft(book,{...draft,threadId:'draft-2',updatedAt:9});
  book=saveDraft(book,{...draft,threadId:'draft-3',docId:'doc-b',updatedAt:7});
  assert.deepEqual(draftsForDoc(book,'doc-a').map(item=>item.threadId),['draft-2','draft-1']);
});

test('discarding a follow-up survives autosave of its original discussion and a reload',()=>{
  const history={...draft,threadId:'sent-thread',selection:{page:3,text:'已发送的原始选区'}};
  const otherDoc={...draft,docId:'doc-b',threadId:'draft-other-doc'};
  const original=saveDraft(saveDraft(saveDraft(emptyDraftBook(),draft),otherDoc),history);
  const discarded=removeDraft(original,history.threadId);
  const revisited=saveDraft(discarded,{...history,text:'',citations:[]});
  const restored=parseDraftBook(JSON.stringify(revisited));
  assert.equal(draftForThread(restored,history.threadId),undefined);
  assert.deepEqual(draftForThread(restored,draft.threadId),draft);
  assert.deepEqual(draftForThread(restored,otherDoc.threadId),otherDoc);
  assert.deepEqual(draftForThread(original,history.threadId),history);
});

test('a local selection, missing screenshot or quoted answer can be the only unsent material',()=>{
  const local={...draft,text:'',citations:[]};
  const quote={kind:'answer',page:2,answerIndex:1,text:'引自讲解：一个回答'};
  for(const item of [local,{...local,selection:{page:2},imageLost:true},
    {...local,threadId:'sent-thread',citations:[quote]}]){
    const book=saveDraft(emptyDraftBook(),item);
    assert.deepEqual(draftForThread(parseDraftBook(JSON.stringify(book)),item.threadId),item);
  }
  const cleared=saveDraft(saveDraft(emptyDraftBook(),local),{...local,omitPrimary:true});
  assert.equal(draftForThread(cleared,local.threadId),undefined);
});

test('the reader route keeps document, discussion and page across reload and copy',()=>{
  const route=parseWorkspaceRoute('?document=doc-a&discussion=t-1&page=7');
  assert.deepEqual(route,{document:'doc-a',discussion:'t-1',page:7});
  const url=workspaceRouteUrl({pathname:'/',hash:'#reader'},route);
  assert.match(url,/document=doc-a/);
  assert.match(url,/thread=t-1/);
  assert.match(url,/page=7/);
  assert.equal(parseWorkspaceRoute(url.split('?')[1]).page,7);
});

test('reloading a saved page resumes its anchor while opening its link starts at the page top',()=>{
  assert.deepEqual(workspaceReaderStart(7,7,'reload'),{page:7,resume:true});
  assert.deepEqual(workspaceReaderStart(7,7,'navigate'),{page:7,resume:false});
  assert.deepEqual(workspaceReaderStart(7,4,'reload'),{page:7,resume:false});
  assert.deepEqual(workspaceReaderStart(undefined,7,'navigate'),{page:7,resume:true});
});

test('invalid or hostile route values are ignored, not copied into the reader',()=>{
  assert.deepEqual(parseWorkspaceRoute('?document=&page=0'),{});
  assert.deepEqual(parseWorkspaceRoute('?page=1.5&document='+encodeURIComponent('x'.repeat(120))),{});
  assert.deepEqual(parseWorkspaceRoute('?document=doc-a&discussion='+encodeURIComponent('<script>')),{document:'doc-a'});
});

test('home and notebook URLs drop stale reader document, discussion and page parameters',()=>{
  const selected={document:'sample',discussion:'old',page:2};
  for(const hash of ['#home','#notebook'])assert.equal(workspaceRouteUrl({pathname:'/',hash},selected),'/'+hash);
  assert.equal(workspaceRouteUrl({pathname:'/',hash:'#reader'},selected),'/?document=sample&page=2&thread=old#reader');
});

test('resolveQuestionSourcePage binds to active page or selection instead of stale draft page',()=>{
  // Stale empty draft from page 3 while user asks on page 2
  assert.equal(resolveQuestionSourcePage({
    plannedPages:[2],
    hasPrimary:false,
    primaryPage:3,
    citations:[],
    activePage:2,
  }),2);

  // Stale draft from page 3 where primary was removed and user added citation on page 2
  assert.equal(resolveQuestionSourcePage({
    plannedPages:[],
    hasPrimary:false,
    primaryPage:3,
    citations:[{page:2,kind:'selection'}],
    activePage:2,
  }),2);

  // Active primary selection on page 2 stays anchored to page 2 even if user scrolled elsewhere
  assert.equal(resolveQuestionSourcePage({
    plannedPages:[],
    hasPrimary:true,
    primaryPage:2,
    citations:[],
    activePage:5,
  }),2);

  // Follow-up turn with new page-4 citation uses page 4 rather than Turn 0 primary page 1
  assert.equal(resolveQuestionSourcePage({
    plannedPages:[],
    hasPrimary:true,
    primaryPage:1,
    citations:[{page:4,kind:'selection'}],
    activePage:4,
    isFollowUp:true,
  }),4);
});

test('pickDocumentDraftTarget prioritizes the latest unsent draft over older empty server threads',()=>{
  const oldEmptyServerThread={id:'server-old',docId:'doc-a',messages:[],text:'旧的空线程'};
  const figureCardThread={id:'server-fig',docId:'doc-a',messages:[],image:'/api/study/threads/server-fig/image'};
  const storedLatest={threadId:'draft-latest',updatedAt:200};
  const storedOlder={threadId:'draft-older',updatedAt:100};

  assert.deepEqual(pickDocumentDraftTarget({
    docId:'doc-a',
    storedDrafts:[storedLatest,storedOlder],
    threads:[oldEmptyServerThread,figureCardThread],
  }),{kind:'stored',draft:storedLatest});

  // Without stored drafts, do NOT resurrect old server-backed empty threads that have no active composer input
  assert.deepEqual(pickDocumentDraftTarget({
    docId:'doc-a',
    storedDrafts:[],
    threads:[oldEmptyServerThread,figureCardThread],
  }),{kind:'new'});

  // Live in-memory draft crop is still preferred over creating a blank draft
  const liveMemoryDraft={id:'draft-live',docId:'doc-a',messages:[],image:'data:image/png;base64,YQ=='};
  assert.deepEqual(pickDocumentDraftTarget({
    docId:'doc-a',
    storedDrafts:[],
    threads:[oldEmptyServerThread,liveMemoryDraft],
  }),{kind:'memory',threadId:'draft-live'});
});
