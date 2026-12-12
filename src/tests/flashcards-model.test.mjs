import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFlashcardRating,
  buildFlashcards,
  computeDailyReviewStats,
  emptyFlashcardStore,
  extractNoteFlashcardPairs,
  filterFlashcardQueue,
  flashcardMasteryTarget,
  indexFlashcardTopics,
  loadFlashcardStore,
  migrateLegacyFlashcardSchedules,
  persistFlashcardRating,
  parseFlashcardStore,
  previewNextIntervalLabel,
  scheduleFlashcardReview,
} from '../lib/flashcards-model.ts';

function mockStorage(t, descriptor) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...descriptor });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
}

test('a denied localStorage getter falls back to an in-memory schedule and retains new ratings', async t => {
  mockStorage(t, {
    get() { throw new DOMException('Storage is denied', 'SecurityError'); },
  });
  const now = Date.UTC(2026, 3, 1);
  const store = loadFlashcardStore('student', now);
  assert.deepEqual(store, emptyFlashcardStore(now));
  const first = await persistFlashcardRating('student', store, 'card', 'good', now, new Map());
  const second = await persistFlashcardRating('student', first, 'card', 'good', now, new Map());
  assert.equal(second.schedules.card.goodStreak, 2);
  assert.equal(second.daily.goodCount, 2);
});

test('rating writes merge against the current account store even from a stale tab', async t => {
  const data = new Map();
  mockStorage(t, { value: {
    getItem: key => data.get(key) ?? null,
    setItem: (key, raw) => { data.set(key, raw); },
  } });
  const now = Date.UTC(2026, 3, 1);
  const stale = emptyFlashcardStore(now);
  const commit = (id, rating) => persistFlashcardRating('student', stale, id, rating, now, new Map());
  await commit('first', 'good');
  await commit('second', 'hard');
  const merged = await commit('first', 'good');
  assert.deepEqual(merged.daily.reviewedIds, ['first', 'second']);
  assert.equal(merged.daily.goodCount, 2);
  assert.equal(merged.daily.hardCount, 1);
  assert.equal(merged.schedules.first.goodStreak, 2);
  assert.equal(merged.schedules.second.reps, 1);
  assert.deepEqual(loadFlashcardStore('student', now), merged);
  assert.deepEqual(loadFlashcardStore('another-student', now), stale);
});

test('scheduleFlashcardReview follows 3-tier spaced repetition progression', () => {
  const t0 = Date.UTC(2026, 3, 1, 9, 0, 0);
  const s1 = scheduleFlashcardReview(undefined, 'c1', 'good', t0);
  assert.equal(s1.intervalDays, 1);
  assert.equal(s1.streak, 1);
  assert.equal(s1.reps, 1);

  const s2 = scheduleFlashcardReview(s1, 'c1', 'good', t0 + 86_400_000);
  assert.equal(s2.intervalDays, 3);
  assert.equal(s2.streak, 2);

  const s3 = scheduleFlashcardReview(s2, 'c1', 'good', t0 + 4 * 86_400_000);
  assert.equal(s3.intervalDays, 7);
  assert.equal(s3.streak, 3);

  const sHard = scheduleFlashcardReview(s3, 'c1', 'hard', t0 + 11 * 86_400_000);
  assert.ok(sHard.intervalDays > 7 && sHard.intervalDays < 14);
  assert.ok(sHard.ease < s3.ease);

  const sAgain = scheduleFlashcardReview(sHard, 'c1', 'again', t0 + 20 * 86_400_000);
  assert.equal(sAgain.intervalDays, 0);
  assert.equal(sAgain.streak, 0);
  assert.equal(sAgain.lapses, 1);
  assert.equal(sAgain.nextReviewAt, t0 + 20 * 86_400_000 + 600_000);

  assert.equal(previewNextIntervalLabel(undefined, 'c1', 'again', 'zh-CN', t0), '10 分钟后');
  assert.equal(previewNextIntervalLabel(undefined, 'c1', 'good', 'zh-CN', t0), '1 天后');
});

