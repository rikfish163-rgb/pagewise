import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadFlashcardStore } from '../lib/flashcards-model.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: ThemeProvider } = await import('../components/ThemeProvider.tsx');
const { default: DevTimeTravelBar, shouldShowDevTimeTravel } = await import('../components/DevTimeTravelBar.tsx');
const { LedgerRow } = await import('../components/StudyAccount.tsx');
const {
  persistFlowStepRating,
  serializeFlowSession,
  parseFlowSession,
} = await import('../components/Workspace.tsx');

const workspaceTsx = readFileSync(new URL('../components/Workspace.tsx', import.meta.url), 'utf8');
const workspaceNavCss = readFileSync(new URL('../components/workspace-nav.css', import.meta.url), 'utf8');
const studyAccountTsx = readFileSync(new URL('../components/StudyAccount.tsx', import.meta.url), 'utf8');
const useProjectMemoryTs = readFileSync(new URL('../components/useProjectMemory.ts', import.meta.url), 'utf8');
const projectMemoryTsx = readFileSync(new URL('../components/ProjectMemory.tsx', import.meta.url), 'utf8');

function withMockLocalStorage(fn) {
  const prevWindow = globalThis.window;
  const prevStorage = globalThis.localStorage;
  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  globalThis.localStorage = mockStorage;
  globalThis.window = { localStorage: mockStorage };
  return Promise.resolve()
    .then(() => fn(store))
    .finally(() => {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
      if (prevStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = prevStorage;
    });
}

test('v5.5 W1: persistFlowStepRating writes FSRS schedule & returns real masteryDelta online, queues offline, and never inflates cold_probe K', async () => {
  const now = 1_750_000_000_000;
  const retainStep = {
    id: 'retain:card:fc-1',
    kind: 'retain_card',
    course: '信号与系统',
    topicKey: 'nyquist',
    topic: '奈奎斯特采样条件',
    cardId: 'fc-1',
    docId: 'doc-1',
    page: 4,
    estimatedSeconds: 36,
    reason: '巩固采样条件',
  };

  // 1. Online retain_card posts to /api/study/review/fsrs, dequeues pendingEvent, and returns real server delta
  await withMockLocalStorage(async () => {
    const calls = [];
    const fakeDelta = {
      topicKey: 'nyquist',
      course: '信号与系统',
      prevMasteryPct: 50,
      masteryPct: 68,
      retrievabilityPct: 92,
      band: 'solid',
      updatedAt: now,
    };
    const res = await persistFlowStepRating({
      accountKey: 'u-online',
      step: retainStep,
      rating: 'good',
      now,
      fetcher: async (url, init) => {
        calls.push({ url, body: JSON.parse(String(init?.body)) });
        return new Response(JSON.stringify({
          now,
          schedule: {
            cardId: 'fc-1',
            course: '信号与系统',
            stability: 4,
            difficulty: 5,
            elapsedDays: 0,
            scheduledDays: 4,
            ebbinghausStep: 1,
            forgettingRisk: 0.1,
            ease: 2.5,
            reps: 1,
            lapses: 0,
            streak: 1,
            lastRating: 'good',
            lastReviewedAt: now,
            nextReviewAt: now + 4 * 86400_000,
            updatedAt: now,
          },
          masteryDelta: fakeDelta,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/api/study/review/fsrs');
    assert.equal(calls[0].body.cardId, 'fc-1');
    assert.equal(calls[0].body.rating, 'good');
    assert.equal(res.offlineQueued, false);
    assert.deepEqual(res.masteryDelta, fakeDelta);

    const saved = loadFlashcardStore('u-online', now);
    assert.equal(saved.schedules['fc-1']?.reps, 1);
    assert.equal(saved.pendingEvents?.length ?? 0, 0);
  });

  // 2. Offline / network error retains pendingEvents in localStorage for later sync
  await withMockLocalStorage(async () => {
    const res = await persistFlowStepRating({
      accountKey: 'u-offline',
      step: retainStep,
      rating: 'again',
      now,
      fetcher: async () => { throw new TypeError('Failed to fetch'); },
    });
    assert.equal(res.offlineQueued, true);
    assert.equal(res.masteryDelta, null);

    const saved = loadFlashcardStore('u-offline', now);
    assert.equal(saved.schedules['fc-1']?.reps, 1);
    assert.equal(saved.pendingEvents?.length, 1);
    assert.equal(saved.pendingEvents?.[0]?.cardId, 'fc-1');
    assert.equal(saved.pendingEvents?.[0]?.rating, 'again');
  });

  // 3. cold_probe positive rating ('good'/'easy') never posts positive BKT K gain
  const probeStep = {
    id: 'probe:outline:doc-1:2:fourier',
    kind: 'cold_probe',
    course: '信号与系统',
    topicKey: 'outline:doc-1:fourier',
    topic: '傅里叶级数',
    docId: 'doc-1',
    page: 2,
    estimatedSeconds: 90,
    reason: '讲义章节轻自测',
  };
  await withMockLocalStorage(async () => {
    let called = 0;
    const res = await persistFlowStepRating({
      accountKey: 'u-probe',
      step: probeStep,
      rating: 'good',
      now,
      fetcher: async () => { called += 1; return new Response('{}', { status: 200 }); },
    });
    assert.equal(called, 0);
    assert.equal(res.skippedPositiveColdProbe, true);
    assert.equal(res.masteryDelta, null);

    // Negative cold_probe ('again') records friction with probeSelf: true snapshot
    let postedBody = null;
    await persistFlowStepRating({
      accountKey: 'u-probe',
      step: probeStep,
      rating: 'again',
      now,
      fetcher: async (_url, init) => {
        postedBody = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ now, masteryDelta: null }), { status: 200 });
      },
    });
    assert.equal(postedBody?.rating, 'again');
    assert.equal(postedBody?.questionSnapshot?.probeSelf, true);
  });
});

test('v5.5 W1: ActiveFlowSession preserves topicKeys across sessionStorage round-trip and budget switches', () => {
  const session = {
    plan: {
      budgetMinutes: 10,
      courseScope: '信号与系统',
      docIdScope: null,
      steps: [{
        id: 'repair:信号与系统:nyquist',
        kind: 'repair_quiz',
        course: '信号与系统',
        topicKey: 'nyquist',
        topic: '奈奎斯特采样条件',
        estimatedSeconds: 120,
        reason: '高频易错',
      }],
      overflowPool: [],
      totalEstimatedSeconds: 120,
      offline: false,
    },
    currentIndex: 0,
    open: true,
    returnPending: false,
    startedAt: 1700000000000,
    topicKeys: ['nyquist', 'aliasing'],
  };
  const restored = parseFlowSession(serializeFlowSession(session));
  assert.deepEqual(restored?.topicKeys, ['nyquist', 'aliasing']);
  assert.match(workspaceTsx, /handleFlowChangeBudget[\s\S]{0,600}topicKeys:\s*prev\.topicKeys\s*\?\?\s*null/);
  assert.match(workspaceTsx, /<FlowStage[\s\S]{0,600}onRateStep=\{handleRateFlowStep\}/);
});

test('v5.5 W1: accounting/engineering jargon is removed from Workspace, StudyAccount, ProjectMemory, and useProjectMemory', () => {
  assert.doesNotMatch(workspaceTsx, /余额 \{balance\} 分 · 本次上限 ≤ \{limit\} 分/);
  assert.doesNotMatch(workspaceTsx, /自动整理单独计费，每批最多/);
  assert.doesNotMatch(workspaceTsx, /重试原问题沿用上限/);
  assert.doesNotMatch(workspaceTsx, /报价已变更，请核对最新上限后重试/);
  assert.doesNotMatch(useProjectMemoryTs, /报价已变更，请核对最新上限后重试/);
  assert.doesNotMatch(projectMemoryTsx, /重试沿用上限/);
  assert.doesNotMatch(studyAccountTsx, /实扣 /);
  assert.doesNotMatch(studyAccountTsx, /本次上限 /);
  assert.doesNotMatch(studyAccountTsx, /分别核价/);
  assert.doesNotMatch(studyAccountTsx, /站点按用量扣分/);

  // LedgerRow renders friendly usage text
  const rowHtml = renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: 'zh-CN' },
      React.createElement(ThemeProvider, null, React.createElement(LedgerRow, {
        entry: {
          id: 'l-1',
          kind: 'site_answer',
          label: '站点问答',
          credits: -1.5,
          createdAt: 1700000000000,
          studyDate: '2026-12-25',
          detail: { creditsCharged: 1.5, cap: 4, course: '信号与系统' },
        },
        timestamp: new Intl.DateTimeFormat('zh-CN'),
        onClose() {},
      })),
    ),
  );
  assert.match(rowHtml, /使用 1\.5 积分/);
  assert.doesNotMatch(rowHtml, /实扣|本次上限/);
});

test('v5.5 W1: DevTimeTravelBar is hidden by default (SSR-safe) and only mounts when explicitly enabled', () => {
  assert.equal(shouldShowDevTimeTravel(undefined, '', null), false);
  assert.equal(shouldShowDevTimeTravel('0', '?page=2', '0'), false);
  assert.equal(shouldShowDevTimeTravel('1', '', null), true);
  assert.equal(shouldShowDevTimeTravel(undefined, '?devClock=1', null), true);
  assert.equal(shouldShowDevTimeTravel(undefined, '?devclock=1', null), true);
  assert.equal(shouldShowDevTimeTravel(undefined, '', '1'), true);

  const ssrHtml = renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: 'zh-CN' }, React.createElement(DevTimeTravelBar)),
  );
  assert.equal(ssrHtml, '');
});

test('v5.5 W1: desktop reading mode hides duplicate .document-heading and normal opens never trigger spotlight blue box', () => {
  assert.match(workspaceNavCss, /@media\s*\(min-width:\s*960px\)\s*\{[\s\S]*?\.document-heading\s*\{\s*display:\s*none;/);
  assert.match(workspaceTsx, /function requestReaderPage\(value:number,resume=false,highlightId\?:string,spotlight=false\)/);
  // Explicit source jumps pass spotlight=true
  assert.match(workspaceTsx, /function locateSource[\s\S]{0,300}requestReaderPage\(sourcePage,false,highlightId,true\)/);
  assert.match(workspaceTsx, /function viewSource[\s\S]{0,1200}requestReaderPage\(sourcePage,false,highlightId,true\)/);
  assert.match(workspaceTsx, /function handleNavigateDeepLink[\s\S]{0,1200}requestReaderPage\(targetPage,false,highlightId,true\)/);
});
