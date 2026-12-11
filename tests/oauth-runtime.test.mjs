import assert from 'node:assert/strict';
import test from 'node:test';
import {askPersonal, buildVault, loadVault, PersonalError, personalModels, profilePath} from '../server/personal-api.ts';
import {ensureFreshOAuthProfile} from '../server/oauth-refresh.ts';
import {handleStudy} from '../server/study-service.ts';
import {decodeVaultBytes, encodeVaultBytes} from '../server/vault-crypto.ts';

const now = 1_800_000_000_000;
const owner = 'oauth/runtime';
const vaultSecrets = ['runtime-test-encryption-key'];
const question = {question:'解释这个概念',history:[],memories:[]};
const verify = async () => {};

function oauthProfile(provider, base, protocol = 'chat', oauth = {}) {
  return {
    id:provider, name:provider, base, protocol, model:'fixture-model',
    endpointVersion:2, vision:false, revision:'existing-client-revision', key:'old-access',
    authType:'oauth', oauth:{provider, refreshToken:'old-refresh', expiresAt:now, ...oauth},
  };
}

async function fixture(profile, profiles = [profile], active = profile.id) {
  let bytes = await encodeVaultBytes(buildVault(profiles, active), vaultSecrets);
  let version = 1;
  const bucket = {
    async get(path) {
      assert.equal(path, profilePath(owner));
      const snapshot = bytes.slice();
      return {etag:String(version), arrayBuffer:async () => snapshot.buffer};
    },
    async put(path, next, options) {
      assert.equal(path, profilePath(owner));
      if (options?.onlyIf?.etagMatches !== String(version)) return null;
      bytes = next.slice();
      return {etag:String(++version)};
    },
  };
  return {
    bucket,
    read:() => decodeVaultBytes(bytes, vaultSecrets),
    refresh:(fetchImpl, oauthEnv) => ensureFreshOAuthProfile({
      profile, profileId:profile.id, bucket, owner, vaultSecrets, fetchImpl, oauthEnv, now,
    }),
  };
}

function checkRefreshRequest(init) {
  assert.equal(init.redirect, 'error');
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal instanceof AbortSignal);
}

test('Copilot exchanges the GitHub token and calls runtime endpoints at the root with editor headers', async () => {
  const profile = oauthProfile('github_copilot','https://api.githubcopilot.com','chat',{githubToken:'github-access'});
  const {refresh, read} = await fixture(profile);
  const editor = {
    'Editor-Version':'vscode/1.110.1',
    'Editor-Plugin-Version':'copilot-chat/0.38.2',
    'User-Agent':'GitHubCopilotChat/0.38.2',
  };
  const refreshed = await refresh(async (url, init) => {
    assert.equal(url, 'https://api.github.com/copilot_internal/v2/token');
    assert.equal(init.method, 'GET');
    checkRefreshRequest(init);
    assert.deepEqual(init.headers, {...editor, Authorization:'token github-access', Accept:'application/json'});
    return Response.json({
      token:'copilot-access', expires_at:1_800_003_600, endpoints:{api:'https://api.individual.githubcopilot.com/'},
    });
  });
  const paths = [];
  const runtime = async (url, init) => {
    paths.push(url);
    assert.deepEqual(init.headers, {
      ...editor, Authorization:'Bearer copilot-access', 'Copilot-Integration-Id':'vscode-chat',
      'X-GitHub-Api-Version':'2025-10-01', 'Openai-Intent':'conversation-agent',
      'X-Initiator':'user', 'X-Interaction-Type':'conversation-agent', 'Content-Type':'application/json',
    });
    if (init.method === 'GET') return Response.json({data:[{id:'fixture-model'}]});
    return Response.json({choices:[{message:{content:'Copilot answer'},finish_reason:'stop'}]});
  };
  assert.equal(await askPersonal(refreshed, question, runtime, verify), 'Copilot answer');
  assert.deepEqual(await personalModels(refreshed, runtime, verify), ['fixture-model']);
  assert.deepEqual(paths, [
    'https://api.individual.githubcopilot.com/chat/completions',
    'https://api.individual.githubcopilot.com/models',
  ]);
  const {raw, wasEncrypted} = await read();
  assert.equal(wasEncrypted, true);
  assert.equal(raw.base, 'https://api.individual.githubcopilot.com');
  assert.equal(raw.oauth.expiresAt, now + 3_600_000);
});

