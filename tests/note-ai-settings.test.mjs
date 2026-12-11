import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildGatewayFingerprint,
  buildGatewayModels,
  buildNoteAiRouteKey,
  DEFAULT_NOTE_AI_SETTINGS,
  getOrCreateNoteAiAttempt,
  isQuoteChangedError,
  normalizeNoteAiSettings,
  resolveNoteAiRoute,
  resolveSiteNoteTutorSettings,
} from '../lib/note-ai-settings.ts';
import {
  consumeHighlightAutoFocusToken,
  createHighlightAutoFocusToken,
  createHighlightMutationCoordinator,
  resolveHighlightAutoFocusToken,
} from '../lib/highlights-model.ts';
import { PPIO_FALLBACK_MODELS, resolveTutorSettings, TUTOR_MODELS } from '../lib/tutor-models.ts';
import { STUDY_SHORTCUTS } from '../lib/shortcuts-model.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: ThemeProvider } = await import('../components/ThemeProvider.tsx');
const { default: NoteSaveDialog } = await import('../components/NoteSaveDialog.tsx');
const { default: AppearanceDialog } = await import('../components/AppearanceDialog.tsx');

function renderLocalized(element, locale = 'zh-CN') {
  return renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: locale },
      React.createElement(ThemeProvider, null, element),
    ),
  );
}

const sampleIntent = {
  kind: 'selection',
  title: '方差与偏差 · 第 2 页',
  text: '> 方差衡量的是模型预测对训练数据扰动的敏感程度。',
  previewText: '方差衡量的是模型预测对训练数据扰动的敏感程度。',
  sources: [{ project: '机器学习', docId: 'doc-1', page: 2 }],
};

test('normalizeNoteAiSettings defaults to AI enabled with auto smart routing and rejects malformed input', () => {
  assert.deepEqual(normalizeNoteAiSettings(null), DEFAULT_NOTE_AI_SETTINGS);
  assert.deepEqual(normalizeNoteAiSettings([]), DEFAULT_NOTE_AI_SETTINGS);
  assert.deepEqual(normalizeNoteAiSettings({ enabled: false, modelMode: 'auto' }), {
    enabled: false,
    modelMode: 'auto',
  });
  // Manual mode without a valid model degrades safely to auto.
  assert.deepEqual(normalizeNoteAiSettings({ enabled: true, modelMode: 'manual', model: '   ' }), {
    enabled: true,
    modelMode: 'auto',
  });
  assert.deepEqual(normalizeNoteAiSettings({ enabled: true, modelMode: 'manual', model: 'bad model id!' }), {
    enabled: true,
    modelMode: 'auto',
  });
  assert.deepEqual(normalizeNoteAiSettings({ enabled: true, modelMode: 'manual', model: 'qwen/qwen4-max' }), {
    enabled: true,
    modelMode: 'manual',
    model: 'qwen/qwen4-max',
  });
});

