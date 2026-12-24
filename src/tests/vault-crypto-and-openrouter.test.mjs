import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import {
  decodeVaultBytes,
  encodeVaultBytes,
  VaultDecryptionError,
  vaultSecretsFromEnv,
} from '../server/vault-crypto.ts';
import {
  loadProfile,
  loadVault,
  profilePath,
} from '../server/personal-api.ts';
import { handleProviderSettings } from '../server/provider-settings.ts';
import {
  completeOpenRouterOAuth,
  startOpenRouterOAuth,
} from '../server/openrouter-oauth.ts';
import {
  PROVIDER_PRESETS,
  matchesProviderQuery,
} from '../lib/provider-presets.ts';

function memoryBucket() {
  const store = new Map();
  let seq = 0;
  return {
    store,
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        etag: entry.etag,
        async arrayBuffer() {
          return entry.bytes.slice().buffer;
        },
      };
    },
    async put(key, value, options) {
      const existing = store.get(key);
      if (options?.onlyIf?.etagMatches && (!existing || existing.etag !== options.onlyIf.etagMatches)) {
        return null;
      }
      if (options?.onlyIf?.etagDoesNotMatch === '*' && existing) {
        return null;
      }
      const bytes = value instanceof Uint8Array ? value.slice() : new TextEncoder().encode(String(value));
      const etag = `etag-${++seq}`;
      store.set(key, { bytes, etag });
      return { etag };
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function sqliteD1() {
  const db = new DatabaseSync(':memory:');
  const wrap = (sql, values = []) => ({
    sql,
    values,
    bind(...next) {
      return wrap(sql, next);
    },
    async run() {
      const info = db.prepare(sql).run(...values);
      return { success: true, meta: { changes: Number(info.changes ?? 0) } };
    },
    async first() {
      const row = db.prepare(sql).get(...values);
      return row ?? null;
    },
    async all() {
      const results = db.prepare(sql).all(...values);
      return { results };
    },
  });
  return {
    prepare(sql) {
      return wrap(sql);
    },
    async batch(statements) {
      const out = [];
      for (const stmt of statements) {
        if (/\bRETURNING\b/i.test(stmt.sql)) {
          const results = db.prepare(stmt.sql).all(...stmt.values);
          out.push({ results });
        } else {
          const info = db.prepare(stmt.sql).run(...stmt.values);
          out.push({ results: [], meta: { changes: Number(info.changes ?? 0) } });
        }
      }
      return out;
    },
  };
}

function extractCookiePair(setCookieHeader) {
  assert.ok(setCookieHeader, 'Set-Cookie header should be present');
  return setCookieHeader.split(';')[0];
}

async function sha256Base64Url(value) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

test('AES-256-GCM vault crypto encrypts payloads, rotates secrets, reads legacy plaintext, and rejects tampering', async () => {
  const sampleVault = {
    schemaVersion: 3,
    activeProfileId: 'default',
    key: 'sk-top-secret-key-9999',
    base: 'https://api.openai.com/v1',
    profiles: [{ id: 'default', key: 'sk-top-secret-key-9999' }],
  };

  // 1. Encrypted envelope never exposes plaintext key in raw R2 bytes
  const encrypted = await encodeVaultBytes(sampleVault, ['vault-secret-v1']);
  const rawText = new TextDecoder().decode(encrypted);
  assert.ok(rawText.includes('aes-256-gcm-v1'));
  assert.ok(!rawText.includes('sk-top-secret-key-9999'));

  const decoded = await decodeVaultBytes(encrypted, ['vault-secret-v1']);
  assert.equal(decoded.wasEncrypted, true);
  assert.equal(decoded.usedFallbackKey, false);
  assert.deepEqual(decoded.raw, sampleVault);

  // 2. Seamless key rotation: decrypt with previous key, re-encrypt with primary
  const rotated = await decodeVaultBytes(encrypted, ['vault-secret-v2', 'vault-secret-v1']);
  assert.equal(rotated.wasEncrypted, true);
  assert.equal(rotated.usedFallbackKey, true);
  assert.deepEqual(rotated.raw, sampleVault);

  const reencrypted = await encodeVaultBytes(rotated.raw, ['vault-secret-v2', 'vault-secret-v1']);
  const decodedNew = await decodeVaultBytes(reencrypted, ['vault-secret-v2']);
  assert.equal(decodedNew.usedFallbackKey, false);
  assert.deepEqual(decodedNew.raw, sampleVault);

  // 3. Wrong secret or tampered ciphertext throws VaultDecryptionError
  await assert.rejects(decodeVaultBytes(encrypted, ['wrong-secret']), VaultDecryptionError);
  await assert.rejects(decodeVaultBytes(encrypted, []), VaultDecryptionError);

  const envelope = JSON.parse(rawText);
  envelope.ct = envelope.ct.slice(0, -2) + (envelope.ct.endsWith('AA') ? 'BB' : 'AA');
  await assert.rejects(
    decodeVaultBytes(new TextEncoder().encode(JSON.stringify(envelope)), ['vault-secret-v1']),
    VaultDecryptionError,
  );

  // 4. Legacy plaintext JSON remains transparently readable even when secrets are enabled
  const legacyPlain = new TextEncoder().encode(JSON.stringify(sampleVault));
  assert.ok(new TextDecoder().decode(legacyPlain).includes('sk-top-secret-key-9999'));
  const decodedLegacy = await decodeVaultBytes(legacyPlain, ['vault-secret-v2']);
  assert.equal(decodedLegacy.wasEncrypted, false);
  assert.deepEqual(decodedLegacy.raw, sampleVault);

  // 5. Env secret extraction ordering and deduplication
  assert.deepEqual(
    vaultSecretsFromEnv({
      PROVIDER_VAULT_KEY: '  primary  ',
      PROVIDER_VAULT_KEY_PREV: 'prev',
      GOOGLE_CLIENT_SECRET: 'prev',
      GITHUB_CLIENT_SECRET: 'gh-secret',
      OPENAI_API_KEY: '',
    }),
    ['primary', 'prev', 'gh-secret'],
  );
});

test('encrypted R2 vault works end-to-end with handleProviderSettings and blocks OAuth key reveal', async () => {
  const bucket = memoryBucket();
  const owner = 'alice';
  const vaultSecrets = ['prod-vault-key-1'];

  // Create API key profile with encryption enabled
  const createReq = new Request('https://pagewise.test/api/study/personal-api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'DeepSeek Direct',
      base: 'https://api.deepseek.com/v1',
      protocol: 'chat',
      model: 'deepseek-chat',
      models: ['deepseek-chat'],
      key: 'sk-ds-encrypted-secret',
      presetId: 'deepseek',
    }),
  });
  const createRes = await handleProviderSettings(createReq, ['personal-api'], {
    bucket,
    owner,
    vaultSecrets,
    probe: async () => false,
  });
  assert.equal(createRes.status, 200);
  const created = await createRes.json();
  assert.equal(created.profile.name, 'DeepSeek Direct');

  // Verify raw R2 object is ciphertext and never contains the plaintext secret
  const storedRaw = new TextDecoder().decode(bucket.store.get(profilePath(owner)).bytes);
  assert.ok(storedRaw.includes('aes-256-gcm-v1'));
  assert.ok(!storedRaw.includes('sk-ds-encrypted-secret'));

  // loadProfile decrypts cleanly with vaultSecrets
  const loaded = await loadProfile(bucket, owner, vaultSecrets);
  assert.equal(loaded.key, 'sk-ds-encrypted-secret');
});

