import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveLumenState,
  lumenBreathes,
  shouldTriggerMasteryJump,
} from '../lib/lumen-state.ts';
import {
  applyFlowFeedback,
  buildAutoPilotFlowPlan,
  isFallbackOutlineTitle,
  requeueOnce,
  STEP_ESTIMATED_SECONDS,
} from '../lib/auto-pilot-flow.ts';

function makeInsights(overrides = {}) {
  return {
    generatedAt: Date.parse('2026-12-25T05:00:00Z'),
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
      reviewedFlashcardsCount: 1,
      ...(overrides.summary ?? {}),
    },
    todayQueue: overrides.todayQueue ?? [],
    extraRecommended: overrides.extraRecommended ?? [],
    pageHighlights: overrides.pageHighlights ?? [],
    ...(overrides.recommendedBudget !== undefined ? { recommendedBudget: overrides.recommendedBudget } : {}),
  };
}

function makeReviewItem(overrides = {}) {
  const course = overrides.course ?? '信号与系统';
  const topicKey = overrides.topicKey ?? 'aliasing';
  const topic = overrides.topic ?? '频谱混叠';
  return {
    topicKey,
    topic,
    course,
    taskKind: overrides.taskKind ?? 'repair',
    urgencyScore: overrides.urgencyScore ?? 80,
    masteryPct: overrides.masteryPct ?? 35,
    retrievabilityPct: overrides.retrievabilityPct ?? 60,
    confidence: overrides.confidence ?? 0.75,
    band: overrides.band ?? 'weak',
    humanSummary: overrides.humanSummary ?? `针对「${topic}」做一道短诊断。`,
    estimatedMinutes: overrides.estimatedMinutes ?? 4,
    recommendedAction: overrides.recommendedAction ?? 'drill',
    evidenceBadges: overrides.evidenceBadges ?? [],
    ...(overrides.rootCause ? { rootCause: overrides.rootCause } : {}),
    actions: {
      drillPrompt: `围绕「${topic}」出一道题`,
      ...(overrides.sourceDeepLink ? { sourceDeepLink: overrides.sourceDeepLink } : {}),
      flashcardFilterKey: topicKey,
      ...(overrides.actions ?? {}),
    },
  };
}

function makeFlashcard(overrides = {}) {
  return {
    id: overrides.id ?? 'card-1',
    project: overrides.project ?? '信号与系统',
    due: overrides.due ?? true,
    priority: overrides.priority ?? 50,
    forgettingRisk: overrides.forgettingRisk ?? 40,
    front: overrides.front ?? '什么是奈奎斯特采样率？',
    ...(overrides.topic ? { topic: overrides.topic } : {}),
    ...(overrides.topicKey ? { topicKey: overrides.topicKey } : {}),
    ...(overrides.docId ? { docId: overrides.docId } : {}),
    ...(overrides.page ? { page: overrides.page } : {}),
    ...(overrides.diagnosticSummary ? { diagnosticSummary: overrides.diagnosticSummary } : {}),
  };
}

/* ==================== 1. Lumen State Derivation & Breathing ==================== */

