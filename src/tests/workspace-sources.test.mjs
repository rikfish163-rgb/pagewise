import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import { sanitizeMessageSources, messageSources, sourceKey, citationFeedback, citationLimitFeedback, selectionSources, MAX_MESSAGE_SOURCES } from '../lib/workspace-sources.ts';
import { roundSourceLines } from '../lib/workspace-notes.ts';
import { STUDY_SHORTCUTS } from '../lib/shortcuts-model.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();
const { containsFormula } = await import('../components/Reader.tsx');

const doc='doc-a';
const valid=[
  {docId:doc,page:3,text:'傅里叶变换的定义',kind:'selection'},
  {docId:doc,page:5,text:'频谱图',rect:[0.1,0.2,0.3,0.4],kind:'attachment'},
];

test('server-shaped sources accept only the owning document, real pages and bounded text',()=>{
  assert.deepEqual(sanitizeMessageSources(valid,doc),valid);
  assert.deepEqual(sanitizeMessageSources([],doc),[]);
  assert.equal(sanitizeMessageSources(undefined,doc),null);
  assert.equal(sanitizeMessageSources([{docId:'other',page:1}],doc),null);
  assert.equal(sanitizeMessageSources([{docId:doc,page:0}],doc),null);
  assert.equal(sanitizeMessageSources([{docId:doc,page:1.5}],doc),null);
  assert.equal(sanitizeMessageSources([{docId:doc,page:1,text:'x'.repeat(701)}],doc),null);
  assert.equal(sanitizeMessageSources([{docId:doc,page:1,rect:[1,2,3]}],doc),null);
  assert.equal(sanitizeMessageSources([{docId:doc,page:1,kind:'invented'}],doc),null);
  assert.equal(sanitizeMessageSources(Array.from({length:MAX_MESSAGE_SOURCES+1},(_,i)=>({docId:doc,page:i+1})),doc),null);
});

test('duplicate evidence collapses without inventing pages',()=>{
  const sources=sanitizeMessageSources([valid[0],{...valid[0]},valid[1]],doc);
  assert.equal(sources.length,2);
  assert.deepEqual(sources.map(source=>source.page),[3,5]);
});

test('a compact overview has its own slot alongside twelve manual sources', () => {
  const manual = Array.from({length: 12}, (_, index) => ({docId: doc, kind: 'selection', page: index + 1}));
  const pages = Array.from({length: 120}, (_, index) => index * 2 + 1);
  const overview = {docId: doc, kind: 'overview', page: 1, pages};
  const round = [...manual, overview];
  assert.deepEqual(sanitizeMessageSources(round, doc), round);
  assert.deepEqual(selectionSources([...manual, {page: 13}, overview], doc), round);
  const short = {docId: doc, kind: 'overview', page: 2, pages: [2, 4, 9]};
  assert.deepEqual(sanitizeMessageSources([{...short, pages: [2, 4, 2, 9]}], doc), [short]);
  assert.equal(sanitizeMessageSources([...round, {docId: doc, page: 13}], doc), null);
  assert.equal(sanitizeMessageSources([overview, short], doc), null);
});

test('an overview requires bounded real pages from its own document and the first evidence page as anchor', () => {
  const overview = {docId: doc, kind: 'overview', page: 2, pages: [2, 6]};
  for (const pages of [undefined, null, '2,6', [], [6, 2], [2, 0], [2, -1], [2, 1.2], [2, '6'],
    [2, null], [2, 100001], [2, Number.MAX_SAFE_INTEGER + 1], Array.from({length: 121}, (_, i) => i + 2)]) {
    assert.equal(sanitizeMessageSources([{...overview, pages}], doc), null);
  }
  assert.equal(sanitizeMessageSources([{...overview, docId: 'other'}], doc), null);
  assert.equal(sanitizeMessageSources([{...overview, kind: 'page'}], doc), null);
  assert.equal(sanitizeMessageSources([{...overview, text: 'unattributed quote'}], doc), null);
  assert.equal(sanitizeMessageSources([{...overview, answerIndex: 0}], doc), null);
});

