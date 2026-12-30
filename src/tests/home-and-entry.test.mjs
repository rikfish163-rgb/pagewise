import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { computeTopicDiagnostics } from '../lib/learning-memory.ts';
import { translate } from '../lib/i18n.ts';
import { enW4 } from '../lib/i18n/en-w4.ts';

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
const { default: ThemeProvider } = await import('../components/ThemeProvider.tsx');
const { default: LoginScreen } = await import('../components/LoginScreen.tsx');
const { default: EmailLoginForm } = await import('../components/EmailLoginForm.tsx');
const { default: EmailPasswordForm } = await import('../components/EmailPasswordForm.tsx');
const { default: LandingPage, LANDING_DEMO_SCENARIOS } = await import('../components/LandingPage.tsx');
const {
  default: StudyHome,
  buildTodayActionPlan,
  computeProjectDeleteImpact,
} = await import('../components/StudyHome.tsx');
const { default: ProjectMemory, formatGapSummaryLabel } = await import('../components/ProjectMemory.tsx');

function render(element, locale = 'zh-CN', appearance = undefined) {
  const inner = appearance
    ? React.createElement(ThemeProvider, { initialAppearance: appearance }, element)
    : element;
  return renderToStaticMarkup(React.createElement(LocaleProvider, { initialLocale: locale }, inner));
}