test('deriveLumenState: table-driven precedence across all 7 Lumen states', () => {
  const cases = [
    {
      name: '0 docs always yields empty_onboarding even if loading or offline',
      input: { docsCount: 0, insights: makeInsights({ summary: { urgentTopicsCount: 3 } }), loading: true, offline: true },
      expected: 'empty_onboarding',
    },
    {
      name: 'offline flag takes precedence over loading and cached insights',
      input: { docsCount: 2, insights: makeInsights({ summary: { urgentTopicsCount: 2 } }), loading: true, offline: true },
      expected: 'offline',
    },
    {
      name: 'error takes precedence over loading and insights',
      input: { docsCount: 2, insights: undefined, loading: true, offline: false, error: new Error('network') },
      expected: 'offline',
    },
    {
      name: 'loading=true yields loading (even when insights is null initially)',
      input: { docsCount: 2, insights: null, loading: true, offline: false },
      expected: 'loading',
    },
    {
      name: 'insights=undefined yields loading',
      input: { docsCount: 2, insights: undefined, loading: false, offline: false },
      expected: 'loading',
    },
    {
      name: 'insights=null with loading=false yields offline',
      input: { docsCount: 2, insights: null, loading: false, offline: false },
      expected: 'offline',
    },
    {
      name: 'needs_repair via urgentTopicsCount>0 beats due_retain and cold_start_probe',
      input: {
        docsCount: 2,
        insights: makeInsights({
          summary: { urgentTopicsCount: 1, dueFlashcardsCount: 4, hasStudyHistory: false },
          todayQueue: [makeReviewItem({ taskKind: 'probe' })],
        }),
        loading: false,
        offline: false,
      },
      expected: 'needs_repair',
    },
    {
      name: 'needs_repair via todayQueue repair item even when urgentTopicsCount=0',
      input: {
        docsCount: 2,
        insights: makeInsights({
          summary: { urgentTopicsCount: 0, dueFlashcardsCount: 2 },
          todayQueue: [makeReviewItem({ taskKind: 'repair' })],
        }),
        loading: false,
        offline: false,
      },
      expected: 'needs_repair',
    },
    {
      name: 'due_retain via dueFlashcardsCount>0 beats cold_start_probe',
      input: {
        docsCount: 2,
        insights: makeInsights({
          summary: { urgentTopicsCount: 0, dueFlashcardsCount: 3, hasStudyHistory: false },
          todayQueue: [makeReviewItem({ taskKind: 'probe' })],
        }),
        loading: false,
        offline: false,
      },
      expected: 'due_retain',
    },
    {
      name: 'due_retain via todayQueue retain item',
      input: {
        docsCount: 2,
        insights: makeInsights({
          summary: { urgentTopicsCount: 0, dueFlashcardsCount: 0 },
          todayQueue: [makeReviewItem({ taskKind: 'retain' })],
        }),
        loading: false,
        offline: false,
      },
      expected: 'due_retain',
    },
    {
      name: 'cold_start_probe via todayQueue probe item',
      input: {
        docsCount: 2,
        insights: makeInsights({
          summary: { urgentTopicsCount: 0, dueFlashcardsCount: 0, hasStudyHistory: true },
          todayQueue: [makeReviewItem({ taskKind: 'probe' })],
        }),
        loading: false,
        offline: false,
      },
      expected: 'cold_start_probe',
    },
    {
      name: 'cold_start_probe when hasStudyHistory=false even if allCaughtUp were mistakenly true',
      input: {
        docsCount: 2,
        insights: makeInsights({
          summary: { urgentTopicsCount: 0, dueFlashcardsCount: 0, allCaughtUp: true, hasStudyHistory: false },
          todayQueue: [],
        }),
        loading: false,
        offline: false,
      },
      expected: 'cold_start_probe',
    },
    {
      name: 'all_caught_up when allCaughtUp=true and hasStudyHistory=true',
      input: {
        docsCount: 2,
        insights: makeInsights({
          summary: { urgentTopicsCount: 0, dueFlashcardsCount: 0, allCaughtUp: true, hasStudyHistory: true },
          todayQueue: [],
        }),
        loading: false,
        offline: false,
      },
      expected: 'all_caught_up',
    },
    {
      name: 'all_caught_up when pre-v5 payload omits hasStudyHistory (undefined) and allCaughtUp=true',
      input: {
        docsCount: 2,
        insights: makeInsights({
          summary: { urgentTopicsCount: 0, dueFlashcardsCount: 0, allCaughtUp: true, hasStudyHistory: undefined },
          todayQueue: [],
        }),
        loading: false,
        offline: false,
      },
      expected: 'all_caught_up',
    },
  ];

  for (const tc of cases) {
    assert.equal(deriveLumenState(tc.input), tc.expected, tc.name);
  }
});

test('lumenBreathes: true only for needs_repair, due_retain, cold_start_probe', () => {
  const table = [
    ['empty_onboarding', false],
    ['loading', false],
    ['needs_repair', true],
    ['due_retain', true],
    ['cold_start_probe', true],
    ['all_caught_up', false],
    ['offline', false],
  ];
  for (const [state, expected] of table) {
    assert.equal(lumenBreathes(state), expected, `lumenBreathes(${state})`);
  }
});

