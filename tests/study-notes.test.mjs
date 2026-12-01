import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {handleStudy} from '../server/study-service.ts';
import {legacyNoteId} from '../server/study-notes.ts';
import {matchingNotes, noteNumber, noteSaveSources} from '../lib/notebook-model.ts';
import {applyMigrations} from './sqlite-migrations.mjs';

function setup({legacy} = {}) {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  applyMigrations(sql, {to: 7});
  if (legacy) {
    sql.exec('CREATE TABLE notebooks(owner TEXT PRIMARY KEY,body TEXT NOT NULL,revision INTEGER NOT NULL)');
    sql.prepare('INSERT INTO notebooks VALUES(?,?,?)').run('alice', legacy.body, legacy.revision);
  }
  applyMigrations(sql, {from: 7});
  const db = {
    prepare(query) {
      let values = [];
      return {
        bind(...bindings) {values = bindings; return this;},
        async all() {return {results: sql.prepare(query).all(...values)};},
        async first() {return sql.prepare(query).get(...values) ?? null;},
        async run() {return sql.prepare(query).run(...values);},
      };
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {sql.exec('ROLLBACK'); throw error;}
    },
  };
  const ctx = {db, owner: 'alice', bucket: {async delete() {}}, async answer() {throw Error('Notes must not invoke a model');}};
  const req = async (path, method = 'GET', value) => {
    const response = await handleStudy(new Request(`https://test/api/study/${path}`, {
      method, ...(value === undefined ? {} : {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value)}),
    }), path.split('/'), ctx);
    return {status: response.status, data: await response.json(), cache: response.headers.get('cache-control')};
  };
  const doc = (project = '信号处理') => {
    const id = crypto.randomUUID();
    sql.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?,?)').run(id, ctx.owner, `${project}.pdf`, 'pdf', project, id, 1);
    return id;
  };
  const thread = docId => {
    const id = crypto.randomUUID();
    sql.prepare('INSERT INTO threads(id,owner,doc_id,page,selection_text,messages,refs,created) VALUES(?,?,?,?,?,?,?,?)')
      .run(id, ctx.owner, docId, 3, '卷积与频谱', '[{"role":"user","content":"如何理解卷积？"}]', '[]', 1);
    return id;
  };
  const create = value => req('notes', 'POST', {id: crypto.randomUUID(), title: '卷积笔记', body: '卷积对应频谱相乘。', sources: [], ...value});
  const save = (note, value = {}) => req(`notes/${note.id}`, 'POST', {
    number: note.number, title: note.title, body: note.body, sources: note.sources,
    revision: note.revision, requestId: crypto.randomUUID(), ...value,
  });
  const append = (note, text, value = {}) => req(`notes/${note.id}`, 'POST', {
    mode: 'append', text, requestId: crypto.randomUUID(), ...value,
  });
  return {sql, ctx, req, doc, thread, create, save, append};
}

test('numbered notes connect discussions across projects and remain owner scoped', async () => {
  const s = setup();
  const a = s.doc(), ta = s.thread(a), b = s.doc('数学'), tb = s.thread(b);
  const first = (await s.create({sources: [{project: '信号处理', docId: a, threadId: ta}]})).data.note;
  const second = (await s.create({title: '傅里叶笔记'})).data.note;
  assert.equal(first.number, 1); assert.equal(second.number, 2);
  const updated = await s.save(first, {sources: [
    ...first.sources, {project: '数学', docId: b, threadId: tb, documentName: '伪造名称'},
  ]});
  assert.equal(updated.status, 200);
  assert.equal(updated.data.note.sources.length, 2);
  assert.equal(updated.data.note.sources[1].documentName, '数学.pdf');
  assert.equal(updated.data.note.sources[1].discussionTitle, '如何理解卷积？');
  assert.ok(updated.data.note.sources.every(source => source.available));
  const list = await s.req('notes');
  assert.equal(list.cache, 'private, no-store');
  assert.deepEqual(matchingNotes(list.data.notes, {project: '数学'}).map(note => note.id), [first.id]);
  assert.deepEqual(matchingNotes(list.data.notes, {threadId: ta, query: '#001'}).map(note => note.id), [first.id]);
  assert.equal(noteNumber(12), '#012');
  s.ctx.owner = 'bob';
  assert.deepEqual((await s.req('notes')).data, {notes: []});
  assert.equal((await s.req(`notes/${first.id}`)).status, 404);
  assert.equal((await s.save(first)).status, 404);
  assert.equal((await s.req(`notes/${first.id}`, 'DELETE')).status, 404);
  assert.equal((await s.create({sources: [{project: '信号处理', docId: a, threadId: ta}]})).status, 404);
  assert.equal((await s.create()).data.note.number, 1);
});

