import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { computeTopicDiagnostics } from '../lib/learning-memory.ts';
import { buildAutoPilotFlowPlan } from '../lib/auto-pilot-flow.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.module.css')) {
      return {
        url: 'data:text/javascript,export default new Proxy({}, { get: (_, prop) => String(prop) });',
        shortCircuit: true,
      };
    }
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: MotionProvider } = await import('../components/MotionProvider.tsx');
const { default: StudyHome } = await import('../components/StudyHome.tsx');
const { default: FlowStage } = await import('../components/FlowStage.tsx');
const { default: ProjectMemory } = await import('../components/ProjectMemory.tsx');
const { default: LandingPage } = await import('../components/LandingPage.tsx');

function render(element, locale = 'zh-CN') {
  return renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: locale },
      React.createElement(MotionProvider, null, element),
    ),
  );
}

const now = Date.now();
const sampleDoc = {
  id: 'doc-sig-1',
  name: '信号与系统第4讲.pdf',
  kind: 'pdf',
  course: '信号与系统',
  visited: now,
};

const baseHomeProps = {
  docs: [sampleDoc],
  active: true,
  backgroundPaused: false,
  onCreateProject: async (n) => n,
  onManageProject: async () => {},
  onMoveDoc() {},
  onPinDoc() {},
  onRemoveDoc() {},
  onOpenDoc() {},
  onImport() {},
  onSample() {},
  onLaunchFlow() {},
  onOpenDigest() {},
  onOpenReviewList() {},
};

const sampleInsights = {
  generatedAt: now,
  summary: {
    dueTodayCount: 2,
    dueFlashcardsCount: 3,
    allCaughtUp: false,
    urgentTopicsCount: 1,
    estimatedMinutes: 5,
    overallMasteryPct: 68,
    pendingSignalsCount: 0,
    hasStudyHistory: true,
    reviewedFlashcardsCount: 4,
  },
  todayQueue: [
    {
      topicKey: 'nyquist',
      topic: '奈奎斯特采样边界',
      course: '信号与系统',
      taskKind: 'repair',
      urgencyScore: 90,
      masteryPct: 35,
      retrievabilityPct: 42,
      confidence: 0.9,
      band: 'weak',
      humanSummary: '上次混淆了最高频率与采样频率下限',
      estimatedMinutes: 3,
      recommendedAction: 'drill',
      evidenceBadges: ['信号与系统第4讲.pdf · 第 4 页'],
      rootCause: {
        topicKey: 'fourier-shift',
        topic: '周期频谱搬移',
        reason: '尚未建立采样后频谱周期延拓的直觉',
        confidence: 0.85,
        sourceDeepLink: '/?document=doc-sig-1&page=2#reader',
      },
      actions: {
        drillPrompt: '为什么采样频率要严格大于 2fmax？',
        sourceDeepLink: '/?document=doc-sig-1&page=4#reader',
      },
    },
  ],
  extraRecommended: [],
  pageHighlights: [
    {
      docId: 'doc-sig-1',
      page: 4,
      topicKey: 'nyquist',
      topic: '奈奎斯特采样边界',
      course: '信号与系统',
      band: 'weak',
      retrievabilityPct: 42,
      reasonShort: '采样边界混淆',
    },
  ],
};

