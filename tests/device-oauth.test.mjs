import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { startDeviceOAuth, pollDeviceOAuth } from '../server/device-oauth.ts';
import { buildVault, loadVault, MAX_VAULT_PROFILES, profilePath } from '../server/personal-api.ts';
import { encodeVaultBytes } from '../server/vault-crypto.ts';

const VAULT_SECRETS = ['device-oauth-test-vault-secret'];
const OWNER = 'alice';
const NOW = 1_800_000_000_000;
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const MISSING = { status: 'expired', error: '授权会话不存在或已结束，请重新获取授权码。' };

function sqliteD1(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  function statement(sql, bindings = []) {
    return {
      bind(...values) {
        return statement(sql, values);
      },
      async first() {
        return sqlite.prepare(sql).get(...bindings) ?? null;
      },
      async run() {
        return { success: true, meta: { changes: Number(sqlite.prepare(sql).run(...bindings).changes) } };
      },
    };
  }
  return {
    prepare: statement,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = await Promise.all(statements.map((item) => item.run()));
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function memoryBucket() {
  const objects = new Map();
  let nextEtag = 0;
  return {
    objects,
    conflicts: 0,
    putAttempts: 0,
    async get(key) {
      const object = objects.get(key);
      if (!object) return null;
      return { etag: object.etag, arrayBuffer: async () => object.bytes.slice().buffer };
    },
    async put(key, bytes, { onlyIf } = {}) {
      this.putAttempts++;
      const current = objects.get(key);
      if (this.conflicts > 0) {
        this.conflicts--;
        return null;
      }
      if (onlyIf?.etagMatches && onlyIf.etagMatches !== current?.etag) return null;
      if (onlyIf?.etagDoesNotMatch === '*' && current) return null;
      const etag = String(++nextEtag);
      objects.set(key, { etag, bytes: bytes.slice() });
      return { etag };
    },
  };
}

function fixture(t, fetchImpl) {
  const db = sqliteD1(t);
  const bucket = memoryBucket();
  return {
    bucket,
    start: (provider, overrides = {}) => startDeviceOAuth({
      provider, db, owner: OWNER, now: NOW, fetchImpl, ...overrides,
    }),
    poll: (flowId, now, overrides = {}) => pollDeviceOAuth({
      flowId, db, bucket, owner: OWNER, now, fetchImpl, vaultSecrets: VAULT_SECRETS, ...overrides,
    }),
  };
}

async function responseJson(response, status = 200) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  return response.json();
}

test('rejects an unauthenticated or invalid request before upstream access', async (t) => {
  let fetches = 0;
  const f = fixture(t, async () => { fetches++; });
  await responseJson(await f.start('qwen', { owner: '' }), 401);
  await responseJson(await f.start('unknown'), 400);
  await responseJson(await f.poll('', NOW), 400);
  await responseJson(await f.poll('any-flow', NOW, { owner: '' }), 401);
  assert.deepEqual(await responseJson(await f.poll('any-flow', NOW)), MISSING);
  assert.equal(fetches, 0);
});

const providers = [
  {
    provider: 'github_copilot',
    id: 'github-copilot-oauth', presetId: 'github-copilot', name: 'GitHub Copilot (OAuth)',
    protocol: 'chat', authStyle: 'bearer', models: ['gpt-4.1', 'claude-sonnet-4', 'gemini-2.5-pro'],
    base: 'https://api.business.githubcopilot.com', accountLabel: 'GitHub · octocat',
    startUrl: 'https://github.com/login/device/code', pollUrl: 'https://github.com/login/oauth/access_token',
    verificationUri: 'https://github.com/login/device',
    clientId: 'Iv1.b507a08c87ecfe98', scope: 'read:user',
  },
  {
    provider: 'xai',
    id: 'xai-oauth', presetId: 'xai', name: 'xAI Grok (OAuth)',
    protocol: 'responses', models: ['grok-3', 'grok-3-mini'], base: 'https://api.x.ai/v1',
    accountLabel: 'xAI · grok@example.com',
    startUrl: 'https://auth.x.ai/oauth2/device', pollUrl: 'https://auth.x.ai/oauth2/token',
    verificationUri: 'https://auth.x.ai/activate',
    clientId: 'b1a00492-073a-47ea-816f-4c329264a828', scope: 'openid profile email offline_access grok-cli:access api:access',
    userAgent: 'pagewise-xai-oauth',
  },
  {
    provider: 'kimi',
    id: 'kimi-oauth', presetId: 'kimi', name: 'Kimi Global (OAuth)',
    protocol: 'anthropic', authStyle: 'bearer', models: ['kimi-k2.5', 'kimi-k2-thinking'],
    base: 'https://api.kimi.ai/coding/v1', accountLabel: 'Kimi Global OAuth',
    startUrl: 'https://auth.kimi.ai/api/oauth/device_authorization', pollUrl: 'https://auth.kimi.ai/api/oauth/token',
    verificationUri: 'https://auth.kimi.ai/activate?user_code=PAGE-WISE',
    clientId: '17e5f671-d194-4dfb-9706-5516cb48c098', region: 'intl',
  },
  {
    provider: 'openai_codex',
    id: 'openai-codex-oauth', presetId: 'openai', name: 'OpenAI ChatGPT (OAuth)',
    protocol: 'responses', models: ['gpt-5.4', 'gpt-5.4-mini', 'o4-mini'],
    base: 'https://chatgpt.com/backend-api/codex', accountLabel: 'ChatGPT · reader@example.com',
    startUrl: 'https://auth.openai.com/api/accounts/deviceauth/usercode',
    pollUrl: 'https://auth.openai.com/api/accounts/deviceauth/token',
    verificationUri: 'https://auth.openai.com/codex/device',
    clientId: 'app_EMoamEEZ73f0CkXaXp7hrann', userAgent: 'pagewise-codex-oauth',
  },
  {
    provider: 'qwen',
    id: 'qwen-oauth', presetId: 'qwen', name: '通义千问 Qwen (OAuth)',
    protocol: 'chat', models: ['qwen3-coder-plus', 'qwen3-max', 'qwen-plus'],
    base: 'https://api.qwen.ai/v1', accountLabel: 'Qwen OAuth',
    startUrl: 'https://chat.qwen.ai/api/v1/oauth2/device/code', pollUrl: 'https://chat.qwen.ai/api/v1/oauth2/token',
    verificationUri: 'https://chat.qwen.ai/activate',
    clientId: 'f0304373b74a44d2b584a3fb70ca9e56', scope: 'openid profile email model.completion',
  },
];

function jwt(claims) {
  return 'eyJhbGciOiJub25lIn0.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.test-signature';
}

function checkFetchOptions(init) {
  assert.equal(init.redirect, 'error');
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal instanceof AbortSignal);
}