test('custom numbers are unique per owner and deleted numbers are not allocated again', async () => {
  const s = setup();
  const first = (await s.create()).data.note, second = (await s.create()).data.note;
  const numbered = await s.save(first, {number: 12});
  assert.equal(numbered.status, 200);
  const duplicate = await s.save(second, {number: 12});
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.code, 'note_number_taken');
  assert.equal((await s.req(`notes/${second.id}`)).data.note.number, 2);
  await s.req(`notes/${first.id}`, 'DELETE');
  assert.equal((await s.create()).data.note.number, 13);
  for (const number of [0, -1, 1.5, '3', 1000000000])
    assert.equal((await s.create({number})).status, 400);
});

test('lost responses can replay without duplicating notes, revisions or study rewards', async () => {
  const s = setup();
  const id = crypto.randomUUID(), input = {id, title: '原笔记', body: '原文', sources: []};
  const note = (await s.create(input)).data.note;
  assert.equal((await s.create(input)).data.note.id, id);
  assert.equal((await s.req('notes')).data.notes.length, 1);
  const requestId = crypto.randomUUID(), edit = {requestId, body: '修订正文'};
  const first = await s.save(note, edit), replay = await s.save(note, edit);
  assert.equal(first.status, 200); assert.deepEqual(replay.data, first.data);
  assert.equal(first.data.note.revision, 2);
  const stale = await s.save(note, {body: '过期正文'});
  assert.equal(stale.status, 409); assert.equal(stale.data.code, 'note_changed');
  assert.equal((await s.req(`notes/${id}`)).data.note.body, '修订正文');
  assert.equal(s.sql.prepare("SELECT COUNT(*) n FROM learning_credits WHERE kind='note_saved'").get().n, 1);
  assert.equal((await s.save(first.data.note, {requestId, body: '改变重试内容'})).status, 409);
});

test('a saved answer keeps each cited page and an identical create retry returns the original note', async () => {
  const s = setup(), docId = s.doc(), threadId = s.thread(docId);
  const discussion = {project: '信号处理', docId, threadId};
  const input = {id: crypto.randomUUID(), sources: [
    {...discussion, page: 2}, {...discussion, page: 2}, {...discussion, page: 3},
    {project: '信号处理', docId, page: 2}, {project: '信号处理', docId, page: 3},
  ]};
  const first = await s.create(input);
  assert.equal(first.status, 200);
  const stored = (await s.req(`notes/${input.id}`)).data.note;
  assert.deepEqual(stored.sources.map(source => [source.threadId, source.page]), [
    [threadId, 2], [threadId, 3], [undefined, 2], [undefined, 3],
  ]);
  assert.equal(new Set(stored.sources.map(source => source.key)).size, 4);
  assert.deepEqual((await s.create(input)).data.note, stored);
  assert.equal((await s.create({...input, sources: [{...discussion, page: 4}]})).status, 409);
  assert.equal((await s.req('notes')).data.notes.length, 1);
});

