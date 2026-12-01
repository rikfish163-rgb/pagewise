import test from 'node:test';
import assert from 'node:assert/strict';
import {readProgress} from '../components/reading-progress.ts';

test('resume requires a real checkpoint and prefers the precise position over a legacy page', t => {
  const values = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {configurable:true, value:{getItem:key => values.get(key) ?? null}});
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  assert.equal(readProgress('a'), null);
  for (const invalid of ['', '0', '-1', '1.3', 'Infinity', 'NaN', '9007199254740992']) {
    values.set('pagewise:page:a', invalid);
    assert.equal(readProgress('a'), null);
  }
  values.set('pagewise:page:a', '7');
  const legacy = {page:7, anchorPage:7, fraction:0};
  assert.equal(readProgress('b'), null);
  assert.deepEqual(readProgress('a'), legacy);
  values.set('pagewise:position:a', 'broken json');
  assert.deepEqual(readProgress('a'), legacy);
  const precise = {page:2, anchorPage:1, fraction:0.86};
  values.set('pagewise:position:a', JSON.stringify(precise));
  assert.deepEqual(readProgress('a'), precise);
});
