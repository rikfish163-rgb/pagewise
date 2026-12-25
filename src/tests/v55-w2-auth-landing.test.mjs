import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';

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
const { default: LoginScreen } = await import('../components/LoginScreen.tsx');
const { default: EmailPasswordForm } = await import('../components/EmailPasswordForm.tsx');
const { default: LandingPage } = await import('../components/LandingPage.tsx');
const { default: FlowStage } = await import('../components/FlowStage.tsx');

function render(element, locale = 'zh-CN') {
  return renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: locale },
      React.createElement(MotionProvider, null, element),
    ),
  );
}

test('v5.5 W2 LoginScreen renders Live Atelier Showcase, OAuth spotlight cards, and SSR-safe AnimatePresence', () => {
  const readyOAuth = {
    google: false,
    github: false,
    microsoft: true,
    linuxdo: true,
    x: true,
    email: true,
    emailTurnstileSiteKey: null,
  };
  const zhHtml = render(
    React.createElement(LoginScreen, {
      account: null,
      ready: readyOAuth,
      localPreview: false,
      mode: 'login',
      emailChallenge: false,
      emailLink: false,
      readerPath: '/',
      returnQuery: '',
      linked: false,
    }),
    'zh-CN',
  );

  // Live Atelier 3-scene showcase
  assert.match(zhHtml, /data-showcase="live-atelier"/);
  assert.match(zhHtml, /role="tablist"[^>]*aria-label="产品功能预演"/);
  assert.match(zhHtml, /划词即解/);
  assert.match(zhHtml, /遗忘全接管/);
  assert.match(zhHtml, /星图自连/);
  assert.match(zhHtml, /pw-light-rail/);
  assert.match(zhHtml, /P\.14/);
  assert.match(zhHtml, /spotlight-layer/);

  // English localization check
  const enHtml = render(
    React.createElement(LoginScreen, {
      account: null,
      ready: readyOAuth,
      localPreview: false,
      mode: 'register',
      emailChallenge: false,
      emailLink: false,
      readerPath: '/',
      returnQuery: '',
      linked: false,
    }),
    'en',
  );
  assert.match(enHtml, /Margin ask/);
  assert.match(enHtml, /Auto-pilot memory/);
  assert.match(enHtml, /Concept graph/);

  // CSS guard: zero large-radius blur filters, whitelisted landing-haze-drift only
  const loginCss = readFileSync(new URL('../app/login/login.module.css', import.meta.url), 'utf8');
  assert.doesNotMatch(loginCss, /blur\((?:72|88)px\)/);
  assert.match(loginCss, /@keyframes\s+landing-haze-drift/);

  // Source guard: SSR-safe AnimatePresence initial={false} + EmailLoginForm spinner
  const loginSrc = readFileSync(new URL('../components/LoginScreen.tsx', import.meta.url), 'utf8');
  assert.match(loginSrc, /<AnimatePresence\s+initial=\{false\}/);
  const emailLoginSrc = readFileSync(new URL('../components/EmailLoginForm.tsx', import.meta.url), 'utf8');
  assert.match(emailLoginSrc, /LoaderCircle/);
});

test('v5.5 W2 EmailPasswordForm renders 4-segment strength meter in register/reset and omits it in login', () => {
  const loginHtml = render(
    React.createElement(EmailPasswordForm, { mode: 'login', ready: true, siteKey: null }),
    'zh-CN',
  );
  assert.doesNotMatch(loginHtml, /data-strength-meter="true"/);

  const registerHtml = render(
    React.createElement(EmailPasswordForm, { mode: 'register', ready: true, siteKey: null }),
    'zh-CN',
  );
  assert.match(registerHtml, /data-strength-meter="true"/);
  assert.match(registerHtml, /role="meter"[^>]*aria-label="密码强度"/);
  const segments = registerHtml.match(/class="strengthSegment"/g) ?? [];
  assert.equal(segments.length, 4);

  const resetHtml = render(
    React.createElement(EmailPasswordForm, { mode: 'reset', ready: true, siteKey: null }),
    'en',
  );
  assert.match(resetHtml, /data-strength-meter="true"/);
  assert.match(resetHtml, /aria-label="Password strength"/);
});