test('a 51-page answer keeps its body links and replays once for both create and append', async () => {
  const s = setup(), docId = s.doc(), threadId = s.thread(docId);
  const scope = {project: '信号处理', docId, threadId};
  const pages = Array.from({length: 51}, (_, index) => ({...scope, page: index + 1}));
  const body = pages.map(({page}) => `[第 ${page} 页](/?document=${docId}&page=${page}&discussion=${threadId}#reader)`).join('\n');
  const sources = noteSaveSources(pages), replay = noteSaveSources([...pages].reverse());
  const id = crypto.randomUUID();
  assert.equal((await s.create({id, body, sources: pages})).status, 400);
  const created = await s.create({id, body, sources});
  assert.equal(created.status, 200);
  assert.equal(created.data.note.body, body);
  assert.deepEqual(created.data.note.sources.map(s => [s.docId, s.threadId, s.page]), [[docId, threadId, undefined]]);
  assert.deepEqual((await s.create({id, body, sources: replay})).data.note, created.data.note);

  const target = (await s.create({body: '上次复习', sources: [{project: scope.project}]})).data.note;
  const requestId = crypto.randomUUID();
  const appended = await s.append(target, body, {requestId, sources});
  assert.equal(appended.status, 200);
  assert.equal(appended.data.note.body, '上次复习\n\n' + body);
  assert.equal(appended.data.note.revision, target.revision + 1);
  assert.deepEqual(appended.data.note.sources, [...target.sources, ...created.data.note.sources]);
  assert.deepEqual((await s.append(target, body, {requestId, sources: replay})).data.note, appended.data.note);

  const full = (await s.create({sources: pages.slice(0, 50)})).data.note;
  assert.equal((await s.append(full, body, {sources})).status, 400);
  assert.deepEqual((await s.req(`notes/${full.id}`)).data.note, full);
});

test('deleted discussions and documents leave readable notes and source snapshots', async () => {
  const s = setup(), docId = s.doc(), threadId = s.thread(docId);
  const note = (await s.create({sources: [{project: '信号处理', docId, threadId}]})).data.note;
  await s.req(`threads/${threadId}`, 'DELETE');
  const detached = (await s.req(`notes/${note.id}`)).data.note;
  assert.equal(detached.body, note.body);
  assert.equal(detached.sources[0].available, false);
  assert.equal(detached.sources[0].discussionTitle, '如何理解卷积？');
  assert.equal((await s.save(detached, {body: '删除来源后继续写'})).status, 200);
  await s.req(`docs/${docId}`, 'DELETE');
  const deleted = (await s.req(`notes/${note.id}`)).data.note;
  assert.equal(deleted.sources[0].documentName, '信号处理.pdf');
  assert.equal(deleted.sources[0].available, false);
  assert.equal((await s.save(deleted, {title: '独立保留的笔记'})).status, 200);
  await s.req(`notes/${note.id}`, 'DELETE');
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM study_note_sources').get().n, 0);
});

test('old source keys preserve their recorded or unknown page across reads, deletion and edits', async () => {
  const s = setup(), docId = s.doc(), known = s.thread(docId), unknown = s.thread(docId);
  const note = (await s.create()).data.note;
  const insertOld = s.sql.prepare(`INSERT INTO study_note_sources
    (note_id,source_key,owner,project,doc_id,document_name,thread_id,discussion_title,page)
    VALUES(?,?,'alice','信号处理',?,'信号处理.pdf',?,'旧问题',?)`);
  insertOld.run(note.id, 'thread:' + known, docId, known, 2);
  insertOld.run(note.id, 'thread:' + unknown, docId, unknown, null);
  insertOld.run(note.id, 'document:' + docId, docId, null, 4);
  const read = async () => (await s.req(`notes/${note.id}`)).data.note;
  assert.deepEqual((await read()).sources.map(source => source.page), [2, undefined, 4]);
  await s.req(`threads/${known}`, 'DELETE');
  await s.req(`docs/${docId}`, 'DELETE');
  const snapshot = await read();
  assert.ok(snapshot.sources.every(source => !source.available && source.documentName === '信号处理.pdf'));
  // A still-open old client can send its pre-page keys back with the actual snapshot fields.
  const oldKeys = snapshot.sources.map(source => ({...source, key: source.threadId ? 'thread:' + source.threadId : 'document:' + docId}));
  assert.equal((await s.save(snapshot, {title: '保留旧快照', sources: oldKeys})).status, 200);
  assert.deepEqual((await read()).sources, snapshot.sources);
  assert.equal((await s.append(note, '另一个页码', {sources: [{project: '信号处理', docId, threadId: known, page: 9}]})).status, 404);
  assert.equal((await read()).body, note.body);
});