test('student20 P0: login.module.css prevents checkbox stretching and unifies brand link colors', () => {
  const css = readFileSync(new URL('../app/login/login.module.css', import.meta.url), 'utf8');
  assert.match(css, /\.shell input:not\(\[type="hidden"\]\):not\(\[type="range"\]\):not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)/);
  assert.match(css, /\.shell \.agreementCheckbox\s*\{[\s\S]*?width:\s*16px;[\s\S]*?height:\s*16px;/);
  assert.match(css, /\.agreementLabel\s*\{[\s\S]*?display:\s*flex;[\s\S]*?gap:\s*8px;/);
  assert.match(css, /\.shell a\s*\{\s*color:\s*inherit;/);
  assert.match(css, /--auth-focus:\s*#1c54b2/);
  assert.match(css, /--auth-link:\s*#174696/);
  assert.match(css, /--auth-focus:\s*#5c92f5/);
  assert.match(css, /--auth-link:\s*#82b0ff/);
});

test('student20 P0/P2: LoginScreen, EmailPasswordForm, and EmailLoginForm include placeholder/aria-label and softened dev copy', () => {
  const noProviders = {
    google: false,
    github: false,
    microsoft: false,
    linuxdo: false,
    x: false,
    email: false,
    emailTurnstileSiteKey: null,
  };
  const devRegisterHtml = render(
    React.createElement(LoginScreen, {
      account: null,
      ready: noProviders,
      localPreview: true,
      mode: 'register',
      emailChallenge: false,
      emailLink: false,
      readerPath: '/',
      returnQuery: '',
      linked: false,
    }),
    'zh-CN',
  );
  assert.doesNotMatch(devRegisterHtml, /本地开发邮箱注册 \/ 登录/);
  assert.match(devRegisterHtml, /<input[^>]*placeholder="你的名字或昵称"[^>]*aria-label="账号名称"[^>]*name="name"/);
  assert.match(devRegisterHtml, /<input[^>]*placeholder="name@example\.com"[^>]*aria-label="邮箱地址"[^>]*name="email"/);
  assert.match(devRegisterHtml, /<input[^>]*placeholder="设置至少 8 位密码"[^>]*aria-label="密码"[^>]*name="password"/);
  assert.match(devRegisterHtml, /type="checkbox"/);

  const passwordFormHtml = render(
    React.createElement(EmailPasswordForm, {
      mode: 'register',
      ready: true,
      siteKey: null,
    }),
    'zh-CN',
  );
  assert.match(passwordFormHtml, /aria-label="账号名称"/);
  assert.match(passwordFormHtml, /aria-label="邮箱地址"/);
  assert.match(passwordFormHtml, /aria-label="密码"/);
  assert.match(passwordFormHtml, /aria-label="邮箱验证码"/);

  const emailFormHtml = render(
    React.createElement(EmailLoginForm, {
      ready: true,
      siteKey: null,
      challenge: false,
    }),
    'en',
  );
  assert.match(emailFormHtml, /placeholder="name@example\.com"/);
  assert.match(emailFormHtml, /aria-label="Email address"/);
});

test('LandingPage exposes semantic nav controls and 30s isolated interactive micro-demo', () => {
  assert.equal(LANDING_DEMO_SCENARIOS.length, 3);
  const zhHtml = render(React.createElement(LandingPage), 'zh-CN');
  // Topbar: language toggle uses native <button>, login/register navigation uses <a>
  assert.match(zhHtml, /<button type="button" lang="en"[^>]*>EN<\/button>/);
  assert.match(zhHtml, /<a[^>]*href="\/login"[^>]*>登录<\/a>/);
  assert.match(zhHtml, /<a[^>]*href="\/login\?mode=register"[^>]*>注册<\/a>/);

  // Interactive micro-demo is accessible (not aria-hidden) and explicitly isolated from real memory
  assert.match(zhHtml, /data-demo-isolated="true"/);
  assert.doesNotMatch(zhHtml, /data-demo-isolated="true"[^>]*aria-hidden="true"/);
  assert.match(zhHtml, /演示数据 · 与真实记忆隔离/);
  assert.match(zhHtml, /为什么采样频率至少要翻倍？/);
  assert.match(zhHtml, /刚好等于 2fmax 还会混叠吗？/);
  assert.match(zhHtml, /发生混叠后还能用滤波器还原吗？/);
  assert.match(zhHtml, /翻转看解析/);
  assert.match(zhHtml, /type="text"[^>]*aria-label="在演示讲义旁输入问题"/);

  const enHtml = render(React.createElement(LandingPage), 'en');
  assert.match(enHtml, /Demo data · Isolated from real memory/);
  assert.match(enHtml, /Flip card/);
});

test('buildTodayActionPlan applies 3m/10m/all budgets, filters course/dismissed, and honors zero-due caught-up state', () => {
  const makeItem = (id, mins, course = '信号与系统') => ({
    topicKey: id,
    topic: `知识点 ${id}`,
    course,
    taskKind: 'repair',
    urgencyScore: 80,
    masteryPct: 40,
    retrievabilityPct: 50,
    confidence: 0.8,
    band: 'weak',
    humanSummary: `BKT FSRS 提示：上次混淆了 ${id} 的边界条件`,
    estimatedMinutes: mins,
    recommendedAction: 'drill',
    evidenceBadges: [`第 2 页 · 累计 2 次卡点`],
    rootCause: id === 't1' ? { topicKey: 'base-1', topic: '傅里叶变换定义', reason: '基础积分上下限尚未稳固', confidence: 0.85 } : undefined,
    actions: { drillPrompt: `练习 ${id}` },
  });

  const insights = {
    generatedAt: Date.now(),
    summary: {
      dueTodayCount: 4,
      dueFlashcardsCount: 6,
      allCaughtUp: false,
      urgentTopicsCount: 2,
      estimatedMinutes: 12,
      overallMasteryPct: 62,
      pendingSignalsCount: 1,
    },
    todayQueue: [makeItem('t1', 2), makeItem('t2', 3), makeItem('t3', 4), makeItem('t4', 3, '线性代数')],
    extraRecommended: [makeItem('t5', 2)],
    pageHighlights: [],
  };

  const plan3m = buildTodayActionPlan({ insights, topicCatalog: [], activeProject: null, budget: '3m' });
  assert.deepEqual(plan3m.items.map(i => i.topicKey), ['t1']);
  assert.equal(plan3m.totalEstimatedMinutes, 2);
  assert.equal(plan3m.remainingCount, 4);

  const plan10m = buildTodayActionPlan({ insights, topicCatalog: [], activeProject: null, budget: '10m' });
  assert.deepEqual(plan10m.items.map(i => i.topicKey), ['t1', 't2', 't3']);
  assert.equal(plan10m.totalEstimatedMinutes, 9);
  assert.equal(plan10m.remainingCount, 2);

  const planAllScoped = buildTodayActionPlan({
    insights,
    topicCatalog: [],
    activeProject: '信号与系统',
    budget: 'all',
    dismissedKeys: new Set(['信号与系统::t2']),
  });
  assert.deepEqual(planAllScoped.items.map(i => i.topicKey), ['t1', 't3', 't5']);

  const caughtUpInsights = {
    generatedAt: Date.now(),
    summary: {
      dueTodayCount: 0,
      dueFlashcardsCount: 0,
      allCaughtUp: true,
      urgentTopicsCount: 0,
      estimatedMinutes: 0,
      overallMasteryPct: 92,
      pendingSignalsCount: 0,
    },
    todayQueue: [],
    extraRecommended: [],
    pageHighlights: [],
  };
  const caughtUpPlan = buildTodayActionPlan({ insights: caughtUpInsights, topicCatalog: [], activeProject: null, budget: '10m' });
  assert.equal(caughtUpPlan.items.length, 0);
  assert.equal(caughtUpPlan.allCaughtUp, true);
  assert.equal(caughtUpPlan.hasAnyStudyData, true);
});

test('StudyHome renders single Today 3-Point Hub without BKT/FSRS jargon, caught-up state, review empty guide, and project safeguards', () => {
  const now = Date.now();
  const baseProps = {
    docs: [{ id: 'doc-1', name: '采样与混叠.pdf', kind: 'pdf', course: '信号与系统-2026秋', visited: now }],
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
    onOpenNotebook() {},
    onOpenNetwork() {},
    onStartTodayReview() {},
    onMemoryFeedback: async () => {},
  };

  const insights = {
    generatedAt: now,
    summary: {
      dueTodayCount: 2,
      dueFlashcardsCount: 3,
      allCaughtUp: false,
      urgentTopicsCount: 1,
      estimatedMinutes: 5,
      overallMasteryPct: 68,
      pendingSignalsCount: 0,
    },
    todayQueue: [
      {
        topicKey: 'nyquist',
        topic: '奈奎斯特采样边界',
        course: '信号与系统-2026秋',
        taskKind: 'repair',
        urgencyScore: 90,
        masteryPct: 35,
        retrievabilityPct: 45,
        confidence: 0.9,
        band: 'weak',
        humanSummary: '上次混淆了信号最高频率和采样频率下限',
        estimatedMinutes: 3,
        recommendedAction: 'drill',
        evidenceBadges: ['采样与混叠.pdf · 第 4 页', '累计 2 次卡点'],
        rootCause: {
          topicKey: 'fourier-shift',
          topic: '周期频谱搬移',
          reason: '尚未建立采样后频谱周期延拓的直觉',
          confidence: 0.8,
          sourceDeepLink: '/?document=doc-1&page=2#reader',
        },
        actions: { drillPrompt: '请辨析 fs > 2fmax 的原因', sourceDeepLink: '/?document=doc-1&page=4#reader' },
      },
      {
        topicKey: 'aliasing-filter',
        topic: '抗混叠低通滤波',
        course: '信号与系统-2026秋',
        taskKind: 'retain',
        urgencyScore: 70,
        masteryPct: 60,
        retrievabilityPct: 58,
        confidence: 0.75,
        band: 'shaky',
        humanSummary: '已到最佳复测时间，确认滤波前后顺序',
        estimatedMinutes: 2,
        recommendedAction: 'flashcard',
        evidenceBadges: ['采样与混叠.pdf · 第 6 页'],
        actions: { drillPrompt: '为什么抗混叠滤波器必须在采样前？' },
      },
    ],
    extraRecommended: [],
    pageHighlights: [],
  };

  const hubHtml = render(React.createElement(StudyHome, { ...baseProps, insights }), 'zh-CN');
  assert.doesNotMatch(hubHtml, /class="sh-review-strip"/);
  assert.doesNotMatch(hubHtml, /class="sh-views"/);
  assert.doesNotMatch(hubHtml, /约 5 分钟/);
  assert.match(hubHtml, /class="sh-weakness-banner" data-hub="today" data-layout="strip"/);
  assert.match(hubHtml, /今天先补这 2 个点/);
  assert.match(hubHtml, /3 张到期闪卡/);
  assert.match(hubHtml, /今日已学 0 分钟/);
  assert.match(hubHtml, /先修根因/);
  assert.match(hubHtml, /周期频谱搬移/);
  assert.match(hubHtml, /开始今天的复习/);
  assert.match(hubHtml, /查看依据/);
  assert.match(hubHtml, /我已经会了/);
  assert.match(hubHtml, /判断有误/);
  assert.doesNotMatch(hubHtml, /\bBKT\b|\bFSRS\b/);
  // Sidebar project tooltip & create dialog placeholder/aria-label
  assert.match(hubHtml, /title="信号与系统-2026秋"/);
  assert.match(hubHtml, /placeholder="例如：信号与系统 · 2026秋"/);
  assert.match(hubHtml, /aria-label="项目名称"/);

  // Zero-due genuine completion state
  const caughtUpHtml = render(
    React.createElement(StudyHome, {
      ...baseProps,
      insights: {
        ...insights,
        summary: { ...insights.summary, dueTodayCount: 0, dueFlashcardsCount: 0, allCaughtUp: true },
        todayQueue: [],
      },
    }),
    'zh-CN',
  );
  assert.match(caughtUpHtml, /data-caught-up="true"/);
  assert.match(caughtUpHtml, /今天的复习已完成/);
  assert.match(caughtUpHtml, /再自测 3 分钟/);

  // Empty Review tab includes sample lecture + import CTA + 3-step guide
  const emptyReviewHtml = render(
    React.createElement(StudyHome, {
      ...baseProps,
      docs: [],
      surfaceRequest: { version: 1, surface: 'review' },
    }),
    'zh-CN',
  );
  assert.match(emptyReviewHtml, /导入我的资料/);
  assert.match(emptyReviewHtml, /打开示例讲义/);
  assert.match(emptyReviewHtml, /class="sh-review-guide-steps"/);

  // Delete impact summary calculation
  const impact = computeProjectDeleteImpact('信号与系统-2026秋', {
    docs: baseProps.docs,
    threads: [
      { id: 'th-1', docId: 'doc-1', page: 1, title: 't1', messages: [] },
      { id: 'th-2', docId: 'doc-other', page: 1, title: 't2', messages: [] },
    ],
    notes: [
      { id: 'n-1', number: 1, title: 'n1', body: '', sources: [{ project: '信号与系统-2026秋', docId: 'doc-1', page: 1 }] },
    ],
    memoryViews: {
      '信号与系统-2026秋': { cards: [{ key: 'k1', topic: 't', stage: 'review', count: 1, evidence: [] }], remaining: 0, indexed: 1 },
    },
  });
  assert.deepEqual(impact, { docCount: 1, threadCount: 1, noteCount: 1, topicCount: 1 });
});

test('ProjectMemory fixes MEM D8 reload loop, MEM D3 cumulative gap label, and supports diagnostic basis + feedback', () => {
  const pmSource = readFileSync(new URL('../components/ProjectMemory.tsx', import.meta.url), 'utf8');
  // MEM D8 guard: useEffect must not depend on initialView
  assert.doesNotMatch(pmSource, /\[course,\s*requestCount,\s*load,\s*initialView\]/);
  const hookSource = readFileSync(new URL('../components/useProjectMemory.ts', import.meta.url), 'utf8');
  assert.match(hookSource, /inFlightLoads/);
  assert.match(hookSource, /submitFeedback/);

  // MEM D3 guard: cumulative gap label, never "连续 X 次卡点"
  assert.equal(formatGapSummaryLabel(3, (k, v) => translate('zh-CN', k, v)), '累计 3 次卡点');
  assert.equal(formatGapSummaryLabel(3, (k, v) => translate('en', k, v)), '3 recorded gaps');

  const now = Date.now();
  const evidence = [
    { documentId: 'doc-1', threadId: 't1', file: '信号.pdf', page: 3, question: '什么是混叠？', askedAt: now - 1000, detail: '边界遗漏', misconception: '误以为 1 倍频率即可', errorType: 'boundary', kind: 'gap' },
    { documentId: 'doc-1', threadId: 't2', file: '信号.pdf', page: 5, question: '为什么滤波不能还原？', askedAt: now, detail: '频谱重叠不可分', errorType: 'concept', kind: 'gap' },
  ];
  const card = {
    key: 'aliasing',
    topic: '频谱混叠',
    stage: 'review',
    count: 2,
    evidence,
    diagnostics: computeTopicDiagnostics(evidence, false, now),
  };

  const html = render(
    React.createElement(ProjectMemory, {
      course: '信号与系统',
      courses: ['信号与系统'],
      changeCourse() {},
      automatic: false,
      site: true,
      priceLabel: '按量计费',
      automaticPriceLabel: '每批最多 2 积分',
      canEnableAutomatic: true,
      toggleAutomatic() {},
      canAnalyze: true,
      revision: 1,
      load: async () => ({ cards: [card], remaining: 0, indexed: 2 }),
      analyze() {},
      mark: async () => {},
      onFeedback: async () => {},
      openSource() {},
      startReview() {},
      initialView: { cards: [card], remaining: 0, indexed: 2 },
    }),
    'zh-CN',
  );
  assert.match(html, /累计 2 次卡点/);
  assert.doesNotMatch(html, /连续 2 次卡点/);
  assert.match(html, /诊断依据/);
  assert.match(html, /我已经会了/);
  assert.match(html, /判断有误/);
});

test('en-w4 dictionary translates new W4 strings cleanly', () => {
  assert.ok(Object.keys(enW4).length >= 25);
  assert.equal(translate('en', '今天先补这 {0} 个点', { 0: 3 }), 'Focus on these 3 spots today');
  assert.equal(translate('en', '今天的复习已完成'), 'You’re all caught up for today');
  assert.equal(translate('en', '判断有误'), 'Not a gap');
  assert.equal(translate('en', '累计 {0} 次卡点', { 0: 2 }), '2 recorded gaps');
});
