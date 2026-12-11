import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_DUST_CONFIG,
  applyPointerImpulse,
  computeCanvasBacking,
  createDustField,
  stepDustField,
} from '../lib/ambient-particles.ts';
import {
  EASE_GALLERY,
  INSTANT_TRANSITION,
  SPRING_GENTLE,
  SPRING_SNAPPY,
  resolveMotionTransition,
} from '../lib/motion-tokens.ts';
import { computeSpotlightPercent, isSpotlightAllowed } from '../lib/pointer-spotlight.ts';

const repoRoot = new URL('..', import.meta.url);
const paperLeavesTsx = readFileSync(new URL('../components/PaperLeaves.tsx', import.meta.url), 'utf8');
const globalsCss = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const layoutTsx = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');
const motionProviderTsx = readFileSync(new URL('../components/MotionProvider.tsx', import.meta.url), 'utf8');
const springPillTsx = readFileSync(new URL('../components/SpringPill.tsx', import.meta.url), 'utf8');

test('motion-tokens resolve reduced-motion transitions to instant and preserve calibrated presets', () => {
  assert.deepEqual(SPRING_SNAPPY, { type: 'spring', stiffness: 460, damping: 36, mass: 0.7 });
  assert.deepEqual(SPRING_GENTLE, { type: 'spring', visualDuration: 0.28, bounce: 0.06 });
  assert.deepEqual(EASE_GALLERY, [0.22, 1, 0.36, 1]);
  assert.deepEqual(INSTANT_TRANSITION, { duration: 0 });

  assert.equal(resolveMotionTransition(SPRING_SNAPPY, false), SPRING_SNAPPY);
  assert.equal(resolveMotionTransition(SPRING_GENTLE, false), SPRING_GENTLE);
  assert.deepEqual(resolveMotionTransition(SPRING_SNAPPY, true), { duration: 0 });
  assert.deepEqual(resolveMotionTransition({ duration: 0.3, ease: EASE_GALLERY }, true), { duration: 0 });
});

test('computeCanvasBacking caps both DPR <= 2 and backing pixel area <= 2_500_000', () => {
  // Standard retina container fits within area cap at DPR 2
  const normal = computeCanvasBacking(1120, 340, 2);
  assert.equal(normal.dpr, 2);
  assert.equal(normal.backingWidth, 2240);
  assert.equal(normal.backingHeight, 680);
  assert.ok(normal.backingWidth * normal.backingHeight <= 2_500_000);

  // Ultra-high DPR display is capped at maxDpr = 2
  const hiDpr = computeCanvasBacking(800, 300, 3.5);
  assert.equal(hiDpr.dpr, 2);
  assert.equal(hiDpr.backingWidth, 1600);
  assert.equal(hiDpr.backingHeight, 600);

  // Giant 4K canvas scales DPR down so backing area stays strictly <= 2_500_000
  const giant = computeCanvasBacking(3840, 2160, 2);
  assert.ok(giant.dpr <= 2);
  assert.ok(giant.dpr > 0);
  assert.ok(giant.backingWidth * giant.backingHeight <= 2_500_000);

  // Non-positive / non-finite dimensions degrade safely to 1x1
  const degenerate = computeCanvasBacking(0, -100, Number.NaN);
  assert.equal(degenerate.backingWidth, 1);
  assert.equal(degenerate.backingHeight, 1);
  assert.equal(degenerate.dpr, 1);
});

test('createDustField is deterministic, in-bounds, and stays within radius/alpha budgets', () => {
  const fieldA = createDustField(1000, 320, 44, 42);
  const fieldB = createDustField(1000, 320, 44, 42);
  const fieldC = createDustField(1000, 320, 44, 99);

  assert.equal(fieldA.length, 44);
  assert.deepEqual(fieldA, fieldB);
  assert.notDeepEqual(fieldA, fieldC);

  for (const p of fieldA) {
    assert.ok(p.restX >= 0 && p.restX <= 1000);
    assert.ok(p.restY >= 0 && p.restY <= 320);
    assert.equal(p.x, p.restX);
    assert.equal(p.y, p.restY);
    assert.equal(p.vx, 0);
    assert.equal(p.vy, 0);
    assert.ok(p.radius >= 1.0 && p.radius <= 2.0, `radius ${p.radius} out of [1, 2]`);
    assert.ok(p.alpha >= 0.14 && p.alpha <= 0.32, `alpha ${p.alpha} out of [0.14, 0.32]`);
  }

  assert.deepEqual(createDustField(0, 300, 44, 42), []);
  assert.deepEqual(createDustField(300, 0, 44, 42), []);
  assert.deepEqual(createDustField(300, 300, 0, 42), []);
});

