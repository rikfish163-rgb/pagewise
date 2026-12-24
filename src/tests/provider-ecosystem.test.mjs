import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  PROVIDER_PRESETS,
  DEV_ALLOWED_PROVIDER_HOSTS,
  findPresetForBase,
} from '../lib/provider-presets.ts';
import {
  profileFrom,
  askPersonal,
  checkRuntimeEndpoint,
  loadProfile,
  loadVault,
  normalizeVault,
  publicVault,
  profilePath,
} from '../server/personal-api.ts';
import { decodeVaultBytes } from '../server/vault-crypto.ts';
import { handleProviderSettings } from '../server/provider-settings.ts';

const vaultSecrets = ['provider-ecosystem-fixture'];

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) {
      return { url: 'data:text/javascript,export {};', shortCircuit:true };
    }
    return next(specifier, context);
  },
});
register();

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
    vaultSecrets,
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

  const remote=PROVIDER_PRESETS.filter(p=>p.id!=='custom');
  assert.ok(remote.length>=50);
  for(const p of remote){
    assert.equal(new URL(p.websiteUrl).protocol,'https:');
    assert.ok(p.suggestedModels.length);
    assert.ok(['chat','responses','anthropic','gemini'].includes(p.protocol));
  }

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
  const {raw:rawStored,wasEncrypted} = await decodeVaultBytes(bucket.store.get(profilePath(owner)).bytes,vaultSecrets);
  assert.equal(wasEncrypted,true);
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
  assert.equal((await loadProfile(bucket, owner, vaultSecrets)).key, 'sk-legacy-secret-1111');

  // 4. Reveal specific non-active profile key using its own profileId + revision
  const deepseekProfile = activated.data.profiles.find((p) => p.id === deepseekId);
  const revealed = await callSettings(bucket, owner, 'reveal', 'POST', {
    profileId: deepseekId,
    revision: deepseekProfile.revision,
  });
  assert.equal(revealed.status, 200);
  assert.equal(revealed.data.key, 'sk-deepseek-secret-2222');

  // 5. Delete active profile promotes next remaining profile cleanly
  const afterDelete = await callSettings(bucket, owner, 'profiles/default', 'DELETE');
  assert.equal(afterDelete.status, 200);
  assert.equal(afterDelete.data.profiles.length, 1);
  assert.notEqual(afterDelete.data.activeProfileId, 'default');

  // Verify normalizeVault handles null/empty gracefully
  assert.equal(normalizeVault(null), null);
});

test('provider editor exposes cloud categories without loopback options', () => {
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

test('preset search includes suggested model IDs alongside vendor names',async()=>{
 const {matchesProviderQuery}=await import('../lib/provider-presets.ts');
 const preset=PROVIDER_PRESETS.find(p=>p.id==='openai');
 assert.ok(matchesProviderQuery(preset,'OpenAI  GPT-5.4-MINI'));
 assert.equal(matchesProviderQuery(preset,'OpenAI absent-model'),false);
});

test('deleting the last profile and clearing the vault use the read ETag',async()=>{
 for(const path of ['profiles/default','']){
  const bucket=memoryBucket(),owner='concurrent';
  const create=key=>callSettings(bucket,owner,'','POST',{createNew:true,key,base:'https://api.openai.com',model:'a',protocol:'chat'});
  await create('first');
  const put=bucket.put;
  bucket.put=async(...args)=>{
   bucket.put=put;
   assert.equal((await create('second')).status,200);
   return put(...args);
  };
  assert.equal((await callSettings(bucket,owner,path,'DELETE')).status,409);
  assert.equal((await callSettings(bucket,owner,'')).data.profiles.length,2);
  assert.equal((await callSettings(bucket,owner,'','DELETE')).status,200);
  assert.equal(await loadVault(bucket,owner,vaultSecrets),null);
  assert.equal((await create('third')).data.profiles.length,1);
 }
});

test('vision uncertainty preserves confirmed results per model, including on edit',async()=>{
 const bucket=memoryBucket(),owner='visual';
 const body={key:'first',base:'https://api.openai.com',model:'a',models:['a','b'],protocol:'chat'};
 const post=async(path,data,value)=>(await callSettings(bucket,owner,path,'POST',data,{probe:async()=>value})).data;
 const {profile}=await post('',body,true);
 const revision=profile.revision;
 const unknown=await post('vision',{revision},null);
 assert.equal(unknown.visionProbe,'unknown');
 assert.deepEqual(unknown.profile.visionModels,['a']);
 const failed=await post('vision',{revision,model:'b'},false);
 assert.deepEqual(failed.profile.unsupportedVisionModels,['b']);
 const edited=await post('',{...body,revision,name:'new name',key:''},null);
 assert.equal(edited.profile.vision,true);
 assert.deepEqual(edited.profile.unsupportedVisionModels,['b']);
 const changed=await post('',{...body,revision:edited.profile.revision,key:'new'},null);
 assert.deepEqual(changed.profile.visionModels,[]);
 assert.equal(changed.profile.unsupportedVisionModels,undefined);
});
