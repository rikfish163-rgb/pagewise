import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHUNK_RELOAD_STORAGE_KEY,
  installChunkReloadHandlers,
  isDynamicImportError,
  recoverFromChunkError,
  withChunkReload,
} from '../lib/chunk-reload.ts';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
  };
}

test('isDynamicImportError matches stale chunk/module errors and ignores ordinary API fetch errors', () => {
  assert.equal(
    isDynamicImportError(new TypeError('Failed to fetch dynamically imported module: https://pagewise.htsjustin.com/_next/static/chunks/pdf-_-b2bZuT.js')),
    true,
  );
  assert.equal(isDynamicImportError(new Error('Importing a module script failed.')), true);
  assert.equal(isDynamicImportError(new Error('error loading dynamically imported module')), true);
  assert.equal(isDynamicImportError(new Error('Loading chunk 42 failed.')), true);
  assert.equal(isDynamicImportError('ChunkLoadError: Loading CSS chunk app failed'), true);

  // Generic API network failure must NOT trigger page reload
  assert.equal(isDynamicImportError(new TypeError('Failed to fetch')), false);
  assert.equal(isDynamicImportError(new Error('NetworkError when attempting to fetch resource.')), false);
  assert.equal(isDynamicImportError(null), false);
});

test('recoverFromChunkError reloads once and uses sessionStorage cooldown to prevent reload loops', () => {
  const storage = memoryStorage();
  let reloads = 0;
  let clock = 1_000_000;
  const deps = {
    storage,
    now: () => clock,
    reload: () => { reloads += 1; },
    cooldownMs: 30_000,
  };
  const err = new TypeError('Failed to fetch dynamically imported module: https://pagewise.htsjustin.com/_next/static/chunks/pdf-old.js');

  // First failure reloads and records timestamp
  assert.equal(recoverFromChunkError(err, deps), true);
  assert.equal(reloads, 1);
  assert.equal(storage.getItem(CHUNK_RELOAD_STORAGE_KEY), '1000000');

  // Immediate second failure within cooldown is blocked (no infinite loop)
  clock += 5_000;
  assert.equal(recoverFromChunkError(err, deps), false);
  assert.equal(reloads, 1);

  // After cooldown passes (e.g. a later deployment in the same tab), one reload is allowed again
  clock += 30_000;
  assert.equal(recoverFromChunkError(err, deps), true);
  assert.equal(reloads, 2);

  // If sessionStorage throws (restricted privacy mode), refuse reload to guarantee no loop
  const brokenStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.equal(recoverFromChunkError(err, { ...deps, storage: brokenStorage }), false);
});

test('withChunkReload rethrows once loop guard blocks reload and installChunkReloadHandlers handles vite:preloadError', async () => {
  const storage = memoryStorage();
  let reloads = 0;
  const deps = { storage, now: () => 2_000_000, reload: () => { reloads += 1; } };
  const err = new TypeError('Failed to fetch dynamically imported module: https://example.test/chunk.js');

  // First call via vite:preloadError triggers reload + preventDefault
  const listeners = new Map();
  const target = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
  };
  const cleanup = installChunkReloadHandlers(target, deps);

  let prevented = false;
  listeners.get('vite:preloadError')({
    payload: err,
    preventDefault() { prevented = true; },
  });
  assert.equal(reloads, 1);
  assert.equal(prevented, true);

  // Subsequent caught dynamic import within cooldown must NOT reload again and must surface error cleanly
  await assert.rejects(
    () => withChunkReload(() => Promise.reject(err), deps),
    /Failed to fetch dynamically imported module/,
  );
  assert.equal(reloads, 1);

  cleanup();
  assert.equal(listeners.size, 0);
});