test('applyPointerImpulse ignores stationary pointers and bounds impulses; stepDustField converges rate-independently', () => {
  const stationaryField = createDustField(600, 300, 36, 7);
  const moved = applyPointerImpulse(
    stationaryField,
    { x: 300, y: 150 },
    { x: 300, y: 150 },
    DEFAULT_DUST_CONFIG.influenceRadius,
    DEFAULT_DUST_CONFIG.maxImpulse,
  );
  assert.equal(moved, false);
  for (const p of stationaryField) {
    assert.equal(p.vx, 0);
    assert.equal(p.vy, 0);
  }

  // Create two identical fields and apply identical pointer swipe
  const field60 = createDustField(600, 300, 36, 7);
  const field120 = createDustField(600, 300, 36, 7);
  const perturbed60 = applyPointerImpulse(
    field60,
    { x: 260, y: 150 },
    { x: 320, y: 160 },
    DEFAULT_DUST_CONFIG.influenceRadius,
    DEFAULT_DUST_CONFIG.maxImpulse,
  );
  const perturbed120 = applyPointerImpulse(
    field120,
    { x: 260, y: 150 },
    { x: 320, y: 160 },
    DEFAULT_DUST_CONFIG.influenceRadius,
    DEFAULT_DUST_CONFIG.maxImpulse,
  );
  assert.equal(perturbed60, true);
  assert.equal(perturbed120, true);

  for (const p of field60) {
    const speed = Math.hypot(p.vx, p.vy);
    assert.ok(speed <= DEFAULT_DUST_CONFIG.maxImpulse + 1e-9);
  }

  // After 0.25s elapsed (15 steps @ 60Hz vs 30 steps @ 120Hz), positions match closely
  for (let i = 0; i < 15; i++) stepDustField(field60, 1 / 60, DEFAULT_DUST_CONFIG);
  for (let i = 0; i < 30; i++) stepDustField(field120, 1 / 120, DEFAULT_DUST_CONFIG);
  for (let i = 0; i < field60.length; i++) {
    assert.ok(Math.abs(field60[i].x - field120[i].x) < 1e-4);
    assert.ok(Math.abs(field60[i].y - field120[i].y) < 1e-4);
  }

  // Both refresh rates converge cleanly to settled: true with exact zero displacement & speed
  let res60 = { settled: false, maxDisplacement: 1, maxSpeed: 1 };
  for (let i = 0; i < 180 && !res60.settled; i++) {
    res60 = stepDustField(field60, 1 / 60, DEFAULT_DUST_CONFIG);
  }
  assert.equal(res60.settled, true);
  assert.equal(res60.maxDisplacement, 0);
  assert.equal(res60.maxSpeed, 0);

  let res120 = { settled: false, maxDisplacement: 1, maxSpeed: 1 };
  for (let i = 0; i < 360 && !res120.settled; i++) {
    res120 = stepDustField(field120, 1 / 120, DEFAULT_DUST_CONFIG);
  }
  assert.equal(res120.settled, true);
  assert.equal(res120.maxDisplacement, 0);
  assert.equal(res120.maxSpeed, 0);

  for (const p of field60) {
    assert.equal(p.x, p.restX);
    assert.equal(p.y, p.restY);
    assert.equal(p.vx, 0);
    assert.equal(p.vy, 0);
  }
});

test('computeSpotlightPercent clamps coordinates to 0..100 and guards zero-sized rects', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 };
  assert.deepEqual(computeSpotlightPercent(300, 150, rect), { x: 50, y: 50 });
  assert.deepEqual(computeSpotlightPercent(100, 50, rect), { x: 0, y: 0 });
  assert.deepEqual(computeSpotlightPercent(500, 250, rect), { x: 100, y: 100 });
  assert.deepEqual(computeSpotlightPercent(-200, 999, rect), { x: 0, y: 100 });
  assert.deepEqual(computeSpotlightPercent(999, -20, rect), { x: 100, y: 0 });

  assert.deepEqual(computeSpotlightPercent(50, 50, { left: 0, top: 0, width: 0, height: 100 }), { x: 50, y: 50 });
  assert.deepEqual(computeSpotlightPercent(50, 50, { left: 0, top: 0, width: 100, height: -5 }), { x: 50, y: 50 });
});