function completed(text) {
  return {status:'completed', output:[{type:'message', content:[{type:'output_text', text}]}]};
}

function sse(...events) {
  const bytes = new TextEncoder().encode(events.map(
    event => `event: ${event.type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`,
  ).join(''));
  const body = new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.subarray(i, i + 7));
      controller.close();
    },
  });
  return new Response(body, {headers:{'Content-Type':'text/event-stream; charset=utf-8'}});
}

test('Codex refresh persists the rotated token without changing the client revision', async () => {
  const profile = oauthProfile('openai_codex','https://chatgpt.com/backend-api/codex','anthropic',{accountId:'account-456'});
  const {bucket, refresh, read} = await fixture(profile);
  const refreshed = await refresh(async (url, init) => {
    assert.equal(url, 'https://auth.openai.com/oauth/token');
    assert.equal(init.method, 'POST');
    checkRefreshRequest(init);
    assert.equal(init.headers['Content-Type'], 'application/x-www-form-urlencoded');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(init.body)), {
      grant_type:'refresh_token', refresh_token:'old-refresh',
      client_id:'app_EMoamEEZ73f0CkXaXp7hrann', scope:'openid profile email',
    });
    return Response.json({access_token:'codex-access', refresh_token:'codex-rotated', expires_in:3600});
  });
  assert.equal(refreshed.revision, profile.revision);
  const {raw, wasEncrypted} = await read();
  assert.equal(wasEncrypted, true);
  assert.equal(raw.revision, profile.revision);
  assert.equal(raw.profiles[0].revision, profile.revision);
  assert.equal(raw.profiles[0].key, 'codex-access');
  assert.equal(raw.profiles[0].oauth.refreshToken, 'codex-rotated');
  assert.equal(raw.profiles[0].oauth.expiresAt, now + 3_600_000);
  assert.equal((await loadVault(bucket, owner, vaultSecrets)).oauth.accountId, 'account-456');

  const input = {...question,modelTask:{instructions:'Follow these instructions', input:'Model task input',tokenBudget:1200}};
  const ask = response => askPersonal(refreshed, input, async (url, init) => {
    assert.equal(url, 'https://chatgpt.com/backend-api/codex/responses');
    assert.equal(init.method, 'POST');
    assert.deepEqual(init.headers, {
      Authorization:'Bearer codex-access', originator:'codex_cli_rs', version:'0.169.0',
      Accept:'text/event-stream', 'ChatGPT-Account-Id':'account-456', 'Content-Type':'application/json',
    });
    const body = JSON.parse(init.body);
    assert.equal(body.stream, true);
    assert.equal(body.store, false);
    assert.equal(body.instructions, 'Follow these instructions');
    assert.deepEqual(body.input, [{role:'user', content:'Model task input'}]);
    assert.equal('max_output_tokens' in body, false);
    return response;
  }, verify);
  assert.equal(await ask(sse(
    {type:'response.output_text.delta', delta:'解'},
    {type:'response.output_text.delta', delta:'释'},
    {type:'response.completed', response:{status:'completed'}},
  )), '解释');
  assert.equal(await ask(sse(
    {type:'response.output_text.delta', delta:'Partial'},
    {type:'response.completed', response:completed('Full answer')},
  )), 'Full answer');
  assert.equal(await ask(sse({type:'response.completed', response:completed('Final only')})), 'Final only');
  assert.equal(await ask(Response.json(completed('JSON answer'))), 'JSON answer');
  await assert.rejects(ask(sse(
    {type:'response.output_text.delta', delta:'Partial'},
    {type:'response.incomplete', response:{status:'incomplete'}},
  )), /未收到完整讲解/);
  await assert.rejects(ask(new Response(' '.repeat(2_000_001), {
    headers:{'Content-Type':'text/event-stream'},
  })), /服务商回复过大/);
});

