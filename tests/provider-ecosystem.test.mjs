import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  PROVIDER_PRESETS,
  LOCAL_GATEWAY_PRESETS,
  DEV_ALLOWED_PROVIDER_HOSTS,
  findPresetForBase,
} from '../lib/provider-presets.ts';
import { parseCcSwitchConfig, maskApiKey } from '../lib/cc-switch-import.ts';
import {
  profileFrom,
  askPersonal,
  checkRuntimeEndpoint,
  loadProfile,
  loadVault,
  normalizeVault,
  publicVault,
  profilePath,
  MAX_VAULT_PROFILES,
} from '../server/personal-api.ts';
import { handleProviderSettings } from '../server/provider-settings.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) {
      return { url: 'data:text/javascript,export {};', shortCircuit:true };
    }
    return next(specifier, context);
  },
});
register();

const {
  localAnswer,
  localModelTask,
  discoverLocalModels,
  normalizeLocalBase,
} = await import('../components/LocalGateway.tsx');
const GatewayExports = await import('../components/LocalGateway.tsx');
const { PersonalApiEditor } = await import('../components/PersonalApi.tsx');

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

async function callSettings(bucket, owner, subPath, method = 'GET', body, overrides = {}) {
  const path = ['personal-api', ...(subPath ? subPath.split('/').filter(Boolean) : [])];
  const url = `https://pagewise.test/api/study/${path.join('/')}`;
  const req = new Request(url, {
    method,
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const res = await handleProviderSettings(req, path, {
    bucket,
    owner,
    probe: overrides.probe ?? (async () => false),
    diagnose: overrides.diagnose,
    send: overrides.send, verify: overrides.verify,
  });
  return { status: res.status, data: await res.json(), headers: res.headers };
}

test('curated provider presets cover all major global, Chinese Coding/Token Plans, and dev allowlist', () => {
  const ids = PROVIDER_PRESETS.map((p) => p.id);
  for (const required of [
    'openai',
    'anthropic',
    'gemini',
    'deepseek',
    'kimi',
    'qwen',
    'glm',
    'doubao',
    'minimax',
    'siliconflow',
    'openrouter',
    'custom',
  ]) {
    assert.ok(ids.includes(required), `missing preset: ${required}`);
  }

  // Every non-custom preset and variant hostname must be in DEV_ALLOWED_PROVIDER_HOSTS and pass checkRuntimeEndpoint in dev mode
  for (const preset of PROVIDER_PRESETS) {
    if (preset.id === 'custom') continue;
    const urls = [preset.base, ...(preset.variants ?? []).map((v) => v.base)];
    for (const base of urls) {
      const host = new URL(base).hostname;
      assert.ok(DEV_ALLOWED_PROVIDER_HOSTS.includes(host), `host missing from dev allowlist: ${host}`);
      const p = profileFrom({
        name: preset.name,
        base,
        protocol: preset.protocol,
        model: preset.suggestedModels[0],
        key: 'sk-test-valid-key',
      });
      assert.doesNotThrow(() => checkRuntimeEndpoint(p, 'http://localhost:3000/api/study/personal-api'));
    }
  }

  // Unknown host still rejected on http:// dev preview
  const customProfile = profileFrom({
    name: 'Private Relay',
    base: 'https://unknown-relay.example.com/v1',
    protocol: 'chat',
    model: 'my-model',
    key: 'sk-test-valid-key',
  });
  assert.throws(() => checkRuntimeEndpoint(customProfile, 'http://localhost:3000/api/study/personal-api'), /本机预览/);

  // Preset matching helper recognizes Coding Plan endpoints
  assert.equal(findPresetForBase('https://api.kimi.com/coding/v1')?.id, 'kimi');
  assert.equal(findPresetForBase('https://coding.dashscope.aliyuncs.com/apps/anthropic/v1')?.id, 'qwen');
  assert.equal(findPresetForBase('https://api.z.ai/api/coding/paas/v4')?.id, 'glm');
  assert.equal(findPresetForBase('https://api.minimax.io/anthropic/v1')?.id, 'minimax');

  assert.deepEqual(LOCAL_GATEWAY_PRESETS, []);
  const remote=PROVIDER_PRESETS.filter(p=>p.id!=='custom');
  assert.ok(remote.length>=50);
  for(const p of remote){
    assert.equal(new URL(p.websiteUrl).protocol,'https:');
    assert.ok(p.suggestedModels.length);
    assert.ok(['chat','responses','anthropic','gemini'].includes(p.protocol));
  }

});

test('CC-Switch importer parses format (a) config.json with multi-app providers and routes loopback vs remote safely', () => {
  const configJson = JSON.stringify({
    claude: {
      providers: {
        'kimi-code': {
          id: 'kimi-code',
          name: 'Kimi Coding',
          appType: 'claude',
          meta: { apiFormat: 'anthropic_messages' },
          settingsConfig: {
            env: {
              ANTHROPIC_BASE_URL: 'https://api.kimi.com/coding',
              ANTHROPIC_AUTH_TOKEN: 'sk-kimi-1234567890abcd',
              ANTHROPIC_MODEL: 'kimi-k2.5',
            },
          },
        },
        'local-cc': {
          id: 'local-cc',
          name: 'CC-Switch Local Claude',
          appType: 'claude',
          settingsConfig: {
            env: {
              ANTHROPIC_BASE_URL: 'http://127.0.0.1:15721',
              ANTHROPIC_AUTH_TOKEN: '',
              ANTHROPIC_MODEL: 'claude-sonnet-4-5',
            },
          },
        },
      },
    },
    codex: {
      providers: [
        {
          id: 'openai-codex',
          name: 'OpenAI Codex',
          appType: 'codex',
          settingsConfig: {
            auth: { OPENAI_API_KEY: 'sk-proj-abcdefgh1234' },
            config: 'model = "gpt-5.4"\nbase_url = "https://api.openai.com/v1"\nwire_api = "responses"\n',
          },
        },
      ],
    },
    gemini: {
      providers: [
        {
          id: 'gemini-main',
          name: 'Gemini Main',
          appType: 'gemini',
          settingsConfig: {
            env: {
              GEMINI_API_KEY: 'AIzaSyTestKey123456789',
              GOOGLE_GEMINI_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta',
              GEMINI_MODEL: 'gemini-2.5-pro',
            },
          },
        },
      ],
    },
  });

  const result = parseCcSwitchConfig(configJson);
  assert.equal(result.skipped.length, 0);
  assert.equal(result.remoteProfiles.length, 3);
  assert.equal(result.localGateways.length, 1);

  const kimi = result.remoteProfiles.find((p) => p.id === 'kimi-code');
  assert.equal(kimi.protocol, 'anthropic');
  assert.equal(kimi.authStyle, 'bearer');
  assert.equal(kimi.base, 'https://api.kimi.com/coding/v1');
  assert.equal(kimi.maskedKey, 'sk-••••abcd');
  assert.equal(kimi.presetId, 'kimi');

  const codex = result.remoteProfiles.find((p) => p.id === 'openai-codex');
  assert.equal(codex.protocol, 'responses');
  assert.equal(codex.model, 'gpt-5.4');

  const gemini = result.remoteProfiles.find((p) => p.id === 'gemini-main');
  assert.equal(gemini.protocol, 'gemini');
  assert.equal(gemini.model, 'gemini-2.5-pro');

  // Loopback NEVER goes to remoteProfiles
  assert.equal(result.localGateways[0].base, 'http://127.0.0.1:15721/v1');
  assert.equal(result.localGateways[0].protocol, 'anthropic');
  assert.equal(result.localGateways[0].authStyle, 'none');
});

test('CC-Switch importer parses format (b) SQLite .sql backup export with escaped quotes safely', () => {
  const claudeSettings = JSON.stringify({
    env: {
      ANTHROPIC_BASE_URL: 'https://api.deepseek.com/anthropic',
      ANTHROPIC_API_KEY: 'sk-ds-9876543210wxyz',
      ANTHROPIC_MODEL: 'deepseek-chat',
    },
  }).replace(/'/g, "''");

  const localSettings = JSON.stringify({
    auth: { OPENAI_API_KEY: 'local-secret' },
    config: 'base_url = "http://localhost:3425/v1"\nmodel = "gpt-5.4-mini"\nwire_api = "responses"',
  }).replace(/'/g, "''");

  const sql = `
-- CC-Switch v4 SQLite Backup
BEGIN TRANSACTION;
INSERT INTO "providers" (id, app_type, name, settings_config, website_url, category, meta, is_current)
VALUES
  ('ds-1', 'claude', 'DeepSeek''s Anthropic', '${claudeSettings}', 'https://deepseek.com', 'third_party', '{"apiFormat":"anthropic"}', 1),
  ('loopback-1', 'codex', 'Loopback', '${localSettings}', NULL, 'third_party', '{"apiFormat":"openai_responses"}', 0);
COMMIT;
`;

  const result = parseCcSwitchConfig(sql);
  assert.equal(result.skipped.length, 0);
  assert.equal(result.remoteProfiles.length, 1);
  assert.equal(result.remoteProfiles[0].name, "DeepSeek's Anthropic");
  assert.equal(result.remoteProfiles[0].base, 'https://api.deepseek.com/anthropic/v1');
  assert.equal(result.remoteProfiles[0].authStyle, 'x-api-key');
  assert.equal(result.remoteProfiles[0].maskedKey, 'sk-••••wxyz');
  assert.equal(result.localGateways.length, 1);
  assert.equal(result.localGateways[0].base, 'http://localhost:3425/v1');
  assert.equal(result.localGateways[0].protocol, 'responses');
});

test('CC-Switch importer parses format (c) native live configs (Claude, Codex auth+toml, Gemini)', () => {
  // Claude ~/.claude/settings.json
  const claudeRes = parseCcSwitchConfig(
    JSON.stringify({
      env: {
        ANTHROPIC_BASE_URL: 'https://coding.dashscope.aliyuncs.com/apps/anthropic/v1/messages',
        ANTHROPIC_AUTH_TOKEN: 'sk-sp-112233445566',
        ANTHROPIC_DEFAULT_SONNET_MODEL: 'qwen3-coder-plus',
      },
    }),
  );
  assert.equal(claudeRes.remoteProfiles.length, 1);
  assert.equal(claudeRes.remoteProfiles[0].sourceFormat, 'claude-settings');
  assert.equal(claudeRes.remoteProfiles[0].base, 'https://coding.dashscope.aliyuncs.com/apps/anthropic/v1');
  assert.equal(claudeRes.remoteProfiles[0].model, 'qwen3-coder-plus');
  assert.equal(claudeRes.remoteProfiles[0].authStyle, 'bearer');

  // Codex combined auth.json + config.toml
  const codexRes = parseCcSwitchConfig(`
{"OPENAI_API_KEY": "sk-codex-99887766"}
model = "glm-4.7"
model_provider = "zhipu"
[model_providers.zhipu]
base_url = "https://open.bigmodel.cn/api/coding/paas/v4"
wire_api = "chat"
`);
  assert.equal(codexRes.remoteProfiles.length, 1);
  assert.equal(codexRes.remoteProfiles[0].sourceFormat, 'codex');
  assert.equal(codexRes.remoteProfiles[0].protocol, 'chat');
  assert.equal(codexRes.remoteProfiles[0].base, 'https://open.bigmodel.cn/api/coding/paas/v4');
  assert.equal(codexRes.remoteProfiles[0].model, 'glm-4.7');

  // Gemini native env JSON
  const geminiRes = parseCcSwitchConfig(
    JSON.stringify({
      env: {
        GEMINI_API_KEY: 'AIzaSyNativeGeminiKey0011',
        GEMINI_MODEL: 'gemini-2.5-flash',
      },
    }),
  );
  assert.equal(geminiRes.remoteProfiles.length, 1);
  assert.equal(geminiRes.remoteProfiles[0].sourceFormat, 'gemini');
  assert.equal(geminiRes.remoteProfiles[0].protocol, 'gemini');
  assert.equal(geminiRes.remoteProfiles[0].base, 'https://generativelanguage.googleapis.com/v1beta');
});

test('CC-Switch importer parses format (d) ccswitch:// deep link URL and rejects SSRF / private / oversized inputs', () => {
  const deepLink =
    'ccswitch://v1/import?resource=provider&app=claude&name=MiniMax%20Token&endpoint=https%3A%2F%2Fapi.minimax.io%2Fanthropic%2Fv1%2Chttps%3A%2F%2Fbackup.example.com&apiKey=sk-mm-abcdef1234&model=MiniMax-M2.5';
  const ok = parseCcSwitchConfig(deepLink);
  assert.equal(ok.remoteProfiles.length, 1);
  assert.equal(ok.remoteProfiles[0].name, 'MiniMax Token');
  assert.equal(ok.remoteProfiles[0].base, 'https://api.minimax.io/anthropic/v1');
  assert.equal(ok.remoteProfiles[0].protocol, 'anthropic');
  assert.equal(ok.remoteProfiles[0].authStyle, 'bearer');
  assert.equal(ok.remoteProfiles[0].maskedKey, 'sk-••••1234');

  // SSRF / Private LAN / HTTP / Missing Key entries are skipped cleanly with Chinese reasons
  const unsafeJson = JSON.stringify([
    {
      name: 'Private IP',
      settingsConfig: { env: { ANTHROPIC_BASE_URL: 'https://169.254.169.254/latest', ANTHROPIC_API_KEY: 'sk-1234567890' } },
    },
    {
      name: 'LAN Host',
      settingsConfig: { env: { ANTHROPIC_BASE_URL: 'https://router.local/v1', ANTHROPIC_API_KEY: 'sk-1234567890' } },
    },
    {
      name: 'Plain HTTP Remote',
      settingsConfig: { env: { ANTHROPIC_BASE_URL: 'http://api.openai.com/v1', ANTHROPIC_API_KEY: 'sk-1234567890' } },
    },
    {
      name: 'Missing Key',
      settingsConfig: { env: { ANTHROPIC_BASE_URL: 'https://api.anthropic.com/v1' } },
    },
  ]);
  const rejected = parseCcSwitchConfig(unsafeJson);
  assert.equal(rejected.remoteProfiles.length, 0);
  assert.equal(rejected.localGateways.length, 0);
  assert.equal(rejected.skipped.length, 4);
  assert.ok(rejected.skipped.every((entry) => entry.reason.length > 4));

  // Oversized payload > 512 KiB rejected
  const oversized = parseCcSwitchConfig('x'.repeat(512 * 1024 + 10));
  assert.equal(oversized.remoteProfiles.length, 0);
  assert.equal(oversized.skipped.length, 1);
  assert.match(oversized.skipped[0].reason, /512 KiB/);

  // Key masking never reveals middle characters
  assert.equal(maskApiKey('sk-secret-value-9876'), 'sk-••••9876');
  assert.equal(maskApiKey('short'), '••••');
});

test('authStyle controls Anthropic Bearer vs x-api-key while default keeps exact legacy behavior', async () => {
  const q = { question: 'hi', history: [], memories: [] };

  // Bearer under Anthropic (Kimi Coding Plan)
  const kimi = profileFrom({
    base: 'https://api.kimi.com/coding/v1',
    protocol: 'anthropic',
    authStyle: 'bearer',
    model: 'kimi-k2.5',
    key: 'sk-kimi-token',
  });
  await askPersonal(
    kimi,
    q,
    async (url, req) => {
      assert.equal(url, 'https://api.kimi.com/coding/v1/messages');
      assert.equal(req.headers.Authorization, 'Bearer sk-kimi-token');
      assert.equal(req.headers['x-api-key'], undefined);
      assert.equal(req.headers['anthropic-version'], '2023-06-01');
      return Response.json({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' });
    },
    async () => {},
  );

  // Explicit x-api-key overrides anyrouter.top default Bearer
  const anyrouterKey = profileFrom({
    base: 'https://anyrouter.top',
    protocol: 'anthropic',
    authStyle: 'x-api-key',
    model: 'claude-sonnet-4-5',
    key: 'sk-any-key',
  });
  await askPersonal(
    anyrouterKey,
    q,
    async (_url, req) => {
      assert.equal(req.headers['x-api-key'], 'sk-any-key');
      assert.equal(req.headers.Authorization, undefined);
      return Response.json({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' });
    },
    async () => {},
  );
});

test('multi-profile R2 vault supports backward-compat upgrade, CRUD, zero-token batch import, and secret redaction', async () => {
  const bucket = memoryBucket();
  const owner = 'alice';

  // 1. Seed a legacy single-profile R2 object and verify backward-compatible upgrade
  const legacy = {
    name: 'Legacy OpenAI',
    base: 'https://api.openai.com/v1',
    model: 'gpt-5.4',
    models: ['gpt-5.4'],
    protocol: 'responses',
    vision: true,
    visionModels: ['gpt-5.4'],
    endpointVersion: 2,
    revision: 'legacy-rev-1',
    key: 'sk-legacy-secret-1111',
  };
  await bucket.put(profilePath(owner), JSON.stringify(legacy));

  const loadedLegacy = await loadProfile(bucket, owner);
  assert.equal(loadedLegacy.base, legacy.base);
  assert.equal(loadedLegacy.key, legacy.key);
  assert.equal(loadedLegacy.revision, 'legacy-rev-1');

  const vaultLegacy = await loadVault(bucket, owner);
  assert.equal(vaultLegacy.schemaVersion, 3);
  assert.equal(vaultLegacy.profiles.length, 1);
  assert.equal(vaultLegacy.activeProfileId, 'default');
  assert.ok(!JSON.stringify(publicVault(vaultLegacy)).includes('sk-legacy-secret-1111'));

  // 2. Create a 2nd profile using createNew: true
  let probeCalls = 0;
  const created = await callSettings(
    bucket,
    owner,
    '',
    'POST',
    {
      createNew: true,
      revision: 'legacy-rev-1',
      name: 'DeepSeek V3',
      base: 'https://api.deepseek.com/v1',
      protocol: 'chat',
      model: 'deepseek-chat',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      key: 'sk-deepseek-secret-2222',
      presetId: 'deepseek',
    },
    { probe: async () => { probeCalls++; return false; } },
  );
  assert.equal(created.status, 200);
  assert.equal(probeCalls, 1);
  assert.equal(created.data.profiles.length, 2);
  assert.equal(created.data.profile.name, 'DeepSeek V3');
  assert.ok(!JSON.stringify(created.data).includes('sk-deepseek-secret-2222'));
  assert.ok(!JSON.stringify(created.data).includes('sk-legacy-secret-1111'));

  // Top-level R2 JSON mirrors active profile for backward compatibility
  const rawStored = JSON.parse(new TextDecoder().decode(bucket.store.get(profilePath(owner)).bytes));
  assert.equal(rawStored.schemaVersion, 3);
  assert.equal(rawStored.base, 'https://api.deepseek.com/v1');
  assert.equal(rawStored.model, 'deepseek-chat');

  // 3. Activate legacy profile without probing or re-entering key
  const deepseekId = created.data.activeProfileId;
  const activated = await callSettings(
    bucket,
    owner,
    'activate',
    'POST',
    { profileId: 'default', revision: created.data.profile.revision },
    { probe: async () => { throw Error('activate must not probe'); } },
  );
  assert.equal(activated.status, 200);
  assert.equal(activated.data.activeProfileId, 'default');
  assert.equal(activated.data.profile.name, 'Legacy OpenAI');
  assert.equal((await loadProfile(bucket, owner)).key, 'sk-legacy-secret-1111');

  // 4. Reveal specific non-active profile key using its own profileId + revision
  const deepseekProfile = activated.data.profiles.find((p) => p.id === deepseekId);
  const revealed = await callSettings(bucket, owner, 'reveal', 'POST', {
    profileId: deepseekId,
    revision: deepseekProfile.revision,
  });
  assert.equal(revealed.status, 200);
  assert.equal(revealed.data.key, 'sk-deepseek-secret-2222');

  // 5. Batch import via POST /import skips vision probing (0 tokens) & enforces SSRF rejection
  const imported = await callSettings(
    bucket,
    owner,
    'import',
    'POST',
    {
      activateFirst: false,
      profiles: [
        {
          id: 'kimi-import',
          name: 'Kimi Coding',
          base: 'https://api.kimi.com/coding/v1',
          protocol: 'anthropic',
          authStyle: 'bearer',
          model: 'kimi-k2.5',
          models: ['kimi-k2.5'],
          key: 'sk-kimi-secret-3333',
          presetId: 'kimi',
        },
      ],
    },
    { probe: async () => { throw Error('batch import must not run vision probe'); } },
  );
  assert.equal(imported.status, 200);
  assert.equal(imported.data.importedCount, 1);
  assert.equal(imported.data.profiles.length, 3);
  assert.equal(imported.data.activeProfileId, 'default');
  assert.ok(!JSON.stringify(imported.data).includes('sk-kimi-secret-3333'));

  // Reject loopback/SSRF in POST /import
  await assert.rejects(
    callSettings(bucket, owner, 'import', 'POST', {
      profiles: [
        {
          name: 'Loopback',
          base: 'http://127.0.0.1:15721/v1',
          protocol: 'chat',
          model: 'gpt-5.4',
          key: 'sk-local',
        },
      ],
    }),
    /公网 HTTPS/,
  );

  // Reject exceeding 20-profile vault cap
  const tooMany = Array.from({ length: MAX_VAULT_PROFILES + 1 }, (_, i) => ({
    name: `P${i}`,
    base: 'https://api.openai.com/v1',
    protocol: 'chat',
    model: 'gpt-5.4',
    key: `sk-key-${i}`,
  }));
  await assert.rejects(callSettings(bucket, owner, 'import', 'POST', { profiles: tooMany }), /20/);

  // 6. Delete active profile promotes next remaining profile cleanly
  const afterDelete = await callSettings(bucket, owner, 'profiles/default', 'DELETE');
  assert.equal(afterDelete.status, 200);
  assert.equal(afterDelete.data.profiles.length, 2);
  assert.notEqual(afterDelete.data.activeProfileId, 'default');

  // Verify normalizeVault handles null/empty gracefully
  assert.equal(normalizeVault(null), null);
});

test('LocalGateway enforces loopback-only, supports responses/chat/anthropic protocols, optional key, and gateway helper exports', async () => {
  // Reject non-loopback hosts
  for (const bad of ['https://api.openai.com/v1', 'http://192.168.1.2:15721/v1', 'http://evil.com:3425/v1']) {
    assert.throws(() => normalizeLocalBase(bad), /本机回环/);
  }
  assert.equal(normalizeLocalBase('http://127.0.0.1:15721'), 'http://127.0.0.1:15721/v1');
  assert.equal(normalizeLocalBase('http://[::1]:15721/v1/messages'), 'http://[::1]:15721/v1');

  // OpenAI Chat over CC-Switch without API key
  const chatReply = await localAnswer(
    {
      base: 'http://127.0.0.1:15721',
      key: '',
      model: 'deepseek-chat',
      models: ['deepseek-chat'],
      protocol: 'chat',
      authStyle: 'none',
    },
    '什么是混叠？',
    '采样定理',
    undefined,
    [],
    { doc: [], course: [] },
    undefined,
    async (url, req) => {
      assert.equal(url, 'http://127.0.0.1:15721/v1/chat/completions');
      assert.equal(req.headers.Authorization, undefined);
      assert.equal(req.headers['x-api-key'], undefined);
      return Response.json({ choices: [{ message: { content: '高频折返到低频。' } }] });
    },
  );
  assert.equal(chatReply, '高频折返到低频。');

  // Anthropic Messages over CC-Switch via localModelTask
  const anthropicReply = await localModelTask(
    {
      base: 'http://127.0.0.1:15721/v1',
      key: 'local-cc-token',
      model: 'claude-sonnet-4-5',
      models: ['claude-sonnet-4-5'],
      protocol: 'anthropic',
      authStyle: 'x-api-key',
    },
    { instructions: '输出 JSON', input: '{"topic":"采样"}', tokenBudget: 800 },
    async (url, req) => {
      assert.equal(url, 'http://127.0.0.1:15721/v1/messages');
      assert.equal(req.headers['x-api-key'], 'local-cc-token');
      assert.equal(req.headers['anthropic-version'], '2023-06-01');
      assert.equal(req.headers['anthropic-dangerous-direct-browser-access'], 'true');
      return Response.json({ content: [{ type: 'text', text: '{"ok":true}' }] });
    },
  );
  assert.equal(anthropicReply, '{"ok":true}');

  // Model discovery
  const models = await discoverLocalModels(
    { base: 'http://localhost:3425/v1', key: 'k', protocol: 'responses', authStyle: 'bearer' },
    async (url, req) => {
      assert.equal(url, 'http://localhost:3425/v1/models');
      assert.equal(req.headers.Authorization, 'Bearer k');
      return Response.json({ data: [{ id: 'gpt-5.4' }, { id: 'claude-sonnet-4-5' }] });
    },
  );
  assert.deepEqual(models, ['gpt-5.4', 'claude-sonnet-4-5']);

  // LocalGateway exposes every helper the workspace consumes
  for (const name of ['localAnswer', 'localMemoryTask', 'localModelTask', 'MagpieModelPicker']) {
    assert.equal(typeof GatewayExports[name], 'function');
  }

  const editorHtml = renderToStaticMarkup(
    React.createElement(PersonalApiEditor, { profile: null, onSave() {}, onProfileChange() {}, onRemove() {} }),
  );
  assert.doesNotMatch(editorHtml,/magpie|本地网关|127\.0\.0\.1/i);
  assert.ok(editorHtml.includes('Kimi / Moonshot'));
  assert.ok(editorHtml.includes('通义千问 / DashScope'));
  assert.ok(editorHtml.includes('智谱 GLM'));
  assert.ok(editorHtml.includes('账号登录'));
  assert.ok(editorHtml.includes('模型厂商'));
  assert.ok(editorHtml.includes('第三方平台'));
  assert.ok(editorHtml.includes('云服务商'));
  assert.ok(editorHtml.includes('自定义配置'));
});

test('CC-Switch importer normalizes hyphenated openai-responses / anthropic-messages / openai-chat for both remote and local gateways', () => {
  const payload = JSON.stringify({
    providers: [
      {
        id: 'local-codex',
        name: 'Local CC-Switch Proxy',
        baseUrl: 'http://127.0.0.1:15721/v1',
        protocol: 'openai-responses',
        apiKey: 'local-key',
        model: 'gpt-5.4',
      },
      {
        id: 'remote-codex',
        name: 'Remote OpenAI Responses',
        baseUrl: 'https://api.openai.com/v1',
        protocol: 'openai-responses',
        apiKey: 'sk-remote-resp-123456',
        model: 'gpt-5.4',
      },
      {
        id: 'remote-anthropic',
        name: 'Remote Anthropic Hyphen',
        baseUrl: 'https://api.anthropic.com/v1',
        apiFormat: 'anthropic-messages',
        apiKey: 'sk-ant-hyphen-123456',
        model: 'claude-sonnet-4-5',
      },
      {
        id: 'remote-chat',
        name: 'Remote OpenAI Chat Hyphen',
        baseUrl: 'https://api.deepseek.com/v1',
        protocol: 'openai-chat',
        apiKey: 'sk-ds-hyphen-123456',
        model: 'deepseek-chat',
      },
    ],
  });

  const result = parseCcSwitchConfig(payload);
  assert.equal(result.skipped.length, 0);
  assert.equal(result.localGateways.length, 1);
  assert.equal(result.localGateways[0].protocol, 'responses');
  assert.equal(result.localGateways[0].base, 'http://127.0.0.1:15721/v1');
  assert.equal(result.localGateways[0].model, 'gpt-5.4');

  assert.equal(result.remoteProfiles.length, 3);
  assert.equal(result.remoteProfiles.find((p) => p.id === 'remote-codex')?.protocol, 'responses');
  assert.equal(result.remoteProfiles.find((p) => p.id === 'remote-anthropic')?.protocol, 'anthropic');
  assert.equal(result.remoteProfiles.find((p) => p.id === 'remote-chat')?.protocol, 'chat');

  // Also test hyphenated wire_api in Codex TOML
  const tomlResult = parseCcSwitchConfig(`
{"OPENAI_API_KEY": "sk-toml-resp-9876"}
model = "gpt-5.4"
base_url = "http://127.0.0.1:15721/v1"
wire_api = "openai-responses"
`);
  assert.equal(tomlResult.localGateways.length, 1);
  assert.equal(tomlResult.localGateways[0].protocol, 'responses');
});

test('routing settings enforce revision, preserve credentials, and probe only the saved destination', async()=>{
 const bucket=memoryBucket(),owner='routing';
 const call=(action,body,ctx)=>callSettings(bucket,owner,action,'POST',body,ctx);
 const saved=await call('',{name:'A',key:'secret-only',model:'alias',base:'https://api.openai.com',protocol:'responses'});
 const {id:profileId,revision}=saved.data.profiles[0];
 const update={profileId,revision,modelMap:{alias:'mapped'},backupEnabled:true,failoverPriority:2};
 const changed=await call('failover',update);
 assert.equal(changed.status,200);
 assert.equal(changed.data.profile.backupEnabled,true);
 assert.equal(changed.data.profile.failoverPriority,2);
 assert.doesNotMatch(JSON.stringify(changed.data),/secret-only/);
 assert.equal((await call('failover',update)).status,409);
 const current=changed.data.profile.revision;
 assert.equal((await call('activate',{profileId,targetRevision:revision})).status,409);
 assert.equal((await call('activate',{profileId,targetRevision:current})).status,200);
 await assert.rejects(call('failover',{...update,revision:current,modelMap:{'*':'bad model'}}),/模型/);
 const result=await call('stream-check',{revision:current,profileId,base:'https://evil.example.org'},{
  verify:async h=>assert.equal(h,'api.openai.com'),
  send:async(url,init)=>{
   assert.equal(url,'https://api.openai.com/v1/responses');
   assert.equal(init.headers.Authorization,'Bearer secret-only');
   assert.equal(JSON.parse(init.body).model,'mapped');
   return new Response('data: {"type":"response.output_text.delta","delta":"OK"}\n\ndata: {"type":"response.completed"}\n\n',{headers:{'Content-Type':'text/event-stream'}});
  },
 });
 assert.equal(result.data.ok,true);
 assert.equal(result.data.profileId,profileId);
});
