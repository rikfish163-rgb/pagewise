import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const globals = read('../app/globals.css');
const theme = read('../app/workspace-theme.css');
const tactile = read('../components/styles/tactile-motion.css');
const nav = read('../components/workspace-nav.css');
const login = read('../app/login/login.module.css');

test('Track 02: dark bezel and card tokens retain one border owner', () => {
  const dark = globals.match(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/)[1];
  assert.match(dark, /--control-line:\s*rgba\(255, 255, 255, 0\.11\)/);
  assert.match(dark, /--edge-highlight:\s*rgba\(255, 255, 255, 0\.12\)/);
  assert.match(dark, /--edge-highlight-strong:\s*rgba\(255, 255, 255, 0\.22\)/);
  const cardBevels = [...globals.matchAll(/--bevel-card:\s*([^;]+);/g)];
  assert.equal(cardBevels.length, 2);
  for (const [, value] of cardBevels) assert.equal(value, 'inset 0 1px 0 var(--edge-highlight)');
  assert.match(globals, /--shadow-1: 0 1px 2px rgb\(var\(--shadow-rgb\) \/ 0\.04\), 0 0 0 1px var\(--line\);/);
  assert.match(globals, /--shadow-1: 0 1px 2px rgb\(0 0 0 \/ 0\.32\), 0 0 0 1px var\(--line\);/);
  assert.match(tactile, /:root\[data-background="black"\]\s*\{[^}]*--pw-hairline:\s*#52545b;/);
  assert.match(globals, /dialog\[open\]:not\(\.study-account, \.cmd-dialog\)/);
});

test('Track 02: focus outlines share geometry without replacing tactile shadows', () => {
  assert.match(globals, /--focus-ring-width:\s*2px;/);
  assert.match(globals, /--focus-ring-offset:\s*2px;/);
  for (const css of [globals, theme, tactile, nav]) {
    assert.match(css, /outline:\s*var\(--focus-ring-width\) solid var\(--ring\);/);
    assert.match(css, /outline-offset:\s*var\(--focus-ring-offset\);/);
    assert.match(css, /@media\s*\(forced-colors:\s*active\)/);
  }
  assert.match(tactile, /&:focus-visible\s*\{\s*outline:[^;]+;\s*outline-offset:[^;]+;\s*@media[^}]*outline-color:\s*Highlight;/);
  assert.match(theme, /:root \.workspace \.reader-toolbar :is\(button, summary\):focus-visible/);
});

function luminance(hex) {
  const [r, g, b] = hex.match(/[a-f\d]{2}/gi).map(value => parseInt(value, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('Track 02: ring colors exceed 3:1 against the adjacent page and control surfaces', () => {
  const blocks = [
    globals.match(/:root\s*\{\s*color-scheme: light;([^}]+)\}/)[1],
    globals.match(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/)[1],
    globals.match(/:root\[data-theme="dark"\]\[data-background="white"\]\s*\{([^}]+)\}/)[1],
    globals.match(/:root\[data-theme="dark"\]\[data-background="black"\]\s*\{([^}]+)\}/)[1],
  ];
  for (const block of blocks) {
    assert.ok(block, 'theme token block exists');
    const ring = block.match(/--accent:\s*(#[a-f\d]{6});/i)[1];
    for (const [, token, surface] of block.matchAll(/--(surface|paper|elevated|desk):\s*(#[a-f\d]{6});/gi)) {
      const a = luminance(ring), b = luminance(surface);
      const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      assert.ok(contrast >= 3, `${ring} against ${token} ${surface}: ${contrast.toFixed(2)}:1`);
    }
  }
});

test('Track 02: primary, secondary and navigation hover materials stay separate', () => {
  assert.match(tactile, /--pw-primary-lifted:\s*inset 0 1px 0 rgb\(255 255 255 \/ 0\.18\)/);
  assert.match(tactile, /box-shadow:\s*var\(--pw-primary-lifted\);/);
  assert.match(tactile, /\.sh-resume-button, \.sh-ghost-import, \.composer-quick-chips button, \.composer-capsule/);
  assert.match(tactile, /\.sh-nav-item, \.panel-tabs > button[^]*?&:hover[^]*?transform:\s*none;\s*box-shadow:\s*none;/);
  assert.match(tactile, /transform:\s*scale\(0\.975\);/);
  assert.match(nav, /:is\(\.bar-control, \.bar-wordmark\):not\(\.bar-avatar-popover \*\)\s*\{[^}]*border:\s*0;/);
  assert.match(nav, /\.bar-command-trigger:not\(\.bar-avatar-popover \*\)\s*\{[^}]*border:\s*1px solid var\(--pw-hairline\);/);
});

test('Track 02: avatar menu uses finite glass entrance and coarse-pointer targets', () => {
  assert.match(nav, /backdrop-filter:\s*var\(--glass-3-filter\);/);
  assert.match(nav, /\.bar-avatar-menu\[open\] > \.bar-avatar-popover\s*\{[^}]*bar-avatar-enter 160ms/);
  assert.match(nav, /max-height:\s*calc\(100dvh[^;]+;\s*overflow-y:\s*auto;\s*overflow-x:\s*hidden;/);
  assert.match(nav, /:is\(\.bar-menu-item, \.source-trigger\)\s*\{[^}]*justify-content:\s*flex-start;[^}]*border:\s*0;[^}]*white-space:\s*nowrap;/);
  assert.match(nav, /@media \(max-width: 520px\), \(pointer: coarse\)\s*\{[^]*?summary\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/);
  assert.match(nav, /@media \(max-width: 520px\), \(pointer: coarse\)[^]*?:is\(\.bar-menu-item, \.source-trigger\)\s*\{\s*min-height:\s*44px;/);
  assert.match(nav, /\.bar-avatar-menu\[open\] > \.bar-avatar-popover\s*\{\s*animation:\s*none;/);
  assert.match(nav, /\.workspace\.is-reading:has\([^]*?padding-top:\s*calc\(var\(--masthead-h, 48px\) \+ var\(--focus-height\)\);\s*margin-top:\s*0;\s*height:\s*100dvh;/);
});

test('Track 02: login CTA keeps theme-aware rims and static reduced-motion feedback', () => {
  assert.match(login, /--auth-primary-rim:\s*rgb\(255 255 255 \/ 0\.18\)/);
  assert.match(login, /--auth-primary-rim:\s*rgb\(255 255 255 \/ 0\.88\)/);
  assert.match(login, /\.shell \.primary\s*\{[^}]*min-height:\s*44px;[^}]*inset 0 1px 0 var\(--auth-primary-rim\)[^}]*box-shadow 150ms var\(--ease-state\)/);
  assert.match(login, /\.shell \.primary:hover:not\(:disabled\)\s*\{[^}]*translateY\(-1px\);[^}]*box-shadow:/);
  assert.match(login, /\.shell \.primary:active:not\(:disabled\)\s*\{[^}]*scale\(0\.975\);[^}]*box-shadow:/);
  const reduced = login.slice(login.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /\.shell \.primary:active:not\(:disabled\)\s*\{\s*transition:\s*none;\s*transform:\s*none;/);
  assert.match(login, /\.shell :is\(\.primary, \.method, \.sendCode\):disabled\s*\{[^}]*box-shadow:\s*none;/);
});
