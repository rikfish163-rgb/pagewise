import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { buildVault, loadVault, MAX_VAULT_PROFILES, profilePath } from '../server/personal-api.ts';
import {
  completePasteOAuth,
  startPasteOAuth,
} from '../server/pkce-paste-oauth.ts';
import { encodeVaultBytes } from '../server/vault-crypto.ts';

const NOW = 1_780_000_000_000;
const OWNER = 'account:alice';
const VAULT_SECRETS = ['test-vault-secret'];
const CLAUDE_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const CLAUDE_REDIRECT = 'https://console.anthropic.com/oauth/code/callback';
const DEEPSEEK_REDIRECT = 'http://127.0.0.1:49152/oauth/callback';
const DEEPSEEK_AUTHORIZE = 'https://platform.deepseek.com/dsh/authorize?id=test';
const PKCE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

function fixture(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());

  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    run: async () => sqlite.prepare(sql).run(...values),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
  });
  const db = {
    prepare: statement,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = [];
        for (const stmt of statements) results.push(await stmt.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };

  const objects = new Map();
  let revision = 0;
  const bucket = {
    async get(key) {
      const object = objects.get(key);
      return object && { etag: object.etag, arrayBuffer: async () => object.bytes.slice().buffer };
    },
    async put(key, value, { onlyIf } = {}) {
      const existing = objects.get(key);
      if (onlyIf?.etagMatches && onlyIf.etagMatches !== existing?.etag) return null;
      if (onlyIf?.etagDoesNotMatch === '*' && existing) return null;
      const etag = String(++revision);
      objects.set(key, { etag, bytes: value.slice() });
      return { etag };
    },
  };
  return { sqlite, db, bucket, objects };
}

function challenge(verifier) {
  assert.match(verifier, PKCE_TOKEN);
  return createHash('sha256').update(verifier).digest('base64url');
}

function checkRequest(init, method) {
  assert.equal(init.method, method);
  assert.equal(init.redirect, 'error');
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal instanceof AbortSignal);
  return new Headers(init.headers);
}

async function storedProfile(fixture, id, ...credentials) {
  const bytes = fixture.objects.get(profilePath(OWNER)).bytes;
  const text = new TextDecoder().decode(bytes);
  assert.equal(JSON.parse(text).enc, 'aes-256-gcm-v1');
  for (const credential of credentials) assert.ok(!text.includes(credential));
  const vault = await loadVault(fixture.bucket, OWNER, VAULT_SECRETS);
  assert.equal(vault.schemaVersion, 3);
  assert.equal(vault.activeProfileId, id);
  return vault.profiles.find((profile) => profile.id === id);
}

function checkPublicResult(result, provider, profileId, ...credentials) {
  assert.equal(result.status, 'connected');
  assert.equal(result.profile.authType, 'oauth');
  assert.equal(result.profile.oauthProvider, provider);
  assert.deepEqual(result.profile, result.vault.profile);
  assert.equal(result.vault.activeProfileId, profileId);
  assert.equal(result.vault.profiles.find(({ id }) => id === profileId).oauthProvider, provider);
  const resultText = JSON.stringify(result);
  for (const credential of credentials) assert.ok(!resultText.includes(credential));
  assert.doesNotMatch(resultText, /"(key|oauth|refreshToken|code_verifier)"\s*:/);
}

function neverFetch() {
  assert.fail('upstream fetch must not run');
}

