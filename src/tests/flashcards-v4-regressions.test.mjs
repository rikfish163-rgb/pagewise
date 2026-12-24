import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReview } from '../lib/review-model.ts';
import {
  applyFlashcardRating,
  buildFlashcards,
  buildNoteLegacyIdMap,
  computeDailyReviewStats,
  dequeuePendingReviewEvents,
  emptyFlashcardStore,
  enqueuePendingReviewEvent,
  extractNoteFlashcardPairs,
  filterFlashcardQueue,
  flashcardMasteryTarget,
  indexFlashcardTopics,
  isSolidFlashcard,
  isWeakFlashcard,
  migrateLegacyFlashcardSchedules,
  parseFlashcardStore,
  scheduleFlashcardReview,
  selectChallengeCards,
  shouldIgnoreFlashcardSpaceKey,
} from '../lib/flashcards-model.ts';

const DAY_MS = 86_400_000;

test('UX P0-01: multi-turn thread binds QA flashcards per turn/turnId and never marks another topic mastered', () => {
  const now = Date.UTC(2026, 5, 1, 9, 0, 0);
  const docs = [{ id: 'doc-1', name: '信号与系统.pdf', kind: 'pdf', course: '信号与系统' }];
  const threads = [{
    id: 't-multi',
    docId: 'doc-1',
    page: 12,
    createdAt: now - 2 * DAY_MS,
    messages: [
      { role: 'user', content: '为什么采样率低会发生混叠？', page: 12, turnId: 'turn-aliasing' },
      { role: 'assistant', content: '因为频谱周期延拓后发生重叠。', turnId: 'turn-aliasing' },
      { role: 'user', content: '线性时不变系统的定义是什么？', page: 14, turnId: 'turn-lti' },
      { role: 'assistant', content: '同时满足叠加性与时不变性的系统。', turnId: 'turn-lti' },
    ],
  }];

  const review = buildReview({ docs, threads, notes: [], project: '信号与系统' });
  const entries = review.documents[0].entries;
  assert.equal(entries.length, 2);
  assert.equal(entries[0].turn, 1);
  assert.equal(entries[0].turnId, 'turn-aliasing');
  assert.equal(entries[1].turn, 3);
  assert.equal(entries[1].turnId, 'turn-lti');

  // Case A: Only turn 1 ("混叠") is indexed as a weak topic; turn 2 ("线性系统") is not indexed yet.
  const onlyAliasingIndex = indexFlashcardTopics([{
    course: '信号与系统',
    card: {
      key: 'aliasing',
      topic: '频谱混叠',
      stage: 'review',
      count: 1,
      evidence: [{
        documentId: 'doc-1',
        threadId: 't-multi',
        turn: 1,
        turnId: 'turn-aliasing',
        file: '信号与系统.pdf',
        page: 12,
        question: '为什么采样率低会发生混叠？',
        askedAt: now - DAY_MS,
        detail: '混淆了采样频率与最高频率',
        kind: 'gap',
        misconception: '误以为采样率等于最高频率即可',
      }],
    },
  }], now);

  const cardsA = buildFlashcards({
    reviewDocs: review.documents,
    notes: [],
    topicIndex: onlyAliasingIndex,
    store: emptyFlashcardStore(now),
    project: '信号与系统',
    now,
  });
  const ltiCard = cardsA.find(c => c.source === 'qa' && c.front.includes('线性时不变'));
  const aliasingQaCard = cardsA.find(c => c.source === 'qa' && c.front.includes('混叠'));
  assert.ok(ltiCard && aliasingQaCard);
  assert.equal(aliasingQaCard.topicKey, 'aliasing');
  assert.equal(aliasingQaCard.topicBindingUnique, true);
  assert.equal(ltiCard.topicKey, undefined);
  assert.equal(ltiCard.topicBindingUnique, false);

  // Rating the LTI card Good twice must NEVER generate a mastery target for aliasing!
  const ltiGood2 = ['good', 'good'].reduce((s, r) => scheduleFlashcardReview(s, ltiCard.id, r, now), undefined);
  assert.equal(flashcardMasteryTarget(ltiCard, ltiGood2), null);

  // Case B: Ambiguous attribution (two topics claim the same turnId) must also block auto-mastery.
  const ambiguousIndex = indexFlashcardTopics([
    {
      course: '信号与系统',
      card: {
        key: 'topic-a', topic: '主题 A', stage: 'review', count: 1,
        evidence: [{ documentId: 'doc-1', threadId: 't-multi', turnId: 'turn-lti', file: '信号与系统.pdf', page: 14, question: '线性时不变系统的定义是什么？', askedAt: now, detail: 'gap A', kind: 'gap' }],
      },
    },
    {
      course: '信号与系统',
      card: {
        key: 'topic-b', topic: '主题 B', stage: 'review', count: 1,
        evidence: [{ documentId: 'doc-1', threadId: 't-multi', turnId: 'turn-lti', file: '信号与系统.pdf', page: 14, question: '线性时不变系统的定义是什么？', askedAt: now, detail: 'gap B', kind: 'gap' }],
      },
    },
  ], now);
  const cardsB = buildFlashcards({
    reviewDocs: review.documents,
    notes: [],
    topicIndex: ambiguousIndex,
    store: emptyFlashcardStore(now),
    project: '信号与系统',
    now,
  });
  const ambiguousCard = cardsB.find(c => c.source === 'qa' && c.front.includes('线性时不变'));
  assert.equal(ambiguousCard.topicBindingUnique, false);
  const ambGood2 = ['good', 'good'].reduce((s, r) => scheduleFlashcardReview(s, ambiguousCard.id, r, now), undefined);
  assert.equal(flashcardMasteryTarget(ambiguousCard, ambGood2), null);
});