test('enterprise Copilot exchanges on its GitHub host and only uses allowed API endpoints', async () => {
  const profile = oauthProfile('github_copilot','https://api.githubcopilot.com','responses',{
    githubToken:'enterprise-github-token', githubDomain:'github.example.com',
  });
  for (const [api, expected] of [
    ['https://copilot-api.github.example.com', 'https://copilot-api.github.example.com'],
    ['https://api.githubcopilot.com.example.com', 'https://api.githubcopilot.com'],
    ['http://api.githubcopilot.com', 'https://api.githubcopilot.com'],
    ['https://api.githubcopilot.com:444', 'https://api.githubcopilot.com'],
  ]) {
    const {refresh} = await fixture(profile);
    const refreshed = await refresh(async (url, init) => {
      assert.equal(url, 'https://github.example.com/api/v3/copilot_internal/v2/token');
      assert.equal(init.headers.Authorization, 'token enterprise-github-token');
      return Response.json({token:'enterprise-access', expires_at:1_800_003_600, endpoints:{api}});
    });
    await askPersonal(refreshed, question, async url => {
      assert.equal(url, expected+'/responses');
      return Response.json(completed('Copilot response'));
    }, verify);
  }
});

const anthropicAnswer = {content:[{type:'text',text:'Answer'}],stop_reason:'end_turn'};
const chatAnswer = {choices:[{message:{content:'Answer'}, finish_reason:'stop'}]};
const geminiAnswer = {candidates:[{content:{parts:[{text:'Answer'}]}, finishReason:'STOP'}]};
const vendors = [
  {
    name:'xAI', profile:oauthProfile('xai','https://api.x.ai/v1','responses',{tokenEndpoint:'https://auth.x.ai/oauth2/token'}),
    tokenUrl:'https://auth.x.ai/oauth2/token', clientId:'b1a00492-073a-47ea-816f-4c329264a828',
    modelUrl:'https://api.x.ai/v1/responses', reply:completed('Answer'),
  },
  {
    name:'Kimi CN', profile:oauthProfile('kimi','https://api.kimi.com/coding/v1','anthropic',{region:'cn',deviceId:'device-cn'}),
    tokenUrl:'https://auth.kimi.com/api/oauth/token', clientId:'17e5f671-d194-4dfb-9706-5516cb48c098',
    modelUrl:'https://api.kimi.com/coding/v1/messages', reply:anthropicAnswer, runtimeHeaders:{'anthropic-version':'2023-06-01'},
  },
  {
    name:'Kimi Global', profile:oauthProfile('kimi','https://api.kimi.ai/coding/v1','chat',{region:'intl',deviceId:'device-intl'}),
    tokenUrl:'https://auth.kimi.ai/api/oauth/token', clientId:'17e5f671-d194-4dfb-9706-5516cb48c098',
    modelUrl:'https://api.kimi.ai/coding/v1/chat/completions', reply:chatAnswer,
  },
  {
    name:'Qwen', profile:oauthProfile('qwen','https://portal.qwen.ai/v1'),
    tokenUrl:'https://chat.qwen.ai/api/v1/oauth2/token', clientId:'f0304373b74a44d2b584a3fb70ca9e56',
    modelUrl:'https://portal.qwen.ai/v1/chat/completions', reply:chatAnswer,
  },
  {
    name:'Gemini', profile:oauthProfile('google_gemini','https://generativelanguage.googleapis.com','gemini'),
    tokenUrl:'https://oauth2.googleapis.com/token', clientId:'gemini-id', clientSecret:'gemini-secret',
    oauthEnv:{GEMINI_OAUTH_CLIENT_ID:'gemini-id',GEMINI_OAUTH_CLIENT_SECRET:'gemini-secret',GOOGLE_CLIENT_ID:'other-id',GOOGLE_CLIENT_SECRET:'other-secret'},
    modelUrl:'https://generativelanguage.googleapis.com/v1beta/models/fixture-model:generateContent', reply:geminiAnswer,
  },
  {
    name:'Gemini with Google bindings', profile:oauthProfile('google_gemini','https://generativelanguage.googleapis.com','gemini'),
    tokenUrl:'https://oauth2.googleapis.com/token', clientId:'google-id', clientSecret:'google-secret',
    oauthEnv:{GOOGLE_CLIENT_ID:'google-id',GOOGLE_CLIENT_SECRET:'google-secret'},
    modelUrl:'https://generativelanguage.googleapis.com/v1beta/models/fixture-model:generateContent', reply:geminiAnswer,
  },
  {
    name:'Claude', profile:oauthProfile('anthropic_claude','https://api.anthropic.com','anthropic'),
    tokenUrl:'https://console.anthropic.com/v1/oauth/token', clientId:'9d1c250a-e61b-44d9-88ed-5944d1962f5e', json:true,
    modelUrl:'https://api.anthropic.com/v1/messages', reply:anthropicAnswer,
    runtimeHeaders:{'anthropic-version':'2023-06-01','anthropic-beta':'oauth-2025-04-20'},
  },
];

