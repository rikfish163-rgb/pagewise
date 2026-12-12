import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildReview} from '../lib/review-model.ts';

const docs = [
  {id: 'doc-1', name: '小红书广告业务平台.pdf', kind: 'pdf', course: '广告投放'},
  {id: 'doc-2', name: '信号处理.pdf', kind: 'pdf', course: '信号处理'},
];
const threads = [
  {id: 'thread-1', docId: 'doc-1', page: 21, text: '归因窗口', createdAt: 1000, messages: [
    {role: 'user', content: '归因窗口为什么按天设置？', page: 21, createdAt: 1000},
    {role: 'assistant', content: '按天结算便于核对。'},
  ]},
  {id: 'thread-2', docId: 'doc-1', page: 23, text: '出价策略', createdAt: 2000, messages: [
    {role: 'user', content: '出价和预算如何配合？', page: 23, createdAt: 2000},
  ]},
  {id: 'thread-3', docId: 'doc-2', page: 3, text: '卷积', createdAt: 3000, messages: [
    {role: 'user', content: '卷积怎么理解？', page: 3, createdAt: 3000},
    {role: 'assistant', content: '对应频域相乘。'},
  ]},
  {id: 'draft-x', docId: 'doc-1', page: 22, messages: [{role: 'user', content: '未发送草稿'}]},
  {id: 'thread-gone', docId: 'doc-missing', page: 1, messages: [{role: 'user', content: '孤儿'}]},
];
const notes = [
  {id: 'note-1', number: 3, title: '归因笔记', body: '正文', revision: 1, createdAt: 1, updatedAt: 3000,
    sources: [{key: 'thread:thread-1', project: '广告投放', docId: 'doc-1', threadId: 'thread-1', page: 21, available: true}]},
  {id: 'note-2', number: 4, title: '第 23 页笔记', body: '正文', revision: 1, createdAt: 1, updatedAt: 2000,
    sources: [{key: 'document:doc-1', project: '广告投放', docId: 'doc-1', page: 23, available: true}]},
  {id: 'note-3', number: 5, title: '独立笔记', body: '正文', revision: 1, createdAt: 1, updatedAt: 1000, sources: []},
];

test('review groups real answered material by document and page, never by invented chapters', () => {
  const review = buildReview({docs, threads, notes});
  assert.deepEqual(review.documents.map(item => item.doc.id), ['doc-1', 'doc-2']);
  const advertising = review.documents[0];
  assert.deepEqual(advertising.entries.map(entry => entry.page), [21, 23]);
  assert.equal(advertising.entries[0].question, threads[0].messages[0].content);
  assert.equal(advertising.entries[0].answer, threads[0].messages[1].content);
  assert.equal(advertising.entries[1].answer, undefined);
  assert.ok(review.documents.flatMap(item => item.entries).every(entry => entry.threadId !== 'draft-x' && entry.threadId !== 'thread-gone'));
});

test('recall pairs each question with its own answer, pages and notes across skipped and pending replies', () => {
  const thread = {...threads[0], messages: [
    {role:'assistant', content:'Unpaired old reply'},
    {role:'user', content:'First question', page:5},
    {role:'user', content:'Second question', page:12},
    {role:'assistant', content:'Second answer', sources:[
      {docId:'doc-1',page:16}, {docId:'doc-1',page:12}, {docId:'doc-1',page:16},
      {docId:'doc-1',page:24,kind:'answer'}, {docId:'doc-2',page:20},
    ]},
    {role:'user', content:'Third question', page:21},
    {role:'assistant', content:'Third answer'},
    {role:'user', content:'Pending question', page:24},
  ]};
  const entries = buildReview({docs,threads:[thread],notes}).documents[0].entries;
  assert.deepEqual(entries.map(entry => [entry.question,entry.page,entry.answer,entry.sourcePages]), [
    ['First question',5,undefined,[]],
    ['Second question',12,'Second answer',[16,12]],
    ['Third question',21,'Third answer',[]],
    ['Pending question',24,undefined,[]],
  ]);
  assert.equal(new Set(entries.map(entry => entry.key)).size, 4);
  assert.deepEqual(entries.map(entry => entry.noteIds), [[],[],['note-1'],[]]);
});