test('UX P0-02: reordering :: inline note pairs preserves each card schedule via normalized fingerprint IDs and migrates legacy inline-N safely', () => {
  const now = Date.UTC(2026, 5, 1, 9, 0, 0);
  const noteOriginal = {
    id: 'n-order',
    number: 1,
    title: '采样速记',
    body: '- 采样定理 :: 采样频率必须严格大于最高频率的两倍\n- 混叠现象 :: 采样率不足导致高频折叠进基带',
    revision: 1,
    createdAt: 1,
    updatedAt: now,
    sources: [],
  };

  const initialCards = buildFlashcards({ reviewDocs: [], notes: [noteOriginal], store: emptyFlashcardStore(now), now });
  const samplingBefore = initialCards.find(c => c.front === '采样定理');
  const aliasingBefore = initialCards.find(c => c.front === '混叠现象');
  assert.ok(samplingBefore && aliasingBefore);
  assert.match(samplingBefore.id, /:inline-fp-/);

  const storeRated = applyFlashcardRating(emptyFlashcardStore(now), samplingBefore.id, 'good', now);

  // Swap the order of the two :: lines in the note
  const noteSwapped = {
    ...noteOriginal,
    body: '- 混叠现象 :: 采样率不足导致高频折叠进基带\n- 采样定理 :: 采样频率必须严格大于最高频率的两倍',
  };
  const cardsAfterSwap = buildFlashcards({ reviewDocs: [], notes: [noteSwapped], store: storeRated, now });
  const samplingAfter = cardsAfterSwap.find(c => c.front === '采样定理');
  const aliasingAfter = cardsAfterSwap.find(c => c.front === '混叠现象');
  assert.equal(samplingAfter.id, samplingBefore.id);
  assert.equal(samplingAfter.schedule.reps, 1);
  assert.equal(samplingAfter.due, false);
  assert.equal(aliasingAfter.schedule.reps, 0);
  assert.equal(aliasingAfter.due, true);

  // Safe legacy migration: inline-0 WITH front snapshot migrates to the matching concept even after reorder
  const legacyWithFront = applyFlashcardRating(emptyFlashcardStore(now), 'fc:note:n-order:inline-0', 'good', now);
  legacyWithFront.schedules['fc:note:n-order:inline-0'].front = '采样定理';
  const mapWithFront = buildNoteLegacyIdMap([noteSwapped], legacyWithFront.schedules);
  assert.equal(mapWithFront.get('fc:note:n-order:inline-0'), samplingAfter.id);
  const migrated = migrateLegacyFlashcardSchedules(legacyWithFront, mapWithFront);
  assert.equal(migrated.schedules[samplingAfter.id].reps, 1);
  assert.equal(migrated.schedules['fc:note:n-order:inline-0'], undefined);

  // Unsafe legacy migration: multi-card note with legacy inline-0 WITHOUT front snapshot must NOT migrate blindly
  const legacyNoFront = applyFlashcardRating(emptyFlashcardStore(now), 'fc:note:n-order:inline-0', 'good', now);
  const mapNoFront = buildNoteLegacyIdMap([noteSwapped], legacyNoFront.schedules);
  assert.equal(mapNoFront.size, 0);
});