test('OpenRouter Web OAuth PKCE runs end-to-end, encrypts key in R2 Vault v3, prevents replay/cross-user attacks, and blocks reveal', async () => {
  const db = sqliteD1();
  const bucket = memoryBucket();
  const vaultSecrets = ['prod-vault-secret'];
  const origin = 'https://pagewise.htsjustin.com';
  const now = 1_780_000_000_000;

  // 1. Start OAuth flow
  const startReq = new Request(`${origin}/api/study/provider-oauth/openrouter`, {
    method: 'POST',
    headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
  });
  const startRes = await startOpenRouterOAuth({
    request: startReq,
    db,
    owner: 'account:alice',
    configuredOrigin: origin,
    now,
  });
  assert.equal(startRes.status, 200);
  const setCookie = startRes.headers.get('Set-Cookie');
  assert.ok(setCookie.startsWith('__Host-pagewise_provider_oauth='));
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('Secure'));
  const cookiePair = extractCookiePair(setCookie);

  const { authorizeUrl } = await startRes.json();
  const authUrl = new URL(authorizeUrl);
  assert.equal(authUrl.origin, 'https://openrouter.ai');
  assert.equal(authUrl.pathname, '/auth');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  const sentChallenge = authUrl.searchParams.get('code_challenge');
  assert.ok(sentChallenge && sentChallenge.length >= 40);

  const callbackParam = new URL(authUrl.searchParams.get('callback_url'));
  assert.equal(callbackParam.origin, origin);
  assert.equal(callbackParam.pathname, '/api/study/provider-oauth/openrouter/callback');
  const state = callbackParam.searchParams.get('state');
  assert.ok(state && state.length === 43);

  // 2. Negative check: cross-user attempt fails without consuming alice's transaction
  const wrongUserReq = new Request(`${callbackParam.href}&code=or_code_abc123`, {
    headers: { Cookie: cookiePair },
  });
  const wrongUserRes = await completeOpenRouterOAuth({
    request: wrongUserReq,
    db,
    bucket,
    owner: 'account:mallory',
    configuredOrigin: origin,
    vaultSecrets,
    now: now + 1000,
    fetchImpl: async () => {
      throw new Error('must not exchange for wrong user');
    },
  });
  assert.equal(wrongUserRes.status, 302);
  assert.match(wrongUserRes.headers.get('Location'), /status=error&reason=invalid_state/);

  // 3. Legitimate callback verifies PKCE S256 verifier and saves encrypted OAuth profile
  let exchangedVerifier = '';
  const callbackReq = new Request(`${callbackParam.href}&code=or_code_abc123`, {
    headers: { Cookie: cookiePair },
  });
  const callbackRes = await completeOpenRouterOAuth({
    request: callbackReq,
    db,
    bucket,
    owner: 'account:alice',
    configuredOrigin: origin,
    vaultSecrets,
    now: now + 2000,
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://openrouter.ai/api/v1/auth/keys');
      assert.equal(init.method, 'POST');
      const body = JSON.parse(init.body);
      assert.equal(body.code, 'or_code_abc123');
      assert.equal(body.code_challenge_method, 'S256');
      exchangedVerifier = body.code_verifier;
      return Response.json({
        key: 'sk-or-v1-oauth-issued-secret-key',
        user_id: 'usr_987654',
      });
    },
  });
  assert.equal(callbackRes.status, 302);
  assert.equal(
    callbackRes.headers.get('Location'),
    `${origin}/?provider_oauth=openrouter&status=connected#home`,
  );
  assert.ok(callbackRes.headers.get('Set-Cookie').includes('Max-Age=0'));
  assert.equal(await sha256Base64Url(exchangedVerifier), sentChallenge);

  // Verify encrypted R2 storage & decrypted Vault v3 metadata
  const rawStored = new TextDecoder().decode(bucket.store.get(profilePath('account:alice')).bytes);
  assert.ok(rawStored.includes('aes-256-gcm-v1'));
  assert.ok(!rawStored.includes('sk-or-v1-oauth-issued-secret-key'));

  const vault = await loadVault(bucket, 'account:alice', vaultSecrets);
  assert.equal(vault.schemaVersion, 3);
  assert.equal(vault.activeProfileId, 'openrouter-oauth');
  assert.equal(vault.profiles.length, 1);
  assert.equal(vault.profiles[0].authType, 'oauth');
  assert.equal(vault.profiles[0].presetId, 'openrouter');
  assert.equal(vault.profiles[0].accountLabel, 'OpenRouter · usr_987654');
  assert.equal(vault.profiles[0].key, 'sk-or-v1-oauth-issued-secret-key');

  // 4. Replay of the same state/code/cookie is rejected atomically
  const replayRes = await completeOpenRouterOAuth({
    request: callbackReq,
    db,
    bucket,
    owner: 'account:alice',
    configuredOrigin: origin,
    vaultSecrets,
    now: now + 3000,
    fetchImpl: async () => {
      throw new Error('replay must not call upstream');
    },
  });
  assert.equal(replayRes.status, 302);
  assert.match(replayRes.headers.get('Location'), /status=error&reason=invalid_state/);

  // 5. Reveal is strictly blocked (403) for OAuth-managed credentials
  const revealReq = new Request(`${origin}/api/study/personal-api/reveal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profileId: 'openrouter-oauth',
      revision: vault.profiles[0].revision,
    }),
  });
  const revealRes = await handleProviderSettings(revealReq, ['personal-api', 'reveal'], {
    bucket,
    owner: 'account:alice',
    vaultSecrets,
  });
  assert.equal(revealRes.status, 403);

  // 6. Updating models on OAuth profile without new key preserves authType: 'oauth'
  const editReq = new Request(`${origin}/api/study/personal-api`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profileId: 'openrouter-oauth',
      revision: vault.profiles[0].revision,
      name: 'OpenRouter (OAuth)',
      base: 'https://openrouter.ai/api/v1',
      protocol: 'chat',
      presetId: 'openrouter',
      model: 'openai/gpt-5.4',
      models: ['openai/gpt-5.4', 'anthropic/claude-sonnet-4.5'],
    }),
  });
  const editRes = await handleProviderSettings(editReq, ['personal-api'], {
    bucket,
    owner: 'account:alice',
    vaultSecrets,
    probe: async () => true,
  });
  assert.equal(editRes.status, 200);
  const editedData = await editRes.json();
  assert.equal(editedData.profile.authType, 'oauth');
  assert.equal(editedData.profile.accountLabel, 'OpenRouter · usr_987654');
  assert.equal(editedData.profile.model, 'openai/gpt-5.4');

  // 7. Expired transaction is rejected cleanly
  const expiredStart = await startOpenRouterOAuth({
    request: startReq,
    db,
    owner: 'account:alice',
    configuredOrigin: origin,
    now,
  });
  const expiredCookie = extractCookiePair(expiredStart.headers.get('Set-Cookie'));
  const expiredAuth = new URL((await expiredStart.json()).authorizeUrl);
  const expiredCb = new URL(expiredAuth.searchParams.get('callback_url'));
  const expiredRes = await completeOpenRouterOAuth({
    request: new Request(`${expiredCb.href}&code=or_code_late`, { headers: { Cookie: expiredCookie } }),
    db,
    bucket,
    owner: 'account:alice',
    configuredOrigin: origin,
    vaultSecrets,
    now: now + 11 * 60 * 1000,
    fetchImpl: async () => {
      throw new Error('expired must not call upstream');
    },
  });
  assert.equal(expiredRes.status, 302);
  assert.match(expiredRes.headers.get('Location'), /status=error&reason=invalid_state/);
});

test('full cc-switch aligned provider catalog covers login, vendor, thirdparty, cloud, custom groups and supports alias/domain search', () => {
  assert.ok(PROVIDER_PRESETS.length >= 100);
  const groups = new Set(PROVIDER_PRESETS.map((p) => p.group));
  assert.deepEqual([...groups].sort(), ['cloud', 'custom', 'login', 'thirdparty', 'vendor']);

  const search = (q) => PROVIDER_PRESETS.filter((p) => matchesProviderQuery(p, q)).map((p) => p.id);
  assert.ok(search('ds').includes('deepseek'));
  assert.ok(search('百炼').includes('qwen'));
  assert.ok(search('zp').includes('glm'));
  assert.ok(search('byteplus').includes('doubao'));
  assert.ok(search('or').includes('openrouter'));
  assert.ok(search('gh').includes('github-copilot'));
  assert.ok(search('ppio').includes('ppio'));
  assert.ok(search('packycode').includes('packycode'));
  assert.ok(search('aihubmix').includes('aihubmix'));
  assert.ok(search('dmxapi').includes('dmxapi'));
  assert.ok(search('cloudflare').includes('cloudflare-ai-gateway'));
  assert.ok(search('newapi').includes('custom'));
});

test('credential writes fail closed without a usable server secret', async () => {
  for (const secrets of [undefined, [], [' ', '\t']]) {
    await assert.rejects(encodeVaultBytes({key:'sk-never-persist'}, secrets), /加密密钥/);
  }
  const res = await handleProviderSettings(new Request('https://example.org/api/study/personal-api', {
    method:'POST', body:JSON.stringify({base:'https://api.openai.com', model:'a', protocol:'chat', key:'sk-never-persist'}),
  }), ['personal-api'], {
    owner:'alice', vaultSecrets:[], probe:async()=>false,
    bucket:{get:async()=>null, put:async()=>assert.fail('must not write')},
  });
  assert.equal(res.status,503);
  assert.doesNotMatch(await res.text(), /sk-never-persist/);
});