function upstream(spec, options = {}) {
  const github = spec.provider === 'github_copilot';
  const xai = spec.provider === 'xai';
  const codex = spec.provider === 'openai_codex';
  const kimi = spec.provider === 'kimi';
  const qwen = spec.provider === 'qwen';
  const accessToken = xai ? jwt({ email: 'grok@example.com' }) :
    codex ? jwt({ 'https://api.openai.com/auth': { chatgpt_account_id: 'workspace-example' } }) :
    github ? 'copilot-token-private' : spec.provider + '-access-token-private';
  const refreshToken = spec.provider + '-refresh-token-private';
  const githubToken = 'github-token-private';
  const deviceCode = spec.provider + '-device-code-private';
  const idToken = jwt({ email: 'reader@example.com' });
  const exchangeCode = 'codex-exchange-code-private';
  const exchangeVerifier = 'codex-exchange-verifier-private';
  const expectedSecrets = [accessToken, refreshToken, githubToken, deviceCode, idToken, exchangeCode, exchangeVerifier];
  const grant = { access_token: accessToken, refresh_token: refreshToken, expires_in: 3600 };
  const calls = [];
  let deviceId;
  let challenge;
  let reply = 'authorization_pending';

  return {
    calls, expectedSecrets, accessToken, refreshToken, githubToken,
    get deviceId() { return deviceId; },
    set reply(value) { reply = value; },
    async fetch(url, init) {
      checkFetchOptions(init);
      calls.push(url);
      const headers = new Headers(init.headers);
      const form = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : undefined;
      const payload = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;

      if (spec.userAgent) assert.equal(headers.get('user-agent'), spec.userAgent);
      if (xai && url === 'https://auth.x.ai/.well-known/openid-configuration') {
        assert.equal(init.method ?? 'GET', 'GET');
        return Response.json({
          issuer: 'https://auth.x.ai', device_authorization_endpoint: spec.startUrl, token_endpoint: spec.pollUrl,
        });
      }
      if (url.startsWith('https://cloudflare-dns.com/dns-query?') && options.githubApiBase) {
        const query = new URL(url).searchParams;
        assert.equal(query.get('name'), new URL(spec.pollUrl).hostname);
        return Response.json({
          Status: 0, Answer: query.get('type') === 'A' ? [{ type: 1, data: '1.1.1.1' }] : [],
        });
      }
      if (kimi) {
        assert.equal(headers.get('x-msh-platform'), 'kimi_code_cli');
        assert.equal(headers.get('x-msh-version'), '4.0.52');
        assert.equal(headers.get('x-msh-device-name'), 'Unknown');
        assert.equal(headers.get('x-msh-device-model'), 'linux x86_64');
        assert.equal(headers.get('x-msh-os-version'), 'linux');
        assert.match(headers.get('x-msh-device-id'), /^[a-f0-9]{32}$/);
      }
      if (url === spec.startUrl) {
        assert.equal(init.method, 'POST');
        if (codex) {
          assert.equal(headers.get('content-type'), 'application/json');
          assert.deepEqual(payload, { client_id: spec.clientId });
          return Response.json({ device_auth_id: deviceCode, user_code: 'PAGE-WISE' });
        }
        assert.equal(headers.get('accept'), 'application/json');
        assert.equal(headers.get('content-type'), 'application/x-www-form-urlencoded');
        const expected = { client_id: spec.clientId };
        if (spec.scope) expected.scope = spec.scope;
        if (kimi) deviceId = headers.get('x-msh-device-id');
        if (qwen) {
          challenge = form.code_challenge;
          assert.match(challenge, /^[\w-]{43}$/);
          expected.code_challenge = challenge;
          expected.code_challenge_method = 'S256';
        }
        assert.deepEqual(form, expected);
        return Response.json({
          device_code: deviceCode, user_code: 'PAGE-WISE', expires_in: 600, interval: 5,
          verification_uri: kimi ? new URL(spec.verificationUri).origin + '/activate' : spec.verificationUri,
          ...(kimi ? { verification_uri_complete: spec.verificationUri } : {}),
        });
      }
      if (url === spec.pollUrl) {
        assert.equal(init.method, 'POST');
        if (codex) {
          assert.equal(headers.get('content-type'), 'application/json');
          assert.deepEqual(payload, { device_auth_id: deviceCode, user_code: 'PAGE-WISE' });
        } else {
          assert.equal(headers.get('content-type'), 'application/x-www-form-urlencoded');
          const expected = { client_id: spec.clientId, device_code: deviceCode, grant_type: GRANT };
          if (github) assert.equal(headers.get('accept'), 'application/json');
          if (kimi) assert.equal(headers.get('x-msh-device-id'), deviceId);
          if (qwen) {
            assert.match(form.code_verifier, /^[\w-]{43}$/);
            assert.equal(createHash('sha256').update(form.code_verifier).digest('base64url'), challenge);
            expected.code_verifier = form.code_verifier;
          }
          assert.deepEqual(form, expected);
        }
        if (options.onPoll) await options.onPoll();
        if (reply !== 'success') {
          if (codex && reply === 'authorization_pending') return new Response(null, { status: 403 });
          if (codex && reply === 'not_found') return new Response(null, { status: 404 });
          if (codex && reply === 'expired_token') return new Response(null, { status: 410 });
          return Response.json({ error: reply, error_description: deviceCode }, { status: github ? 200 : 400 });
        }
        if (codex) return Response.json({ authorization_code: exchangeCode, code_verifier: exchangeVerifier });
        if (github) return Response.json({ access_token: githubToken });
        if (qwen) return Response.json({ ...grant, resource_url: options.resourceUrl ?? 'api.qwen.ai' });
        return Response.json(grant);
      }
      if (codex && url === 'https://auth.openai.com/oauth/token') {
        assert.equal(init.method, 'POST');
        assert.deepEqual(form, {
          grant_type: 'authorization_code', code: exchangeCode, code_verifier: exchangeVerifier,
          redirect_uri: 'https://auth.openai.com/deviceauth/callback', client_id: spec.clientId,
        });
        return Response.json({ ...grant, id_token: idToken });
      }
      if (github) {
        const api = options.githubApiBase ?? 'https://api.github.com';
        assert.equal(headers.get('authorization'), 'token ' + githubToken);
        assert.equal(headers.get('user-agent'), 'GitHubCopilotChat/0.38.2');
        assert.equal(init.method ?? 'GET', 'GET');
        if (url === api + '/user') {
          return options.noGitHubLogin ? new Response(null, { status: 503 }) : Response.json({ login: 'octocat' });
        }
        assert.equal(url, api + '/copilot_internal/v2/token');
        assert.equal(headers.get('editor-version'), 'vscode/1.110.1');
        assert.equal(headers.get('editor-plugin-version'), 'copilot-chat/0.38.2');
        return Response.json({
          token: accessToken, expires_at: NOW / 1000 + 3600, endpoints: { api: options.copilotEndpoint ?? spec.base },
        });
      }
      assert.fail('Unexpected upstream request: ' + url);
    },
  };
}

