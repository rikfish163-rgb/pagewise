import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFlashcardRating,
  buildFlashcards,
  computeDailyReviewStats,
  emptyFlashcardStore,
  extractNoteFlashcardPairs,
  filterFlashcardQueue,
  parseFlashcardStore,
  previewNextIntervalLabel,
  scheduleFlashcardReview,
} from '../lib/flashcards-model.ts';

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

  const cards = buildFlashcards({ reviewDocs, notes, topicCards, store: store0, project: '信号与系统', now });
  assert.equal(cards.length, 3);
  assert.equal(cards[0].source, 'weakness');
  assert.equal(filterFlashcardQueue(cards, 'weak').length, 2); // weakness card + linked Q&A card

  const store1 = applyFlashcardRating(store0, cards[0].id, 'good', now);
  const reparsed = parseFlashcardStore(JSON.stringify(store1), now);
  const cardsAfter = buildFlashcards({ reviewDocs, notes, topicCards, store: reparsed, project: '信号与系统', now });
  const stats = computeDailyReviewStats(cardsAfter, reparsed, now);
  assert.equal(stats.reviewedToday, 1);
  assert.equal(stats.goodCount, 1);
  assert.equal(stats.progressPct, 10);
  assert.equal(stats.dueCount, 2);
});