test('resolveNoteAiRoute routes fast vs deep styles intelligently on PPIO and OpenAI catalogs and respects manual override', () => {
  const ppioModels = PPIO_FALLBACK_MODELS.map(m => ({ id: m.id, label: m.label, deprecated: m.deprecated }));
  const fastFlashcards = resolveNoteAiRoute({
    style: 'flashcards',
    rawLength: 200,
    sourceKind: 'site',
    models: ppioModels,
    fallbackModel: 'qwen/qwen3-vl-plus',
    settings: { enabled: true, modelMode: 'auto' },
  });
  assert.equal(fastFlashcards.routedBy, 'auto');
  assert.equal(fastFlashcards.tier, 'fast');
  assert.match(fastFlashcards.model ?? '', /flash/i);

  const deepWeakness = resolveNoteAiRoute({
    style: 'weakness_review',
    rawLength: 200,
    sourceKind: 'site',
    models: ppioModels,
    fallbackModel: 'deepseek/deepseek-v4.1-flash',
    settings: { enabled: true, modelMode: 'auto' },
  });
  assert.equal(deepWeakness.routedBy, 'auto');
  assert.equal(deepWeakness.tier, 'deep');
  assert.doesNotMatch(deepWeakness.model ?? '', /flash/i);

  const longStructured = resolveNoteAiRoute({
    style: 'structured',
    rawLength: 2400,
    sourceKind: 'site',
    models: ppioModels,
    fallbackModel: 'deepseek/deepseek-v4.1-flash',
    settings: { enabled: true, modelMode: 'auto' },
  });
  assert.equal(longStructured.tier, 'deep');
  assert.doesNotMatch(longStructured.model ?? '', /flash/i);

  const manualHit = resolveNoteAiRoute({
    style: 'flashcards',
    rawLength: 100,
    sourceKind: 'site',
    models: ppioModels,
    fallbackModel: 'deepseek/deepseek-v4.1-flash',
    settings: { enabled: true, modelMode: 'manual', model: 'moonshotai/kimi-k3.1-pro' },
  });
  assert.equal(manualHit.routedBy, 'manual');
  assert.equal(manualHit.fallbackFromManual, false);
  assert.equal(manualHit.model, 'moonshotai/kimi-k3.1-pro');

  // Switching to OpenAI catalog where a PPIO manual model does not exist falls back safely to auto routing.
  const openAiModels = TUTOR_MODELS.map(m => ({ id: m.id, label: m.label, deprecated: m.deprecated }));
  const crossSourceFallback = resolveNoteAiRoute({
    style: 'feynman',
    rawLength: 300,
    sourceKind: 'site',
    models: openAiModels,
    fallbackModel: 'gpt-5.4-mini',
    settings: { enabled: true, modelMode: 'manual', model: 'moonshotai/kimi-k3.1-pro' },
  });
  assert.equal(crossSourceFallback.routedBy, 'auto');
  assert.equal(crossSourceFallback.fallbackFromManual, true);
  assert.ok(openAiModels.some(m => m.id === crossSourceFallback.model));

  // Empty active catalog must NOT blindly send an unverified cross-source manual model.
  const emptyCatalogFallback = resolveNoteAiRoute({
    style: 'structured',
    rawLength: 100,
    sourceKind: 'site',
    models: [],
    fallbackModel: 'gpt-5.4-mini',
    settings: { enabled: true, modelMode: 'manual', model: 'ollama-only:7b' },
  });
  assert.equal(emptyCatalogFallback.routedBy, 'auto');
  assert.equal(emptyCatalogFallback.fallbackFromManual, true);
  assert.equal(emptyCatalogFallback.model, 'gpt-5.4-mini');
});

test('resolveNoteAiRoute classifies colon-delimited gateway deep models like deepseek-r1:14b accurately', () => {
  const models = buildGatewayModels({
    model: 'llama3.2:3b',
    models: ['qwen2.5-mini:3b', 'deepseek-r1:14b'],
  });
  const deep = resolveNoteAiRoute({
    style: 'weakness_review',
    rawLength: 200,
    sourceKind: 'local',
    models,
    fallbackModel: 'qwen2.5-mini:3b',
    settings: { enabled: true, modelMode: 'auto' },
  });
  assert.equal(deep.tier, 'deep');
  assert.equal(deep.model, 'deepseek-r1:14b');

  const fast = resolveNoteAiRoute({
    style: 'flashcards',
    rawLength: 120,
    sourceKind: 'local',
    models,
    fallbackModel: 'deepseek-r1:14b',
    settings: { enabled: true, modelMode: 'auto' },
  });
  assert.equal(fast.tier, 'fast');
  assert.equal(fast.model, 'qwen2.5-mini:3b');
});

test('resolveSiteNoteTutorSettings reconciles reasoningEffort and speed across routed site models', () => {
  // Routing from mini (reasoningEffort: none) to reasoning-only gpt-6.2-sol must reconcile to low.
  const reconciledDeep = resolveSiteNoteTutorSettings(
    'gpt-6.2-sol',
    { model: 'gpt-5.4-mini', reasoningEffort: 'none', speed: 'standard' },
    TUTOR_MODELS,
  );
  assert.equal(reconciledDeep.model, 'gpt-6.2-sol');
  assert.equal(reconciledDeep.reasoningEffort, 'low');
  assert.doesNotThrow(() => resolveTutorSettings(reconciledDeep));

  // Routing from gpt-6.2-sol (ultrafast) to gpt-5.4-nano (which rejects fast/ultrafast) must reconcile speed.
  const reconciledNano = resolveSiteNoteTutorSettings(
    'gpt-5.4-nano',
    { model: 'gpt-6.2-sol', reasoningEffort: 'high', speed: 'ultrafast' },
    TUTOR_MODELS,
  );
  assert.equal(reconciledNano.model, 'gpt-5.4-nano');
  assert.equal(reconciledNano.speed, 'standard');
  assert.doesNotThrow(() => resolveTutorSettings(reconciledNano));
});