test('shouldTriggerMasteryJump: delta threshold, band rank promotion, and dedupeKey replay guard', () => {
  const seen = new Set();

  // Null/undefined delta -> false
  assert.equal(shouldTriggerMasteryJump(null, { seenDedupeKeys: seen, dedupeKey: 'k0' }), false);
  assert.equal(seen.size, 0);

  // Gain = 4, same band -> false
  assert.equal(
    shouldTriggerMasteryJump(
      { topicKey: 't1', prevMasteryPct: 40, masteryPct: 44, retrievabilityPct: 80, band: 'shaky' },
      { prevBand: 'shaky', seenDedupeKeys: seen, dedupeKey: 'k1' },
    ),
    false,
  );
  assert.equal(seen.has('k1'), false, 'non-triggered delta must not pollute seenDedupeKeys');

  // Gain = 5, same band -> true, then replay with same dedupeKey -> false
  assert.equal(
    shouldTriggerMasteryJump(
      { topicKey: 't1', prevMasteryPct: 40, masteryPct: 45, retrievabilityPct: 80, band: 'shaky' },
      { prevBand: 'shaky', seenDedupeKeys: seen, dedupeKey: 'k2' },
    ),
    true,
  );
  assert.equal(seen.has('k2'), true);
  assert.equal(
    shouldTriggerMasteryJump(
      { topicKey: 't1', prevMasteryPct: 40, masteryPct: 55, retrievabilityPct: 80, band: 'solid' },
      { prevBand: 'shaky', seenDedupeKeys: seen, dedupeKey: 'k2' },
    ),
    false,
    'replaying same dedupeKey must return false',
  );

  // Band rank increase with small pctGain (< 5) -> true
  for (const [prevBand, band] of [
    ['weak', 'shaky'],
    ['shaky', 'solid'],
    ['solid', 'mastered'],
    ['unverified', 'solid'],
  ]) {
    assert.equal(
      shouldTriggerMasteryJump(
        { topicKey: 't2', prevMasteryPct: 60, masteryPct: 62, retrievabilityPct: 85, band },
        { prevBand, seenDedupeKeys: seen, dedupeKey: `promo:${prevBand}:${band}` },
      ),
      true,
      `${prevBand} -> ${band} should trigger`,
    );
  }

  // Failing a cold probe (unverified -> weak) or regressing (solid -> shaky) must NEVER trigger
  assert.equal(
    shouldTriggerMasteryJump(
      { topicKey: 't3', prevMasteryPct: 35, masteryPct: 20, retrievabilityPct: 50, band: 'weak' },
      { prevBand: 'unverified', seenDedupeKeys: seen, dedupeKey: 'fail:probe' },
    ),
    false,
  );
  assert.equal(
    shouldTriggerMasteryJump(
      { topicKey: 't4', prevMasteryPct: 75, masteryPct: 55, retrievabilityPct: 60, band: 'shaky' },
      { prevBand: 'solid', seenDedupeKeys: seen, dedupeKey: 'regress' },
    ),
    false,
  );
});

/* ==================== 2. Auto-Pilot Flow Planner (R4 Frozen Rules) ==================== */