for (const vendor of vendors) {
  test(`${vendor.name} refreshes and sends the provider runtime credentials`, async () => {
    const {profile} = vendor;
    const {refresh, read} = await fixture(profile);
    const kimiHeaders = profile.oauth.provider==='kimi'?{
      Accept:'application/json', 'User-Agent':'cc-switch/4.0.52', 'X-Msh-Platform':'kimi_code_cli',
      'X-Msh-Version':'4.0.52', 'X-Msh-Device-Id':profile.oauth.deviceId,
      'X-Msh-Device-Name':((process.env.COMPUTERNAME??process.env.HOSTNAME??'').replace(/[^\x20-\x7e]/g,'').slice(0,128)||'Unknown'),
      'X-Msh-Device-Model':process.platform+' '+({x64:'x86_64',arm64:'aarch64'}[process.arch]??process.arch),
      'X-Msh-Os-Version':process.platform,
    }:{};
    const refreshed = await refresh(async (url, init) => {
      assert.equal(url, vendor.tokenUrl);
      assert.equal(init.method, 'POST');
      checkRefreshRequest(init);
      assert.deepEqual(init.headers, {
        'Content-Type':vendor.json?'application/json':'application/x-www-form-urlencoded',
        ...kimiHeaders,
      });
      const body = vendor.json?JSON.parse(init.body):Object.fromEntries(new URLSearchParams(init.body));
      assert.deepEqual(body, {
        grant_type:'refresh_token', refresh_token:'old-refresh', client_id:vendor.clientId,
        ...(vendor.clientSecret?{client_secret:vendor.clientSecret}:{}),
      });
      return Response.json({
        access_token:'new-access', expires_in:'900',
        ...(profile.oauth.provider==='google_gemini'?{}:{refresh_token:'new-refresh'}),
      });
    }, vendor.oauthEnv);
    await askPersonal(refreshed, question, async (url, init) => {
      assert.equal(url, vendor.modelUrl);
      assert.deepEqual(init.headers, {
        Authorization:'Bearer new-access', 'Content-Type':'application/json', ...kimiHeaders, ...vendor.runtimeHeaders,
      });
      return Response.json(vendor.reply);
    }, verify);
    const {raw, wasEncrypted} = await read();
    assert.equal(wasEncrypted, true);
    assert.equal(raw.oauth.expiresAt, now + 900_000);
    assert.equal(raw.oauth.refreshToken, profile.oauth.provider==='google_gemini'?'old-refresh':'new-refresh');
  });
}

test('fresh, static, and manual profiles stay unchanged without reading the vault or fetching', async () => {
  const fresh = oauthProfile('qwen','https://portal.qwen.ai/v1','chat',{expiresAt:now + 60_001});
  for (const profile of [
    fresh, {...fresh,authType:'api_key'}, {...fresh,oauth:undefined},
    oauthProfile('openrouter','https://openrouter.ai/api/v1'),
    oauthProfile('deepseek','https://api.deepseek.com/v1'),
  ]) {
    const fail = () => assert.fail('used R2 or upstream');
    assert.equal(await ensureFreshOAuthProfile({profile,profileId:profile.id,owner,bucket:{get:fail},fetchImpl:fail,now}),profile);
  }
});