test('Claude accepts code#state once, validates the owner and state, and encrypts the vault', async (t) => {
  const context = fixture(t);
  const opts = { db: context.db, owner: OWNER, now: NOW };
  const res = await startPasteOAuth({ ...opts, provider: 'anthropic_claude', fetchImpl: neverFetch });
  assert.equal(res.status, 200);
  const { flowId, provider, authorizeUrl, expiresIn, hint } = await res.json();
  assert.equal(provider, 'anthropic_claude');
  assert.equal(expiresIn, 600);
  assert.match(hint, /code#state/);
  assert.match(flowId, PKCE_TOKEN);
  const authorize = new URL(authorizeUrl);
  assert.equal(authorize.origin + authorize.pathname, 'https://claude.ai/oauth/authorize');
  const state = authorize.searchParams.get('state');
  assert.match(state, PKCE_TOKEN);
  assert.deepEqual(Object.fromEntries(authorize.searchParams), {
    code: 'true',
    response_type: 'code',
    client_id: CLAUDE_CLIENT_ID,
    redirect_uri: CLAUDE_REDIRECT,
    scope: 'org:create_api_key user:profile user:inference',
    code_challenge_method: 'S256',
    code_challenge: authorize.searchParams.get('code_challenge'),
    state,
  });

  const code = 'claude-auth-code';
  const input = {
    ...opts,
    flowId,
    pastedInput: code + '#' + state,
    bucket: context.bucket,
    vaultSecrets: VAULT_SECRETS,
  };
  let calls = 0;
  for (const overrides of [
    { owner: 'account:bob' },
    { pastedInput: code + '#' + 'B'.repeat(43) },
    { pastedInput: CLAUDE_REDIRECT + '?code=' + code + '&state=' },
    { pastedInput: 'tooShort' + ' ' + code },
    { pastedInput: 'short' },
    { pastedInput: 'https://example.test/oauth/callback' },
    { now: NOW + 600_000 },
  ]) {
    const result = await completePasteOAuth({
      ...input,
      ...overrides,
      fetchImpl: async () => {
        calls++;
        return neverFetch();
      },
    });
    assert.equal(result.status, 400);
  }
  assert.equal(calls, 0);

  const access = 'claude-access-token-secret';
  const refresh = 'claude-refresh-token-secret';
  const fetchImpl = async (url, init) => {
    calls++;
    assert.equal(url, 'https://console.anthropic.com/v1/oauth/token');
    assert.equal(checkRequest(init, 'POST').get('Content-Type'), 'application/json');
    const body = JSON.parse(init.body);
    assert.equal(challenge(body.code_verifier), authorize.searchParams.get('code_challenge'));
    assert.deepEqual(body, {
      grant_type: 'authorization_code',
      code,
      state,
      client_id: CLAUDE_CLIENT_ID,
      redirect_uri: CLAUDE_REDIRECT,
      code_verifier: body.code_verifier,
    });
    return Response.json({ access_token: access, refresh_token: refresh, expires_in: 900 });
  };
  const result = await completePasteOAuth({ ...input, fetchImpl });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('Cache-Control'), 'private, no-store');
  checkPublicResult(await result.json(), 'anthropic_claude', 'anthropic-claude-oauth', access, refresh);
  const replay = await completePasteOAuth({ ...input, fetchImpl });
  assert.equal(replay.status, 400);
  assert.equal(calls, 1);

  const profile = await storedProfile(context, 'anthropic-claude-oauth', access, refresh);
  assert.equal(profile.name, 'Anthropic Claude (OAuth)');
  assert.equal(profile.presetId, 'anthropic');
  assert.equal(profile.base, 'https://api.anthropic.com/v1');
  assert.equal(profile.protocol, 'anthropic');
  assert.equal(profile.authStyle, 'bearer');
  assert.equal(profile.model, 'claude-sonnet-4-5');
  assert.deepEqual(profile.models, ['claude-sonnet-4-5', 'claude-opus-4-5', 'claude-haiku-4-5']);
  assert.equal(profile.accountLabel, 'Claude OAuth');
  assert.equal(profile.key, access);
  assert.deepEqual(profile.oauth, { provider: 'anthropic_claude', refreshToken: refresh, expiresAt: NOW + 900_000 });
});

function jwt(claims) {
  return 'eyJhbGciOiJub25lIn0.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.test-sig';
}