test('buildAutoPilotFlowPlan: step weights, prereq_warmup confidence >= 0.45 adjacency, interleaving, cold_probe at end', () => {
  const course = '信号与系统';
  const insights = makeInsights({
    summary: { urgentTopicsCount: 3, dueFlashcardsCount: 2, hasStudyHistory: true },
    todayQueue: [
      makeReviewItem({
        topicKey: 'aliasing',
        topic: '频谱混叠',
        course,
        taskKind: 'repair',
        urgencyScore: 95,
        sourceDeepLink: '/?document=doc1&page=6#reader',
        rootCause: {
          topicKey: 'omega_conv',
          topic: '角频率换算',
          reason: '先补前置角频率换算。',
          confidence: 0.45, // exact boundary -> included!
          sourceDeepLink: '/?document=doc1&page=2#reader',
        },
      }),
      makeReviewItem({
        topicKey: 'convolution',
        topic: '卷积积分',
        course,
        taskKind: 'repair',
        urgencyScore: 85,
        sourceDeepLink: '/?document=doc1&page=9#reader',
        rootCause: {
          topicKey: 'low_conf_prereq',
          topic: '低置信前置',
          reason: '不确定前置',
          confidence: 0.44, // below 0.45 -> MUST NOT emit prereq_warmup!
        },
      }),
      makeReviewItem({
        topicKey: 'omega_conv', // duplicate of already-emitted prereq_warmup -> MUST NOT appear twice!
        topic: '角频率换算',
        course,
        taskKind: 'repair',
        urgencyScore: 70,
        sourceDeepLink: '/?document=doc1&page=2#reader',
      }),
    ],
    extraRecommended: [
      makeReviewItem({
        topicKey: 'z_transform',
        topic: 'Z 变换收敛域',
        course,
        taskKind: 'probe',
        urgencyScore: 40,
      }),
    ],
  });

  const flashcards = [
    makeFlashcard({ id: 'fc-1', project: course, topicKey: 'nyquist', topic: '奈奎斯特定理', priority: 90, due: true }),
    makeFlashcard({ id: 'fc-2', project: course, topicKey: 'aliasing', topic: '频谱混叠', priority: 99, due: true }), // dup of repair -> skipped
    makeFlashcard({ id: 'fc-3', project: course, topicKey: 'parseval', topic: '帕塞瓦尔定理', priority: 70, due: true }),
    makeFlashcard({ id: 'fc-not-due', project: course, topicKey: 'not_due', due: false }),
  ];

  const docs = [{ id: 'doc1', name: '信号讲义.pdf', course, kind: 'pdf' }];
  const outlines = {
    doc1: [
      { id: 'c1', title: '第 1–5 页', page: 1, depth: 0, children: [] },
      { id: 'c2', title: 'Pages 1-5', page: 1, depth: 0, children: [] },
      { id: 'c3', title: '第三章 采样定理', page: 12, depth: 0, children: [] },
    ],
  };

  const plan = buildAutoPilotFlowPlan({
    insights,
    flashcards,
    docs,
    outlines,
    budgetMinutes: 'all',
  });

  assert.equal(plan.offline, false);
  assert.equal(plan.overflowPool.length, 0);

  // Verify exact order:
  // [prereq_warmup(omega_conv), repair_quiz(aliasing), retain_card(nyquist), repair_quiz(convolution), retain_card(parseval), cold_probe(z_transform), cold_probe(outline)]
  assert.deepEqual(
    plan.steps.map(s => [s.kind, s.topicKey]),
    [
      ['prereq_warmup', 'omega_conv'],
      ['repair_quiz', 'aliasing'],
      ['retain_card', 'nyquist'],
      ['repair_quiz', 'convolution'],
      ['retain_card', 'parseval'],
      ['cold_probe', 'z_transform'],
      ['cold_probe', 'outline:doc1:第三章_采样定理'],
    ],
  );

  // Verify step weights
  for (const step of plan.steps) {
    assert.equal(step.estimatedSeconds, STEP_ESTIMATED_SECONDS[step.kind]);
  }
  assert.equal(plan.totalEstimatedSeconds, 90 + 120 + 36 + 120 + 36 + 90 + 90);

  // Verify prereq_warmup unlocks its immediately following repair_quiz
  assert.equal(plan.steps[0].unlocksStepId, plan.steps[1].id);

  // Verify no (course, topicKey) duplicates anywhere
  const seenTopics = new Set();
  for (const step of plan.steps) {
    if (step.topicKey) {
      const ck = `${step.course}::${step.topicKey}`;
      assert.equal(seenTopics.has(ck), false, `duplicate topic ${ck}`);
      seenTopics.add(ck);
    }
  }
});