test('extractNoteFlashcardPairs parses Q&A headings, RemNote :: inline pairs, and falls back to concept card', () => {
  const qaNote = {
    id: 'n1', number: 1, title: '采样笔记', revision: 1, createdAt: 1, updatedAt: 10, sources: [],
    body: '## 速记问答卡\n### Q1: 什么是奈奎斯特频率？\n最高频率的两倍 $f_s \\ge 2f_m$。\n### Q2: 混叠如何避免？\n采样前加抗混叠低通滤波器。',
  };
  const qaPairs = extractNoteFlashcardPairs(qaNote);
  assert.equal(qaPairs.length, 2);
  assert.match(qaPairs[0].front, /奈奎斯特/);
  assert.match(qaPairs[0].back, /2f_m/);

  const inlineNote = {
    id: 'n2', number: 2, title: '线性代数速记', revision: 1, createdAt: 1, updatedAt: 10, sources: [],
    body: '- 正交矩阵 :: 满足 $Q^T Q = I$ 的实方阵\n- 特征值 :: 满足 $Av = \\lambda v$ 的标量 $\\lambda$',
  };
  const inlinePairs = extractNoteFlashcardPairs(inlineNote);
  assert.equal(inlinePairs.length, 2);
  assert.equal(inlinePairs[0].front, '正交矩阵');
  assert.match(inlinePairs[0].back, /Q\^T Q/);

  const conceptNote = {
    id: 'n3', number: 3, title: '拉普拉斯变换收敛域', revision: 1, createdAt: 1, updatedAt: 10, sources: [],
    body: '收敛域 ROC 是复平面上使积分绝对收敛的 $\\sigma$ 区间，不含任何极点。',
  };
  const conceptPairs = extractNoteFlashcardPairs(conceptNote);
  assert.equal(conceptPairs.length, 1);
  assert.equal(conceptPairs[0].suffix, 'concept');
});

test('buildFlashcards prioritizes weakness & due cards, tracks daily stats, and round-trips store JSON', () => {
  const now = Date.UTC(2026, 3, 2, 12, 0, 0);
  const store0 = emptyFlashcardStore(now, 10);
  const docs = [{ id: 'd1', name: '信号讲义.pdf', kind: 'pdf', course: '信号与系统' }];
  const reviewDocs = [{
    doc: docs[0],
    noteIds: [],
    entries: [{
      key: 'review:t1:0',
      docId: 'd1',
      threadId: 't1',
      page: 4,
      threadStart: false,
      question: '为什么会发生频谱混叠？',
      answer: '当采样率低于两倍最高频率时，周期延拓频谱发生重叠。',
      sourcePages: [4],
      noteIds: [],
    }],
  }];
  const topicCards = [{
    key: 'aliasing',
    topic: '频谱混叠条件',
    stage: 'review',
    count: 2,
    evidence: [{
      documentId: 'd1',
      threadId: 't1',
      file: '信号讲义.pdf',
      page: 4,
      question: '为什么混叠？',
      askedAt: now - 3 * 86_400_000,
      detail: '混淆了最高频率与带宽',
      kind: 'gap',
      misconception: '误以为采样率大于带宽即可',
    }],
  }];
  const notes = [{
    id: 'n1', number: 1, title: '奈奎斯特准则', revision: 1, createdAt: 1, updatedAt: now,
    body: '采样频率必须严格大于最高信号频率的两倍，否则高频折叠进基带。',
    sources: [{ key: 'doc:d1', project: '信号与系统', docId: 'd1', documentName: '信号讲义.pdf', page: 4, available: true }],
  }];

  const topicIndex = indexFlashcardTopics(topicCards.map(card => ({ course: '信号与系统', card })), now);
  const cards = buildFlashcards({ reviewDocs, notes, topicIndex, store: store0, project: '信号与系统', now });
  assert.equal(cards.length, 3);
  assert.equal(cards[0].source, 'weakness');
  assert.equal(filterFlashcardQueue(cards, 'weak').length, 2); // weakness card + linked Q&A card

  const store1 = applyFlashcardRating(store0, cards[0].id, 'good', now);
  const reparsed = parseFlashcardStore(JSON.stringify(store1), now);
  const cardsAfter = buildFlashcards({ reviewDocs, notes, topicIndex, store: reparsed, project: '信号与系统', now });
  const stats = computeDailyReviewStats(cardsAfter, reparsed, now);
  assert.equal(stats.reviewedToday, 1);
  assert.equal(stats.goodCount, 1);
  assert.equal(stats.goal, 3);
  assert.equal(stats.progressPct, 33);
  assert.equal(stats.dueCount, 2);
});