test('HighlightMutationCoordinator serializes early PATCH behind in-flight POST and remaps optimistic IDs', async () => {
  const coordinator = createHighlightMutationCoordinator();
  let resolveCreate;
  const createPromise = new Promise(resolve => {
    resolveCreate = resolve;
  });
  coordinator.registerCreate('opt-1', createPromise);

  const events = [];
  const earlyPatch = coordinator.resolveTargetId('opt-1').then(targetId => {
    events.push(`patch:${targetId}`);
    return targetId;
  });

  // Ensure patch has not fired before create resolves.
  await Promise.resolve();
  assert.deepEqual(events, []);

  events.push('create:done');
  resolveCreate({
    id: 'srv-42',
    docId: 'doc-1',
    page: 1,
    kind: 'text',
    color: 'amber',
    rects: [[0.1, 0.1, 0.2, 0.04]],
    createdAt: 1,
    updatedAt: 1,
  });

  const resolvedId = await earlyPatch;
  assert.equal(resolvedId, 'srv-42');
  assert.deepEqual(events, ['create:done', 'patch:srv-42']);
  // Subsequent mutations for optimistic ID still resolve to persisted alias.
  assert.equal(await coordinator.resolveTargetId('opt-1'), 'srv-42');

  // Failed create returns null so doomed 404 PATCH is skipped.
  coordinator.registerCreate('opt-fail', Promise.resolve(null));
  assert.equal(await coordinator.resolveTargetId('opt-fail'), null);
});

test('local gateway model list exposes all gateway.models and routeKey invalidates on gateway identity change', () => {
  const gwA = {
    base: 'http://127.0.0.1:8080/v1',
    protocol: 'responses',
    preset: 'ollama',
    model: 'llama3.3',
    models: ['qwen2.5:14b', 'llama3.3', 'qwen2.5:14b'],
  };
  const gwB = {
    base: 'http://127.0.0.1:11434/v1',
    protocol: 'chat',
    preset: 'ollama',
    model: 'llama3.3',
    models: ['llama3.3', 'deepseek-r1:14b'],
  };

  const modelsA = buildGatewayModels(gwA);
  assert.deepEqual(modelsA.map(m => m.id), ['qwen2.5:14b', 'llama3.3']);

  const keyA = buildNoteAiRouteKey({
    sourceKind: 'local',
    settings: { enabled: true, modelMode: 'manual', model: 'llama3.3' },
    resolvedModel: 'llama3.3',
    gatewayFingerprint: buildGatewayFingerprint(gwA),
  });
  const keyB = buildNoteAiRouteKey({
    sourceKind: 'local',
    settings: { enabled: true, modelMode: 'manual', model: 'llama3.3' },
    resolvedModel: 'llama3.3',
    gatewayFingerprint: buildGatewayFingerprint(gwB),
  });
  assert.notEqual(keyA, keyB, 'switching gateway base/protocol with same model must invalidate routeKey');
});

test('quote-preserving NoteAiAttempt reuses requestId & maxCredits across retries and rotates on quote_changed or forceNew', () => {
  const store = new Map();
  let seq = 0;
  const createId = () => `req-${++seq}`;

  const first = getOrCreateNoteAiAttempt(store, 'structured::site', { createId });
  assert.equal(first.requestId, 'req-1');
  first.maxCredits = 1.5;

  const retry = getOrCreateNoteAiAttempt(store, 'structured::site', { createId });
  assert.strictEqual(retry, first);
  assert.equal(retry.requestId, 'req-1');
  assert.equal(retry.maxCredits, 1.5);

  const quoteErr = Object.assign(new Error('报价已变更'), { name: 'QuoteChangedError', code: 'quote_changed' });
  assert.equal(isQuoteChangedError(quoteErr), true);
  assert.equal(isQuoteChangedError(new Error('network timeout')), false);

  // Simulating quote_changed eviction mints a new attempt ID without stale maxCredits.
  store.delete('structured::site');
  const afterQuoteChanged = getOrCreateNoteAiAttempt(store, 'structured::site', { createId });
  assert.equal(afterQuoteChanged.requestId, 'req-2');
  assert.equal(afterQuoteChanged.maxCredits, undefined);

  // Explicit regenerate rotates requestId even if an attempt exists.
  const forced = getOrCreateNoteAiAttempt(store, 'structured::site', { forceNew: true, createId });
  assert.equal(forced.requestId, 'req-3');
});