test('OpenAI Codex browser PKCE starts without upstream fetch and exchanges localhost:1455 callback URL', async (t) => {
  const context = fixture(t);
  const opts = { db: context.db, owner: OWNER, now: NOW };
  const started = await startPasteOAuth({ ...opts, provider: 'openai_codex', fetchImpl: neverFetch });
  assert.equal(started.status, 200);
  const { flowId, provider, authorizeUrl, expiresIn, hint } = await started.json();
  assert.equal(provider, 'openai_codex');
  assert.equal(expiresIn, 900);
  assert.match(hint, /localhost:1455/);
  const authorize = new URL(authorizeUrl);
  assert.equal(authorize.origin + authorize.pathname, 'https://auth.openai.com/oauth/authorize');
  const state = authorize.searchParams.get('state');
  assert.match(state, PKCE_TOKEN);
  assert.deepEqual(Object.fromEntries(authorize.searchParams), {
    response_type: 'code',
    client_id: 'app_EMoamEEZ73f0CkXaXp7hrann',
    redirect_uri: 'http://localhost:1455/auth/callback',
    scope: 'openid profile email offline_access api.connectors.read api.connectors.invoke',
    code_challenge_method: 'S256',
    code_challenge: authorize.searchParams.get('code_challenge'),
    state,
    id_token_add_organizations: 'true',
    codex_cli_simplified_flow: 'true',
    originator: 'codex_cli_rs',
  });

  const code = 'codex-browser-auth-code';
  const callbackUrl = `http://localhost:1455/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`;
  const access = jwt({ 'https://api.openai.com/auth': { chatgpt_account_id: 'workspace-codex-123' } });
  const idToken = jwt({ email: 'reader@example.com' });
  const refresh = 'codex-refresh-token-secret';
  let calls = 0;

  const badState = await completePasteOAuth({
    ...opts,
    flowId,
    pastedInput: `http://localhost:1455/auth/callback?code=${code}&state=${'Z'.repeat(43)}`,
    bucket: context.bucket,
    vaultSecrets: VAULT_SECRETS,
    fetchImpl: neverFetch,
  });
  assert.equal(badState.status, 400);

  const completed = await completePasteOAuth({
    ...opts,
    flowId,
    pastedInput: callbackUrl,
    bucket: context.bucket,
    vaultSecrets: VAULT_SECRETS,
    fetchImpl: async (url, init) => {
      calls++;
      assert.equal(url, 'https://auth.openai.com/oauth/token');
      const headers = checkRequest(init, 'POST');
      assert.equal(headers.get('Content-Type'), 'application/x-www-form-urlencoded');
      const params = Object.fromEntries(new URLSearchParams(init.body));
      assert.equal(challenge(params.code_verifier), authorize.searchParams.get('code_challenge'));
      assert.deepEqual(params, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'http://localhost:1455/auth/callback',
        client_id: 'app_EMoamEEZ73f0CkXaXp7hrann',
        code_verifier: params.code_verifier,
      });
      return Response.json({
        access_token: access,
        refresh_token: refresh,
        id_token: idToken,
        expires_in: 3600,
      });
    },
  });
  assert.equal(completed.status, 200);
  assert.equal(calls, 1);
  checkPublicResult(await completed.json(), 'openai_codex', 'openai-codex-oauth', access, refresh, idToken);

  const profile = await storedProfile(context, 'openai-codex-oauth', access, refresh, idToken);
  assert.equal(profile.name, 'OpenAI ChatGPT (OAuth)');
  assert.equal(profile.presetId, 'openai');
  assert.equal(profile.base, 'https://chatgpt.com/backend-api/codex');
  assert.equal(profile.protocol, 'responses');
  assert.equal(profile.model, 'gpt-5.4');
  assert.deepEqual(profile.models, ['gpt-5.4', 'gpt-5.4-mini', 'o4-mini']);
  assert.equal(profile.accountLabel, 'ChatGPT · reader@example.com');
  assert.equal(profile.key, access);
  assert.deepEqual(profile.oauth, {
    provider: 'openai_codex',
    refreshToken: refresh,
    expiresAt: NOW + 3_600_000,
    accountId: 'workspace-codex-123',
  });
});

const platformResponse = (bizData, code = 0) => Response.json({
  code,
  data: { biz_code: 0, biz_data: bizData },
});

function checkDeepSeekRequest(init, method) {
  const headers = checkRequest(init, method);
  assert.equal(headers.get('x-client-platform'), 'web');
  assert.equal(headers.get('x-client-bundle-id'), '');
  assert.equal(headers.get('x-client-locale'), 'zh_CN');
  assert.equal(headers.get('x-client-timezone-offset'), '28800');
  if (method === 'POST') assert.equal(headers.get('Content-Type'), 'application/json');
  return headers;
}