test('an old create retry may omit its originally implicit thread page, without claiming another page', async () => {
  const s = setup(), docId = s.doc(), threadId = s.thread(docId), id = crypto.randomUUID();
  const link = {project: '信号处理', docId, threadId};
  await s.create({id});
  s.sql.prepare(`INSERT INTO study_note_sources(note_id,source_key,owner,project,doc_id,thread_id,page)
    VALUES(?,?,'alice','信号处理',?,?,3)`).run(id, 'thread:' + threadId, docId, threadId);
  assert.equal((await s.create({id, sources: [link]})).status, 200);
  assert.equal((await s.create({id, sources: [{...link, page: 3}]})).status, 200);
  assert.equal((await s.create({id, sources: [{...link, page: 2}]})).status, 409);
  assert.deepEqual((await s.req(`notes/${id}`)).data.note.sources.map(s => s.page), [3]);
});

test('legacy notebook migration preserves text and versions without another reward', async () => {
  const body = '# 原笔记\n\n公式 $x^2$ 与 [来源](https://example.com)。';
  const s = setup({legacy: {body, revision: 7}});
  const note = (await s.req('notes')).data.notes[0];
  assert.equal(note.id, legacyNoteId('alice')); assert.equal(note.number, 1);
  assert.equal(note.body, body); assert.equal(note.revision, 7);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM learning_credits').get().n, 0);
  const modern = await s.save(note, {body: '新编辑器写入', title: '保留标题'});
  assert.equal(modern.status, 200);
  assert.equal((await s.req('notebook')).data.body, '新编辑器写入');
  assert.equal((await s.req('notebook', 'POST', {body: '旧窗口写入', revision: 8})).status, 200);
  const merged = (await s.req(`notes/${note.id}`)).data.note;
  assert.equal(merged.body, '旧窗口写入'); assert.equal(merged.revision, 9);
  assert.equal(merged.title, '保留标题');
  assert.equal((await s.save(modern.data.note, {body: '过期新编辑'})).status, 409);
  assert.equal((await s.create()).data.note.number, 2);
  await s.req(`notes/${note.id}`, 'DELETE');
  assert.equal((await s.req('notes')).data.notes.length, 1);
  assert.equal((await s.req('notebook')).data.body, '');
});

test('legacy writes during deployment are reconciled before a modern note can save', async () => {
  const s = setup({legacy: {body: '发布前的笔记', revision: 7}});
  const migrated = (await s.req('notes')).data.notes[0];
  // Simulate the previous Worker saving after D1 migrations, before the new
  // Worker takes over. It only knows the original notebooks table.
  s.sql.prepare('UPDATE notebooks SET body=?,revision=? WHERE owner=?')
    .run('旧页面在发布期间保存', 8, 'alice');
  const refreshed = (await s.req(`notes/${migrated.id}`)).data.note;
  assert.equal(refreshed.body, '旧页面在发布期间保存');
  assert.equal(refreshed.revision, 8);
  s.sql.prepare('UPDATE notebooks SET body=?,revision=? WHERE owner=?')
    .run('旧页面的最后一次保存', 9, 'alice');
  assert.equal((await s.save(refreshed, {body: '过期的新页面草稿'})).status, 409);
  let latest = (await s.req(`notes/${migrated.id}`)).data.note;
  assert.equal(latest.body, '旧页面的最后一次保存');
  assert.equal(latest.revision, 9);
  const batch = s.ctx.db.batch;
  s.ctx.db.batch = async statements => {
    s.ctx.db.batch = batch;
    // The legacy write lands after the new handler reads, before its batch.
    s.sql.prepare('UPDATE notebooks SET body=?,revision=? WHERE owner=?')
      .run('两次读取之间的旧页面保存', 10, 'alice');
    return batch(statements);
  };
  assert.equal((await s.save(latest, {body: '不能覆盖旧页面的草稿'})).status, 409);
  latest = (await s.req(`notes/${migrated.id}`)).data.note;
  assert.equal(latest.body, '两次读取之间的旧页面保存');
  assert.equal(latest.revision, 10);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM learning_credits').get().n, 0);
  assert.equal((await s.save(latest, {body: '新笔记本继续编辑'})).status, 200);
  assert.equal((await s.req('notebook')).data.body, '新笔记本继续编辑');
  s.sql.prepare('UPDATE notebooks SET body=?,revision=? WHERE owner=?').run('', 12, 'alice');
  assert.equal((await s.req(`notes/${migrated.id}`)).data.note.body, '');
});

