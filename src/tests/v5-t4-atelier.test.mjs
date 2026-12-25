import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  applyFlashcardRating, buildFlashcards, buildFlashcardSessionQueue, emptyFlashcardStore,
  flashcardSessionLimit, indexFlashcardTopics,
} from '../lib/flashcards-model.ts';
import { buildNoteGraph, collectClusterPracticeTopicKeys } from '../lib/note-graph.ts';
import { handleNoteIntelligence } from '../server/study-note-graph.ts';
import { applyMigrations } from './sqlite-migrations.mjs';

registerHooks({
  resolve(specifier, context, next) {
    return specifier.endsWith('.css')
      ? { url: 'data:text/javascript,export {};', shortCircuit: true }
      : next(specifier, context);
  },
});
register();
const { default: NotebookEditor, matchWikiNotes } = await import('../components/NotebookEditor.tsx');
const { default: NoteWikiPreviewCard } = await import('../components/NoteWikiPreviewCard.tsx');
const { default: NoteGraphView } = await import('../components/NoteGraphView.tsx');
const { default: FlashcardSession } = await import('../components/FlashcardSession.tsx');
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));

const now = Date.UTC(2026, 5, 1);
const names = ['Sampling', 'Aliasing', 'Spectrum', 'Convolution'];
function note(number, project = 'Signals') {
  const title = names[(number - 1) % names.length];
  return {
    id: 'n' + number, number, title, body: title + ' :: Definition of ' + title,
    createdAt: now, updatedAt: now, revision: 1,
    sources: [{ key: 'doc:d' + number, project, docId: 'd' + number, page: 1, available: true }],
  };
}
const notes = names.map((_, i) => note(i + 1));
const topic = (item, key = item.title.toLowerCase()) => ({
  course: item.sources[0].project, key, topic: item.title, stage: 'review', count: 1,
  evidence: [{
    documentId: item.sources[0].docId, file: item.title, threadId: 't' + item.number,
    page: 1, question: item.title + '?', askedAt: now, kind: 'gap', detail: 'Review ' + item.title,
  }],
});
const topics = notes.map(item => topic(item));
const liveCards = store => buildFlashcards({ reviewDocs: [], notes, store, now });

test('T4 Bug #2: two Good ratings remove both due cards without ever admitting a third ID', () => {
  let store = emptyFlashcardStore(now);
  let cards = liveCards(store);
  const limit = flashcardSessionLimit({ cardLimit: 2 });
  const done = [];
  const initial = buildFlashcardSessionQueue(cards, 'due', limit, null, done, []);
  const { frozenStepIds } = initial;
  assert.equal(cards.length, 4);
  assert.deepEqual(frozenStepIds, cards.slice(0, 2).map(card => card.id));
  let session = initial;
  for (const id of frozenStepIds) {
    assert.equal(session.queue[0].id, id);
    store = applyFlashcardRating(store, id, 'good', now);
    done.push(id);
    cards = liveCards(store);
    assert.equal(cards.find(card => card.id === id).due, false);
    session = buildFlashcardSessionQueue(cards, 'due', limit, frozenStepIds, done, []);
    assert.equal(session.budgetOverflowCount, 2);
    assert.deepEqual(session.queue.map(card => card.id), frozenStepIds.slice(done.length));
  }
  assert.equal(session.queue.length, 0);
  assert.equal(cards.filter(card => card.due).length, 2);
  assert.deepEqual(Object.keys(store.schedules).sort(), [...frozenStepIds].sort());
});