test('identical quotes on one page keep their original answer message indexes', () => {
  const legacy = {docId: doc, page: 5, kind: 'answer', text: '相同的解释'};
  const first = {...legacy, answerIndex: 0};
  const later = {...legacy, answerIndex: 3};
  const sources = [first, first, later, legacy];
  assert.notEqual(sourceKey(first), sourceKey(later));
  assert.notEqual(sourceKey(first), sourceKey(legacy));
  assert.deepEqual(sanitizeMessageSources(sources, doc), [first, later, legacy]);
  assert.deepEqual(selectionSources(sources, doc), [first, later, legacy]);
  assert.deepEqual(selectionSources([{page: 5, text: legacy.text, answerIndex: 0}], doc, 'answer'), [first]);
  for (const answerIndex of [-1, 1.5, '0', null, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(sanitizeMessageSources([{...legacy, answerIndex}], doc), null);
  }
  assert.equal(sanitizeMessageSources([{...first, kind: 'page'}], doc), null);
});

test('an answer without stored sources falls back to its own page, never another round',()=>{
  assert.deepEqual(messageSources({sources:valid},doc,9),valid);
  assert.deepEqual(messageSources({},doc,4),[{docId:doc,page:4}]);
  assert.deepEqual(messageSources({},doc,undefined),[]);
  assert.deepEqual(messageSources({sources:[]},doc,4),[{docId:doc,page:4}]);
});

test('stored overview evidence expands to the same real page links in the answer and its note', () => {
  const pageSource = page => ({docId: doc, kind: 'page', page});
  const selection = {docId: doc, kind: 'selection', page: 5, text: '选段'};
  const overview = {docId: doc, kind: 'overview', page: 2, pages: [2, 5, 11]};
  const message = {role: 'assistant', content: '概览', sources: [selection, overview, pageSource(5)]};
  assert.deepEqual(messageSources(message, doc, 99), [selection, pageSource(2), pageSource(5), pageSource(11)]);
  const links = roundSourceLines(message, doc, 99, page => `[[p${page}]]`).join('\n').match(/\[\[p\d+\]\]/g);
  assert.deepEqual(links, ['[[p5]]', '[[p2]]', '[[p5]]', '[[p11]]']);
  const pages = Array.from({length: 120}, (_, index) => index * 2 + 1);
  assert.deepEqual(messageSources({sources: [{...overview, page: 1, pages}]}, doc), pages.map(pageSource));
});

test('a bad or foreign stored overview produces no page link and keeps independently valid evidence', () => {
  const bad = {docId: doc, kind: 'overview', page: 1, pages: [1, 0]};
  const foreign = {docId: 'other', kind: 'overview', page: 8, pages: [8, 9]};
  assert.deepEqual(messageSources({sources: [bad, foreign]}, doc, 99), []);
  assert.deepEqual(messageSources({sources: [bad, valid[0], foreign]}, doc, 99), [valid[0]]);
});

test('an oversized stored round cannot expand multiple overviews or extra manual links', () => {
  const first = {docId: doc, kind: 'overview', page: 1, pages: [1, 2]};
  const second = {...first, page: 8, pages: [8, 9]};
  assert.deepEqual(messageSources({sources: [first, second]}, doc, 99), []);
  const excess = Array.from({length: 13}, (_, index) => ({docId: doc, kind: 'page', page: index + 1}));
  assert.deepEqual(messageSources({sources: excess}, doc, 99), []);
});

test('answer evidence records pages and text but never image data URLs',()=>{
  const sources=selectionSources([
    {page:1,text:'  选区原文  ',kind:'selection'},
    {page:2,image:'data:image/png;base64,secret',rect:[0,0,1,1]},
    {page:1,text:'选区原文'},
  ],doc,'selection');
  assert.deepEqual(sources,[
    {docId:doc,page:1,text:'选区原文',kind:'selection'},
    {docId:doc,page:2,rect:[0,0,1,1],kind:'selection'},
  ]);
  assert.ok(!JSON.stringify(sources).includes('base64'));
  assert.equal(selectionSources(Array.from({length:20},(_,i)=>({page:i+1,text:`p${i}`})),doc).length,MAX_MESSAGE_SOURCES);
});

test('one answer keeps each source kind even when several sources share a page',()=>{
  const sources=selectionSources([
    {page:1, kind:'selection', text:'原文'},
    {page:2, kind:'attachment', rect:[0,0,1,1]},
    {page:1, kind:'answer', text:'原文'},
    {page:2},
  ],doc);
  assert.deepEqual(sources,[
    {docId:doc, page:1, kind:'selection', text:'原文'},
    {docId:doc, page:2, kind:'attachment', rect:[0,0,1,1]},
    {docId:doc, page:1, kind:'answer', text:'原文'},
    {docId:doc, page:2, kind:'page'},
  ]);
  assert.deepEqual(selectionSources([{page:1}, {page:2,kind:'page'}],doc,'selection'),[
    {docId:doc, page:1, kind:'selection'},
    {docId:doc, page:2, kind:'page'},
  ]);
});

test('adding a citation reports what changed and when the limit is reached',()=>{
  assert.match(citationFeedback(2,5),/已添加 2 个引用/);
  assert.match(citationFeedback(2,5),/共 5 个/);
  assert.match(citationFeedback(2,5),/12/);
  assert.match(citationLimitFeedback(),/最多 12 个引用/);
  assert.match(citationLimitFeedback(),/移除/);
});

test('containsFormula rejects plain English prose like Matrix titles and accepts real math expressions',()=>{
  for(const prose of [
    'The Matrix Calculus You Need For Deep Learning',
    'Matrix',
    'Jacobian',
    'A single sentence about costs.',
    'user_profile_name',
  ]){
    assert.equal(containsFormula(prose),false,prose);
  }
  for(const expr of [
    '∂y/∂x = 2x',
    'f(x) = sin(x)',
    'a=b',
    'x^2 + 1',
    'cos² θ',
    '\\frac{1}{2}',
    '∑n',
    '∫x',
    '√2',
    'f_s > 2 f_max',
  ]){
    assert.equal(containsFormula(expr),true,expr);
  }
});

test('STUDY_SHORTCUTS documents reader zoom shortcuts',()=>{
  const ids=STUDY_SHORTCUTS.map(item=>item.id);
  assert.ok(ids.includes('reader-zoom-in'));
  assert.ok(ids.includes('reader-zoom-out'));
  assert.ok(ids.includes('reader-zoom-reset'));
});
