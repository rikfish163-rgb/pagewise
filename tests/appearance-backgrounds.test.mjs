import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  backgroundLabels,
  defaultAppearance,
  defaultBackground,
  defaultMotion,
  normalizeAppearance,
  readAppearance,
  resolvedAppearance,
  serializeAppearance,
} from '../lib/appearance.ts';

const globalsCss = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const workspaceThemeCss = readFileSync(new URL('../app/workspace-theme.css', import.meta.url), 'utf8');
const appearanceDialogTsx = readFileSync(new URL('../components/AppearanceDialog.tsx', import.meta.url), 'utf8');
const layoutTsx = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');
const themeProviderTsx = readFileSync(new URL('../components/ThemeProvider.tsx', import.meta.url), 'utf8');

test('readAppearance omits default background and keeps absent motion implicit', () => {
  const parsed = readAppearance(JSON.stringify({ background: defaultBackground }));
  assert.deepEqual(parsed, {});
  assert.equal('background' in parsed, false);
  assert.equal('motion' in parsed, false);
});

test('cookie round-trip preserves pure white, pure black, and motion choices', () => {
  for (const background of Object.keys(backgroundLabels)) {
    const encoded = serializeAppearance({ background, motion: 'off' });
    const parsed = readAppearance(encoded);
    assert.deepEqual(parsed, {
      ...(background !== 'paper' ? { background } : {}),
      motion: 'off',
    });
    assert.equal(resolvedAppearance(parsed).background, background);
    assert.equal(resolvedAppearance(parsed).motion, 'off');
  }
});

test('legacy and invalid appearance cookies degrade safely to the unified design system', () => {
  for (const bad of ['__proto__', 'constructor', 'toString', 'linen', 'mist', 'custom', '', null, 42, {}]) {
    const parsed = readAppearance(
      JSON.stringify({
        style: 'linear',
        accent: 'pine',
        surface: 'frosted',
        font: 'serif',
        background: bad,
        motion: bad,
      }),
    );
    assert.deepEqual(parsed, {});
  }

  const preserved = readAppearance(
    JSON.stringify({
      style: 'claude',
      background: 'black',
      motion: 'off',
    }),
  );
  assert.deepEqual(preserved, { background: 'black', motion: 'off' });

  assert.deepEqual(normalizeAppearance(null), defaultAppearance);
  assert.deepEqual(normalizeAppearance([]), defaultAppearance);
});

test('resolvedAppearance defaults to soft paper backdrop and enabled leaves motion', () => {
  assert.equal(defaultMotion, 'on');
  assert.equal(defaultAppearance.motion, 'on');
  assert.deepEqual(resolvedAppearance(defaultAppearance), {
    background: 'paper',
    motion: 'on',
  });
  assert.deepEqual(resolvedAppearance({}), {
    background: 'paper',
    motion: 'on',
  });
});

test('CSS defines pure white and pure black backdrops and keeps the reader page opaque white', () => {
  for (const preset of ['white', 'black']) {
    assert.match(globalsCss, new RegExp(`data-background="${preset}"`));
    assert.match(globalsCss, new RegExp(`data-theme="dark"\\]\\[data-background="${preset}"`));
  }
  assert.doesNotMatch(globalsCss, /data-style=/, 'legacy multi-brand style overrides must be removed');
  assert.doesNotMatch(globalsCss, /data-surface=/, 'legacy surface material overrides must be removed');
  assert.match(workspaceThemeCss, /\.workspace \.reader-page\s*\{[^}]*background:\s*#ffffff;[^}]*opacity:\s*1;/);
  assert.match(workspaceThemeCss, /box-shadow:\s*var\(--shadow-sheet\)/);
  assert.match(appearanceDialogTsx, /name="color-mode"/);
  assert.match(appearanceDialogTsx, /name="background-preset"/);
  assert.doesNotMatch(appearanceDialogTsx, /name="design-style"/);
  assert.match(layoutTsx, /data-background=\{resolved\.background\}/);
  assert.match(layoutTsx, /data-background-motion=\{resolved\.motion\}/);
  assert.match(themeProviderTsx, /root\.dataset\.background\s*=/);
  assert.match(themeProviderTsx, /root\.dataset\.backgroundMotion\s*=/);
});