test('note and source writes roll back together when a source insert fails', async () => {
  const s = setup(), docId = s.doc(), threadId = s.thread(docId);
  s.sql.exec("CREATE TRIGGER reject_note_source BEFORE INSERT ON study_note_sources BEGIN SELECT RAISE(ABORT,'source failure'); END");
  const result = await s.create({sources: [{project: '信号处理', docId, threadId}]});
  assert.equal(result.status, 503);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM study_notes').get().n, 0);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM learning_credits').get().n, 0);
  s.sql.exec('DROP TRIGGER reject_note_source');
  assert.equal((await s.create({sources: [{project: '信号处理', docId, threadId}]})).status, 200);
});

test('notes reject anonymous and malformed requests before writing', async () => {
  const s = setup();
  s.ctx.owner = '';
  assert.equal((await s.req('notes')).status, 401);
  s.ctx.owner = 'alice';
  assert.equal((await s.create({body: 'x'.repeat(250001)})).status, 400);
  assert.equal((await s.create({title: 'x'.repeat(121)})).status, 400);
  assert.equal((await s.create({sources: [{project: ''}]})).status, 400);
  assert.equal((await s.create({sources: [{project: '另一个用户的项目'}]})).status, 404);
  assert.equal((await s.create({sources: new Array(51).fill({project: '数学'})})).status, 400);
});

test('project renames and document moves update notebook sources and their deletion snapshots', async () => {
  const s = setup(), docId = s.doc(), threadId = s.thread(docId);
  const linked = (await s.create({sources: [{project: '信号处理', docId, threadId}]})).data.note;
  const projectNote = (await s.create({sources: [{project: '信号处理'}]})).data.note;
  assert.equal((await s.req('projects/manage', 'POST', {action: 'rename', project: '信号处理', target: '信号与系统'})).status, 200);
  let notes = (await s.req('notes')).data.notes;
  assert.equal(notes.find(note => note.id === linked.id).sources[0].project, '信号与系统');
  assert.equal(notes.find(note => note.id === projectNote.id).sources[0].project, '信号与系统');
  // The still-open editor has the old name. Saving must resolve the renamed
  // project without reverting it or discarding the user's text.
  assert.equal((await s.save(projectNote, {body: '项目改名后继续编辑'})).status, 200);
  await s.req('projects', 'POST', {name: '数学'});
  assert.equal((await s.req(`docs/${docId}/organize`, 'POST', {course: '数学', existingProject: true})).status, 200);
  await s.req(`docs/${docId}`, 'DELETE');
  notes = (await s.req('notes')).data.notes;
  const source = notes.find(note => note.id === linked.id).sources[0];
  assert.equal(source.project, '数学');
  assert.equal(source.available, false);
  assert.equal(notes.find(note => note.id === projectNote.id).sources[0].project, '信号与系统');
});