test('HighlightAutoFocusToken carries autofocus across optimistic-to-persisted ID swap and fast same-ID settlement', () => {
  // Optimistic mount marks focusedOptimistic while awaiting server ID.
  let token = createHighlightAutoFocusToken('temp-1');
  assert.deepEqual(token, { targetId: 'temp-1', awaitingPersisted: true, focusedOptimistic: false });
  token = consumeHighlightAutoFocusToken(token, 'temp-1');
  assert.deepEqual(token, { targetId: 'temp-1', awaitingPersisted: true, focusedOptimistic: true });

  // Server returns a different persisted ID: token transfers with awaitingPersisted = false.
  token = resolveHighlightAutoFocusToken(token, 'temp-1', 'srv-99');
  assert.deepEqual(token, { targetId: 'srv-99', awaitingPersisted: false, focusedOptimistic: false });

  // Persisted inspector focuses once and consumes token to null.
  token = consumeHighlightAutoFocusToken(token, 'srv-99');
  assert.equal(token, null);

  // Fast same-ID settlement BEFORE optimistic rAF focus ran preserves unconsumed focus token until focused.
  let fastSameId = createHighlightAutoFocusToken('id-fast');
  fastSameId = resolveHighlightAutoFocusToken(fastSameId, 'id-fast', 'id-fast');
  assert.deepEqual(fastSameId, { targetId: 'id-fast', awaitingPersisted: false, focusedOptimistic: false });
  assert.equal(consumeHighlightAutoFocusToken(fastSameId, 'id-fast'), null);

  // Slow same-ID settlement AFTER optimistic rAF focus ran clears immediately.
  let slowSameId = createHighlightAutoFocusToken('id-slow');
  slowSameId = consumeHighlightAutoFocusToken(slowSameId, 'id-slow');
  assert.equal(resolveHighlightAutoFocusToken(slowSameId, 'id-slow', 'id-slow'), null);

  // Failed creation clears token immediately.
  const failedToken = createHighlightAutoFocusToken('id-fail');
  assert.equal(resolveHighlightAutoFocusToken(failedToken, 'id-fail', null), null);
});

test('NoteSaveDialog opens directly with 4 style buttons when AI organize is enabled and hides them in raw-text mode', () => {
  const enabledHtml = renderLocalized(
    React.createElement(NoteSaveDialog, {
      intent: sampleIntent,
      notes: [],
      onConfirm() {},
      onClose() {},
      noteAiSettings: { enabled: true, modelMode: 'auto' },
      onOpenNoteAiSettings() {},
    }),
  );
  assert.match(enabledHtml, /结构化精要/);
  assert.match(enabledHtml, /错题与卡点复盘/);
  assert.match(enabledHtml, /费曼通俗讲解/);
  assert.match(enabledHtml, /速记卡/);
  assert.doesNotMatch(enabledHtml, /精致结构化整理/);

  const disabledHtml = renderLocalized(
    React.createElement(NoteSaveDialog, {
      intent: sampleIntent,
      notes: [],
      onConfirm() {},
      onClose() {},
      noteAiSettings: { enabled: false, modelMode: 'auto' },
      onOpenNoteAiSettings() {},
    }),
  );
  assert.doesNotMatch(disabledHtml, /nsd-refine-styles/);
  assert.doesNotMatch(disabledHtml, /结构化精要/);
  assert.doesNotMatch(disabledHtml, /错题与卡点复盘/);
  assert.doesNotMatch(disabledHtml, /费曼通俗讲解/);
  assert.doesNotMatch(disabledHtml, /速记卡/);
  assert.match(disabledHtml, /当前按原文直接存入笔记/);
  assert.match(disabledHtml, /方差衡量的是模型预测对训练数据扰动的敏感程度/);
});