for (const spec of providers) {
  test(spec.provider + ' authorizes, backs off, isolates owners, and stores a redacted encrypted profile', async (t) => {
    const mock = upstream(spec);
    const f = fixture(t, mock.fetch);
    const start = async () => responseJson(await f.start(spec.provider, { region: spec.region }));
    const initial = await start();
    const { flowId, expiresIn } = initial;
    assert.match(flowId, /^[\w-]{36}$/);
    assert.deepEqual(initial, {
      flowId, provider: spec.provider, userCode: 'PAGE-WISE', verificationUri: spec.verificationUri,
      expiresIn: spec.provider === 'openai_codex' ? 900 : 600, interval: 5,
    });

    const awaiting = (interval) => ({ status: 'pending', interval });
    const startCalls = mock.calls.length;
    assert.deepEqual(await responseJson(await f.poll(flowId, NOW + 5_000, { owner: 'bob' })), MISSING);
    assert.deepEqual(await responseJson(await f.poll(flowId, NOW + 4_999)), awaiting(5));
    assert.equal(mock.calls.length, startCalls);
    assert.deepEqual(await responseJson(await f.poll(flowId, NOW + 5_000)), awaiting(5));
    assert.equal(mock.calls.length, startCalls + 1);

    let pollAt = NOW + 10_000;
    if (spec.provider === 'openai_codex') {
      mock.reply = 'not_found';
      assert.deepEqual(await responseJson(await f.poll(flowId, pollAt)), awaiting(5));
      pollAt += 5_000;
    }
    mock.reply = 'slow_down';
    assert.deepEqual(await responseJson(await f.poll(flowId, pollAt)), awaiting(10));
    const backedOffCalls = mock.calls.length;
    mock.reply = 'success';
    assert.deepEqual(await responseJson(await f.poll(flowId, pollAt + 9_999)), awaiting(10));
    assert.equal(mock.calls.length, backedOffCalls);

    const connected = await responseJson(await f.poll(flowId, pollAt + 10_000));
    assert.equal(connected.status, 'connected');
    assert.equal(connected.vault.activeProfileId, spec.id);
    const { profile } = connected;
    assert.deepEqual(profile, {
      name: spec.name, base: spec.base, protocol: spec.protocol, presetId: spec.presetId,
      model: spec.models[0], models: spec.models, vision: false, visionModels: [], endpointVersion: 2,
      revision: profile.revision, authType: 'oauth', accountLabel: spec.accountLabel, oauthProvider: spec.provider,
      ...(spec.authStyle ? { authStyle: spec.authStyle } : {}),
    });
    assert.deepEqual(connected.vault.profiles, [{ id: spec.id, ...profile }]);
    const raw = new TextDecoder().decode(f.bucket.objects.get(profilePath(OWNER)).bytes);
    assert.equal(JSON.parse(raw).enc, 'aes-256-gcm-v1');
    for (const secret of mock.expectedSecrets) {
      assert.ok(!raw.includes(secret));
      assert.ok(!JSON.stringify(connected).includes(secret));
      assert.ok(!JSON.stringify(initial).includes(secret));
    }
    const vault = await loadVault(f.bucket, OWNER, VAULT_SECRETS);
    const saved = vault.profiles[0];
    assert.equal(saved.key, mock.accessToken);
    assert.deepEqual(saved.oauth, {
      provider: spec.provider,
      ...(spec.provider === 'github_copilot'
        ? { githubToken: mock.githubToken, githubDomain: 'github.com', expiresAt: NOW + 3_600_000 }
        : { refreshToken: mock.refreshToken, expiresAt: pollAt + 10_000 + 3_600_000 }),
      ...(spec.provider === 'xai' ? { tokenEndpoint: spec.pollUrl } : {}),
      ...(spec.provider === 'kimi' ? { region: spec.region, deviceId: mock.deviceId } : {}),
      ...(spec.provider === 'openai_codex' ? { accountId: 'workspace-example' } : {}),
    });
    const completionCalls = mock.calls.length;
    assert.deepEqual(await responseJson(await f.poll(flowId, pollAt + 60_000)), MISSING);
    assert.equal(mock.calls.length, completionCalls);

    const elapsed = await start();
    const beforeExpiry = mock.calls.length;
    assert.deepEqual(await responseJson(await f.poll(elapsed.flowId, NOW + expiresIn * 1000)),
      { status: 'expired', error: '授权码已过期，请重新获取。' });
    assert.deepEqual(await responseJson(await f.poll(elapsed.flowId, NOW + expiresIn * 1000)), MISSING);
    assert.equal(mock.calls.length, beforeExpiry);

    const denied = await start();
    mock.reply = 'access_denied';
    const deniedResponse = await responseJson(await f.poll(denied.flowId, NOW + 5_000));
    assert.equal(deniedResponse.status, 'denied');
    assert.ok(!JSON.stringify(deniedResponse).includes(mock.expectedSecrets[3]));
    assert.deepEqual(await responseJson(await f.poll(denied.flowId, NOW + 10_000)), MISSING);

    const revoked = await start();
    mock.reply = 'expired_token';
    assert.equal((await responseJson(await f.poll(revoked.flowId, NOW + 5_000))).status, 'expired');
    assert.deepEqual(await responseJson(await f.poll(revoked.flowId, NOW + 10_000)), MISSING);
  });
}

