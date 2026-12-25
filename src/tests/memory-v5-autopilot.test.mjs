/**
 * Memory v5 Auto-Pilot, Lumen State & Hardening Invariant Suite (T6).
 * Verifies all 10 frozen Memory/Flow invariants + Codex Bug #1-#5 guards + Focus 15m preset.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applyMigrations } from './sqlite-migrations.mjs';
import {
  applyFlowFeedback,
  buildAutoPilotFlowPlan,
  isFallbackOutlineTitle,
  requeueOnce,
} from '../lib/auto-pilot-flow.ts';
import {
  deriveLumenState,
  lumenBreathes,
  shouldTriggerMasteryJump,
} from '../lib/lumen-state.ts';
import {
  BYOK_AUTO_CONSENT_KEY,
  enqueuePendingFeedback,
  hasAutomaticMemoryConsent,
  readPendingFeedback,
  readStoredByokAutoConsent,
  writePendingFeedback,
} from '../lib/learning-memory.ts';
import {
  buildInvalidateSignalStmt,
  listCourseTopicEdges,
  recordColdProbeResult,
  recordMemorySignal,
  upsertConceptEdge,
} from '../server/memory-signals.ts';
import { handleMemoryRoutes } from '../server/memory-routes.ts';
import { handleFocus } from '../server/focus-service.ts';
import { buildDigestReflection } from '../lib/daily-digest.ts';

const NOW = Date.parse('2026-12-15T12:00:00Z');

function makeMemoryDb(sql) {
  return {
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const stmt of statements) results.push(await stmt.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
    prepare(query) {
      let values = [];
      return {
        bind(...v) {
          values = v;
          return this;
        },
        async all() {
          return { results: sql.prepare(query).all(...values) };
        },
        async first() {
          return sql.prepare(query).get(...values) ?? null;
        },
        async run() {
          return { meta: sql.prepare(query).run(...values) };
        },
      };
    },
  };
}

function createMemoryFixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  applyMigrations(sql);
  sql.exec(
    'CREATE TABLE IF NOT EXISTS study_mastery (owner TEXT NOT NULL, thread_id TEXT NOT NULL, question TEXT NOT NULL, mastered_at INTEGER, PRIMARY KEY (owner, thread_id, question))',
  );
  const db = makeMemoryDb(sql);
  const ctx = {
    db,
    owner: 'alice',
    ensureMastery: async () => {},
    personalFor: async () => null,
    runMemoryModel: async () => '{}',
  };
  async function getInsights(query = '') {
    const req = new Request(`http://localhost/api/study/memory/insights${query}`);
    const res = await handleMemoryRoutes(req, ['memory', 'insights'], ctx);
    assert.equal(res.status, 200);
    return res.json();
  }
  return { sql, db, ctx, getInsights };
}

function makeFakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

function makeInsightsFixture(overrides = {}) {
  return {
    generatedAt: NOW,
    course: null,
    summary: {
      dueTodayCount: 0,
      dueFlashcardsCount: 0,
      allCaughtUp: false,
      urgentTopicsCount: 0,
      estimatedMinutes: 0,
      overallMasteryPct: 60,
      pendingSignalsCount: 0,
      hasStudyHistory: true,
      reviewedFlashcardsCount: 0,
      ...overrides.summary,
    },
    todayQueue: overrides.todayQueue ?? [],
    extraRecommended: overrides.extraRecommended ?? [],
    pageHighlights: overrides.pageHighlights ?? [],
    recommendedBudget: overrides.recommendedBudget ?? 3,
  };
}

function makeItem(overrides) {
  return {
    topicKey: 'topic-1',
    topic: '拉普拉斯变换收敛域',
    course: '信号与系统',
    taskKind: 'repair',
    urgencyScore: 85,
    masteryPct: 35,
    retrievabilityPct: 55,
    confidence: 0.72,
    band: 'weak',
    humanSummary: '收敛域与极点位置易混淆',
    estimatedMinutes: 4,
    recommendedAction: 'drill',
    evidenceBadges: ['出现 2 次卡点'],
    actions: {
      drillPrompt: '请围绕拉普拉斯收敛域出一道诊断题',
      sourceDeepLink: '/?document=doc-1&page=4#reader',
      flashcardFilterKey: 'topic-1',
    },
    ...overrides,
  };
}

test('Invariant 1: cold_probe self-assessment never inflates BKT K, and fallback outline titles are filtered out', async (t) => {
  const { sql, db } = createMemoryFixture(t);
  sql.exec("INSERT INTO documents VALUES('doc-1','alice','signals.pdf','pdf','信号与系统','k1',1)");

  // Establish initial topic state at K=0.35 via a neutral cold probe (knewIt=true)
  const first = await recordColdProbeResult(
    db,
    'alice',
    {
      course: '信号与系统',
      topicKey: 'roc',
      topic: '拉普拉斯收敛域',
      docId: 'doc-1',
      page: 3,
      knewIt: true,
      dedupeKey: 'probe:1',
    },
    NOW,
  );
  assert.ok(first);
  const row1 = sql
    .prepare('SELECT bkt_mastery, diagnostic_confidence, progress_count, resolved_at FROM memory_topic_state WHERE topic_key = ?')
    .get('roc');
  assert.equal(row1.bkt_mastery, 0.35, 'knewIt self-report must keep K strictly unchanged (0 BKT gain)');
  assert.equal(row1.progress_count, 0);
  assert.equal(row1.resolved_at, null);
  assert.ok(row1.diagnostic_confidence > 0.25, 'confidence rises gently on coverage');

  // Even direct recordMemorySignal with payload.probeSelf=true & outcome=positive must enforce 0 BKT gain
  await recordMemorySignal(
    db,
    'alice',
    {
      course: '信号与系统',
      topicKey: 'roc',
      sourceKind: 'drill',
      outcome: 'positive',
      dedupeKey: 'probe:direct-positive',
      payload: { probeSelf: true },
    },
    NOW + 1000,
  );
  const row2 = sql
    .prepare('SELECT bkt_mastery, progress_count FROM memory_topic_state WHERE topic_key = ?')
    .get('roc');
  assert.equal(row2.bkt_mastery, 0.35);
  assert.equal(row2.progress_count, 0);

  // Negative self-report writes friction (0 BKT penalty, raises weakness attention)
  await recordColdProbeResult(
    db,
    'alice',
    {
      course: '信号与系统',
      topicKey: 'roc',
      docId: 'doc-1',
      page: 3,
      knewIt: false,
      dedupeKey: 'probe:2',
    },
    NOW + 2000,
  );
  const row3 = sql
    .prepare('SELECT bkt_mastery, weakness_score, gap_count FROM memory_topic_state WHERE topic_key = ?')
    .get('roc');
  assert.equal(row3.bkt_mastery, 0.35);
  assert.equal(row3.gap_count, 0);
  assert.ok(row3.weakness_score >= 14);

  // Fallback outline heading filter rejects "第 1 页", "Page 4", "Slide 2" and accepts real chapters
  assert.equal(isFallbackOutlineTitle('第 1 页'), true);
  assert.equal(isFallbackOutlineTitle('Page 12'), true);
  assert.equal(isFallbackOutlineTitle('Slide 3'), true);
  assert.equal(isFallbackOutlineTitle('4.2 奈奎斯特采样定理'), false);

  const coldPlan = buildAutoPilotFlowPlan({
    insights: makeInsightsFixture({ summary: { hasStudyHistory: false } }),
    flashcards: [],
    budgetMinutes: 3,
    docs: [{ id: 'doc-1', name: 'signals.pdf', course: '信号与系统' }],
    outlines: {
      'doc-1': [
        { title: '第 1 页', page: 1 },
        { title: 'Page 2', page: 2 },
        { title: 'Slide 3', page: 3 },
        { title: '4.2 奈奎斯特采样定理', page: 8 },
      ],
    },
  });
  assert.equal(coldPlan.steps.length, 1);
  assert.equal(coldPlan.steps[0].kind, 'cold_probe');
  assert.equal(coldPlan.steps[0].topic, '4.2 奈奎斯特采样定理');
});

test('Invariant 2 (Codex Bug #4): 5 coral highlights on same page count as 1 friction, and 1:1 invalidation drops friction to 0', async (t) => {
  const { sql, db, getInsights } = createMemoryFixture(t);
  sql.exec("INSERT INTO documents VALUES('doc-1','alice','signals.pdf','pdf','信号与系统','k1',1)");

  // Record 5 coral highlight friction signals on the exact same (doc-1, page 5)
  for (let i = 1; i <= 5; i += 1) {
    await recordMemorySignal(
      db,
      'alice',
      {
        course: '信号与系统',
        topicKey: 'convolution',
        topic: '卷积积分',
        docId: 'doc-1',
        page: 5,
        sourceKind: 'highlight',
        outcome: 'friction',
        dedupeKey: `hl:coral:${i}`,
      },
      NOW + i * 100,
    );
  }

  // With active highlights, unverified topic with friction >= 1 enters todayQueue
  const before = await getInsights('?course=信号与系统');
  assert.equal(before.todayQueue.length, 1);
  assert.equal(before.todayQueue[0].topicKey, 'convolution');

  // Verify 5 highlights on same page produce same urgency as 1 highlight (distinct page dedupe)
  const urgencyWithFive = before.todayQueue[0].urgencyScore;
  await db.batch([
    buildInvalidateSignalStmt(db, 'alice', 'hl:coral:2', NOW + 1000),
    buildInvalidateSignalStmt(db, 'alice', 'hl:coral:3', NOW + 1000),
    buildInvalidateSignalStmt(db, 'alice', 'hl:coral:4', NOW + 1000),
    buildInvalidateSignalStmt(db, 'alice', 'hl:coral:5', NOW + 1000),
  ]);
  const withOne = await getInsights('?course=信号与系统');
  assert.equal(withOne.todayQueue.length, 1);
  assert.equal(withOne.todayQueue[0].urgencyScore, urgencyWithFive);

  // Invalidate the final highlight -> friction drops cleanly to 0 and stale highlight-only topic is cleaned up
  await db.batch([buildInvalidateSignalStmt(db, 'alice', 'hl:coral:1', NOW + 2000)]);
  const afterAllInvalidated = await getInsights('?course=信号与系统');
  assert.equal(afterAllInvalidated.todayQueue.length, 0);
});

test('Invariant 3: listCourseTopicEdges returns zero-cost course-isolated active directed edges', async (t) => {
  const { db } = createMemoryFixture(t);
  await upsertConceptEdge(db, {
    owner: 'alice',
    course: '信号与系统',
    fromTopicKey: 'fourier',
    toTopicKey: 'sampling',
    relation: 'prerequisite',
    weight: 0.9,
    confidence: 0.85,
    now: NOW,
  });
  await upsertConceptEdge(db, {
    owner: 'alice',
    course: '信号与系统',
    fromTopicKey: 'laplace',
    toTopicKey: 'fourier',
    relation: 'contrast',
    weight: 0.7,
    confidence: 0.8,
    now: NOW,
  });
  // Expired edge should be excluded
  await upsertConceptEdge(db, {
    owner: 'alice',
    course: '信号与系统',
    fromTopicKey: 'old',
    toTopicKey: 'fourier',
    relation: 'prerequisite',
    validTo: NOW - 1000,
    now: NOW - 5000,
  });
  // Other course & other owner must never leak
  await upsertConceptEdge(db, {
    owner: 'alice',
    course: '线性代数',
    fromTopicKey: 'det',
    toTopicKey: 'eigen',
    relation: 'prerequisite',
    now: NOW,
  });
  await upsertConceptEdge(db, {
    owner: 'bob',
    course: '信号与系统',
    fromTopicKey: 'secret',
    toTopicKey: 'sampling',
    relation: 'prerequisite',
    now: NOW,
  });

  const edges = await listCourseTopicEdges(db, 'alice', '信号与系统', { now: NOW });
  assert.equal(edges.length, 2);
  assert.deepEqual(
    edges.map((e) => [e.fromTopicKey, e.toTopicKey, e.relation]),
    [
      ['fourier', 'sampling', 'prerequisite'],
      ['laplace', 'fourier', 'contrast'],
    ],
  );
});

test('Invariant 4: Site (session-only) and BYOK (1-time persisted) automatic memory consent gates + offline feedback retry queue', () => {
  const emptyStorage = makeFakeStorage();
  // Fresh BYOK user starts with consent=false (no silent background LLM calls!)
  const fresh = readStoredByokAutoConsent(emptyStorage);
  assert.deepEqual(fresh, { byokAutoConsent: false, personalAutomatic: false });
  assert.equal(
    hasAutomaticMemoryConsent({ freeQuestion: true, siteAutomatic: false, ...fresh }),
    false,
  );

  // Explicit 1-time BYOK consent persists cleanly
  const consentedStorage = makeFakeStorage({ [BYOK_AUTO_CONSENT_KEY]: 'granted' });
  const consented = readStoredByokAutoConsent(consentedStorage);
  assert.deepEqual(consented, { byokAutoConsent: true, personalAutomatic: true });
  assert.equal(
    hasAutomaticMemoryConsent({ freeQuestion: true, siteAutomatic: false, ...consented }),
    true,
  );

  // Site model ignores BYOK consent and strictly requires session-scoped siteAutomatic
  assert.equal(
    hasAutomaticMemoryConsent({ freeQuestion: false, siteAutomatic: false, byokAutoConsent: true, personalAutomatic: true }),
    false,
  );
  assert.equal(
    hasAutomaticMemoryConsent({ freeQuestion: false, siteAutomatic: true, byokAutoConsent: false, personalAutomatic: false }),
    true,
  );

  // Offline feedback queue deduplicates idempotently and clears cleanly
  const queueStorage = makeFakeStorage();
  enqueuePendingFeedback({ course: 'Math', topicKey: 'ode', action: 'snooze', snoozeDays: 3 }, queueStorage);
  enqueuePendingFeedback({ course: 'Math', topicKey: 'ode', action: 'snooze', snoozeDays: 5 }, queueStorage);
  enqueuePendingFeedback({ course: 'Math', topicKey: 'pde', action: 'confirm_mastered' }, queueStorage);
  const queued = readPendingFeedback(queueStorage);
  assert.equal(queued.length, 2);
  assert.equal(queued[0].topicKey, 'ode');
  assert.equal(queued[0].snoozeDays, 5);
  assert.equal(queued[1].topicKey, 'pde');
  writePendingFeedback([], queueStorage);
  assert.deepEqual(readPendingFeedback(queueStorage), []);
});

test('Invariant 5 & 6: deriveLumenState distinguishes empty_onboarding vs cold_start_probe vs all_caught_up, offline fallback & mastery jump dedupe', () => {
  // 0 docs -> empty_onboarding
  assert.equal(
    deriveLumenState({ insights: null, loading: false, offline: false, docsCount: 0 }),
    'empty_onboarding',
  );
  // Has docs, insights loading -> loading (no breathing)
  assert.equal(
    deriveLumenState({ insights: null, loading: true, offline: false, docsCount: 2 }),
    'loading',
  );
  assert.equal(lumenBreathes('loading'), false);
  // Has docs, offline -> offline (no breathing)
  assert.equal(
    deriveLumenState({ insights: null, loading: false, offline: true, docsCount: 2 }),
    'offline',
  );
  assert.equal(lumenBreathes('offline'), false);
  // Has docs, 0 study history -> cold_start_probe (NEVER falsely all_caught_up!)
  assert.equal(
    deriveLumenState({
      insights: makeInsightsFixture({ summary: { hasStudyHistory: false, allCaughtUp: false } }),
      loading: false,
      offline: false,
      docsCount: 2,
    }),
    'cold_start_probe',
  );
  // Real study history & 0 due -> all_caught_up
  assert.equal(
    deriveLumenState({
      insights: makeInsightsFixture({ summary: { hasStudyHistory: true, allCaughtUp: true, dueTodayCount: 0 } }),
      loading: false,
      offline: false,
      docsCount: 2,
    }),
    'all_caught_up',
  );

  // Offline insights===null degrades gracefully to local due flashcards
  const offlinePlan = buildAutoPilotFlowPlan({
    insights: null,
    budgetMinutes: 3,
    flashcards: [{ id: 'fc-1', topic: '欧拉公式', course: '复变函数', docId: 'd1', page: 2, due: true }],
  });
  assert.equal(offlinePlan.offline, true);
  assert.equal(offlinePlan.steps.length, 1);
  assert.equal(offlinePlan.steps[0].kind, 'retain_card');

  // Mastery jump triggers once across >=5% gain and dedupes in same session
  const celebrated = new Set();
  const delta1 = { topicKey: 'roc', course: '信号与系统', prevMasteryPct: 52, masteryPct: 74, retrievabilityPct: 90, band: 'solid', updatedAt: NOW };
  assert.equal(shouldTriggerMasteryJump(delta1, { prevBand: 'shaky', seenDedupeKeys: celebrated, dedupeKey: 'roc:1' }), true);
  assert.equal(shouldTriggerMasteryJump(delta1, { prevBand: 'shaky', seenDedupeKeys: celebrated, dedupeKey: 'roc:1' }), false);
  // Failing a cold probe (unverified -> weak) must NEVER trigger mastery jump
  const deltaFail = { topicKey: 'probe-1', course: '信号与系统', prevMasteryPct: 35, masteryPct: 30, retrievabilityPct: 80, band: 'weak', updatedAt: NOW };
  assert.equal(shouldTriggerMasteryJump(deltaFail, { prevBand: 'unverified', seenDedupeKeys: celebrated, dedupeKey: 'probe:fail' }), false);
});

test('Invariant 7, 8 & 9: single-course ?course= scope, expanded extraRecommended, applyFlowFeedback backfill & requeueOnce max-1-retry', async (t) => {
  const { sql, db, getInsights } = createMemoryFixture(t);
  sql.exec("INSERT INTO documents VALUES('d-sig','alice','sig.pdf','pdf','信号与系统','ks',1)");
  sql.exec("INSERT INTO documents VALUES('d-la','alice','la.pdf','pdf','线性代数','kl',1)");

  // Seed 6 weak topics in 信号与系统 and 2 in 线性代数
  for (let i = 1; i <= 6; i += 1) {
    await recordMemorySignal(
      db,
      'alice',
      {
        course: '信号与系统',
        topicKey: `sig-${i}`,
        topic: `信号主题 ${i}`,
        docId: 'd-sig',
        page: i,
        sourceKind: 'drill',
        outcome: 'negative',
        dedupeKey: `neg:sig:${i}`,
      },
      NOW - i * 1000,
    );
  }
  await recordMemorySignal(
    db,
    'alice',
    {
      course: '线性代数',
      topicKey: 'la-1',
      topic: '特征值分解',
      docId: 'd-la',
      page: 1,
      sourceKind: 'drill',
      outcome: 'negative',
      dedupeKey: 'neg:la:1',
    },
    NOW,
  );

  const scoped = await getInsights('?course=信号与系统');
  assert.equal(scoped.course, '信号与系统');
  assert.equal(scoped.todayQueue.length, 3);
  assert.equal(scoped.extraRecommended.length, 3);
  assert.ok([...scoped.todayQueue, ...scoped.extraRecommended].every((item) => item.course === '信号与系统'));

  // Auto-Pilot plan consumes both todayQueue and extraRecommended, and applyFlowFeedback backfills cleanly
  const itemA = makeItem({ topicKey: 'a', topic: 'A', estimatedMinutes: 2 });
  const itemB = makeItem({ topicKey: 'b', topic: 'B', estimatedMinutes: 2 });
  const itemC = makeItem({ topicKey: 'c', topic: 'C', estimatedMinutes: 2 });
  const plan = buildAutoPilotFlowPlan({
    insights: makeInsightsFixture({
      summary: { dueTodayCount: 3, urgentTopicsCount: 3, hasStudyHistory: true },
      todayQueue: [itemA, itemB],
      extraRecommended: [itemC],
    }),
    flashcards: [],
    budgetMinutes: 3,
    cardLimit: 2,
  });
  assert.equal(plan.steps.length, 1); // 120s <= 180s, second 120s overflows into overflowPool
  assert.ok(plan.overflowPool.length >= 2);
  const removed = applyFlowFeedback(plan, plan.steps[0].id, 'confirm_mastered');
  assert.equal(removed.steps.length, 1);
  assert.notEqual(removed.steps[0].topicKey, plan.steps[0].topicKey, 'backfills next distinct item from overflowPool');

  // requeueOnce re-queues failed step at most once per session
  const fullPlan = buildAutoPilotFlowPlan({
    insights: makeInsightsFixture({
      summary: { dueTodayCount: 3, urgentTopicsCount: 3, hasStudyHistory: true },
      todayQueue: [itemA, itemB, itemC],
    }),
    flashcards: [],
    budgetMinutes: 10,
  });
  assert.equal(fullPlan.steps.length, 3);
  const retriedIds = new Set();
  const targetStepId = fullPlan.steps[0].id;
  const firstRequeue = requeueOnce(fullPlan, targetStepId, retriedIds);
  assert.equal(retriedIds.has(targetStepId), true);
  assert.equal(firstRequeue.steps.at(-1).id, targetStepId);
  const secondRequeue = requeueOnce(firstRequeue, targetStepId, retriedIds);
  assert.equal(secondRequeue, firstRequeue, 'second retry of same step is a strict no-op');
});

test('Focus 15-minute preset accepted by server/focus-service.ts & Digest reflection helper is guilt-free', async (t) => {
  const { db } = createMemoryFixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const req = new Request('http://localhost/api/study/focus/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'pomodoro', targetMinutes: 15, course: '信号与系统' }),
  });
  const res = await handleFocus(req, ['focus', 'start'], { db, owner: 'alice' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.session.targetMinutes, 15);

  const reflection = buildDigestReflection({
    digestDate: '2026-12-15',
    generatedAt: NOW,
    pagesReadCount: 6,
    validFocusMinutes: 25,
    afkPausedMinutes: 4,
    focusByCourse: [{ course: '信号与系统', activeSeconds: 1500 }],
    weakSpots: [],
    conqueredWeakSpots: [
      { id: 'c1', title: '拉普拉斯收敛域', detail: '已掌握', course: '信号与系统', docId: 'd1', page: 4, deepLink: '/?document=d1&page=4#reader' },
    ],
    newTraceableNotes: [],
    tomorrowDueQueue: [],
    newFlashcardsCount: 2,
    reviewedFlashcardsCount: 5,
    subject: '页边学习日报 · 2026-12-15',
    htmlBody: '',
    deepLinkCount: 1,
  });
  assert.equal(reflection.kind, 'conquered');
  assert.equal(reflection.conquered, 1);
});