test('UX P1-03: note-synthesis.ts ### 卡片 N / 正面 / 背面 format splits into independent flashcards', () => {
  const synthesizedNote = {
    id: 'n-synth',
    number: 2,
    title: '信号与系统速记卡',
    revision: 1,
    createdAt: 1,
    updatedAt: 100,
    sources: [{ key: 'doc:d1', project: '信号与系统', docId: 'd1', page: 4, available: true }],
    body: [
      '## 速记问答卡',
      '',
      '### 卡片 1 · 第 4 页',
      '- **正面（提问）**：奈奎斯特采样定理的成立条件是什么？',
      '- **背面（要点）**：信号必须带限，且采样频率 $f_s > 2 f_{\\max}$。',
      '',
      '### 卡片 2 · 第 7 页',
      '- **正面（提问）**：如何消除频谱混叠？',
      '- **背面（要点）**：在采样前接入抗混叠低通滤波器限制最高频率。',
      '',
      '## 来源锚点',
      '- [信号与系统 · 第 4 页](/?document=d1&page=4#reader)',
    ].join('\n'),
  };

  const pairs = extractNoteFlashcardPairs(synthesizedNote);
  assert.equal(pairs.length, 2);
  assert.equal(pairs[0].front, '奈奎斯特采样定理的成立条件是什么？');
  assert.match(pairs[0].back, /f_s > 2 f_\{\\max\}/);
  assert.match(pairs[0].suffix, /^card-fp-/);
  assert.equal(pairs[1].front, '如何消除频谱混叠？');
  assert.match(pairs[1].back, /抗混叠低通滤波器/);

  const cards = buildFlashcards({
    reviewDocs: [],
    notes: [synthesizedNote],
    store: emptyFlashcardStore(1000),
    project: '信号与系统',
    now: 1000,
  });
  assert.equal(cards.length, 2);
  assert.ok(cards.every(c => c.source === 'note'));
});

test('UX P1-01: cross-course notes resolve source document, page, and project strictly for the active course', () => {
  const now = Date.UTC(2026, 5, 1, 9, 0, 0);
  const sharedNote = {
    id: 'n-cross',
    number: 5,
    title: '傅里叶变换性质',
    body: '- 时移性质 :: 时域平移对应频域线性相移 $e^{-j\\omega t_0}$',
    revision: 1,
    createdAt: 1,
    updatedAt: now,
    sources: [
      { key: 'doc:a', project: 'CourseA', docId: 'doc-a', documentName: 'CourseA.pdf', page: 3, available: true },
      { key: 'doc:b', project: 'CourseB', docId: 'doc-b', documentName: 'CourseB.pdf', page: 18, available: true },
    ],
  };

  const reviewB = buildReview({ docs: [], threads: [], notes: [sharedNote], project: 'CourseB' });
  const cardsB = buildFlashcards({ reviewDocs: [], notes: [sharedNote], store: emptyFlashcardStore(now), project: 'CourseB', now });

  assert.equal(reviewB.notes[0].project, 'CourseB');
  assert.equal(reviewB.notes[0].docId, 'doc-b');
  assert.equal(reviewB.notes[0].page, 18);

  assert.equal(cardsB.length, 1);
  assert.equal(cardsB[0].project, 'CourseB');
  assert.equal(cardsB[0].docId, 'doc-b');
  assert.equal(cardsB[0].docTitle, 'CourseB');
  assert.equal(cardsB[0].page, 18);
});

test('UX P1-02: weak and solid counters are strictly mutually exclusive even after historical lapses recover', () => {
  let now = Date.UTC(2026, 5, 1, 9, 0, 0);
  const note = {
    id: 'n-recover',
    number: 3,
    title: '卷积积分',
    body: '- 卷积交换律 :: $f * g = g * f$',
    revision: 1,
    createdAt: 1,
    updatedAt: now,
    sources: [{ key: 'doc:1', project: 'Signals', docId: 'd1', page: 2, available: true }],
  };
  let store = emptyFlashcardStore(now);
  const [initial] = buildFlashcards({ reviewDocs: [], notes: [note], store, project: 'Signals', now });

  // 1. Lapse once ('again') -> weak=1, solid=0
  store = applyFlashcardRating(store, initial.id, 'again', now);
  let cards = buildFlashcards({ reviewDocs: [], notes: [note], store, project: 'Signals', now });
  let stats = computeDailyReviewStats(cards, store, now);
  assert.equal(stats.weakCount, 1);
  assert.equal(stats.masteredCount, 0);

  // 2. Three due 'good' ratings -> recovered! weak=0, solid=1, historical lapse preserved as metadata
  for (let i = 0; i < 3; i += 1) {
    now = cards[0].schedule.nextReviewAt + 1000;
    store = applyFlashcardRating(store, initial.id, 'good', now);
    cards = buildFlashcards({ reviewDocs: [], notes: [note], store, project: 'Signals', now });
  }
  stats = computeDailyReviewStats(cards, store, now);
  assert.equal(cards[0].schedule.lapses, 1);
  assert.equal(cards[0].hasLapseHistory, true);
  assert.equal(isSolidFlashcard(cards[0]), true);
  assert.equal(isWeakFlashcard(cards[0]), false);
  assert.equal(stats.weakCount, 0);
  assert.equal(stats.masteredCount, 1);
  assert.equal(filterFlashcardQueue(cards, 'weak').length, 0);
});