test('GitHub Enterprise uses its own endpoints and client ID and falls back to a validated base', async (t) => {
  const domain = 'github.example.com';
  const spec = {
    ...providers[0], startUrl: 'https://' + domain + '/login/device/code',
    pollUrl: 'https://' + domain + '/login/oauth/access_token',
    clientId: 'Ov23li8tweQw6odWQebz',
  };
  const mock = upstream(spec, {
    githubApiBase: 'https://' + domain + '/api/v3', noGitHubLogin: true, copilotEndpoint: 'https://127.0.0.1',
  });
  const f = fixture(t, mock.fetch);
  const { flowId } = await responseJson(await f.start(spec.provider, { githubDomain: ' HTTPS://GITHUB.EXAMPLE.COM/ ' }));
  mock.reply = 'success';
  const { profile } = await responseJson(await f.poll(flowId, NOW + 5_000));
  assert.equal(profile.base, 'https://copilot-api.' + domain);
  assert.equal(profile.accountLabel, 'GitHub Copilot');
  assert.equal((await loadVault(f.bucket, OWNER, VAULT_SECRETS)).oauth.githubDomain, domain);
});

test('start rejects private GitHub names and xAI discovery URLs with foreign authority', async (t) => {
  let calls = 0;
  const f = fixture(t, async () => { calls++; });
  for (const githubDomain of ['localhost', 'svc.local', 'svc.internal', '192.0.2.1', 'git.example.com:443', 'git.example.com@github.com']) {
    await responseJson(await f.start('github_copilot', { githubDomain }), 400);
  }
  assert.equal(calls, 0);
  await responseJson(await f.start('github_copilot', {
    githubDomain: 'github.example.com',
    fetchImpl: async (url, init) => {
      checkFetchOptions(init);
      assert.equal(new URL(url).hostname, 'cloudflare-dns.com');
      calls++;
      return Response.json({ Status: 0, Answer: [{ type: 1, data: '127.0.0.1' }] });
    },
  }), 502);
  assert.equal(calls, 2);
  for (const tokenEndpoint of ['http://auth.x.ai/token', 'https://auth.x.ai:443/token',
    'https://auth.x.ai:8443/token', 'https://@auth.x.ai/token', 'https://auth.x.ai.evil.com/token']) {
    let discovery = 0;
    await responseJson(await f.start('xai', {
      fetchImpl: async (url, init) => {
        checkFetchOptions(init);
        assert.equal(url, 'https://auth.x.ai/.well-known/openid-configuration');
        discovery++;
        return Response.json({
          issuer: 'https://auth.x.ai', token_endpoint: tokenEndpoint,
          device_authorization_endpoint: 'https://auth.x.ai/device',
        });
      },
    }), 502);
    assert.equal(discovery, 1);
  }
  await responseJson(await f.start('qwen', {
    fetchImpl: async () => Response.json({
      device_code: 'private', user_code: 'PUBLIC', verification_uri: 'http://chat.qwen.ai/device', expires_in: 600,
    }),
  }), 502);
});