function courseTopic(course, key = 'shared') {
  return {
    course,
    card: {
      key, topic: `${course} concept`, stage: 'review', count: 1,
      evidence: [{
        documentId: course, threadId: 'thread', file: `${course}.pdf`, page: 2,
        question: 'Explain the concept', detail: 'A common mistake', askedAt: 1, kind: 'gap',
      }],
    },
  };
}

test('all-project flashcards isolate same-key topics, their schedules, and Q&A matches by course', () => {
  const now = Date.UTC(2026, 3, 1);
  const topicIndex = indexFlashcardTopics(['Signals', 'Algebra'].map(course => courseTopic(course)), now);
  const reviewDocs = ['Signals', 'Algebra'].map(course => ({
    doc: { id: course, name: `${course}.pdf`, kind: 'pdf', course },
    noteIds: [],
    entries: [{
      key: course, threadId: 'thread', page: 2, question: 'Explain the concept', answer: 'The answer',
    }],
  }));
  const signalsId = 'fc:weak:Signals::shared';
  const algebraId = 'fc:weak:Algebra::shared';
  const legacyId = 'fc:weak:shared';
  const legacyStore = applyFlashcardRating(emptyFlashcardStore(now), legacyId, 'good', now);
  const store = applyFlashcardRating(migrateLegacyFlashcardSchedules(legacyStore, topicIndex.legacyIds), signalsId, 'good', now);
  const cards = buildFlashcards({ reviewDocs, notes: [], topicIndex, store, now });
  const weaknesses = new Map(cards.filter(card => card.source === 'weakness').map(card => [card.id, card]));
  assert.equal(weaknesses.size, 2);
  assert.equal(weaknesses.get(signalsId).schedule.reps, 1);
  assert.equal(weaknesses.get(algebraId).schedule.reps, 0);
  assert.equal(weaknesses.get(algebraId).project, 'Algebra');
  assert.ok(store.schedules[legacyId]);
  for (const card of cards.filter(card => card.source === 'qa')) {
    assert.equal(card.hint, `${card.project} concept`);
  }
});

test('legacy schedules and daily review IDs migrate only to a unique course topic', () => {
  const now = Date.UTC(2026, 3, 1);
  const legacyId = 'fc:weak:shared';
  const cardId = 'fc:weak:Signals::shared';
  const legacy = applyFlashcardRating(emptyFlashcardStore(now), legacyId, 'good', now);
  const { legacyIds } = indexFlashcardTopics([courseTopic('Signals'), courseTopic('Signals')], now);
  const migrated = migrateLegacyFlashcardSchedules(legacy, legacyIds);
  assert.equal(migrated.schedules[legacyId], undefined);
  assert.equal(migrated.schedules[cardId].cardId, cardId);
  assert.equal(migrated.schedules[cardId].goodStreak, 1);
  assert.deepEqual(migrated.daily.reviewedIds, [cardId]);
});

test('mastery sync targets the owning course after consecutive Good ratings only', () => {
  const now = Date.UTC(2026, 3, 1);
  const store = emptyFlashcardStore(now);
  const [card] = buildFlashcards({
    reviewDocs: [], notes: [], topicIndex: indexFlashcardTopics([courseTopic('Signals')], now), store, now,
  });
  const rate = (...ratings) => ratings.reduce((schedule, rating) =>
    scheduleFlashcardReview(schedule, card.id, rating, now), undefined);

  assert.equal(rate('hard', 'good').streak, 2);
  assert.equal(flashcardMasteryTarget(card, rate('hard', 'good')), null);
  assert.equal(flashcardMasteryTarget(card, rate('good', 'again', 'good')), null);
  assert.equal(flashcardMasteryTarget(card, rate('good', 'hard', 'good')), null);
  assert.deepEqual(flashcardMasteryTarget(card, rate('good', 'good')), { course: 'Signals', topicKey: 'shared' });

  const { goodStreak, ...legacySchedule } = rate('hard', 'good');
  assert.equal(goodStreak, 1);
  const restored = parseFlashcardStore(JSON.stringify({ schedules: { [card.id]: legacySchedule } }), now);
  assert.equal(restored.schedules[card.id].goodStreak, 1);
  assert.equal(flashcardMasteryTarget(card, restored.schedules[card.id]), null);
});

