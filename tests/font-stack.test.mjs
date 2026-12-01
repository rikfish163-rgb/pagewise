import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultAppearance, localFontName, readAppearance } from '../lib/appearance.ts';

const globals = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const fontFaces = readFileSync(new URL('../app/absolutely-fonts.css', import.meta.url), 'utf8');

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
  const prefs = { font: 'local', accent: 'pine', localFont: 'Noto Sans CJK SC' };
  const raw = JSON.stringify(prefs);
  for (const cookie of [raw, encodeURIComponent(raw)]) assert.deepEqual(readAppearance(cookie), prefs);
  assert.equal(localFontName(' 苹方-简 '), '苹方-简');
  assert.deepEqual(readAppearance(), defaultAppearance);
});

test('an invalid saved font falls back without dropping a valid accent', () => {
  for (const font of ['Missing', 'constructor', '__proto__', {}]) {
    assert.deepEqual(readAppearance(JSON.stringify({ font, accent: 'blue' })), { ...defaultAppearance, accent: 'blue' });
  }
  for (const localFont of ['', 'X";color:red', 'A'.repeat(81)]) {
    assert.deepEqual(readAppearance(JSON.stringify({ font: 'local', localFont, accent: 'bad' })), defaultAppearance);
  }
  for (const cookie of ['%zz', 'null', '[]']) assert.deepEqual(readAppearance(cookie), defaultAppearance);
});

test('headings reach every shipped WenKai face before any system font', () => {
  const declared = [...fontFaces.matchAll(/font-family:\s*"([^"]+)"/g)].map(match => match[1]);
  const shippedWenkai = declared.filter(name => name.includes('WenKai'));
  const stack = families(rootVariable('--font-display'));

  const positions = shippedWenkai.map(family => {
    const index = stack.indexOf(family);
    assert.notEqual(index, -1, `${family} ships with the site but is unreachable from --font-display`);
    return index;
  });
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), 'keep the small UI subset ahead of the full repertoire');

  const firstUndeclared = stack.findIndex(family => !declared.includes(family));
  assert.notEqual(firstUndeclared, -1, 'the display stack must end with a system fallback');
  assert(Math.max(...positions) < firstUndeclared, 'a system font must never sit between the WenKai faces we ship');
});