test('DeepSeek uses the Platform PKCE protocol and encrypts the callback-paste credential', async (t) => {
  const context = fixture(t);
  const options = { provider: 'deepseek', db: context.db, owner: OWNER, now: NOW };
  let authInit;
  const started = await startPasteOAuth({
    ...options,
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://platform.deepseek.com/auth-api/v0/dsh/auth_init');
      assert.equal(checkDeepSeekRequest(init, 'POST').get('x-dsh-auth-token'), null);
      authInit = JSON.parse(init.body);
      assert.match(authInit.code_challenge, PKCE_TOKEN);
      assert.match(authInit.state, PKCE_TOKEN);
      assert.deepEqual(authInit, {
        code_challenge: authInit.code_challenge,
        code_challenge_method: 'S256',
        state: authInit.state,
        redirect_uri: DEEPSEEK_REDIRECT,
        locale: 'zh_CN',
        login_source: 'web',
      });
      return platformResponse({ authorize_url: DEEPSEEK_AUTHORIZE, authorize_id: 'test', expires_in: 180 });
    },
  });
  assert.equal(started.status, 200);
  const { flowId, provider, authorizeUrl, expiresIn, hint } = await started.json();
  assert.equal(provider, 'deepseek');
  assert.equal(authorizeUrl, DEEPSEEK_AUTHORIZE);
  assert.equal(expiresIn, 180);
  assert.match(hint, /完整 URL/);

  const code = 'deepseek-code+with/slash';
  const key = 'deepseek-platform-token-secret';
  const callback = new URL(DEEPSEEK_REDIRECT);
  callback.search = new URLSearchParams({ code, state: authInit.state }).toString();
  const steps = [];
  const fetchImpl = async (url, init) => {
    steps.push(url);
    if (url === 'https://platform.deepseek.com/auth-api/v0/dsh/auth_exchange') {
      assert.equal(checkDeepSeekRequest(init, 'POST').get('x-dsh-auth-token'), null);
      const body = JSON.parse(init.body);
      assert.equal(challenge(body.code_verifier), authInit.code_challenge);
      assert.deepEqual(body, {
        code,
        code_verifier: body.code_verifier,
        redirect_uri: DEEPSEEK_REDIRECT,
        device_id: 'pagewise-web-' + flowId.slice(0, 12),
        device_model: 'web-browser',
        os_version: 'web',
      });
      return platformResponse({ token: key });
    }
    assert.equal(url, 'https://platform.deepseek.com/auth-api/v0/users/current');
    assert.equal(checkDeepSeekRequest(init, 'GET').get('x-dsh-auth-token'), key);
    return platformResponse({ id_profile: { name: 'Alice' }, mobile: '123****4567' });
  };
  const parameters = {
    ...options, flowId, bucket: context.bucket, vaultSecrets: VAULT_SECRETS, fetchImpl,
  };
  const expired = await completePasteOAuth({ ...parameters, pastedInput: callback.href, now: NOW + 180_000 });
  assert.equal(expired.status, 400);
  const mismatched = new URL(callback);
  mismatched.searchParams.set('state', 'C'.repeat(43));
  const invalid = await completePasteOAuth({ ...parameters, pastedInput: mismatched.href });
  assert.equal(invalid.status, 400);
  assert.deepEqual(steps, []);

  const completed = await completePasteOAuth({ ...parameters, pastedInput: callback.href });
  assert.equal(completed.status, 200);
  assert.deepEqual(steps, [
    'https://platform.deepseek.com/auth-api/v0/dsh/auth_exchange',
    'https://platform.deepseek.com/auth-api/v0/users/current',
  ]);
  checkPublicResult(await completed.json(), 'deepseek', 'deepseek-oauth', key);

  const profile = await storedProfile(context, 'deepseek-oauth', key);
  assert.equal(profile.name, 'DeepSeek (OAuth)');
  assert.equal(profile.presetId, 'deepseek');
  assert.equal(profile.base, 'https://api.deepseek.com/v1');
  assert.equal(profile.protocol, 'chat');
  assert.equal(profile.model, 'deepseek-chat');
  assert.deepEqual(profile.models, ['deepseek-chat', 'deepseek-reasoner']);
  assert.equal(profile.accountLabel, 'DeepSeek · Alice');
  assert.equal(profile.key, key);
  assert.deepEqual(profile.oauth, { provider: 'deepseek' });
});

