import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  appendNoteBody, noteSaveChoiceLabel, noteSaveScopeLabel, noteSaveSources, notebookInsertMode, notebookInsertRequest,
} from '../lib/notebook-model.ts';
import { parseNoteSynthesisOutput, synthesizeNoteDeterministic } from '../lib/note-synthesis.ts';

const note = {id: 'note-3', number: 3, title: '卷积与频谱', body: '已有正文', revision: 2, sources: [], createdAt: 1, updatedAt: 2};

test('the 50-source limit counts distinct page links, preserving their first-seen order', () => {
  const thread = {project: '信号处理', docId: 'doc-1', threadId: 'thread-1'};
  const pages = Array.from({length: 50}, (_, index) => ({...thread, page: index + 1}));
  assert.deepEqual(noteSaveSources([pages[0], {...pages[0]}, ...pages.slice(1), {...pages[1]}]), pages);
  assert.deepEqual(noteSaveSources([thread, pages[0], thread]), [thread, pages[0]]);
  assert.deepEqual(noteSaveSources([]), []);
});

test('a long answer or document excerpt retains its unpaged scope and all unrelated sources', () => {
  const doc = {project: '信号处理', docId: 'doc-1'};
  for (const scope of [doc, {...doc, threadId: 'thread-1'}]) {
    const pages = Array.from({length: 51}, (_, index) => Object.freeze({...scope, page: index + 1}));
    assert.deepEqual(noteSaveSources(pages), [scope]);
    const otherThread = {...doc, threadId: 'thread-2', page: 2};
    const otherDoc = {...doc, docId: 'doc-2', page: 2};
    const project = {project: '数学'};
    const inputs = [project, pages[0], otherThread, ...pages.slice(1), scope, otherDoc];
    const compact = noteSaveSources(inputs);
    assert.deepEqual(compact, [project, scope, otherThread, otherDoc]);
    assert.ok(!('page' in compact[1]));
    assert.deepEqual(noteSaveSources(compact), compact);
  }
});

test('compacting only as many discussions as needed gives reordered retries the same sources', () => {
  const pages = threadId => Array.from({length: 26}, (_, index) => ({
    project: '信号处理', docId: 'doc-1', threadId, page: index + 1,
  }));
  const inputs = [...pages('A'), ...pages('B')];
  const compact = noteSaveSources(inputs);
  assert.equal(compact.length, 27);
  assert.equal(compact.filter(source => source.page === undefined).length, 1);
  assert.equal(new Set(compact.map(source => source.threadId)).size, 2);
  assert.deepEqual(new Set(noteSaveSources([...inputs].reverse())), new Set(compact));
});

test('an existing thread-only link and its pages compact to one link with the known document', () => {
  const thread = {project: '数学', threadId: 'discussion'};
  const scope = {...thread, docId: 'book'};
  const other = {project: '数学', docId: 'other-book', page: 3};
  const pages = Array.from({length: 50}, (_, index) => ({...scope, page: index + 1}));
  assert.deepEqual(noteSaveSources([thread, other, ...pages]), [scope, other]);

  const threadPages = pages.map(({page}) => ({...thread, page}));
  const inputs = [thread, ...threadPages, pages[0]];
  assert.deepEqual(noteSaveSources(inputs), [scope]);
  assert.deepEqual(noteSaveSources([...inputs].reverse()), [scope]);
});

test('distinct sources that cannot fit remain available for the backend limit error', () => {
  const docs = Array.from({length: 51}, (_, index) => ({project: '数学', docId: `book-${index}`, page: 4}));
  assert.deepEqual(noteSaveSources(docs), docs);
  const mixed = [...docs, {...docs[0], page: 6}];
  assert.deepEqual(noteSaveSources(mixed), mixed);
  const conflicting = docs.map((doc, index) => ({...doc, threadId: 'discussion', page: index + 1}));
  assert.deepEqual(noteSaveSources(conflicting), conflicting);
});