test('buildAutoPilotFlowPlan: budget prefix slicing (3/10/25/all), default budget never 25, and cardLimit cap', () => {
  const course = '高等数学';
  const insights = makeInsights({
    summary: { urgentTopicsCount: 4, dueFlashcardsCount: 6, hasStudyHistory: true },
    todayQueue: [
      makeReviewItem({ topicKey: 't1', topic: '极限', course, taskKind: 'repair', urgencyScore: 95 }),
      makeReviewItem({ topicKey: 't2', topic: '泰勒展开', course, taskKind: 'repair', urgencyScore: 90 }),
      makeReviewItem({ topicKey: 't3', topic: '隐函数求导', course, taskKind: 'repair', urgencyScore: 85 }),
    ],
    extraRecommended: [
      makeReviewItem({ topicKey: 't4', topic: '拉格朗日中值', course, taskKind: 'repair', urgencyScore: 80 }),
      makeReviewItem({ topicKey: 't5', topic: '洛必达法则', course, taskKind: 'repair', urgencyScore: 75 }),
      makeReviewItem({ topicKey: 't6', topic: '分部积分', course, taskKind: 'repair', urgencyScore: 70 }),
    ],
  });
  const flashcards = Array.from({ length: 6 }, (_, i) =>
    makeFlashcard({ id: `c${i + 1}`, project: course, topicKey: `fc_${i + 1}`, priority: 80 - i, due: true }),
  );

  // Default budget without budgetMinutes must NEVER be 25 (heavy load -> 10)
  const defaultHeavy = buildAutoPilotFlowPlan({ insights, flashcards });
  assert.equal(defaultHeavy.budgetMinutes, 10);
  assert.notEqual(defaultHeavy.budgetMinutes, 25);
  assert.ok(defaultHeavy.totalEstimatedSeconds <= 600);

  // Even if insights.recommendedBudget were malformed as 25, planner never defaults to 25
  const malformedDefault = buildAutoPilotFlowPlan({
    insights: makeInsights({ ...insights, recommendedBudget: 25 }),
    flashcards,
  });
  assert.equal(malformedDefault.budgetMinutes, 10);

  // Prefix property: 3m ⊆ 10m ⊆ 25m ⊆ all
  const plan3 = buildAutoPilotFlowPlan({ insights, flashcards, budgetMinutes: 3 });
  const plan10 = buildAutoPilotFlowPlan({ insights, flashcards, budgetMinutes: 10 });
  const plan25 = buildAutoPilotFlowPlan({ insights, flashcards, budgetMinutes: 25 });
  const planAll = buildAutoPilotFlowPlan({ insights, flashcards, budgetMinutes: 'all' });

  assert.ok(plan3.totalEstimatedSeconds <= 180);
  assert.ok(plan10.totalEstimatedSeconds <= 600);
  assert.ok(plan25.totalEstimatedSeconds <= 1500);
  assert.equal(planAll.overflowPool.length, 0);

  const allIds = planAll.steps.map(s => s.id);
  assert.deepEqual(plan3.steps.map(s => s.id), allIds.slice(0, plan3.steps.length));
  assert.deepEqual(plan10.steps.map(s => s.id), allIds.slice(0, plan10.steps.length));
  assert.deepEqual(plan25.steps.map(s => s.id), allIds.slice(0, plan25.steps.length));
  assert.deepEqual(
    [...plan3.steps.map(s => s.id), ...plan3.overflowPool.map(s => s.id)],
    allIds,
    'steps + overflowPool must partition the full ordered queue',
  );

  // cardLimit caps step count independent of budgetMinutes
  const cappedAll = buildAutoPilotFlowPlan({ insights, flashcards, budgetMinutes: 'all', cardLimit: 2 });
  assert.equal(cappedAll.steps.length, 2);
  assert.equal(cappedAll.overflowPool.length, allIds.length - 2);

  const capped25 = buildAutoPilotFlowPlan({ insights, flashcards, budgetMinutes: 25, cardLimit: 3 });
  assert.equal(capped25.steps.length, 3);

  const cappedZero = buildAutoPilotFlowPlan({ insights, flashcards, budgetMinutes: 10, cardLimit: 0 });
  assert.equal(cappedZero.steps.length, 0);
  assert.equal(cappedZero.totalEstimatedSeconds, 0);
});