test('starting a new flow purges expired flows for that owner', async (t) => {
  const mock = upstream(providers[4]);
  const f = fixture(t, mock.fetch);
  const { flowId } = await responseJson(await f.start('qwen'));
  const bob = await responseJson(await f.start('qwen', { owner: 'bob' }));
  await responseJson(await f.start('qwen', { now: NOW + 600_000 }));
  assert.deepEqual(await responseJson(await f.poll(flowId, NOW + 600_000)), MISSING);
  assert.deepEqual(await responseJson(await f.poll(bob.flowId, NOW + 600_000, { owner: 'bob' })),
    { status: 'expired', error: '授权码已过期，请重新获取。' });
});

test('Kimi defaults to mainland China and a timeout extends the interval', async (t) => {
  const spec = {
    ...providers[2],
    startUrl: 'https://auth.kimi.com/api/oauth/device_authorization',
    pollUrl: 'https://auth.kimi.com/api/oauth/token',
    verificationUri: 'https://auth.kimi.com/activate?user_code=PAGE-WISE',
  };
  let timeouts = true;
  const mock = upstream(spec, { onPoll: () => {
    if (timeouts) throw new DOMException('private transport error', 'TimeoutError');
  } });
  const f = fixture(t, mock.fetch);
  const { flowId } = await responseJson(await f.start('kimi'));
  await responseJson(await f.poll(flowId, NOW + 5_000), 502);
  assert.deepEqual(await responseJson(await f.poll(flowId, NOW + 14_999)), { status: 'pending', interval: 10 });
  timeouts = false;
  mock.reply = 'success';
  const { profile } = await responseJson(await f.poll(flowId, NOW + 15_000));
  assert.equal(profile.name, 'Kimi (OAuth)');
  assert.equal(profile.base, 'https://api.kimi.com/coding/v1');
  assert.equal((await loadVault(f.bucket, OWNER, VAULT_SECRETS)).oauth.region, 'cn');
});