test('T4 minute budgets use retain-card time independently of card caps and retries', () => {
  assert.equal(flashcardSessionLimit({ budgetMinutes: 3 }), 5);
  assert.equal(flashcardSessionLimit({ budgetMinutes: 3, cardLimit: 8 }), 5);
  assert.equal(flashcardSessionLimit({ budgetMinutes: 10, cardLimit: 2 }), 2);
  assert.equal(flashcardSessionLimit({ budgetMinutes: 'all' }), null);
  assert.equal(flashcardSessionLimit({ budgetMinutes: 'all', cardLimit: 0 }), 0);
  const store = emptyFlashcardStore(now);
  const { frozenStepIds: ids } = buildFlashcardSessionQueue(liveCards(store), 'due', 2, null, [], []);
  const next = liveCards(applyFlashcardRating(store, ids[0], 'again', now));
  const session = buildFlashcardSessionQueue(next, 'due', 2, ids, [ids[0]], [ids[0]]);
  assert.deepEqual(session.queue.map(card => card.id), [ids[1], ids[0]]);
  assert.equal(session.queue[1].schedule.reps, 1);
});

test('T4 cluster scope excludes other courses, unbound notes, missing and empty keys, even in all mode', () => {
  const topicCards = [...topics, topic(note(5, 'Other'))].map(card => ({ course: card.course, card }));
  const input = { reviewDocs: [], project: 'Signals', notes, topicCards, docs: [] };
  const scoped = topicKeys => buildFlashcards({
    ...input, topicKeys, store: emptyFlashcardStore(now), topicIndex: indexFlashcardTopics(topicCards, now), now,
  });
  assert.equal(scoped(undefined).length, 8);
  const cards = scoped([' sampling ', 'sampling']);
  assert.deepEqual(cards.map(c => [c.project, c.topicKey]), [['Signals', 'sampling']]);
  assert.equal(buildFlashcardSessionQueue(cards, 'all', null, null, [], []).queue.length, 1);
  for (const topicKeys of [[], [' '], ['missing']]) {
    assert.deepEqual(scoped(topicKeys), []);
    assert.match(render(FlashcardSession, { ...input, topicKeys }), /还没有可自测的闪卡/);
  }
  const html = render(FlashcardSession, { ...input, topicKeys: ['sampling'], disableSingleKeyShortcuts: true });
  assert.match(html, /class="fc-flip" data-revealed="false"/);
  assert.match(html, /class="fc-face-back" inert=""/);
  assert.match(html, /fc-rate-bar is-two-tier/);
  assert.doesNotMatch(html, /data-rating="hard"|aria-keyshortcuts|Aliasing|Space/);
});

const memoryTopicEdges = ['prerequisite', 'contrast', 'resolves'].map((relation, index) => ({
  course: 'Signals', fromTopicKey: topics[index].key, toTopicKey: topics[index + 1].key,
  weight: 0.9, confidence: 0.8, relation,
}));

test('T4 Layer A channel 5 projects directed, deterministic, course-qualified memory links', () => {
  const other = [note(5, 'Other'), note(6, 'Other')];
  const all = [...notes, ...other];
  const options = { topics: all.map(item => topic(item)), memoryTopicEdges };
  const graph = buildNoteGraph(all, options);
  const projected = graph.edges.filter(edge => edge.id.startsWith('auto:memory:'));
  assert.deepEqual(projected.map(edge => [edge.sourceNoteId, edge.targetNoteId, edge.relation]).sort(), [
    ['n1', 'n2', 'prerequisite'], ['n2', 'n3', 'contrast'], ['n3', 'n4', 'resolves_weakness'],
  ]);
  assert.ok(projected.every(edge => edge.origin === 'auto'));
  assert.deepEqual(buildNoteGraph([...all].reverse(), options).edges, graph.edges);
  assert.equal(buildNoteGraph(all, { ...options, project: 'Other' }).edges.length, 0);
  const standalone = { ...note(7), sources: [] };
  const unbound = buildNoteGraph([standalone]);
  assert.deepEqual(collectClusterPracticeTopicKeys(unbound, standalone.id), []);
  const mixed = { ...other[0], sources: [...other[0].sources, ...notes[3].sources] };
  const mixedGraph = buildNoteGraph([mixed, notes[1], standalone], {
    topics: [topic(other[0]), topic(notes[1]), topic(notes[2])], memoryTopicEdges,
  });
  assert.ok(!mixedGraph.edges.some(edge => edge.id.startsWith('auto:memory:')));
});