test('buildAutoPilotFlowPlan: strict courseScope, docIdScope, topicKeys, and sessionExcludedKeys filters', () => {
  const insights = makeInsights({
    todayQueue: [
      makeReviewItem({ topicKey: 'a1', topic: 'A1', course: '课程A', sourceDeepLink: '/?document=docA1&page=3#reader' }),
      makeReviewItem({ topicKey: 'a2', topic: 'A2', course: '课程A', sourceDeepLink: '/?document=docA2&page=5#reader' }),
      makeReviewItem({ topicKey: 'b1', topic: 'B1', course: '课程B', sourceDeepLink: '/?document=docB1&page=2#reader' }),
    ],
  });
  const flashcards = [
    makeFlashcard({ id: 'fa1', project: '课程A', docId: 'docA1', page: 3, topicKey: 'fc_a1', due: true }),
    makeFlashcard({ id: 'fa2', project: '课程A', docId: 'docA2', page: 5, topicKey: 'fc_a2', due: true }),
    makeFlashcard({ id: 'fb1', project: '课程B', docId: 'docB1', page: 2, topicKey: 'fc_b1', due: true }),
  ];
  const docs = [
    { id: 'docA1', name: 'A1.pdf', course: '课程A' },
    { id: 'docA2', name: 'A2.pdf', course: '课程A' },
    { id: 'docB1', name: 'B1.pdf', course: '课程B' },
  ];
  const outlines = {
    docA1: [{ title: '矩阵分解', page: 4 }],
    docB1: [{ title: '贝叶斯推断', page: 6 }],
  };

  // Strict courseScope: 0 steps from 课程B in steps or overflowPool
  const coursePlan = buildAutoPilotFlowPlan({
    insights,
    flashcards,
    docs,
    outlines,
    courseScope: '课程A',
    budgetMinutes: 3,
  });
  assert.equal(coursePlan.courseScope, '课程A');
  assert.ok(coursePlan.steps.length > 0);
  for (const s of [...coursePlan.steps, ...coursePlan.overflowPool]) {
    assert.equal(s.course, '课程A', `unexpected cross-course step: ${s.id}`);
  }

  // Strict docIdScope: only docA1 steps
  const docPlan = buildAutoPilotFlowPlan({
    insights,
    flashcards,
    docs,
    outlines,
    docIdScope: 'docA1',
    budgetMinutes: 'all',
  });
  assert.equal(docPlan.docIdScope, 'docA1');
  assert.ok(docPlan.steps.length === 3); // a1 repair, fa1 retain, 矩阵分解 probe
  for (const s of docPlan.steps) {
    assert.equal(s.docId, 'docA1');
  }

  // Strict topicKeys filter (star-cluster "只练此星团")
  const clusterPlan = buildAutoPilotFlowPlan({
    insights,
    flashcards,
    docs,
    outlines,
    topicKeys: ['a2', 'fc_a2'],
    budgetMinutes: 'all',
  });
  assert.deepEqual(clusterPlan.steps.map(s => s.topicKey), ['a2', 'fc_a2']);

  // sessionExcludedKeys removes excluded topics / cardIds
  const excludedPlan = buildAutoPilotFlowPlan({
    insights,
    flashcards,
    docs,
    outlines,
    courseScope: '课程A',
    sessionExcludedKeys: new Set(['课程A::a1', 'fa1']),
    budgetMinutes: 'all',
  });
  assert.ok(!excludedPlan.steps.some(s => s.topicKey === 'a1' || s.cardId === 'fa1'));
});

