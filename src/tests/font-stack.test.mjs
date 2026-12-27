import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultAppearance, readAppearance } from '../lib/appearance.ts';

const globals = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const fontFaces = readFileSync(new URL('../app/absolutely-fonts.css', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');

function rootVariable(name) {
  const match = globals.match(new RegExp(`${name}:\\s*([^;]+);`));
  assert(match, `${name} must be defined in app/globals.css`);
  return match[1].trim();
}

function expand(value) {
  return value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, name) => rootVariable(name));
}

function families(value) {
  return expand(value).split(',').map(family => family.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
}

test('a saved appearance loads the same from browser and server cookies', () => {
  const prefs = { background: 'black', motion: 'off' };
  const raw = JSON.stringify(prefs);
  for (const cookie of [raw, encodeURIComponent(raw)]) assert.deepEqual(readAppearance(cookie), prefs);
  assert.deepEqual(readAppearance(), defaultAppearance, 'a first visit starts from the default appearance');
});

test('invalid or corrupt appearance cookies safely fall back to defaults', () => {
  for (const cookie of ['%zz', 'null', '[]']) {
    assert.deepEqual(readAppearance(cookie), defaultAppearance);
  }
});

test('the shipped WenKai fallback stack keeps local faces ahead of system fonts', () => {
  const declared = [...fontFaces.matchAll(/font-family:\s*"([^"]+)"/g)].map(match => match[1]);
  const shippedWenkai = declared.filter(name => name.includes('WenKai'));
  const stack = families(rootVariable('--type-kai'));

  const positions = shippedWenkai.map(family => {
    const index = stack.indexOf(family);
    assert.notEqual(index, -1, `${family} ships with the site but is unreachable from --type-kai`);
    return index;
  });
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), 'keep the small UI subset ahead of the full repertoire');

  const firstUndeclared = stack.findIndex(family => !declared.includes(family));
  assert.notEqual(firstUndeclared, -1, 'the display stack must end with a system fallback');
  assert(Math.max(...positions) < firstUndeclared, 'a system font must never sit between the WenKai faces we ship');
});

test('Google Sans variable font is loaded for the --type-google font stack', () => {
  assert.match(layout, /import\s+['"]@fontsource-variable\/google-sans\/index\.css['"];/);
  const googleStack = families(rootVariable('--type-google'));
  assert.equal(googleStack[0], 'Google Sans Variable');
});

test('Source Han Serif (Noto Serif SC Variable) is the default font stack across UI, display, and serif tokens', () => {
  assert.match(layout, /import\s+['"]@fontsource-variable\/noto-serif-sc\/index\.css['"];/);
  for (const token of ['--type-song', '--font-sans', '--font-display', '--font-serif']) {
    const stack = families(rootVariable(token));
    assert.equal(stack[0], 'Noto Serif SC Variable', `${token} should resolve to Noto Serif SC Variable first`);
  }
});
