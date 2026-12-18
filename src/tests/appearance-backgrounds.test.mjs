import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.module.css')) {
      return {
        url: 'data:text/javascript,export default new Proxy({}, { get: (_, key) => String(key) });',
        shortCircuit: true,
      };
    }
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const { reconcileThemeChange, reconcileAppearanceChange } = await import('../components/ThemeProvider.tsx');
const { default: AppearanceDialog } = await import('../components/AppearanceDialog.tsx');
const { default: ThemeProvider } = await import('../components/ThemeProvider.tsx');
const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: LoginScreen } = await import('../components/LoginScreen.tsx');

const globalsCss = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const workspaceThemeCss = readFileSync(new URL('../app/workspace-theme.css', import.meta.url), 'utf8');
const appearanceDialogTsx = readFileSync(new URL('../components/AppearanceDialog.tsx', import.meta.url), 'utf8');
const appearanceCss = readFileSync(new URL('../components/appearance.css', import.meta.url), 'utf8');
const loginCss = readFileSync(new URL('../app/login/login.module.css', import.meta.url), 'utf8');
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

test('Theme and Canvas choices reconcile cleanly so dark and light modes never contradict canvas', () => {
  const darkFromWhite = reconcileThemeChange('dark', { background: 'white', motion: 'off' });
  assert.equal(darkFromWhite.theme, 'dark');
  assert.equal(resolvedAppearance(darkFromWhite.appearance ?? {}).background, 'paper');
  assert.equal(darkFromWhite.appearance?.motion, 'off');

  const lightFromBlack = reconcileThemeChange('light', { background: 'black', motion: 'on' });
  assert.equal(lightFromBlack.theme, 'light');
  assert.equal(resolvedAppearance(lightFromBlack.appearance ?? {}).background, 'paper');
  assert.equal(lightFromBlack.appearance?.motion, 'on');

  const systemFromBlack = reconcileThemeChange('system', { background: 'black' });
  assert.equal(systemFromBlack.theme, 'system');
  assert.equal(resolvedAppearance(systemFromBlack.appearance ?? {}).background, 'paper');

  const darkFromBlack = reconcileThemeChange('dark', { background: 'black' });
  assert.equal(darkFromBlack.theme, 'dark');
  assert.equal(darkFromBlack.appearance, undefined);

  const pickWhite = reconcileAppearanceChange({ background: 'white' }, { background: 'paper', motion: 'on' });
  assert.equal(pickWhite.theme, 'light');
  assert.equal(resolvedAppearance(pickWhite.appearance).background, 'white');

  const pickBlack = reconcileAppearanceChange({ background: 'black' }, { background: 'paper', motion: 'off' });
  assert.equal(pickBlack.theme, 'dark');
  assert.equal(resolvedAppearance(pickBlack.appearance).background, 'black');
});

test('Preferences modal makes toggle labels clickable, prevents bottom clipping, and keeps login primary hover contrast safe', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: 'en' },
      React.createElement(ThemeProvider, null, React.createElement(AppearanceDialog, { onClose() {} })),
    ),
  );
  const labelForMatches = [...html.matchAll(/<label class="appearance-toggle-copy" for="([^"]+)"/g)].map(m => m[1]);
  assert.equal(labelForMatches.length, 2, 'both AI note organization and falling leaves labels target their switch inputs');
  for (const id of labelForMatches) {
    assert.ok(html.includes(`id="${id}"`), `input with id=${id} exists for toggle label`);
  }
  assert.match(appearanceCss, /max-height:\s*min\(86dvh,\s*680px\)/);
  assert.match(appearanceCss, /\.appearance-content\s*\{[^}]*overflow-y:\s*auto;/);

  // Global button hover uses zero-specificity :where() so primary buttons keep contrast on hover
  assert.match(globalsCss, /:where\(button:hover:not\(:disabled\)\)\s*\{\s*color:\s*var\(--accent-ink\);\s*\}/);
  assert.match(loginCss, /\.shell \.primary:hover:not\(:disabled\)[\s\S]*?color:\s*var\(--accent-foreground\);/);
  assert.match(loginCss, /rgba\(16,\s*16,\s*20,\s*0\.80?\)/);

  // Logged-out LoginScreen shows 返回首页 and signed-in LoginScreen omits dead-end 添加登录方式 when no provider is configured
  const noProviders = {
    google: false, github: false, microsoft: false, linuxdo: false, x: false,
    email: false, emailTurnstileSiteKey: null,
  };
  const loggedOutHtml = renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: 'zh-CN' },
      React.createElement(LoginScreen, {
        account: null,
        ready: noProviders,
        mode: 'login',
        emailChallenge: false,
        emailLink: false,
        readerPath: '/',
        returnQuery: '',
        linked: false,
      }),
    ),
  );
  assert.match(loggedOutHtml, />返回首页</);
  assert.doesNotMatch(loggedOutHtml, />我的阅读器</);
  assert.match(loggedOutHtml, /请联系管理员配置登录方式/);
  assert.match(loggedOutHtml, /type="checkbox"/);
  assert.match(loggedOutHtml, /《用户服务协议》/);
  assert.match(loggedOutHtml, /《隐私政策》/);

  const signedInEmptyHtml = renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: 'zh-CN' },
      React.createElement(LoginScreen, {
        account: { displayName: '测试学生', email: 'student@example.com', source: 'password' },
        ready: noProviders,
        mode: 'login',
        emailChallenge: false,
        emailLink: false,
        readerPath: '/',
        returnQuery: '',
        linked: false,
      }),
    ),
  );
  assert.match(signedInEmptyHtml, />我的阅读器</);
  assert.doesNotMatch(signedInEmptyHtml, /添加登录方式/);
  assert.doesNotMatch(signedInEmptyHtml, /《用户服务协议》/);
});