test('concurrent polls cannot repeat an in-flight grant or replay it during the vault write', async (t) => {
  const { promise: entered, resolve: enter } = Promise.withResolvers();
  const { promise: waiting, resolve: finish } = Promise.withResolvers();
  const mock = upstream(providers[4], { onPoll: async () => { enter(); await waiting; } });
  const f = fixture(t, mock.fetch);
  const { flowId } = await responseJson(await f.start('qwen'));
  await responseJson(await f.poll(flowId, NOW + 5_000, { vaultSecrets: [' '] }), 503);
  assert.equal(mock.calls.length, 1);
  mock.reply = 'success';
  const { promise: writing, resolve: write } = Promise.withResolvers();
  const { promise: committed, resolve: commit } = Promise.withResolvers();
  const put = f.bucket.put.bind(f.bucket);
  f.bucket.put = async (...args) => {
    write();
    await committed;
    return put(...args);
  };
  const first = f.poll(flowId, NOW + 5_000);
  try {
    await entered;
    assert.deepEqual(await responseJson(await f.poll(flowId, NOW + 10_000)), { status: 'pending', interval: 5 });
    assert.equal(mock.calls.length, 2);
    finish();
    await writing;
    assert.deepEqual(await responseJson(await f.poll(flowId, NOW + 15_000)), MISSING);
    assert.equal(mock.calls.length, 2);
  } finally {
    finish();
    commit();
  }
  assert.equal((await responseJson(await first)).status, 'connected');
});

