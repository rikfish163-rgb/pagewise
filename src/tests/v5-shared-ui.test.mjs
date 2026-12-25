import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  subscribeFrameLoop,
  getFrameLoopSubscriberCount,
  isFrameLoopRunning,
} from '../hooks/useFrameLoop.ts';
import {
  DEFAULT_BOTTOM_SHEET_SNAP_POINTS,
  canTakeOverBodyDrag,
  computeKeyboardInset,
  resolveBottomSheetSnap,
} from '../hooks/useBottomSheetDrag.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) {
      return { url: 'data:text/javascript,export {};', shortCircuit: true };
    }
    return next(specifier, context);
  },
});
register();

const { LumenRing } = await import('../components/LumenRing.tsx');
const { ContextDrawer } = await import('../components/ContextDrawer.tsx');
const {
  GentleToast,
  showToast,
  dismissToast,
  clearToasts,
  getToasts,
  DEFAULT_TOAST_DURATION_MS,
} = await import('../components/GentleToast.tsx');

const lumenRingCss = readFileSync(new URL('../components/lumen-ring.css', import.meta.url), 'utf8');
const contextDrawerCss = readFileSync(new URL('../components/context-drawer.css', import.meta.url), 'utf8');
const gentleToastCss = readFileSync(new URL('../components/gentle-toast.css', import.meta.url), 'utf8');

test('LumenRing renders null for empty_onboarding', () => {
  const html = renderToStaticMarkup(
    React.createElement(LumenRing, { size: 108, state: 'empty_onboarding', progress: 0.5, label: '3' }),
  );
  assert.equal(html, '');
});

test('LumenRing renders dashed arc and breathing class for cold_start_probe', () => {
  const html = renderToStaticMarkup(
    React.createElement(LumenRing, { size: 88, state: 'cold_start_probe', progress: 0.4, label: '试探' }),
  );
  assert.match(html, /lumen-ring--breathe/);
  assert.match(html, /lumen-ring__arc--dashed/);
  assert.match(html, /stroke-dasharray=/);
  assert.match(html, /data-dashed="true"/);
  assert.match(html, /试探/);
});

test('LumenRing renders neutral moon ring with no arc and no number for loading and offline', () => {
  for (const state of ['loading', 'offline']) {
    const html = renderToStaticMarkup(
      React.createElement(LumenRing, { size: 108, state, progress: 0.8, label: '12', sublabel: 'items' }),
    );
    assert.ok(html.length > 0, `${state} renders neutral ring`);
    assert.match(html, /lumen-ring__track/);
    assert.doesNotMatch(html, /lumen-ring__arc\b/);
    assert.doesNotMatch(html, /lumen-ring__label/);
    assert.doesNotMatch(html, /lumen-ring--breathe/);
    assert.doesNotMatch(html, />12</);
  }
});

test('LumenRing breathes only for repair/due/probe and suppresses breathing when quiet', () => {
  for (const state of ['needs_repair', 'due_retain', 'cold_start_probe']) {
    const activeHtml = renderToStaticMarkup(
      React.createElement(LumenRing, { size: 108, state, progress: 0.6 }),
    );
    assert.match(activeHtml, /lumen-ring--breathe/, `${state} should breathe by default`);

    const quietHtml = renderToStaticMarkup(
      React.createElement(LumenRing, { size: 108, state, progress: 0.6, quiet: true }),
    );
    assert.doesNotMatch(quietHtml, /lumen-ring--breathe/, `${state} must not breathe when quiet`);
  }

  const caughtUpHtml = renderToStaticMarkup(
    React.createElement(LumenRing, { size: 108, state: 'all_caught_up' }),
  );
  assert.doesNotMatch(caughtUpHtml, /lumen-ring--breathe/);
  assert.match(caughtUpHtml, /--lumen-arc:1/);
  assert.match(caughtUpHtml, /lumen-ring__arc/);
});

test('LumenRing supports all 4 canonical sizes and interactive button mode', () => {
  for (const size of [108, 88, 36, 20]) {
    const html = renderToStaticMarkup(
      React.createElement(LumenRing, {
        size,
        state: 'due_retain',
        progress: 0.5,
        onActivate() {},
      }),
    );
    assert.match(html, /^<button\b[^>]*type="button"/);
    assert.match(html, new RegExp(`data-size="${size}"`));
    assert.match(html, new RegExp(`width="${size}"`));
  }
});