test('401 and 400 invalid_grant require reauthorization without changing stored credentials', async () => {
  for (const status of [400, 401]) {
    const profile = oauthProfile('qwen','https://portal.qwen.ai/v1');
    const {refresh, read} = await fixture(profile);
    await assert.rejects(refresh(async () => Response.json({error:'invalid_grant'}, {status})), error => {
      assert.ok(error instanceof PersonalError);
      assert.equal(error.status, 401);
      assert.equal(error.message, 'OAuth 登录令牌已失效，请在「模型来源」中重新授权。');
      return true;
    });
    assert.equal((await read()).raw.key, 'old-access');
  }
});

test('rejects untrusted xAI refresh URLs before sending credentials', async () => {
  for (const tokenEndpoint of [
    'http://auth.x.ai/oauth2/token', 'https://auth.x.ai.evil.example/token',
    'https://auth.x.ai:444/token', 'https://user@auth.x.ai/token',
  ]) {
    const profile = oauthProfile('xai','https://api.x.ai/v1','responses',{tokenEndpoint});
    const {refresh} = await fixture(profile);
    let requests = 0;
    await assert.rejects(refresh(async () => {requests++;}), /xAI 授权端点无效/);
    assert.equal(requests, 0);
  }
});

test('ETag retry keeps concurrent vault changes and sends a rotating token only once', async () => {
  const profile = oauthProfile('qwen','https://portal.qwen.ai/v1');
  const other = {...profile, id:'other-profile', model:'other-model', key:'other-key'};
  const {bucket, refresh, read} = await fixture(profile,[profile,other]);
  const put = bucket.put;
  let writes = 0;
  bucket.put = async (...args) => {
    if (++writes===1) {
      const newer = await encodeVaultBytes(buildVault([profile,{...other,name:'updated concurrently'}],other.id),vaultSecrets);
      await put(profilePath(owner), newer, {onlyIf:{etagMatches:'1'}});
    }
    return put(...args);
  };
  let requests = 0;
  const refreshed = await refresh(async () => {
    requests++;
    return Response.json({access_token:'new-access', refresh_token:'new-refresh', expires_in:900});
  });
  assert.equal(requests, 1);
  assert.equal(writes, 2);
  assert.equal(refreshed.revision, profile.revision);
  const {raw} = await read();
  assert.equal(raw.activeProfileId, other.id);
  assert.equal(raw.key, other.key);
  assert.equal(raw.profiles[1].name, 'updated concurrently');
  assert.equal(raw.profiles[0].oauth.refreshToken, 'new-refresh');
});

test('a losing refresh uses a newer token saved by a concurrent request', async () => {
  const profile = oauthProfile('qwen','https://portal.qwen.ai/v1');
  const {bucket,refresh} = await fixture(profile);
  const winner = {...profile,key:'winner-key',oauth:{...profile.oauth,refreshToken:'winner-refresh',expiresAt:now+900_000}};
  const refreshed = await refresh(async () => {
    const encoded = await encodeVaultBytes(buildVault([winner],profile.id),vaultSecrets);
    await bucket.put(profilePath(owner), encoded, {onlyIf:{etagMatches:'1'}});
    return Response.json({error:'invalid_grant'}, {status:400});
  });
  assert.equal(refreshed.key,'winner-key');
  assert.equal(refreshed.oauth.refreshToken,'winner-refresh');
});

function settingsRequest(action, fields, ctx) {
  const path = action?['personal-api',action]:['personal-api'];
  return handleStudy(new Request('https://reader.example/api/study/'+path.join('/'),{
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(fields),
  }),path,{db:{},owner,vaultSecrets,...ctx});
}