test('v1 schedule migration preserves the deadline and keeps Easy separate from consecutive Good', () => {
  const now = Date.UTC(2026, 11, 12);
  const legacy = parseFlashcardStore(JSON.stringify({ schedules:{ card:{
    intervalDays:3, reps:2, ease:2.4, streak:2, lastRating:'good', lastReviewedAt:now, nextReviewAt:now+259200000,
  } } }), now);
  assert.equal(legacy.schedules.card.nextReviewAt,now+259200000);
  assert.equal(previewNextIntervalLabel(legacy.schedules.card,'card','good','zh-CN',now),'4 天后');
  const next = applyFlashcardRating(legacy,'card','easy',now);
  const saved = parseFlashcardStore(JSON.stringify(next),now);
  assert.deepEqual(saved,next);
  assert.equal(saved.daily.easyCount,1);
  assert.equal(saved.daily.goodCount,0);
  assert.equal(saved.schedules.card.goodStreak,0);
  assert.ok(saved.schedules.card.scheduledDays > 4);
});

test('flashcards ground quick-ask fronts with topic/image, deduplicate one-click notes, retain :: formulas, and keep weakCount & daily goal accurate', () => {
  const now = Date.UTC(2026, 4, 1, 10, 0, 0);
  const store0 = emptyFlashcardStore(now); // default goal = 12
  const doc = { id: 'd-math', name: '矩阵微积分.pdf', kind: 'pdf', course: '矩阵微积分' };
  const reviewDocs = [{
    doc,
    noteIds: ['n-quick'],
    entries: [{
      key: 'review:t-crop:0',
      docId: 'd-math',
      threadId: 't-crop',
      page: 2,
      threadStart: false,
      question: '请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。',
      answer: '### 雅可比矩阵与链式法则\n复合函数导数等于雅可比矩阵乘积 $J_{f\\circ g} = J_f \\cdot J_g$。',
      selectionText: 'The Matrix Calculus chain rule for vector functions',
      image: '/api/study/threads/t-crop/image',
      rect: [0.1, 0.2, 0.5, 0.25],
      topic: '雅可比矩阵与链式法则',
      sourcePages: [2],
      noteIds: ['n-quick'],
    }],
  }];
  // One-click saved note sharing threadId 't-crop' (no :: inline pairs) must NOT create a duplicate card
  const oneClickNote = {
    id: 'n-quick',
    number: 1,
    title: '雅可比矩阵与链式法则',
    body: '## 矩阵微积分 · 讨论笔记\n### 问题\n请逐步推导框选区域中的公式或定理\n### 回答\n复合函数导数等于雅可比矩阵乘积。',
    tags: ['雅可比矩阵'],
    revision: 1,
    createdAt: 1,
    updatedAt: now,
    sources: [{ key: 'thread:t-crop', project: '矩阵微积分', docId: 'd-math', threadId: 't-crop', page: 2, available: true }],
  };
  // Explicit :: inline note with supporting formula line keeps the formula on the card back
  const inlineFormulaNote = {
    id: 'n-inline',
    number: 2,
    title: '采样公式卡',
    body: '- 奈奎斯特采样条件 :: 采样频率必须严格大于信号最高频率的两倍\n$$f_s > 2 f_{\\max}$$\n其中 $f_{\\max}$ 为最高频率分量。',
    revision: 1,
    createdAt: 2,
    updatedAt: now,
    sources: [{ key: 'doc:d-math', project: '矩阵微积分', docId: 'd-math', page: 3, available: true }],
  };

  const cards = buildFlashcards({
    reviewDocs,
    notes: [oneClickNote, inlineFormulaNote],
    store: store0,
    project: '矩阵微积分',
    now,
  });

  // 1 QA card (deduplicated against oneClickNote) + 1 :: inline card = 2 cards total
  assert.equal(cards.length, 2);
  const qaCard = cards.find(c => c.source === 'qa');
  assert.ok(qaCard);
  assert.doesNotMatch(qaCard.front, /请逐步推导框选区域中的公式/);
  assert.match(qaCard.front, /雅可比矩阵与链式法则/);
  assert.equal(qaCard.image, '/api/study/threads/t-crop/image');
  assert.equal(qaCard.anchorExcerpt, 'The Matrix Calculus chain rule for vector functions');
  assert.equal(qaCard.noteId, 'n-quick');

  const inlineCard = cards.find(c => c.source === 'note');
  assert.ok(inlineCard);
  assert.match(inlineCard.back, /f_s > 2 f_\{\\max\}/);

  // Adaptive daily goal: 2 cards total < default 12 => goal scales to 2
  const stats0 = computeDailyReviewStats(cards, store0, now);
  assert.equal(stats0.goal, 2);
  assert.equal(stats0.reviewedToday, 0);
  assert.equal(stats0.weakCount, 0);

  // Rating 'again' must NOT inflate reviewedToday or shrink goal, and MUST increment weakCount to match weak queue
  const storeAgain = applyFlashcardRating(store0, qaCard.id, 'again', now);
  const cardsAfterAgain = buildFlashcards({ reviewDocs, notes: [oneClickNote, inlineFormulaNote], store: storeAgain, project: '矩阵微积分', now });
  const statsAgain = computeDailyReviewStats(cardsAfterAgain, storeAgain, now);
  assert.equal(statsAgain.reviewedToday, 0);
  assert.equal(statsAgain.againCount, 1);
  assert.equal(statsAgain.goal, 2);
  assert.equal(statsAgain.weakCount, 1);
  assert.equal(statsAgain.weakCount, filterFlashcardQueue(cardsAfterAgain, 'weak').length);

  // Rating 'hard' on the 2nd card increments reviewedToday and weakCount (both agree with filterFlashcardQueue('weak'))
  const storeHard = applyFlashcardRating(storeAgain, inlineCard.id, 'hard', now);
  const cardsAfterHard = buildFlashcards({ reviewDocs, notes: [oneClickNote, inlineFormulaNote], store: storeHard, project: '矩阵微积分', now });
  const statsHard = computeDailyReviewStats(cardsAfterHard, storeHard, now);
  assert.equal(statsHard.reviewedToday, 1);
  assert.equal(statsHard.weakCount, 2);
  assert.equal(statsHard.weakCount, filterFlashcardQueue(cardsAfterHard, 'weak').length);

  // When 15 cards exist, daily goal caps at default 12
  const manyNotes = Array.from({ length: 15 }, (_, idx) => ({
    id: `n-bulk-${idx}`,
    number: idx + 10,
    title: `概念 ${idx}`,
    body: `这是第 ${idx} 条独立学习笔记的正文内容与推导要点。`,
    revision: 1,
    createdAt: idx,
    updatedAt: now,
    sources: [{ key: `doc:bulk-${idx}`, project: '矩阵微积分', docId: 'd-math', page: idx + 1, available: true }],
  }));
  const manyCards = buildFlashcards({ reviewDocs: [], notes: manyNotes, store: store0, project: '矩阵微积分', now });
  assert.equal(computeDailyReviewStats(manyCards, store0, now).goal, 12);
});