test('appending keeps existing text, title and sources instead of replacing them', async () => {
  const s = setup(), docId = s.doc(), threadId = s.thread(docId);
  const note = (await s.create({body: '已有的卷积笔记', sources: [{project: '信号处理'}]})).data.note;
  const appended = await s.append(note, '## 第 21 页\n\n> 新摘录', {
    sources: [{project: '信号处理', docId, threadId}],
    // A caller cannot smuggle a replacement body or title into an append.
    body: '覆盖后的正文', title: '覆盖后的标题', number: 99,
  });
  assert.equal(appended.status, 200);
  assert.equal(appended.data.note.body, '已有的卷积笔记\n\n## 第 21 页\n\n> 新摘录');
  assert.equal(appended.data.note.title, note.title);
  assert.equal(appended.data.note.number, note.number);
  assert.equal(appended.data.note.revision, note.revision + 1);
  assert.deepEqual(appended.data.note.sources.map(source => source.project), ['信号处理', '信号处理']);
  assert.equal(appended.data.note.sources.length, 2);
  assert.equal(appended.data.note.sources[1].discussionTitle, '如何理解卷积？');
  assert.equal((await s.req(`notes/${note.id}`)).data.note.body, '已有的卷积笔记\n\n## 第 21 页\n\n> 新摘录');
});

test('appending to an empty note starts the body and trims only the new edges', async () => {
  const s = setup();
  const note = (await s.create({body: ''})).data.note;
  const appended = await s.append(note, '\n\n  第一段内容  \n\n');
  assert.equal(appended.status, 200);
  assert.equal(appended.data.note.body, '第一段内容');
  assert.equal((await s.append(appended.data.note, '   ')).status, 400);
  assert.equal((await s.append(appended.data.note, '')).status, 400);
  assert.equal((await s.append(appended.data.note, 'x'.repeat(250001))).status, 400);
});

test('a replayed append does not duplicate text or rewards, and a changed replay is rejected', async () => {
  const s = setup();
  const note = (await s.create({body: '原正文'})).data.note;
  const requestId = crypto.randomUUID(), text = '只追加一次的内容';
  const first = await s.append(note, text, {requestId});
  const replay = await s.append(note, text, {requestId});
  assert.equal(first.status, 200);
  assert.deepEqual(replay.data, first.data);
  assert.equal((await s.req(`notes/${note.id}`)).data.note.body, '原正文\n\n只追加一次的内容');
  assert.equal(s.sql.prepare("SELECT COUNT(*) n FROM learning_credits WHERE kind='note_saved'").get().n, 1);
  assert.equal((await s.append(note, '另一个内容', {requestId})).status, 409);
  assert.equal((await s.req(`notes/${note.id}`)).data.note.body, '原正文\n\n只追加一次的内容');
});

test('append retries verify the cited pages and cannot restore sources removed by a later edit', async () => {
  const s = setup(), docId = s.doc(), threadId = s.thread(docId);
  const note = (await s.create()).data.note, requestId = crypto.randomUUID();
  const p2 = {project: '信号处理', docId, threadId, page: 2}, p3 = {...p2, page: 3};
  const append = sources => s.append(note, '同一段回答', {requestId, sources});
  const first = (await append([p2, p3, p2])).data.note;
  assert.deepEqual((await append([p3, p2])).data.note, first);
  assert.equal((await append([p3, {...p2, page: 4}])).status, 409);
  assert.deepEqual((await s.req(`notes/${note.id}`)).data.note, first);
  const edited = (await s.save(first, {sources: []})).data.note;
  await s.req(`docs/${docId}`, 'DELETE');
  assert.deepEqual((await append([p2, p3])).data.note, edited);
  assert.equal((await append([p2])).status, 409);
});

test('legacy text-only append receipts still replay read-only after the cited document disappears', async () => {
  const s = setup(), docId = s.doc(), note = (await s.create()).data.note;
  const text = '旧客户端追加', requestId = crypto.randomUUID(), sources = [{project: '信号处理', docId, page: 2}];
  const first = (await s.append(note, text, {requestId, sources})).data.note;
  s.sql.prepare('UPDATE study_note_writes SET text_hash=? WHERE request_id=?')
    .run(createHash('sha256').update(text).digest('hex'), requestId);
  const edited = (await s.save(first, {sources: []})).data.note;
  await s.req(`docs/${docId}`, 'DELETE');
  assert.deepEqual((await s.append(note, text, {requestId, sources})).data.note, edited);
  assert.equal((await s.append(note, '不同正文', {requestId, sources})).status, 409);
});