test('AppearanceDialog exposes AI note organization toggle enabled by default and shows 站点模型 in routing hint', () => {
  assert.equal(DEFAULT_NOTE_AI_SETTINGS.enabled, true);
  assert.equal(DEFAULT_NOTE_AI_SETTINGS.modelMode, 'auto');
  const html = renderLocalized(
    React.createElement(AppearanceDialog, {
      onClose() {},
      noteAiModels: [
        { id: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash' },
        { id: 'qwen/qwen4-max', label: 'Qwen4 Max' },
      ],
      noteAiSourceLabel: '站点模型',
    }),
  );
  assert.match(html, /AI 整理笔记/);
  assert.match(html, /type="checkbox"[^>]*aria-label="AI 整理笔记"[^>]*checked=""|checked=""[^>]*aria-label="AI 整理笔记"/);
  assert.match(html, /在「站点模型」中/);
  assert.doesNotMatch(html, /PPIO/);
  assert.match(html, /智能路由/);
  assert.match(html, /手动指定模型/);
  assert.match(html, /name="note-ai-model-mode"/);
  assert.match(html, /name="color-mode"/);
  assert.match(html, /name="background-preset"/);
});

test('Reader and HighlightOverlay replace 5-color semantic presets with lightweight margin annotations and single-modal suspend invariants', () => {
  const readerTsx = readFileSync(new URL('../components/Reader.tsx', import.meta.url), 'utf8');
  const overlayTsx = readFileSync(new URL('../components/HighlightOverlay.tsx', import.meta.url), 'utf8');
  const noteSaveTsx = readFileSync(new URL('../components/NoteSaveDialog.tsx', import.meta.url), 'utf8');
  const workspaceTsx = readFileSync(new URL('../components/Workspace.tsx', import.meta.url), 'utf8');
  const graphTs = readFileSync(new URL('../server/study-note-graph.ts', import.meta.url), 'utf8');

  // Reader removes 5-color preset bar and defaults both text and area annotations to amber.
  assert.doesNotMatch(readerTsx, /reader-selection-tier-colors/);
  assert.doesNotMatch(readerTsx, /lastHighlightColor/);
  assert.match(readerTsx, /createTextAnnotation/);
  assert.match(readerTsx, /color:\s*'amber'/);
  assert.doesNotMatch(overlayTsx, /hl-color-swatches/);
  assert.match(overlayTsx, /autoFocusNote/);

  // Single modal host suspend/resume, destination lock, route-change unlock & stale async guard invariants.
  assert.match(noteSaveTsx, /suspended\s*=\s*false/);
  assert.match(noteSaveTsx, /if \(dialog\.current\?\.open\) dialog\.current\.close\(\);\s*onOpenNoteAiSettings\(\);/);
  assert.match(noteSaveTsx, /const lockDestination = busy \|\| aiBusy \|\| saved \|\| retrying;/);
  assert.match(noteSaveTsx, /if \(prevActiveCacheKey !== activeCacheKey\)/);
  assert.match(noteSaveTsx, /resumeFocusRef/);
  assert.match(noteSaveTsx, /sessionGenRef/);
  assert.match(workspaceTsx, /suspended=\{appearanceOpen\}/);
  assert.match(workspaceTsx, /restoreFocusOnClose=\{!saveIntent\}/);
  assert.match(workspaceTsx, /class QuoteChangedError extends Error[\s\S]*code\s*=\s*'quote_changed'/);
  assert.match(overlayTsx, /if \(result === null\)/);
  assert.match(readerTsx, /setActiveHighlightState\(prev => \(prev && prev\.docId === documentId && prev\.id === id \? \{ docId: documentId, id: saved\.id \} : prev\)\)/);

  // Obsolete 1-5 highlight color shortcut is removed from shortcut help.
  assert.equal(STUDY_SHORTCUTS.some(item => item.id === 'reader-highlight-colors'), false);

  // Server synthesis operation fingerprints the stable submitted payload (including documentName).
  assert.match(graphTs, /submittedFingerprint/);
  assert.match(graphTs, /payload\.documentName/);
});
