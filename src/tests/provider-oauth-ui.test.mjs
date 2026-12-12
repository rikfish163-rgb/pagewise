import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PROVIDER_PRESETS } from '../lib/provider-presets.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) {
      return { url: 'data:text/javascript,export {};', shortCircuit: true };
    }
    return next(specifier, context);
  },
});
register();

const { default: ProviderOAuthPanel } = await import('../components/ProviderOAuthPanel.tsx');
const { PersonalApiEditor, matchesProviderFilter } = await import('../components/PersonalApi.tsx');
const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');

function renderPanel(id, props = {}, locale = 'zh-CN') {
  const preset = PROVIDER_PRESETS.find((item) => item.id === id);
  assert.ok(preset, id);
  const panel = React.createElement(ProviderOAuthPanel, {
    preset,
    isConnectedOAuth: false,
    disabled: false,
    onBusyChange() {},
    onConnected() {},
    ...props,
  });
  return renderToStaticMarkup(React.createElement(LocaleProvider, { initialLocale: locale }, panel));
}

const redirectPresets = [
  ['openrouter', 'OpenRouter'],
];
const devicePresets = ['github-copilot', 'xai', 'kimi', 'qwen'];
const codexDualPresets = ['openai'];
const pastePresets = ['anthropic', 'deepseek'];

test('OpenRouter web redirect provider offers connection and reauthorization, while Gemini stays API-key only', () => {
  for (const [id, name] of redirectPresets) {
    const html = renderPanel(id);
    assert.ok(html.includes(`${name} 账号授权`), id);
    assert.ok(html.includes(`一键授权 ${name} 账号`), id);
    assert.match(renderPanel(id, { isConnectedOAuth: true }), /重新授权…/);
    assert.ok(renderPanel(id, {}, 'en').includes(`Connect with ${name}`), id);
  }
  assert.match(renderPanel('openrouter', { disabled: true }), /disabled="">一键授权 OpenRouter 账号/);
  assert.equal(renderPanel('gemini'), '');
});

test('device providers offer a code and only Kimi and Copilot show provider options', () => {
  for (const id of devicePresets) {
    const html = renderPanel(id);
    assert.match(html, /获取设备授权码/);
    assert.equal(html.includes('Kimi 账号地区'), id === 'kimi', id);
    assert.equal(html.includes('GitHub Enterprise 域名'), id === 'github-copilot', id);
  }
  assert.match(renderPanel('kimi'), /aria-pressed="true">中国大陆 \(kimi\.com\)/);
  assert.match(renderPanel('kimi'), /aria-pressed="false">海外国际站 \(kimi\.ai\)/);
  assert.match(renderPanel('github-copilot'), /placeholder="github\.com（企业版可填自定义域名）"/);
});

test('OpenAI ChatGPT / Codex defaults to browser PKCE login with a device-code fallback toggle', () => {
  const html = renderPanel('openai');
  assert.match(html, /ChatGPT \/ Codex 账号授权/);
  assert.match(html, /aria-pressed="true">浏览器登录（推荐）/);
  assert.match(html, /aria-pressed="false">设备码登录/);
  assert.match(html, /打开官方授权页/);
  assert.doesNotMatch(html, /获取设备授权码/);
  const en = renderPanel('openai', {}, 'en');
  assert.ok(en.includes('Browser Login (Recommended)'));
  assert.ok(en.includes('Device Code'));
});

test('Claude and DeepSeek offer the official authorization page and explain where to paste the result', () => {
  for (const id of pastePresets) {
    const html = renderPanel(id);
    assert.match(html, /从官方页面复制授权结果，粘贴到此处完成连接。/);
    assert.match(html, /打开官方授权页/);
    assert.doesNotMatch(html, /获取设备授权码/);
  }
});

test('the editor account-login filter includes all eight user-owned OAuth presets and their OAuth badges', () => {
  const editor = renderToStaticMarkup(React.createElement(PersonalApiEditor, {
    profile: null,
    onSave() {},
    onRemove() {},
    onProfileChange() {},
  }));
  const login = PROVIDER_PRESETS.filter((preset) => matchesProviderFilter(preset, 'login'));
  const oauth = login.filter((preset) => preset.oauthSupport);
  const expected = [...redirectPresets.map(([id]) => id), ...devicePresets, ...codexDualPresets, ...pastePresets].sort();
  assert.deepEqual(oauth.map((preset) => preset.id).sort(), expected);
  assert.ok(editor.includes(`账号登录<small class="preset-filter-count">${login.length}</small>`));

  const badgedTiles = [...editor.matchAll(/<span class="preset-tile-name">([^<]+)<\/span><small class="preset-tile-badge is-oauth">OAuth<\/small>/g)];
  assert.deepEqual(badgedTiles.map(([, name]) => name).sort(), oauth.map((preset) => preset.name).sort());
});