test('buildAutoPilotFlowPlan: offline mode (insights === null) builds strictly from local due flashcards only', () => {
  const flashcards = [
    makeFlashcard({ id: 'due-1', project: '线代', topicKey: 'eig', priority: 90, due: true }),
    makeFlashcard({ id: 'due-2', project: '线代', topicKey: 'svd', priority: 70, due: true }),
    makeFlashcard({ id: 'due-dup', project: '线代', topicKey: 'eig', priority: 50, due: true }),
    makeFlashcard({ id: 'future-1', project: '线代', topicKey: 'det', priority: 99, due: false }),
    makeFlashcard({ id: 'other-course', project: '高数', topicKey: 'lim', priority: 99, due: true }),
  ];
  const docs = [{ id: 'd1', name: '线性代数.pdf', course: '线代' }];
  const outlines = { d1: [{ title: '特征值与特征向量', page: 10 }] };

  const plan = buildAutoPilotFlowPlan({
    insights: null,
    flashcards,
    docs,
    outlines,
    courseScope: '线代',
    budgetMinutes: 10,
  });

  assert.equal(plan.offline, true);
  assert.deepEqual(plan.steps.map(s => s.cardId), ['due-1', 'due-2']);
  assert.ok(plan.steps.every(s => s.kind === 'retain_card' && s.estimatedSeconds === 36));
  assert.equal(plan.totalEstimatedSeconds, 72);
});

test('isFallbackOutlineTitle & fallback outline filter: page-range titles never produce probes', () => {
  const fallbackTitles = [
    '第 1–5 页',
    '第 1-5 页',
    '第1—5页',
    '第 3 页',
    'Pages 1-5',
    'Pages 1–5',
    'Pages 10 to 15',
    'Page 4',
    'p. 1-5',
    'pp. 12–18',
    '1-5',
    '   ',
  ];
  for (const title of fallbackTitles) {
    assert.equal(isFallbackOutlineTitle(title), true, `expected fallback: ${JSON.stringify(title)}`);
  }

  const realTitles = [
    '第一章 傅里叶变换',
    '2.1 Nyquist Sampling Theorem',
    'Lecture 3: Eigenvalues',
    '附录：拉普拉斯变换表',
  ];
  for (const title of realTitles) {
    assert.equal(isFallbackOutlineTitle(title), false, `expected real title: ${JSON.stringify(title)}`);
  }

  const docs = [{ id: 'd1', name: 'test.pdf', course: '信号' }];
  const outlines = {
    d1: [
      ...fallbackTitles.map((title, idx) => ({ id: `f-${idx}`, title, page: idx + 1 })),
      ...realTitles.map((title, idx) => ({ id: `r-${idx}`, title, page: 20 + idx })),
    ],
  };

  const plan = buildAutoPilotFlowPlan({
    insights: makeInsights({ summary: { hasStudyHistory: false } }),
    flashcards: [],
    docs,
    outlines,
    budgetMinutes: 'all',
  });

  assert.equal(plan.steps.length, realTitles.length);
  assert.deepEqual(plan.steps.map(s => s.topic), realTitles);
  assert.ok(plan.steps.every(s => s.kind === 'cold_probe' && s.estimatedSeconds === 90));
});

/* ==================== 3. applyFlowFeedback & requeueOnce ==================== */