test('DeepSeek rejects unexpected authorization pages and failed Platform responses', async (t) => {
  const { db, sqlite } = fixture(t);
  for (const [url, code] of [
    ['https://platform.deepseek.com.example.test/dsh/authorize', 0],
    ['http://platform.deepseek.com/dsh/authorize', 0],
    ['https://platform.deepseek.com/dsh/authorized', 0],
    ['https://user@platform.deepseek.com/dsh/authorize', 0],
    ['https://platform.deepseek.com/dsh/authorize#fragment', 0],
    [DEEPSEEK_AUTHORIZE, 40003],
  ]) {
    const result = await startPasteOAuth({
      provider: 'deepseek', db, owner: OWNER, now: NOW,
      fetchImpl: async () => platformResponse({ authorize_url: url }, code),
    });
    assert.equal(result.status, 502);
    assert.equal((await result.json()).authorizeUrl, undefined);
  }
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM provider_paste_oauth_flows').get().count, 0);
});

test('paste accepts a bare code and retries conditional vault writes without exceeding the profile limit', async (t) => {
  const context = fixture(t);
  const vaultKey = profilePath(OWNER);
  const profiles = Array.from({ length: MAX_VAULT_PROFILES }, (_, index) => ({
    id: 'existing-' + index,
    name: 'Profile ' + index,
    base: 'https://api.anthropic.com/v1',
    protocol: 'anthropic',
    model: 'claude-sonnet-4-5',
    vision: false,
    revision: 'revision-' + index,
    key: 'existing-api-key',
  }));
  const seed = async (entries) => context.bucket.put(
    vaultKey, await encodeVaultBytes(buildVault(entries, entries[0].id), VAULT_SECRETS),
  );
  await seed(profiles);
  const opts = { db: context.db, owner: OWNER, now: NOW };
  const complete = async (bucket, pastedInput) => {
    const start = await startPasteOAuth({ ...opts, provider: 'anthropic_claude' });
    const { flowId } = await start.json();
    return completePasteOAuth({
      ...opts,
      flowId,
      pastedInput,
      bucket,
      vaultSecrets: VAULT_SECRETS,
      fetchImpl: async (_url, init) => {
        assert.equal(JSON.parse(init.body).code, 'bare-code-123');
        return Response.json({ access_token: 'claude-access-2' });
      },
    });
  };
  const full = await complete(context.bucket, 'bare-code-123');
  assert.equal(full.status, 409);
  assert.match((await full.json()).error, /上限/);

  const entries = profiles.slice(1);
  await seed(entries);
  let writes = 0;
  const racingBucket = {
    ...context.bucket,
    async put(key, value, options) {
      if (++writes === 1) {
        await seed([{ ...entries[0], name: 'Concurrent update' }, ...entries.slice(1)]);
      }
      return context.bucket.put(key, value, options);
    },
  };
  const completed = await complete(racingBucket, CLAUDE_REDIRECT + '?code=bare-code-123');
  assert.equal(completed.status, 200);
  assert.equal(writes, 2);
  const vault = await loadVault(context.bucket, OWNER, VAULT_SECRETS);
  assert.equal(vault.profiles.length, MAX_VAULT_PROFILES);
  assert.equal(vault.profiles.find(({ id }) => id === entries[0].id).name, 'Concurrent update');
  assert.equal(vault.activeProfileId, 'anthropic-claude-oauth');
  assert.equal((await complete(context.bucket, 'bare-code-123')).status, 200);
  assert.equal((await loadVault(context.bucket, OWNER, VAULT_SECRETS)).profiles.length, MAX_VAULT_PROFILES);
});