test('a concurrent write under the same create id cannot replace the winning pages', async () => {
  const s = setup(), docId = s.doc(), id = crypto.randomUUID(), requestId = crypto.randomUUID();
  const create = page => s.create({id, requestId, sources: [{project: '信号处理', docId, page}]});
  const batch = s.ctx.db.batch;
  s.ctx.db.batch = async statements => {
    s.ctx.db.batch = batch;
    assert.equal((await create(2)).status, 200);
    return batch(statements);
  };
  assert.equal((await create(3)).status, 409);
  assert.deepEqual((await s.req(`notes/${id}`)).data.note.sources.map(source => source.page), [2]);
  assert.equal((await create(2)).status, 200);
});

test('concurrent retries of an edit cannot replace committed source pages without a revision', async () => {
  for (const samePage of [true, false]) {
    const s = setup(), docId = s.doc(), note = (await s.create()).data.note;
    const requestId = crypto.randomUUID();
    const edit = page => s.save(note, {requestId, sources: [{project: '信号处理', docId, page}]});
    const batch = s.ctx.db.batch;
    s.ctx.db.batch = async statements => {
      s.ctx.db.batch = batch;
      assert.equal((await edit(2)).status, 200);
      return batch(statements);
    };
    assert.equal((await edit(samePage ? 2 : 3)).status, samePage ? 200 : 409);
    const stored = (await s.req(`notes/${note.id}`)).data.note;
    assert.deepEqual(stored.sources.map(source => source.page), [2]);
    assert.equal(stored.revision, note.revision + 1);
  }
});

test('a concurrent edit between read and append is reported as changed, never overwritten', async () => {
  const s = setup();
  const note = (await s.create({body: '原正文'})).data.note;
  const batch = s.ctx.db.batch;
  s.ctx.db.batch = async statements => {
    s.ctx.db.batch = batch;
    s.sql.prepare('UPDATE study_notes SET body=?,revision=revision+1 WHERE id=?').run('另一个窗口写入', note.id);
    return batch(statements);
  };
  const result = await s.append(note, '追加内容');
  assert.equal(result.status, 409);
  assert.equal(result.data.code, 'note_changed');
  assert.equal((await s.req(`notes/${note.id}`)).data.note.body, '另一个窗口写入');
  const retried = await s.append((await s.req(`notes/${note.id}`)).data.note, '追加内容');
  assert.equal(retried.status, 200);
  assert.equal(retried.data.note.body, '另一个窗口写入\n\n追加内容');
});

test('appending to the legacy note keeps the old notebook mirror in step', async () => {
  const s = setup({legacy: {body: '旧笔记正文', revision: 3}});
  const note = (await s.req('notes')).data.notes[0];
  const appended = await s.append(note, '新追加的一段');
  assert.equal(appended.status, 200);
  assert.equal(appended.data.note.body, '旧笔记正文\n\n新追加的一段');
  assert.equal((await s.req('notebook')).data.body, '旧笔记正文\n\n新追加的一段');
  assert.equal((await s.req('notebook')).data.revision, 4);
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM learning_credits').get().n, 1);
});

test('reusing a create id with different content is rejected instead of silently ignored', async () => {
  const s = setup(), id = crypto.randomUUID();
  const input = {id, title: '原题', body: '原文', sources: []};
  assert.equal((await s.create(input)).status, 200);
  assert.equal((await s.create(input)).status, 200);
  const changed = await s.create({id, title: '新题', body: '新文', sources: []});
  assert.equal(changed.status, 409);
  assert.equal(changed.data.code, 'note_exists');
  assert.equal((await s.req(`notes/${id}`)).data.note.body, '原文');
});