test('applyFlowFeedback: removes step and backfills from overflowPool without duplicates', () => {
  const plan = {
    budgetMinutes: 3,
    courseScope: '线代',
    docIdScope: null,
    offline: false,
    steps: [
      { id: 's1', kind: 'repair_quiz', course: '线代', topicKey: 't1', estimatedSeconds: 120, reason: 'r1' },
      { id: 's2', kind: 'retain_card', course: '线代', topicKey: 't2', cardId: 'c2', estimatedSeconds: 36, reason: 'r2' },
    ],
    overflowPool: [
      // Duplicate of s2's topicKey -> must be skipped!
      { id: 's2-dup', kind: 'retain_card', course: '线代', topicKey: 't2', cardId: 'c2-b', estimatedSeconds: 36, reason: 'dup' },
      // Duplicate of removed s1's topicKey -> must be skipped!
      { id: 's1-dup', kind: 'cold_probe', course: '线代', topicKey: 't1', estimatedSeconds: 90, reason: 'dup' },
      // Valid backfill candidate
      { id: 's3', kind: 'retain_card', course: '线代', topicKey: 't3', cardId: 'c3', estimatedSeconds: 36, reason: 'r3' },
      // Remaining overflow
      { id: 's4', kind: 'cold_probe', course: '线代', topicKey: 't4', estimatedSeconds: 90, reason: 'r4' },
    ],
    totalEstimatedSeconds: 156,
  };

  const next = applyFlowFeedback(plan, 's1', 'dismiss_false_positive');

  // Original plan untouched (pure function)
  assert.deepEqual(plan.steps.map(s => s.id), ['s1', 's2']);

  // s1 removed, duplicates skipped, s3 backfilled, s4 left in overflow
  assert.deepEqual(next.steps.map(s => s.id), ['s2', 's3']);
  assert.deepEqual(next.overflowPool.map(s => s.id), ['s4']);
  assert.equal(next.totalEstimatedSeconds, 72);

  // Confirm mastered on s2 -> backfills s4, overflow becomes empty
  const next2 = applyFlowFeedback(next, 's2', 'confirm_mastered');
  assert.deepEqual(next2.steps.map(s => s.id), ['s3', 's4']);
  assert.deepEqual(next2.overflowPool, []);
  assert.equal(next2.totalEstimatedSeconds, 126);

  // Snooze with empty overflow -> simply shrinks steps
  const next3 = applyFlowFeedback(next2, 's3', 'snooze');
  assert.deepEqual(next3.steps.map(s => s.id), ['s4']);
  assert.equal(next3.totalEstimatedSeconds, 90);

  // Unknown stepId -> unchanged copy
  const same = applyFlowFeedback(next3, 'missing', 'snooze');
  assert.deepEqual(same.steps.map(s => s.id), ['s4']);
});

test('requeueOnce: inserts step 2 positions later at most once per stepId', () => {
  const basePlan = {
    budgetMinutes: 10,
    courseScope: null,
    docIdScope: null,
    offline: false,
    steps: [
      { id: 's0', kind: 'repair_quiz', course: '高数', topicKey: 't0', estimatedSeconds: 120, reason: 'r0' },
      { id: 's1', kind: 'retain_card', course: '高数', topicKey: 't1', estimatedSeconds: 36, reason: 'r1' },
      { id: 's2', kind: 'repair_quiz', course: '高数', topicKey: 't2', estimatedSeconds: 120, reason: 'r2' },
      { id: 's3', kind: 'retain_card', course: '高数', topicKey: 't3', estimatedSeconds: 36, reason: 'r3' },
      { id: 's4', kind: 'cold_probe', course: '高数', topicKey: 't4', estimatedSeconds: 90, reason: 'r4' },
    ],
    overflowPool: [],
    totalEstimatedSeconds: 402,
  };

  const retriedIds = new Set();

  // First retry of s0 (index 0) -> inserted after s1, s2 (index 2)
  const afterFirst = requeueOnce(basePlan, 's0', retriedIds);
  assert.deepEqual(afterFirst.steps.map(s => s.id), ['s1', 's2', 's0', 's3', 's4']);
  assert.equal(afterFirst.totalEstimatedSeconds, 402);
  assert.equal(retriedIds.has('s0'), true);
  // Base plan not mutated
  assert.deepEqual(basePlan.steps.map(s => s.id), ['s0', 's1', 's2', 's3', 's4']);

  // Second retry of s0 -> max 1 retry, no-op!
  const afterSecond = requeueOnce(afterFirst, 's0', retriedIds);
  assert.deepEqual(afterSecond.steps.map(s => s.id), ['s1', 's2', 's0', 's3', 's4']);

  // Retry near end of queue (s3 at index 3 of 5) -> clamped to end
  const nearEnd = requeueOnce(afterSecond, 's3', retriedIds);
  assert.deepEqual(nearEnd.steps.map(s => s.id), ['s1', 's2', 's0', 's4', 's3']);
  assert.equal(retriedIds.has('s3'), true);

  // Unknown stepId -> no-op and not added to retriedIds
  const unknown = requeueOnce(nearEnd, 'does-not-exist', retriedIds);
  assert.deepEqual(unknown.steps.map(s => s.id), ['s1', 's2', 's0', 's4', 's3']);
  assert.equal(retriedIds.has('does-not-exist'), false);
});