for (const action of ['models','probe','vision']) {
  test(`study provider settings refresh the requested OAuth profile before ${action}`, async t => {
    const profile = oauthProfile('google_gemini','https://generativelanguage.googleapis.com','gemini',{expiresAt:1});
    const active = {...profile,id:'other',key:'other-key'};
    const {bucket, read} = await fixture(profile,[active,profile],active.id);
    const fields = {profileId:profile.id, revision:profile.revision, model:profile.model, base:profile.base, protocol:profile.protocol, kind:'model'};
    const ctx = {bucket,oauthEnv:{GOOGLE_CLIENT_ID:'route-id',GOOGLE_CLIENT_SECRET:'route-secret'}};
    let exchanges = 0;
    let checks = 0;
    const fetchStub = t.mock.method(globalThis,'fetch',async (url, init) => {
      const endpoint = new URL(url);
      if (endpoint.hostname==='cloudflare-dns.com') {
        return Response.json({Status:0,Answer:endpoint.searchParams.get('type')==='A'?[{type:1,data:'8.8.8.8'}]:[]});
      }
      if (endpoint.hostname==='oauth2.googleapis.com') {
        exchanges++;
        const fields = new URLSearchParams(init.body);
        assert.equal(fields.get('client_id'),'route-id');
        assert.equal(fields.get('client_secret'),'route-secret');
        return Response.json({access_token:'refreshed-settings-key', refresh_token:'rotated-settings-key', expires_in:600});
      }
      checks++;
      assert.equal(endpoint.href,'https://generativelanguage.googleapis.com/v1beta/models');
      assert.equal(init.headers.Authorization,'Bearer refreshed-settings-key');
      return Response.json({models:[{name:'models/fixture-model',supportedGenerationMethods:['generateContent']}]});
    });
    const checkProfile = p => {
      checks++;
      assert.equal(p.key,'refreshed-settings-key');
      assert.equal(p.oauth.refreshToken,'rotated-settings-key');
      assert.equal(p.authType,'oauth');
    };
    const response = await settingsRequest(action,fields,{
      ...ctx, diagnose:async p => {checkProfile(p);return {ok:true};},
      probe:async p => {checkProfile(p);return true;},
    });
    assert.equal(response.status,200);
    assert.equal(exchanges,1);
    assert.equal(checks,1);
    const {raw,wasEncrypted} = await read();
    assert.equal(wasEncrypted,true);
    assert.equal(raw.activeProfileId,active.id);
    assert.equal(raw.profiles[1].revision,profile.revision);
    assert.equal(raw.profiles[1].key,'refreshed-settings-key');
    assert.equal(raw.profiles[1].vision,action==='vision');
    if (action==='models') assert.deepEqual(await response.json(),{models:['fixture-model']});
    fetchStub.mock.restore();

    if (action!=='vision') return;
    const saved = await settingsRequest('',fields,{...ctx,probe:async p => {
      checkProfile(p);
      return true;
    }});
    assert.equal(saved.status,200);
    const savedProfile = (await saved.json()).profile;
    assert.equal(savedProfile.oauthProvider,'google_gemini');
    assert.equal((await read()).raw.oauth.refreshToken,'rotated-settings-key');
    const manual = await settingsRequest('',{...fields,revision:savedProfile.revision,key:'manual-key'},{
      ...ctx,probe:async p => {assert.equal(p.oauth,undefined);return false;},
    });
    assert.equal(manual.status,200);
    const converted = (await read()).raw;
    assert.equal(converted.key,'manual-key');
    assert.equal(converted.authType,undefined);
    assert.equal(converted.oauth,undefined);
  });
}

test('the study API returns 401 when the active personal profile needs reauthorization', async t => {
  const profile = oauthProfile('qwen','https://portal.qwen.ai/v1','chat',{expiresAt:1});
  const {bucket} = await fixture(profile);
  let exchanges = 0;
  t.mock.method(globalThis,'fetch',async url => {
    assert.equal(url,'https://chat.qwen.ai/api/v1/oauth2/token');
    exchanges++;
    return Response.json({error:'invalid_grant'},{status:400});
  });
  const db = { prepare: () => ({ run: async () => ({ success: true }), bind: () => ({ run: async () => ({ success: true }) }) }) };
  const path = ['memory','index'];
  const response = await handleStudy(new Request('https://reader.example/api/study/memory/index',{
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({source:'personal',revision:profile.revision,model:profile.model,course:'Example course'}),
  }),path,{db,bucket,owner,vaultSecrets});
  assert.equal(exchanges,1);
  assert.equal(response.status,401);
  assert.deepEqual(await response.json(),{error:'OAuth 登录令牌已失效，请在「模型来源」中重新授权。'});
});