function existingProfile(id, model) {
  return {
    id, model, models: [model, 'another-model'], name: 'Existing configuration',
    base: 'https://api.example.com/v1', protocol: 'chat', revision: 'old-revision', vision: false,
    key: 'old-private-token',
  };
}

test('reauthorization retries conditional R2 writes and preserves models even at the profile limit', async (t) => {
  const mock = upstream(providers[4], { resourceUrl: 'http://127.0.0.1:8080' });
  const f = fixture(t, mock.fetch);
  const other = Array.from({ length: MAX_VAULT_PROFILES - 1 }, (_, index) => existingProfile('other-' + index, 'old'));
  const vault = buildVault([...other, existingProfile('qwen-oauth', 'custom-qwen-model')], other[0].id);
  await f.bucket.put(profilePath(OWNER), await encodeVaultBytes(vault, VAULT_SECRETS));
  f.bucket.conflicts = 2;
  const { flowId } = await responseJson(await f.start('qwen'));
  mock.reply = 'success';
  const { profile, vault: saved } = await responseJson(await f.poll(flowId, NOW + 5_000));
  assert.equal(f.bucket.putAttempts, 4);
  assert.equal(profile.model, 'custom-qwen-model');
  assert.deepEqual(profile.models, ['custom-qwen-model', 'another-model']);
  assert.equal(profile.base, 'https://portal.qwen.ai/v1');
  assert.equal(saved.profiles.length, MAX_VAULT_PROFILES);
  assert.deepEqual(saved.profiles.slice(0, other.length).map((item) => item.id), other.map((item) => item.id));
  assert.ok(!JSON.stringify(saved).includes('old-private-token'));
});

test('a new provider cannot overwrite a full vault and repeated ETag conflicts consume the flow', async (t) => {
  const mock = upstream(providers[4]);
  const f = fixture(t, mock.fetch);
  const full = Array.from({ length: MAX_VAULT_PROFILES }, (_, index) => existingProfile('other-' + index, 'old'));
  const key = profilePath(OWNER);
  await f.bucket.put(key, await encodeVaultBytes(buildVault(full, full[0].id), VAULT_SECRETS));
  const before = f.bucket.objects.get(key);
  const { flowId } = await responseJson(await f.start('qwen'));
  mock.reply = 'success';
  await responseJson(await f.poll(flowId, NOW + 5_000), 409);
  assert.strictEqual(f.bucket.objects.get(key), before);
  assert.equal(f.bucket.putAttempts, 1);
  assert.deepEqual(await responseJson(await f.poll(flowId, NOW + 10_000)), MISSING);

  f.bucket.objects.delete(key);
  f.bucket.conflicts = 3;
  const retry = await responseJson(await f.start('qwen'));
  await responseJson(await f.poll(retry.flowId, NOW + 5_000), 409);
  assert.equal(f.bucket.putAttempts, 4);
  assert.equal(f.bucket.objects.size, 0);
  assert.deepEqual(await responseJson(await f.poll(retry.flowId, NOW + 10_000)), MISSING);
});