test('isSpotlightAllowed permits only non-touch pointers on paper backdrop with motion enabled outside reading', () => {
  assert.equal(
    isSpotlightAllowed({ pointerType: 'mouse', reducedMotion: false, background: 'paper', motion: 'on', reading: false }),
    true,
  );
  assert.equal(
    isSpotlightAllowed({ pointerType: 'pen', reducedMotion: false, background: undefined, motion: undefined, reading: false }),
    true,
  );
  assert.equal(
    isSpotlightAllowed({ pointerType: 'mouse', reducedMotion: false, background: 'white', motion: 'on', reading: false }),
    false,
  );
  assert.equal(
    isSpotlightAllowed({ pointerType: 'mouse', reducedMotion: false, background: 'black', motion: 'on', reading: false }),
    false,
  );
  assert.equal(
    isSpotlightAllowed({ pointerType: 'mouse', reducedMotion: false, background: 'paper', motion: 'off', reading: false }),
    false,
  );
  assert.equal(
    isSpotlightAllowed({ pointerType: 'mouse', reducedMotion: true, background: 'paper', motion: 'on', reading: false }),
    false,
  );
  assert.equal(
    isSpotlightAllowed({ pointerType: 'touch', reducedMotion: false, background: 'paper', motion: 'on', reading: false }),
    false,
  );
  assert.equal(
    isSpotlightAllowed({ pointerType: 'mouse', reducedMotion: false, background: 'paper', motion: 'on', reading: true }),
    false,
  );
});

test('PaperLeaves delegates preference authority to ThemeProvider and excludes pure backdrops in code & CSS', () => {
  assert.doesNotMatch(
    paperLeavesTsx,
    /dataset\.backgroundMotion\s*=(?!=)/,
    'PaperLeaves must not overwrite document.documentElement.dataset.backgroundMotion',
  );
  assert.match(paperLeavesTsx, /function isPaperBackdrop\s*\(/);
  assert.match(paperLeavesTsx, /'data-background'/);
  assert.match(paperLeavesTsx, /isPaperBackdrop\(\)/);
  assert.match(paperLeavesTsx, /clearRect\(/);

  // Pure backdrop & reading CSS guards for all three atmosphere primitives
  assert.match(globalsCss, /html\[data-background="white"\]\s+\.paper-leaves/);
  assert.match(globalsCss, /html\[data-background="black"\]\s+\.paper-leaves/);
  assert.match(globalsCss, /html\[data-background="white"\]\s+\.ambient-dust-canvas/);
  assert.match(globalsCss, /html\[data-background="black"\]\s+\.ambient-dust-canvas/);
  assert.match(globalsCss, /html\[data-background="white"\]\s+\.spotlight-layer/);
  assert.match(globalsCss, /html\[data-background="black"\]\s+\.spotlight-layer/);
  assert.match(globalsCss, /html\[data-background-motion="off"\]\s+\.spotlight-layer/);
  assert.match(globalsCss, /body:has\(\.desk:not\(\[hidden\]\)\)\s+\.spotlight-layer/);
});

test('Motion architecture contract: Server layout, LazyMotion strict + m.*, zero framer-motion imports', () => {
  assert.doesNotMatch(layoutTsx, /'use client'|"use client"/);
  assert.doesNotMatch(layoutTsx, /motion\/react|framer-motion/);

  assert.match(motionProviderTsx, /^'use client';/);
  assert.match(motionProviderTsx, /<LazyMotion features=\{domMax\} strict>/);
  assert.match(motionProviderTsx, /<MotionConfig reducedMotion="user">/);

  assert.match(springPillTsx, /^'use client';/);
  assert.match(springPillTsx, /<m\.span/);
  assert.doesNotMatch(springPillTsx, /<motion\./);

  for (const dir of ['app', 'components', 'lib']) {
    const absDir = join(repoRoot.pathname, dir);
    const entries = readdirSync(absDir, { recursive: true });
    for (const entry of entries) {
      if (typeof entry !== 'string' || !/\.(ts|tsx|mjs|js)$/.test(entry)) continue;
      const content = readFileSync(join(absDir, entry), 'utf8');
      assert.doesNotMatch(
        content,
        /from\s+['"]framer-motion['"]/,
        `${dir}/${entry} must never import from framer-motion`,
      );
    }
  }
});