test('legacy rounds identify the thread start when no per-round page survives', () => {
  const thread = {...threads[0], messages: [
    {role:'user', content:'Old question'}, {role:'assistant', content:'Old answer'},
    {role:'user', content:'With evidence'}, {role:'assistant',content:'Cited answer',sources:[{docId:'doc-1',page:6}]},
  ]};
  const entries = buildReview({docs,threads:[thread],notes:[]}).documents[0].entries;
  assert.deepEqual(entries.map(entry => [entry.question,entry.page,entry.threadStart]), [
    ['With evidence',6,false], ['Old question',21,true],
  ]);
});

test('review links notes on later overview evidence pages of the same document', () => {
  const thread = {...threads[0], messages: [
    {role: 'user', content: '梳理整份讲义'},
    {role: 'assistant', content: '讲义概览', sources: [
      {docId: 'doc-1', kind: 'overview', page: 2, pages: [2, 7, 23]},
      {docId: 'doc-1', kind: 'selection', page: 7, text: '选段'},
      {docId: 'doc-1', kind: 'answer', page: 21, answerIndex: 0},
      {docId: 'doc-2', kind: 'overview', page: 4, pages: [4, 6]},
    ]},
  ]};
  const [entry] = buildReview({docs, threads: [thread], notes}).documents[0].entries;
  assert.deepEqual(entry.sourcePages, [2, 7, 23]);
  assert.equal(entry.page, 2);
  assert.deepEqual(entry.noteIds, ['note-2']);
});

test('independent notes survive an empty library and multi-project notes use the selected project source', () => {
  const shared = {...notes[0],sources:[...notes[0].sources,{key:'other',project:'B',docId:'doc-b',page:8,available:true}]};
  assert.deepEqual(buildReview({docs:[],threads:[],notes:[notes[2]]}).notes.map(item=>item.note.id), ['note-3']);
  const scoped = buildReview({docs:[],threads:[],notes:[shared,notes[2]],project:'B'});
  assert.deepEqual(scoped.notes.map(item=>[item.note.id,item.project,item.page]), [['note-1','B',8]]);
});

test('notes attach to the page or discussion they actually came from', () => {
  const review = buildReview({docs, threads, notes});
  const [attribution, pricing] = review.documents[0].entries;
  assert.deepEqual(attribution.noteIds, ['note-1']);
  assert.deepEqual(pricing.noteIds, ['note-2']);
  const note = review.notes.find(item => item.note.id === 'note-1');
  assert.equal(note?.docId, 'doc-1');
  assert.equal(note?.page, 21);
  assert.equal(note?.threadId, 'thread-1');
  assert.equal(note?.project, '广告投放');
  assert.equal(review.notes.find(item => item.note.id === 'note-3')?.docId, undefined);
});

test('review counts only real material and stays empty without saved work', () => {
  assert.equal(buildReview({docs: [], threads: [], notes: []}).total, 0);
  const review = buildReview({docs, threads, notes});
  assert.equal(review.total, 3 + 3);
  const unsaved = buildReview({docs, threads: threads.filter(thread => thread.id.startsWith('draft-')), notes: []});
  assert.deepEqual(unsaved.documents, []);
  assert.equal(unsaved.total, 0);
});

test('review entries preserve selectionText, cropped image, rect, and clean topic for quick-ask threads', () => {
  const imageThread = {
    id: 'thread-img',
    docId: 'doc-2',
    page: 5,
    text: '奈奎斯特采样条件 $f_s > 2 f_{\\max}$',
    image: '/api/study/threads/thread-img/image',
    rect: [0.12, 0.25, 0.6, 0.2],
    createdAt: 4000,
    messages: [
      {role: 'user', content: '请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。', page: 5},
      {role: 'assistant', content: '### 奈奎斯特采样定理\n采样率需大于最高频率的两倍。'},
    ],
  };
  const review = buildReview({docs, threads: [imageThread], notes: []});
  const [entry] = review.documents[0].entries;
  assert.equal(entry.selectionText, '奈奎斯特采样条件 $f_s > 2 f_{\\max}$');
  assert.equal(entry.image, '/api/study/threads/thread-img/image');
  assert.deepEqual(entry.rect, [0.12, 0.25, 0.6, 0.2]);
  assert.match(entry.topic, /奈奎斯特采样条件/);
});