test('a replayed append is recognized even after another append replaced the last write token', async () => {
  const s = setup();
  const note = (await s.create({body: '基础'})).data.note;
  const requestA = crypto.randomUUID(), requestB = crypto.randomUUID();
  const first = await s.append(note, '甲段', {requestId: requestA});
  assert.equal(first.status, 200);
  const second = await s.append(first.data.note, '乙段', {requestId: requestB});
  assert.equal(second.status, 200);
  assert.equal(second.data.note.body, '基础\n\n甲段\n\n乙段');
  const replay = await s.append(second.data.note, '甲段', {requestId: requestA});
  assert.equal(replay.status, 200);
  assert.equal(replay.data.note.body, '基础\n\n甲段\n\n乙段');
  assert.equal(replay.data.note.revision, second.data.note.revision);
  const changed = await s.append(second.data.note, '丙段', {requestId: requestA});
  assert.equal(changed.status, 409);
  assert.equal(changed.data.code, 'note_changed');
  assert.equal((await s.req(`notes/${note.id}`)).data.note.body, '基础\n\n甲段\n\n乙段');
  // Daily note rewards are unique, so two appends on one day still earn once.
  assert.equal(s.sql.prepare("SELECT COUNT(*) n FROM learning_credits WHERE kind='note_saved'").get().n, 1);
});

test('append on a database without the write ledger fails clearly and saves nothing', async () => {
  const s = setup();
  const note = (await s.create({body: '原正文'})).data.note;
  const rewards = s.sql.prepare("SELECT COUNT(*) n FROM learning_credits WHERE kind='note_saved'").get().n;
  s.sql.exec('DROP TABLE study_note_writes');
  const result = await s.append(note, '不能只保存一半');
  assert.equal(result.status, 503);
  assert.match(result.data.error, /升级/);
  assert.equal((await s.req(`notes/${note.id}`)).data.note.body, '原正文');
  assert.equal((await s.req(`notes/${note.id}`)).data.note.revision, note.revision);
  assert.equal(s.sql.prepare("SELECT COUNT(*) n FROM learning_credits WHERE kind='note_saved'").get().n, rewards);
});

test('append idempotency does not expire after many later writes', async () => {
  const s = setup();
  let note = (await s.create({body: '起点'})).data.note;
  const firstRequest = crypto.randomUUID();
  const first = await s.append(note, '第 1 段', {requestId: firstRequest});
  assert.equal(first.status, 200);
  note = first.data.note;
  for (let index = 2; index <= 205; index += 1) {
    const next = await s.append(note, `第 ${index} 段`, {requestId: crypto.randomUUID()});
    assert.equal(next.status, 200);
    note = next.data.note;
  }
  const before = note.body;
  const replay = await s.append(note, '第 1 段', {requestId: firstRequest});
  assert.equal(replay.status, 200);
  assert.equal(replay.data.note.body, before);
  assert.equal(replay.data.note.revision, note.revision);
  assert.equal((before.match(/第 1 段/g) ?? []).length, 1);
});

test('note sources keep the stable discussion topic, not a short follow-up', async () => {
  const s = setup(), docId = s.doc();
  const threadId = crypto.randomUUID();
  s.sql.prepare('INSERT INTO threads(id,owner,doc_id,page,selection_text,messages,refs,created) VALUES(?,?,?,?,?,?,?,?)')
    .run(threadId, 'alice', docId, 21, '卷积与频谱', JSON.stringify([
      {role: 'user', content: '卷积和频谱的关系是什么？', page: 21, createdAt: 1},
      {role: 'assistant', content: '时域卷积对应频域相乘。'},
      {role: 'user', content: '1/q', page: 22, createdAt: 2},
    ]), '[]', 1);
  const note = (await s.create({sources: [{project: '信号处理', docId, threadId}]})).data.note;
  assert.equal(note.sources[0].discussionTitle, '卷积和频谱的关系是什么？');
  assert.equal((await s.req('notes')).data.notes[0].sources[0].discussionTitle, '卷积和频谱的关系是什么？');
  const appended = await s.append(note, '追加后仍保留主题', {sources: [{project: '信号处理', docId, threadId, page: 22}]});
  assert.equal(appended.status, 200);
  assert.ok(appended.data.note.sources.every(source => source.discussionTitle !== '1/q'));
  assert.equal(appended.data.note.sources.at(-1).discussionTitle, '卷积和频谱的关系是什么？');
});