test('FlashcardSession SSR renders cropped image, clean topic front, new-card badge without 0% risk, and adaptive goal', async () => {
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
  const doc = { id: 'd1', name: '矩阵微积分.pdf', kind: 'pdf', course: '矩阵微积分' };
  const html = renderToStaticMarkup(React.createElement(
    LocaleProvider,
    { initialLocale: 'zh-CN' },
    React.createElement(FlashcardSession, {
      docs: [doc],
      reviewDocs: [{
        doc,
        noteIds: [],
        entries: [{
          key: 'r-crop',
          docId: 'd1',
          threadId: 't-crop',
          page: 2,
          threadStart: false,
          question: '请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。',
          answer: '### 雅可比矩阵\n核心结论为 $J_{f\\circ g} = J_f J_g$。',
          image: '/api/study/threads/t-crop/image',
          topic: '雅可比矩阵',
          sourcePages: [2],
          noteIds: [],
        }],
      }],
      notes: [],
    }),
  ));
  assert.match(html, /\/api\/study\/threads\/t-crop\/image/);
  assert.match(html, /雅可比矩阵/);
  assert.doesNotMatch(html, /请逐步推导框选区域中的公式/);
  assert.match(html, /首次学习/);
  assert.doesNotMatch(html, /遗忘风险 0%/);
  assert.match(html, /0 \/ 1 张卡片/);
});