test('ContextDrawer mounts conditionally: closed renders nothing, open has dialog semantics and glass-3 shell', () => {
  const closedHtml = renderToStaticMarkup(
    React.createElement(
      ContextDrawer,
      { open: false, kind: 'memory', onClose() {}, title: 'Memory' },
      React.createElement('p', null, 'Hidden content'),
    ),
  );
  assert.equal(closedHtml, '');

  const openHtml = renderToStaticMarkup(
    React.createElement(
      ContextDrawer,
      { open: true, kind: 'review-list', onClose() {}, title: '全部清单' },
      React.createElement('p', null, 'Drawer body'),
    ),
  );
  assert.match(openHtml, /role="dialog"/);
  assert.match(openHtml, /aria-modal="true"/);
  assert.match(openHtml, /pw-glass-3/);
  assert.match(openHtml, /context-drawer__body/);
  assert.match(openHtml, /data-drawer-kind="review-list"/);
  assert.match(openHtml, /Drawer body/);

  const labelledBy = openHtml.match(/aria-labelledby="([^"]+)"/)?.[1];
  assert.ok(labelledBy, 'dialog sets aria-labelledby');
  assert.ok(
    openHtml.includes(`id="${labelledBy}"`),
    'aria-labelledby matches the rendered heading id',
  );
});

test('GentleToast renders role=alert for persistent errors with action slots and role=status for info/success', () => {
  clearToasts();
  try {
    const errorId = showToast({
      tone: 'error',
      message: '保存失败，已保留本地草稿',
      durationMs: 1000, // Errors must remain persistent regardless of durationMs.
      actions: [
        { slot: 'retry', label: '重试', onClick() {} },
        { slot: 'copy', label: '复制', onClick() {} },
        { slot: 'undo', label: '撤销', onClick() {} },
      ],
    });
    const successId = showToast({
      tone: 'success',
      message: '已保存到笔记',
    });

    const stored = getToasts();
    const errorItem = stored.find((item) => item.id === errorId);
    const successItem = stored.find((item) => item.id === successId);
    assert.equal(errorItem?.durationMs, null, 'error toast must be persistent');
    assert.equal(successItem?.durationMs, DEFAULT_TOAST_DURATION_MS);

    const html = renderToStaticMarkup(React.createElement(GentleToast));
    assert.match(html, /role="alert"[^>]*aria-live="assertive"[^>]*data-tone="error"/);
    assert.match(html, /role="status"[^>]*aria-live="polite"[^>]*data-tone="success"/);
    assert.match(html, /pw-glass-1/);
    assert.match(html, /data-action-slot="retry"/);
    assert.match(html, /data-action-slot="copy"/);
    assert.match(html, /data-action-slot="undo"/);
    assert.match(html, /✦/);

    dismissToast(errorId);
    assert.equal(getToasts().length, 1);
  } finally {
    clearToasts();
  }
});

test('useFrameLoop shares one rAF across subscribers and stops when empty, hidden, or reduced-motion', () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;

  let nextRafId = 1;
  const scheduled = new Map();
  let hidden = false;
  let reduced = false;
  const docListeners = new Set();
  const mqListeners = new Set();

  globalThis.window = {
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      scheduled.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      scheduled.delete(id);
    },
    matchMedia() {
      return {
        get matches() {
          return reduced;
        },
        addEventListener(_type, fn) {
          mqListeners.add(fn);
        },
        removeEventListener(_type, fn) {
          mqListeners.delete(fn);
        },
      };
    },
  };
  globalThis.document = {
    get hidden() {
      return hidden;
    },
    addEventListener(_type, fn) {
      docListeners.add(fn);
    },
    removeEventListener(_type, fn) {
      docListeners.delete(fn);
    },
  };

  try {
    let callsA = 0;
    let callsB = 0;
    const unsubA = subscribeFrameLoop(() => {
      callsA += 1;
    });
    const unsubB = subscribeFrameLoop(() => {
      callsB += 1;
    });

    assert.equal(getFrameLoopSubscriberCount(), 2);
    assert.equal(isFrameLoopRunning(), true);
    assert.equal(scheduled.size, 1, 'multiple subscribers share a single rAF');

    const [[firstId, firstTick]] = Array.from(scheduled.entries());
    scheduled.delete(firstId);
    firstTick(16);
    assert.equal(callsA, 1);
    assert.equal(callsB, 1);
    assert.equal(scheduled.size, 1);

    // Document hidden stops the loop.
    hidden = true;
    for (const fn of docListeners) fn();
    assert.equal(isFrameLoopRunning(), false);
    assert.equal(scheduled.size, 0);

    // Document visible resumes the loop.
    hidden = false;
    for (const fn of docListeners) fn();
    assert.equal(isFrameLoopRunning(), true);
    assert.equal(scheduled.size, 1);

    // prefers-reduced-motion stops the loop.
    reduced = true;
    for (const fn of mqListeners) fn();
    assert.equal(isFrameLoopRunning(), false);
    assert.equal(scheduled.size, 0);

    // Unsubscribing cleans up listeners and state.
    unsubA();
    unsubB();
    assert.equal(getFrameLoopSubscriberCount(), 0);
    assert.equal(docListeners.size, 0);
    assert.equal(mqListeners.size, 0);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});