test('v5.5 W2 LandingPage renders Hero Live Stage, optical grid, Bento pedestals, and SSR-safe reveal props', () => {
  const zhHtml = render(React.createElement(LandingPage), 'zh-CN');
  assert.match(zhHtml, /data-hero-stage="live-theater"/);
  assert.match(zhHtml, /class="heroOpticalGrid"/);
  assert.match(zhHtml, /data-size="36"/);
  assert.match(zhHtml, /pw-light-rail/);
  assert.match(zhHtml, /3 天后自动复测/);
  assert.match(zhHtml, /\[P\.01\]/);
  assert.match(zhHtml, /class="featureIconPedestal"/);

  const landingSrc = readFileSync(new URL('../components/LandingPage.tsx', import.meta.url), 'utf8');
  // SSR-safe sectionLiftProps: never branch initial on useReducedMotion()
  assert.doesNotMatch(landingSrc, /sectionLiftProps\s*=\s*reduced\s*\?/);
  assert.match(landingSrc, /demoScheduleTrack/);
  assert.match(landingSrc, /<AnimatePresence\s+initial=\{false\}\s+mode="wait">/);

  const landingCss = readFileSync(new URL('../components/landing-page.module.css', import.meta.url), 'utf8');
  assert.doesNotMatch(landingCss, /blur\((?:72|88)px\)/);
});

test('v5.5 W2 FlowStage wires onRateStep persistence and unified 1-4 FSRS keyboard scale', () => {
  const step = {
    id: 'step-1',
    kind: 'retain_card',
    course: '信号与系统',
    topicKey: 'nyquist',
    topic: '奈奎斯特采样准则',
    reason: '已到最佳防遗忘复测窗口',
    prompt: '写出无混叠的最小采样频率条件。',
    answer: 'fs > 2fmax',
    estimatedMinutes: 2,
    docId: 'doc-1',
    page: 1,
  };

  const plan = {
    budgetMinutes: 3,
    estimatedMinutes: 2,
    steps: [step],
    overflowPool: [],
    totalCandidateCount: 1,
    allCaughtUp: false,
    offline: false,
  };

  const html = render(
    React.createElement(FlowStage, {
      open: true,
      plan,
      currentIndex: 0,
      docs: [{ id: 'doc-1', name: '采样与混叠.pdf', kind: 'pdf', course: '信号与系统', visited: Date.now() }],
      notes: [],
      onAdvance() {},
      onComplete() {},
      onClose() {},
      onOpenSource() {},
      onRateStep: async () => ({
        topicKey: 'nyquist',
        course: '信号与系统',
        beforeMastery: 0.52,
        afterMastery: 0.78,
        rating: 'good',
        nextReviewDays: 3,
      }),
    }),
    'zh-CN',
  );

  assert.match(html, /role="dialog"[^>]*aria-modal="true"/);
  assert.match(html, /翻面查看解析/);
  assert.match(html, /<kbd[^>]*>Space<\/kbd>/);

  const flowSrc = readFileSync(new URL('../components/FlowStage.tsx', import.meta.url), 'utf8');
  assert.match(flowSrc, /<kbd[^>]*>1<\/kbd>/);
  assert.match(flowSrc, /<kbd[^>]*>3<\/kbd>/);
  assert.match(flowSrc, /onRateStep\s*\(\s*ratedStep\s*,\s*rating\s*\)/);
  assert.match(flowSrc, /onRateStep\s*\(\s*ratedStep\s*,\s*'again'\s*\)/);
  assert.match(flowSrc, /event\.key === '2'[\s\S]*?'hard'/);
  assert.match(flowSrc, /event\.key === '3'[\s\S]*?'good'/);
  assert.match(flowSrc, /event\.key === '4'[\s\S]*?'easy'/);
});