test('appending keeps the existing note text and separates the new block', () => {
  assert.equal(appendNoteBody('已有正文', '## 第 21 页\n\n> 新摘录'), '已有正文\n\n## 第 21 页\n\n> 新摘录');
  assert.equal(appendNoteBody('已有正文\n\n', '新内容'), '已有正文\n\n新内容');
  assert.equal(appendNoteBody('', '第一条内容'), '第一条内容');
  assert.equal(appendNoteBody('   ', '第一条内容'), '第一条内容');
  assert.equal(appendNoteBody('已有正文', ''), '已有正文');
  // Existing trailing newlines are content, not noise; only the gap is filled.
  assert.equal(appendNoteBody('已有正文\n', '新内容'), '已有正文\n\n新内容');
  assert.equal(appendNoteBody('已有正文\n\n\n', '新内容'), '已有正文\n\n\n新内容');
});

test('save choices name the real target note and scope', () => {
  const intent = {kind: 'answer', title: '卷积为什么对应相乘', text: '回答', sources: [{project: '信号处理', page: 21}]};
  assert.equal(noteSaveScopeLabel(intent), '一轮回答');
  assert.equal(noteSaveScopeLabel({...intent, kind: 'selection'}), '所选文字');
  assert.equal(noteSaveScopeLabel({...intent, kind: 'discussion'}), '整段讨论');
  assert.equal(noteSaveChoiceLabel({mode: 'create'}, [note]), '新建笔记');
  assert.equal(noteSaveChoiceLabel({mode: 'append', noteId: 'note-3'}, [note]), '追加到 #003 · 卷积与频谱');
  // A note deleted in another window must not be presented as a valid target.
  assert.equal(noteSaveChoiceLabel({mode: 'append', noteId: 'missing'}, [note]), '追加到已删除的笔记');
});

test('old inserts without a mode still create, append never sends a whole body', () => {
  const base = {id: 7, noteId: 'note-3', title: '摘录', text: '新内容', sources: [{project: '信号处理', page: 21}]};
  assert.equal(notebookInsertMode(base), 'create');
  const insert = {...base, mode: 'append', requestId: 'request-b'};
  assert.equal(notebookInsertMode(insert), 'append');
  assert.deepEqual(notebookInsertRequest(base), {
    path: '', body: {id: 'note-3', title: '摘录', body: '新内容', sources: [{project: '信号处理', page: 21}]},
  });
  const append = notebookInsertRequest(insert);
  assert.equal(append.path, '/note-3');
  assert.deepEqual(append.body, {mode: 'append', text: '新内容', sources: [{project: '信号处理', page: 21}], requestId: 'request-b'});
  assert.ok(!('body' in append.body), 'append must not send a replacement body');
  assert.ok(!('title' in append.body), 'append must not rename the target note');
});

test('P1-3: synthesized note tags exclude English stop-words while keeping genuine domain terms', () => {
  const input = {
    project: 'Matrix Calculus',
    rawText: [
      'Introduction: Most people find matrix calculus tricky. Pick a simple example first.',
      'Well, Using the Jacobian and Hessian matrices with SVD makes backpropagation clear.',
      'However, Consider this Summary and Overview for each step from the lecture.',
    ].join('\n'),
    sources: [{ project: 'Matrix Calculus', page: 1 }],
  };
  const draft = synthesizeNoteDeterministic(input);
  for (const banned of ['Most', 'Pick', 'Well', 'Introduction', 'Using', 'However', 'Consider', 'Summary', 'Overview']) {
    assert.ok(!draft.tags.includes(banned), `stop-word ${banned} must not appear in tags: ${draft.tags.join(', ')}`);
  }
  assert.ok(draft.tags.includes('Jacobian') || draft.tags.includes('Hessian') || draft.tags.includes('SVD'));

  // AI-returned stop-word tags are also stripped during parsing
  const parsed = parseNoteSynthesisOutput(JSON.stringify({
    title: 'Jacobian Summary',
    summary: 'Jacobian matrix derivatives.',
    tags: ['Most', 'Pick', 'Well', 'Introduction', 'Jacobian', 'SVD'],
    body: '## 核心要点\n\n- Jacobian matrix $\\frac{\\partial y_i}{\\partial x_j}$',
  }), input);
  for (const banned of ['Most', 'Pick', 'Well', 'Introduction']) {
    assert.ok(!parsed.tags.includes(banned), `AI stop-word ${banned} must be filtered`);
  }
  assert.ok(parsed.tags.includes('Jacobian'));
  assert.ok(parsed.tags.includes('SVD'));
});