test('T4 explicit cluster membership excludes linked neighbors and preserves course provenance on shared notes', () => {
  const graph = buildNoteGraph(notes, { topics, memoryTopicEdges });
  assert.deepEqual(collectClusterPracticeTopicKeys(graph, 'n1', { clusterBy: 'document' }), ['sampling']);
  assert.deepEqual(collectClusterPracticeTopicKeys(graph, 'n1').sort(), ['aliasing', 'sampling']);

  const other = { ...note(5, 'Other'), title: 'Measurement', body: 'A different concept.' };
  const mixed = { ...other, sources: [...other.sources, ...notes[3].sources] };
  const insights = { todayQueue: [{
    course: 'Signals', topicKey: 'sampling', topic: 'Sampling', taskKind: 'repair',
    band: 'weak', urgencyScore: 92, actions: {},
  }] };
  const shared = buildNoteGraph([mixed, notes[1]], {
    topics: [topic(other, 'sampling'), topics[1]], memoryTopicEdges, insights,
  });
  assert.equal(shared.edges.length, 0, 'an equal key in Other cannot establish a Signals binding');
  const scoped = buildNoteGraph([mixed, notes[1]], {
    project: 'Signals', topics: [topic(other, 'sampling'), topics[1]], memoryTopicEdges, insights,
  });
  assert.deepEqual(scoped.nodes.find(node => node.id === mixed.id).matchedTopicKeys, []);
});

test('T4 graph GET and edgesOnly use live owner-scoped SQL rows without a model call', async t => {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  applyMigrations(sql);
  // study-service creates this legacy table lazily before reading project memory.
  sql.exec('CREATE TABLE study_mastery(owner TEXT, thread_id TEXT, question TEXT, mastered_at INTEGER, PRIMARY KEY(owner,thread_id,question))');
  const db = { prepare(query) {
    const statement = sql.prepare(query);
    let params = [];
    return {
      bind(...values) { params = values; return this; },
      async all() { return { results: statement.all(...params) }; },
      async first() { return statement.get(...params) ?? null; },
    };
  } };
  for (const { number, title, id } of notes.slice(0, 2)) {
    sql.prepare("INSERT INTO documents VALUES(?, 'alice', ?, 'pdf', 'Signals', ?, 1)").run('d'+number, title, id);
    sql.prepare("INSERT INTO threads(id,owner,doc_id,page,messages,refs,created) VALUES(?,'alice',?,1,?,'[]',1)")
      .run('t'+number, 'd'+number, JSON.stringify([{ role: 'user', content: title + '?' }]));
    sql.prepare("INSERT INTO memory_evidence(owner,thread_id,turn,topic_key,topic,kind,detail,asked_at) VALUES('alice',?,1,?,?,'gap',?,1)")
      .run('t'+number, title.toLowerCase(), title, title);
    sql.prepare("INSERT INTO study_notes(id,owner,number,title,write_token,created_at,updated_at) VALUES(?,'alice',?,?,?,1,1)")
      .run(id, number, title, id);
    sql.prepare("INSERT INTO study_note_sources(note_id,owner,source_key,project,doc_id,page) VALUES(?,'alice',?,'Signals',?,1)")
      .run(id, 'doc:d'+number, 'd'+number);
  }
  const insert = sql.prepare(`INSERT INTO memory_topic_edges
    (owner,course,from_topic_key,to_topic_key,relation,valid_to,updated_at)
    VALUES(?,?,'sampling','aliasing',?,?,1)`);
  insert.run('alice', 'Signals', 'prerequisite', null);
  insert.run('bob', 'Signals', 'resolves', null);
  insert.run('alice', 'Other', 'contrast', null);
  insert.run('alice', 'Signals', 'contrast', 1);
  insert.run('alice', 'Signals', 'extends', null);
  const unexpected = () => assert.fail('Layer A must not dispatch any AI work');
  async function read(suffix) {
    const response = await handleNoteIntelligence(new Request('https://test/api/study/notes/graph?project=Signals' + suffix),
      ['notes', 'graph'], { owner: 'alice', db, answer: unexpected, runMemoryModel: unexpected });
    const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify(data));
    return data;
  }
  const partial = await read('&edgesOnly=1');
  assert.deepEqual(partial.memoryTopicEdges.map(e => e.relation), ['prerequisite']);
  assert.deepEqual(partial.persistedEdges, []);
  const full = await read('');
  assert.equal(full.stats.autoEdgeCount, 1, JSON.stringify(full));
  assert.equal(full.edges[0].relation, 'prerequisite');
  assert.equal(full.edges[0].sourceNoteId, 'n1');
  assert.equal(full.edges[0].targetNoteId, 'n2');
});

