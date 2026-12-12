import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { register } from 'tsx/esm/api';
import {
  SPRING_TACTILE, SPRING_DRAWER, SPRING_SPOTLIGHT, SPRING_CHECKMARK,
  INSTANT_TRANSITION, resolveMotionTransition, runViewTransition,
} from '../lib/motion-tokens.ts';

register();
const { TactileButton } = await import('../components/TactileButton.tsx');

test('press is critically damped and all springs have a reduced-motion path', () => {
  for (const spring of [SPRING_TACTILE, SPRING_DRAWER, SPRING_SPOTLIGHT, SPRING_CHECKMARK]) {
    assert.equal(spring.type, 'spring');
    assert.ok(spring.stiffness > 0 && spring.damping > 0 && spring.mass > 0);
    assert.equal(resolveMotionTransition(spring, true), INSTANT_TRANSITION);
    assert.equal(resolveMotionTransition(spring, false), spring);
  }
  const { stiffness, damping, mass } = SPRING_TACTILE;
  assert.ok(damping >= 2 * Math.sqrt(stiffness * mass));
  assert.ok(stiffness / mass > SPRING_DRAWER.stiffness / SPRING_DRAWER.mass);
});

test('view transitions update once across SSR, unsupported, reduced, native and skipped paths', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else delete globalThis.document;
  });
  let calls = 0;
  const update = () => calls++;
  delete globalThis.document;
  runViewTransition(update);
  assert.equal(calls, 1);
  globalThis.document = {};
  runViewTransition(update);
  assert.equal(calls, 2);
  let pending;
  document.startViewTransition = callback => { pending = callback; };
  runViewTransition(update, true);
  assert.equal(pending, undefined);
  assert.equal(calls, 3);
  runViewTransition(update, false);
  assert.equal(calls, 3);
  pending();
  assert.equal(calls, 4);
  document.startViewTransition = () => { throw new Error('unavailable'); };
  runViewTransition(update);
  assert.equal(calls, 5);
  document.startViewTransition = callback => {
    callback();
    return { ready: Promise.reject(new Error('skipped')) };
  };
  runViewTransition(update);
  assert.equal(calls, 6);
});

test('the OS motion preference bypasses snapshots by default', t => {
  const original = globalThis.window;
  t.after(() => {
    if (original) globalThis.window = original;
    else delete globalThis.window;
    delete globalThis.document;
  });
  globalThis.window = { matchMedia: query => ({ matches: query === '(prefers-reduced-motion: reduce)' }) };
  let transitions = 0, updates = 0;
  globalThis.document = { startViewTransition: () => transitions++ };
  runViewTransition(() => updates++);
  assert.equal(transitions, 0);
  assert.equal(updates, 1);
});

test('button retains its accessible label and layout across controlled states', () => {
  const render = props => renderToStaticMarkup(createElement(TactileButton, props, 'Save note'));
  assert.match(render({}), /data-status="idle"/);
  for (const status of ['idle', 'loading', 'success', 'error']) {
    const html = render({ status, type: 'submit', className: 'custom' });
    assert.match(html, /^<button /);
    assert.match(html, /type="submit"/);
    assert.match(html, /custom/);
    assert.match(html, new RegExp(`data-status="${status}"`));
    assert.match(html, /class="pw-tactile-label">Save note<\/span>/);
    assert.equal(html.includes('disabled=""'), status === 'loading');
    assert.equal(html.includes('aria-busy="true"'), status === 'loading');
    if (status === 'success') assert.match(html, /lucide-check/);
    if (status === 'loading') assert.match(html, /lucide-loader/);
  }
  assert.match(render({ status: 'error', disabled: true }), /disabled=""/);
  assert.match(render({ status: 'error', statusLabel: 'Save failed' }), /role="status">Save failed</);
});

test('only painted colors, shadow and compositor properties transition, with static motion alternatives', () => {
  const css = readFileSync(new URL('../components/styles/tactile-motion.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /transition(?:-property)?\s*:[^;{}]*\ball\b/i);
  const allowed = new Set(['transform', 'opacity', 'background-color', 'border-color', 'box-shadow', 'color', 'none']);
  for (const [, list] of css.matchAll(/transition(?:-property)?\s*:\s*([^;{}]+)/g)) {
    for (const part of list.split(',')) assert.ok(allowed.has(part.trim().split(/\s+/)[0]), part);
  }
  assert.match(css, /:active[^{]*\{[^}]*scale\(0\.97\)/);
  assert.match(css, /@keyframes pw-jump-spotlight\b/);
  assert.match(css, /\.pw-jump-spotlight-ring\s*\{[^}]*pw-jump-spotlight 2\.2s/);
  assert.match(css, /::view-transition-old\(root\)/);
  assert.match(css, /::view-transition-new\(root\)/);
  assert.match(css, /240ms/);
  const oled = css.match(/:root\[data-background="black"\]\s*\{[^}]*--pw-hairline:\s*#([a-f0-9]{6})/i);
  assert.ok(oled);
  const [r,g,b] = oled[1].match(/../g).map(hex => parseInt(hex,16)/255)
    .map(c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
  assert.ok((.2126*r+.7152*g+.0722*b+.05)/.05 >= 2.2, 'OLED border contrast against black');
  assert.match(css, /select\s*\{[^}]*background-repeat:\s*no-repeat\s*!important/);
  const reduced = css.split(/@media\s*\(prefers-reduced-motion:\s*reduce\)/).at(-1);
  assert.ok(reduced);
  assert.match(reduced, /animation:\s*none/);
  assert.match(reduced, /transform:\s*none/);
  assert.match(reduced, /pw-tactile-ripple/);
  assert.match(reduced, /pw-jump-spotlight-ring/);
});