test('StudyHome v5: 0-doc empty_onboarding omits LumenRing and shows dashed dropzone', () => {
  const html = render(React.createElement(StudyHome, { ...baseHomeProps, docs: [] }));
  assert.doesNotMatch(html, /class="lumen-ring/);
  assert.match(html, /sh-onboarding-dropzone/);
  assert.match(html, /导入我的资料/);
  assert.match(html, /打开示例讲义/);
});

test('StudyHome v5: Materials-First quiet strip renders compact LumenRing, focus suppression, clean cold_start_probe, offline & caught_up states', () => {
  // Needs repair -> compact 36px warm breathing LumenRing strip + real study time + quiet overflow + grid with gap dot
  const activeHtml = render(React.createElement(StudyHome, { ...baseHomeProps, insights: sampleInsights, todayStudySeconds: 780 }));
  assert.match(activeHtml, /class="sh-lumen-haze"/);
  assert.match(activeHtml, /data-layout="strip"/);
  assert.match(activeHtml, /data-state="needs_repair"[^>]*data-size="36"/);
  assert.match(activeHtml, /lumen-ring--breathe/);
  assert.match(activeHtml, /今日已学 13 分钟/);
  assert.doesNotMatch(activeHtml, /class="sh-views"/);
  assert.match(activeHtml, /class="sh-item-overflow"/);
  assert.match(activeHtml, /sh-material-grid/);
  assert.match(activeHtml, /class="sh-doc-gap-dot"/);

  // Focus mode active -> Ring stops breathing (Rule B: focus orb takes over)
  const quietHtml = render(
    React.createElement(StudyHome, { ...baseHomeProps, insights: sampleInsights, focusActive: true }),
  );
  assert.match(quietHtml, /lumen-ring--quiet/);
  assert.doesNotMatch(quietHtml, /lumen-ring--breathe/);

  // New user with doc but zero study history -> keeps top clean for materials, never shows fake aurora all_caught_up
  const coldStartHtml = render(
    React.createElement(StudyHome, {
      ...baseHomeProps,
      insights: {
        ...sampleInsights,
        summary: {
          ...sampleInsights.summary,
          dueTodayCount: 0,
          dueFlashcardsCount: 0,
          urgentTopicsCount: 0,
          allCaughtUp: false,
          hasStudyHistory: false,
          reviewedFlashcardsCount: 0,
        },
        todayQueue: [],
      },
    }),
  );
  assert.match(coldStartHtml, /最近资料/);
  assert.doesNotMatch(coldStartHtml, /class="sh-weakness-banner"/);
  assert.doesNotMatch(coldStartHtml, /data-lumen-state="all_caught_up"/);

  // Offline (insights === null) -> quiet offline strip below materials
  const offlineHtml = render(React.createElement(StudyHome, { ...baseHomeProps, insights: null }));
  assert.match(offlineHtml, /data-lumen-state="offline"/);
  assert.match(offlineHtml, /离线模式/);

  // Genuine caught-up with study history -> quiet caught-up strip below materials (no breathing ring)
  const caughtUpHtml = render(
    React.createElement(StudyHome, {
      ...baseHomeProps,
      insights: {
        ...sampleInsights,
        summary: {
          ...sampleInsights.summary,
          dueTodayCount: 0,
          dueFlashcardsCount: 0,
          urgentTopicsCount: 0,
          allCaughtUp: true,
          hasStudyHistory: true,
        },
        todayQueue: [],
      },
    }),
  );
  assert.match(caughtUpHtml, /data-lumen-state="all_caught_up"/);
  assert.match(caughtUpHtml, /今天的复习已完成/);
  assert.doesNotMatch(caughtUpHtml, /lumen-ring--breathe/);
});

test('FlowStage v5: conditional mount, unified Flow Card with peek edge & escape hatch, and L3 ceremony', () => {
  const plan = buildAutoPilotFlowPlan({
    insights: sampleInsights,
    flashcards: [],
    docs: [sampleDoc],
    budgetMinutes: 10,
  });
  assert.ok(plan.steps.length >= 2, 'Expected prereq_warmup + repair_quiz steps');

  const closedHtml = render(
    React.createElement(FlowStage, {
      open: false,
      plan,
      currentIndex: 0,
      insights: sampleInsights,
      docs: [sampleDoc],
      notes: [],
      onAdvance() {},
      onOpenSource() {},
      onComplete() {},
      onClose() {},
    }),
  );
  assert.equal(closedHtml, '');

  const activeHtml = render(
    React.createElement(FlowStage, {
      open: true,
      plan,
      currentIndex: 0,
      insights: sampleInsights,
      docs: [sampleDoc],
      notes: [],
      onAdvance() {},
      onChangeBudget() {},
      onOpenSource() {},
      onComplete() {},
      onClose() {},
    }),
  );
  assert.match(activeHtml, /role="dialog"[^>]*aria-modal="true"/);
  assert.match(activeHtml, /data-size="36"/);
  assert.match(activeHtml, /class="fs-next-card-peek"/);
  assert.match(activeHtml, /前置唤醒/);
  assert.match(activeHtml, /翻面查看解析/);
  assert.match(activeHtml, /我已经会了/);
  assert.match(activeHtml, /判断有误/);

  const completeHtml = render(
    React.createElement(FlowStage, {
      open: true,
      plan,
      currentIndex: plan.steps.length,
      insights: sampleInsights,
      docs: [sampleDoc],
      notes: [],
      onAdvance() {},
      onOpenSource() {},
      onComplete() {},
      onClose() {},
    }),
  );
  assert.match(completeHtml, /data-complete="true"/);
  assert.match(completeHtml, /data-state="all_caught_up"[^>]*data-size="108"/);
  assert.match(completeHtml, /今日心流已完成/);
  assert.match(completeHtml, /合上书/);
});

test('ProjectMemory v5 compactDrawer renders storyline with 2-node root-cause SVG, warmth bar, and zero billing popover/select', () => {
  const evidence = [
    {
      documentId: 'doc-sig-1',
      threadId: 't1',
      file: '信号与系统第4讲.pdf',
      page: 4,
      question: '为什么采样频率要大于 2fmax？',
      askedAt: now,
      detail: '混淆最高频率与采样率边界',
      misconception: '误以为等于 1 倍即可',
      errorType: 'boundary',
      kind: 'gap',
    },
  ];
  const card = {
    key: 'nyquist',
    topic: '奈奎斯特采样边界',
    stage: 'review',
    count: 1,
    evidence,
    diagnostics: computeTopicDiagnostics(evidence, false, now),
  };

  const drawerHtml = render(
    React.createElement(ProjectMemory, {
      course: '信号与系统',
      courses: ['信号与系统', '线性代数'],
      changeCourse() {},
      automatic: false,
      site: true,
      priceLabel: '按量计费',
      automaticPriceLabel: '每批最多 2 积分',
      canEnableAutomatic: true,
      toggleAutomatic() {},
      canAnalyze: true,
      revision: 1,
      load: async () => ({ cards: [card], remaining: 0, indexed: 1 }),
      analyze() {},
      mark: async () => {},
      openSource() {},
      startReview() {},
      initialView: { cards: [card], remaining: 0, indexed: 1 },
      insights: sampleInsights,
      focusDocId: 'doc-sig-1',
      focusPage: 4,
      compactDrawer: true,
    }),
  );
  assert.match(drawerHtml, /data-compact-drawer="true"/);
  assert.doesNotMatch(drawerHtml, /memory-project-select/);
  assert.doesNotMatch(drawerHtml, /memory-sync-pill/);
  assert.match(drawerHtml, /本页关联/);
  assert.match(drawerHtml, /本课薄弱总览/);
  assert.match(drawerHtml, /class="pm-root-chain"/);
  assert.match(drawerHtml, /周期频谱搬移/);
  assert.match(drawerHtml, /class="pm-warmth-bar"/);
  assert.match(drawerHtml, /为什么这样判断？/);
});

test('LandingPage v5 & atmosphere primitives obey Luminous Atelier rules (no windowDots, no blur(72px), no body subtree observer)', () => {
  const html = render(React.createElement(LandingPage));
  assert.match(html, /heroLumenHaze/);
  assert.match(html, /演示数据 · 与真实记忆隔离/);
  assert.match(html, /conceptLensRail/);
  assert.match(html, /demoFlipStage/);
  assert.doesNotMatch(html, /windowDots/);
  assert.doesNotMatch(html, /linkedConcepts/);

  const landingCss = readFileSync(new URL('../components/landing-page.module.css', import.meta.url), 'utf8');
  assert.match(landingCss, /@keyframes landing-haze-drift/);
  assert.doesNotMatch(landingCss, /blur\((?:72|88)px\)/);

  const dustTsx = readFileSync(new URL('../components/AmbientDustCanvas.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(dustTsx, /observe\(document\.body/);

  const spotlightTsx = readFileSync(new URL('../components/PointerSpotlight.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(spotlightTsx, /observe\(document\.body/);
  assert.doesNotMatch(spotlightTsx, /requestAnimationFrame/);
  assert.doesNotMatch(spotlightTsx, /data-surface=/);

  const leavesTsx = readFileSync(new URL('../components/PaperLeaves.tsx', import.meta.url), 'utf8');
  assert.match(leavesTsx, /\.sh-weakness-banner/);
});