test('T4 Atelier SSR keeps semantic colors, floating controls, save rail, split and wiki contracts', () => {
  const input = {
    body: 'See [[#001]] and `[[#002]]`', title: 'Index', number: 10, status: '保存中…', saving: true,
    onChange() {}, onReload() {}, onOpenWikiLink() {}, quickInsertNotes: notes, editorMode: 'split',
  };
  const html = render(NotebookEditor, input);
  assert.doesNotMatch(html, /nb-header|保存笔记|<details/);
  assert.match(html, /nb-typography" hidden/);
  assert.match(html, /nb-editor is-split/);
  assert.match(html, /nb-save-rail/);
  assert.match(html, /role="separator".*aria-valuenow="50"/);
  assert.equal(html.match(/class="nb-hl-dot"/g).length, 5);
  for (const tag of ['重点','疑问','公式','考点','例题']) assert.ok(html.includes('class="nb-hl-tag">' + tag + '</span>'));
  assert.match(html, /href="#pagewise-note:n1"/);
  assert.doesNotMatch(html, /href="#pagewise-note:n2"/);
  assert.doesNotMatch(render(NotebookEditor, { ...input, saving: false, status: '已同步' }), /nb-save-rail/);
  const card = render(NoteWikiPreviewCard, { note: { ...notes[0], title: '<Sampling>' } });
  assert.match(card, /class="nb-wiki-preview" role="tooltip"/);
  assert.match(card, /#001.*&lt;Sampling&gt;/);
  assert.match(card, /Definition of Sampling/);
  assert.deepEqual(matchWikiNotes(notes, 'smpl').map(n => n.id), ['n1']);
  assert.deepEqual(matchWikiNotes(notes, '#002').map(n => n.id), ['n2']);
});

test('T4 graph SSR exposes a single ranked beacon, cluster action and keyboard linking', () => {
  const insights = { todayQueue: topics.map((card, i) => ({
    course: card.course, topicKey: card.key, topic: card.topic, taskKind: 'repair', band: 'weak',
    urgencyScore: i === 2 ? 98 : 42, actions: {},
  })) };
  const html = render(NoteGraphView, {
    notes, insights, topicCards: topics, persistedEdges: [], projects: ['Signals'], selectedNoteId: 'n1',
    onSelectNote() {}, onPracticeCluster() {}, onCreateEdge() {},
  });
  assert.equal(html.match(/ng-node-halo is-weak ng-beacon/g).length, 1);
  assert.match(html, /#003 Spectrum[^>]*><rect class="ng-node-halo is-weak ng-beacon"/);
  assert.match(html, /class="ng-cluster-header ng-cluster-practice" role="button" tabindex="0"/i);
  assert.match(html, /只练此星团/);
  assert.match(html, /\+ 关联到…/);
  assert.match(html, /class="ng-camera"/);
});