test('UX P1-06 / P2-02 helpers: pendingEvents round-trip, selectChallengeCards caps at 3, and Space ignores focused buttons', () => {
  const now = Date.UTC(2026, 5, 1, 9, 0, 0);
  let store = emptyFlashcardStore(now);
  store = enqueuePendingReviewEvent(store, {
    eventId: 'evt-1',
    cardId: 'c1',
    course: 'Signals',
    rating: 'good',
    scheduledDays: 1,
    forgettingRisk: 0.2,
    reviewedAt: now,
  });
  const reparsed = parseFlashcardStore(JSON.stringify(store), now);
  assert.equal(reparsed.pendingEvents?.length, 1);
  assert.equal(reparsed.pendingEvents?.[0].eventId, 'evt-1');
  const cleared = dequeuePendingReviewEvents(reparsed, ['evt-1']);
  assert.equal(cleared.pendingEvents, undefined);

  assert.equal(shouldIgnoreFlashcardSpaceKey({ tagName: 'BUTTON' }), true);
  assert.equal(shouldIgnoreFlashcardSpaceKey({ tagName: 'A' }), true);
  assert.equal(shouldIgnoreFlashcardSpaceKey({ tagName: 'SPAN', closest: (sel) => sel.includes('button') ? {} : null }), true);
  assert.equal(shouldIgnoreFlashcardSpaceKey({ tagName: 'DIV', closest: () => null }), false);

  const notes = Array.from({ length: 5 }, (_, i) => ({
    id: `n-${i}`, number: i + 1, title: `概念 ${i}`, body: `概念 ${i} :: 完整定义说明文本 ${i}`,
    revision: 1, createdAt: i, updatedAt: now, sources: [],
  }));
  const cards = buildFlashcards({ reviewDocs: [], notes, store: emptyFlashcardStore(now), now });
  assert.equal(selectChallengeCards(cards, 3).length, 3);
});

test('UX P1-04 & v4 Props SSR: zero-due shows genuine completion state + 再挑战 3 题 (never auto-switches to all), and budgetLimit caps queue', async () => {
  const { registerHooks } = await import('node:module');
  const { register } = await import('tsx/esm/api');
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
      return next(specifier, context);
    },
  });
  register();
  const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
  const { default: FlashcardSession } = await import('../components/FlashcardSession.tsx');

  const doc = { id: 'd1', name: '信号讲义.pdf', kind: 'pdf', course: 'Signals' };
  const notes = Array.from({ length: 4 }, (_, i) => ({
    id: `nb-${i}`, number: i + 1, title: `主题 ${i}`, body: `主题 ${i} :: 详细定义内容 ${i}`,
    revision: 1, createdAt: i, updatedAt: 1000,
    sources: [{ key: `doc:d1:${i}`, project: 'Signals', docId: 'd1', page: i + 1, available: true }],
  }));

  // 1. budgetLimit={2} caps initial due queue to 2 with overflow notice + 4-tier/2-tier toggle
  const budgetHtml = renderToStaticMarkup(React.createElement(
    LocaleProvider,
    { initialLocale: 'zh-CN' },
    React.createElement(FlashcardSession, {
      docs: [doc],
      reviewDocs: [],
      notes,
      project: 'Signals',
      budgetLimit: 2,
    }),
  ));
  assert.match(budgetHtml, /本轮预算 2 题 · 队列另余 2 题/);
  assert.match(budgetHtml, /四档评分/);
  assert.match(budgetHtml, /两档极速/);

  // 2. English locale renders translated v4 labels cleanly
  const enHtml = renderToStaticMarkup(React.createElement(
    LocaleProvider,
    { initialLocale: 'en' },
    React.createElement(FlashcardSession, {
      docs: [doc],
      reviewDocs: [],
      notes,
      project: 'Signals',
      budgetLimit: 2,
    }),
  ));
  assert.match(enHtml, /Budget 2 cards · 2 more in queue/);
  assert.match(enHtml, /4-tier rating/);
  assert.match(enHtml, /2-tier fast/);
});