test('useBottomSheetDrag helpers enforce snap transitions, scrollTop===0 takeover, and keyboard inset', () => {
  assert.deepEqual(DEFAULT_BOTTOM_SHEET_SNAP_POINTS, ['62dvh', '92dvh']);

  assert.equal(canTakeOverBodyDrag(0, 12), true);
  assert.equal(canTakeOverBodyDrag(0, 0), false);
  assert.equal(canTakeOverBodyDrag(0, -10), false);
  assert.equal(canTakeOverBodyDrag(24, 15), false);

  assert.deepEqual(
    resolveBottomSheetSnap({ currentIndex: 0, snapCount: 2, deltaY: -100, velocityPxPerMs: -0.2 }),
    { action: 'snap', snapIndex: 1 },
  );
  assert.deepEqual(
    resolveBottomSheetSnap({ currentIndex: 1, snapCount: 2, deltaY: 120, velocityPxPerMs: 0.2 }),
    { action: 'snap', snapIndex: 0 },
  );
  assert.deepEqual(
    resolveBottomSheetSnap({ currentIndex: 0, snapCount: 2, deltaY: 120, velocityPxPerMs: 0.2 }),
    { action: 'close' },
  );
  assert.deepEqual(
    resolveBottomSheetSnap({ currentIndex: 0, snapCount: 2, deltaY: 20, velocityPxPerMs: 0.8 }),
    { action: 'close' },
  );

  assert.equal(computeKeyboardInset(844, 540, 0), 304);
  assert.equal(computeKeyboardInset(844, 844, 0), 0);
});

test('v5 shared UI CSS obeys backdrop-filter, lumen-ink, @property, infinite, and data-surface guards', () => {
  const files = [
    ['lumen-ring.css', lumenRingCss],
    ['context-drawer.css', contextDrawerCss],
    ['gentle-toast.css', gentleToastCss],
  ];

  for (const [name, css] of files) {
    assert.doesNotMatch(
      css,
      /backdrop-filter\s*:\s*(?!var\(--glass-)/i,
      `${name} must not declare literal backdrop-filter values`,
    );
    assert.doesNotMatch(
      css,
      /(?:stroke|border-color|outline-color|border|outline)\s*:[^;]*var\(--lumen-(?:warm|cool|aurora|moon)\b(?!-ink)/i,
      `${name} must use --lumen-*-ink for stroke/border/outline`,
    );
    assert.doesNotMatch(css, /data-surface\s*=/, `${name} must not reference data-surface=`);
    assert.doesNotMatch(css, /--masthead-h\s*:/, `${name} must not assign --masthead-h`);
  }

  // Only lumen-ring.css defines @property --lumen-arc, and only lumen-breathe uses infinite.
  assert.equal((lumenRingCss.match(/@property\b/g) ?? []).length, 1);
  assert.match(lumenRingCss, /@property\s+--lumen-arc\b/);
  assert.equal((contextDrawerCss.match(/@property\b/g) ?? []).length, 0);
  assert.equal((gentleToastCss.match(/@property\b/g) ?? []).length, 0);

  assert.match(lumenRingCss, /@keyframes\s+lumen-breathe\b/);
  assert.match(lumenRingCss, /animation:\s*lumen-breathe\s+4\.8s\s+ease-in-out\s+infinite/);
  assert.doesNotMatch(contextDrawerCss, /\binfinite\b/);
  assert.doesNotMatch(gentleToastCss, /\binfinite\b/);
  assert.match(contextDrawerCss, /touch-action:\s*none/);
  assert.match(contextDrawerCss, /overscroll-behavior:\s*contain/);
  assert.match(contextDrawerCss, /--kb-inset/);
});
