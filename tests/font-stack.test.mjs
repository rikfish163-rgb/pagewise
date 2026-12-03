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
  assert.deepEqual(readAppearance(), defaultAppearance, 'a first visit starts from the complete default style');
});

test('first visits, reset and legacy default cookies all select the default style typeface', () => {
  assert.equal(defaultAppearance.style, 'claude');
  assert.equal(defaultAppearance.font, 'serif');
  assert.equal(readAppearance().font, 'serif', 'a first visit uses the default style typeface');
  for (const font of ['default', 'retired']) {
    const raw = JSON.stringify({ font, accent: 'pine', localFont: 'My Font' });
    assert.deepEqual(readAppearance(encodeURIComponent(raw)), { font: 'sans', accent: 'pine', localFont: 'My Font' });
  }
});

test('explicit font choices including Google Sans survive the change of default', () => {
  for (const font of ['sans', 'serif', 'wenkai', 'google', 'figtree', 'local']) {
    const prefs = { font, accent: 'blue', localFont: 'DejaVu Sans' };
    assert.deepEqual(readAppearance(encodeURIComponent(JSON.stringify(prefs))), prefs);
  }
});

test('an invalid saved font falls back without dropping a valid accent', () => {
  for (const font of ['Missing', 'constructor', '__proto__', {}]) {
    assert.deepEqual(readAppearance(JSON.stringify({ font, accent: 'blue' })), { font: 'sans', accent: 'blue', localFont: '' });
  }
  for (const localFont of ['', 'X";color:red', 'A'.repeat(81)]) {
    assert.deepEqual(readAppearance(JSON.stringify({ font: 'local', localFont, accent: 'bad' })), { font: 'sans', accent: 'clay', localFont: '' });
  }
  for (const cookie of ['%zz', 'null', '[]']) {
    assert.deepEqual(readAppearance(cookie), defaultAppearance, 'an unreadable cookie starts from the default style');
  }
});

test('the WenKai preset reaches every shipped face before any system font', () => {
  const declared = [...fontFaces.matchAll(/font-family:\s*"([^"]+)"/g)].map(match => match[1]);
  const shippedWenkai = declared.filter(name => name.includes('WenKai'));
  const stack = families(rootVariable('--type-kai'));

  const positions = shippedWenkai.map(family => {
    const index = stack.indexOf(family);
    assert.notEqual(index, -1, `${family} ships with the site but is unreachable from the WenKai preset`);
    return index;
  });
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), 'keep the small UI subset ahead of the full repertoire');

  const firstUndeclared = stack.findIndex(family => !declared.includes(family));
  assert.notEqual(firstUndeclared, -1, 'the display stack must end with a system fallback');
  assert(Math.max(...positions) < firstUndeclared, 'a system font must never sit between the WenKai faces we ship');
});
