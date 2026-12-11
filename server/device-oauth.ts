import {
  buildVault,
  MAX_VAULT_PROFILES,
  normalizeVault,
  profilePath,
  publicProfile,
  publicVault,
  type StoredPersonalProfile,
} from './personal-api.ts';
import { assertPublicProvider } from './public-provider.ts';
import { decodeVaultBytes, encodeVaultBytes } from './vault-crypto.ts';

const PROVIDERS = ['github_copilot', 'xai', 'kimi', 'openai_codex', 'qwen'] as const;
export type DeviceOAuthProvider = (typeof PROVIDERS)[number];

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const XAI_AUTH = 'https://auth.x.ai';
const XAI_CLIENT = 'b1a00492-073a-47ea-816f-4c329264a828';
const XAI_HEADERS = { 'User-Agent': 'pagewise-xai-oauth' };
const KIMI_CLIENT = '17e5f671-d194-4dfb-9706-5516cb48c098';
const CODEX_AUTH = 'https://auth.openai.com';
const CODEX_CLIENT = 'app_EMoamEEZ73f0CkXaXp7hrann';
const CODEX_HEADERS = { Accept: 'application/json', 'User-Agent': 'codex-cli/0.114.0' };
const QWEN_AUTH = 'https://chat.qwen.ai/api/v1/oauth2';
const QWEN_CLIENT = 'f0304373b74a44d2b584a3fb70ca9e56';
const UPSTREAM_TIMEOUT_MS = 15_000;
const POLL_LEASE_MS = 2 * UPSTREAM_TIMEOUT_MS + 5_000;
const EXPIRED = { status: 'expired', error: '授权码已过期，请重新获取。' };
const MISSING = { status: 'expired', error: '授权会话不存在或已结束，请重新获取授权码。' };

type JsonObject = Record<string, unknown>;
type Region = 'cn' | 'intl';
type Send = typeof fetch;
type FlowMeta = {
  githubDomain?: string;
  tokenEndpoint?: string;
  region?: Region;
  deviceId?: string;
  codeVerifier?: string;
  pollLeaseUntil?: number;
};
type Flow = {
  provider: DeviceOAuthProvider;
  device_code: string;
  user_code: string;
  meta_json: string;
  interval_secs: number;
  next_poll_at: number;
  expires_at: number;
};
type Grant =
  | { status: 'pending' }
  | { status: 'slow_down' }
  | { status: 'expired' }
  | { status: 'denied' }
  | { status: 'granted'; data: JsonObject };
type ProfileDetails = Omit<StoredPersonalProfile, 'authType' | 'endpointVersion' | 'revision' | 'vision' | 'visionModels'>;

function json(body: object, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function object(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {};
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function requiredText(value: unknown): string {
  const result = text(value);
  if (!result) throw new Error('Missing OAuth field');
  return result;
}

function seconds(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : /^\d+$/.test(text(value) ?? '') ? Number(value) : NaN;
  return Number.isSafeInteger(number) && number > 0 && number <= Math.floor(Number.MAX_SAFE_INTEGER / 1000)
    ? number
    : undefined;
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function isPublicHostname(host: string): boolean {
  return host.length <= 253 &&
    /^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(host) &&
    !/(?:^|\.)(?:localhost|local|internal|test|home|lan|arpa|invalid|onion)$/.test(host) &&
    host.split('.').every((label) => label.length <= 63 && !label.startsWith('-') && !label.endsWith('-'));
}

function normalizeGithubDomain(value: unknown): string | undefined {
  if (value === undefined) return 'github.com';
  const host = text(value)?.toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
  return host && isPublicHostname(host) ? host : undefined;
}

function httpsUrl(value: unknown): URL | undefined {
  const raw = text(value);
  const authority = raw && /^https:\/\/([^/?#\\]+)(?:[/?#]|$)/i.exec(raw)?.[1];
  // Check the raw authority because URL normalizes an explicit default port away.
  if (!raw || !authority || /[@:%\s]/.test(authority) || /[\\\s]/.test(raw)) return undefined;
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

function xaiEndpoint(value: unknown): string {
  const url = httpsUrl(value);
  if (!url || url.hostname !== 'auth.x.ai' || url.hash) throw new Error('Invalid xAI endpoint');
  return url.href;
}

function publicApiBase(value: unknown): string | undefined {
  const url = httpsUrl(value);
  if (!url || !isPublicHostname(url.hostname) || url.search || url.hash ||
    !/^\/[\w./~-]*$/.test(url.pathname) || url.href.length > 480) return undefined;
  return url.href.replace(/\/+$/, '');
}

function qwenBase(value: unknown): string {
  const endpoint = text(value);
  const base = endpoint && publicApiBase(endpoint.includes('://') ? endpoint : 'https://' + endpoint);
  if (!base) return 'https://portal.qwen.ai/v1';
  return new URL(base).pathname === '/' ? base + '/v1' : base;
}

function githubClient(domain: string): string {
  return domain === 'github.com' ? 'Iv1.b507a08c87ecfe98' : 'Ov23li8tweQw6odWQebz';
}

function kimiHost(region: Region): string {
  return region === 'intl' ? 'https://auth.kimi.ai' : 'https://auth.kimi.com';
}

function kimiHeaders(deviceId: string): Record<string, string> {
  return {
    'User-Agent': 'cc-switch/4.0.52',
    'X-Msh-Platform': 'kimi_code_cli',
    'X-Msh-Version': '4.0.52',
    'X-Msh-Device-Id': deviceId,
    'X-Msh-Device-Name': 'Unknown',
    'X-Msh-Device-Model': 'linux x86_64',
    'X-Msh-Os-Version': 'linux',
  };
}

function oauthFetch(fetchImpl: typeof fetch): Send {
  return (url, init) => fetchImpl(url, {
    ...init,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
}

function postForm(send: Send, url: string, fields: Record<string, string>, headers?: Record<string, string>) {
  return send(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(fields),
  });
}

function postJson(send: Send, url: string, body: object) {
  return send(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...CODEX_HEADERS },
    body: JSON.stringify(body),
  });
}

class UpstreamStatusError extends Error {
  status: number;
  constructor(status: number) {
    super(`OAuth request failed (${status})`);
    this.status = status;
  }
}

async function successJson(response: Response): Promise<JsonObject> {
  if (!response.ok) throw new UpstreamStatusError(response.status);
  return object(await response.json());
}

async function ensureFlowTable(db: D1Database): Promise<void> {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS provider_device_oauth_flows (
      flow_id TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      provider TEXT NOT NULL,
      device_code TEXT NOT NULL,
      user_code TEXT NOT NULL,
      meta_json TEXT NOT NULL,
      interval_secs INTEGER NOT NULL,
      next_poll_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
  ).run();
}

async function requestDeviceCode(
  send: Send,
  provider: DeviceOAuthProvider,
  githubDomain: string,
  region: Region,
): Promise<{ data: JsonObject; meta: FlowMeta }> {
  switch (provider) {
    case 'github_copilot': {
      if (githubDomain !== 'github.com') await assertPublicProvider(githubDomain, send);
      const data = await successJson(await postForm(send, `https://${githubDomain}/login/device/code`, {
        client_id: githubClient(githubDomain), scope: 'read:user',
      }));
      return { data, meta: { githubDomain } };
    }
    case 'xai': {
      const discovery = await successJson(await send(XAI_AUTH + '/.well-known/openid-configuration', {
        headers: XAI_HEADERS,
      }));
      if (xaiEndpoint(discovery.issuer) !== XAI_AUTH + '/') throw new Error('Invalid xAI issuer');
      const tokenEndpoint = xaiEndpoint(discovery.token_endpoint);
      const data = await successJson(await postForm(send, xaiEndpoint(discovery.device_authorization_endpoint), {
        client_id: XAI_CLIENT, scope: 'openid profile email offline_access grok-cli:access api:access',
      }, XAI_HEADERS));
      return { data, meta: { tokenEndpoint } };
    }
    case 'kimi': {
      const deviceId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, '0')).join('');
      const data = await successJson(await postForm(send, kimiHost(region) + '/api/oauth/device_authorization', {
        client_id: KIMI_CLIENT,
      }, kimiHeaders(deviceId)));
      return { data, meta: { region, deviceId } };
    }
    case 'openai_codex': {
      const data = await successJson(await postJson(send, CODEX_AUTH + '/api/accounts/deviceauth/usercode', {
        client_id: CODEX_CLIENT,
      }));
      return { data, meta: {} };
    }
    case 'qwen': {
      const codeVerifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
      const data = await successJson(await postForm(send, QWEN_AUTH + '/device/code', {
        client_id: QWEN_CLIENT,
        scope: 'openid profile email model.completion',
        code_challenge: base64Url(new Uint8Array(digest)),
        code_challenge_method: 'S256',
      }));
      return { data, meta: { codeVerifier } };
    }
  }
}

export async function startDeviceOAuth({
  provider, region, githubDomain, db, owner, fetchImpl = fetch, now = Date.now(),
}: {
  provider: unknown;
  region?: unknown;
  githubDomain?: unknown;
  db: D1Database;
  owner: string | null | undefined;
  fetchImpl?: typeof fetch;
  now?: number;
}): Promise<Response> {
  if (!owner?.trim()) return json({ error: '请先登录。' }, 401);
  const selected = PROVIDERS.find((item) => item === provider);
  if (!selected) return json({ error: '不支持此服务商的设备授权。' }, 400);
  const domain = normalizeGithubDomain(selected === 'github_copilot' ? githubDomain : undefined);
  if (!domain) return json({ error: '请输入有效的 GitHub 公网域名。' }, 400);

  let code: { deviceCode: string; userCode: string; verificationUri: string; expiresIn: number; interval: number; meta: FlowMeta };
  try {
    const { data, meta } = await requestDeviceCode(oauthFetch(fetchImpl), selected, domain, region === 'intl' ? 'intl' : 'cn');
    const codex = selected === 'openai_codex';
    const verification = codex
      ? CODEX_AUTH + '/codex/device'
      : (selected === 'kimi' ? text(data.verification_uri_complete) : undefined) ??
        text(data.verification_uri) ?? data.verification_uri_complete;
    const verificationUri = httpsUrl(verification);
    const expiresIn = seconds(data.expires_in) ?? (codex ? 900 : selected === 'kimi' ? 600 : undefined);
    if (!verificationUri || !expiresIn) throw new Error('Invalid device authorization response');
    code = {
      deviceCode: requiredText(codex ? data.device_auth_id : data.device_code),
      userCode: requiredText(data.user_code),
      verificationUri: verificationUri.href,
      expiresIn,
      interval: seconds(data.interval) ?? 5,
      meta,
    };
  } catch (error) {
    if (error instanceof UpstreamStatusError) {
      if (selected === 'openai_codex' && error.status === 403) {
        return json({
          error: 'OpenAI 拦截了当前云端节点的设备码请求（HTTP 403，Cloudflare 防护限制）。请改用 OpenAI API Key，或在「本地网关」通过 Magpie 接入。',
        }, 502);
      }
      return json({ error: `无法从服务商获取授权码（HTTP ${error.status}），请稍后重试。` }, 502);
    }
    return json({ error: '无法从服务商获取授权码，请稍后重试。' }, 502);
  }

  const { deviceCode, userCode, verificationUri, expiresIn, interval, meta } = code;
  const flowId = crypto.randomUUID();
  await ensureFlowTable(db);
  await db.batch([
    db.prepare('DELETE FROM provider_device_oauth_flows WHERE owner = ? AND expires_at <= ?').bind(owner, now),
    db.prepare(
      `INSERT INTO provider_device_oauth_flows
        (flow_id, owner, provider, device_code, user_code, meta_json, interval_secs, next_poll_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(flowId, owner, selected, deviceCode, userCode, JSON.stringify(meta), interval,
      now + interval * 1000, now + expiresIn * 1000),
  ]);
  return json({ flowId, provider: selected, userCode, verificationUri, expiresIn, interval });
}

async function requestGrant(send: Send, flow: Flow, meta: FlowMeta): Promise<Grant> {
  const fields = { grant_type: DEVICE_GRANT, device_code: flow.device_code };
  let response: Response;
  switch (flow.provider) {
    case 'github_copilot': {
      const domain = requiredText(meta.githubDomain);
      if (domain !== 'github.com') await assertPublicProvider(domain, send);
      response = await postForm(send, `https://${domain}/login/oauth/access_token`, {
        ...fields, client_id: githubClient(domain),
      });
      break;
    }
    case 'xai':
      response = await postForm(send, xaiEndpoint(meta.tokenEndpoint), { ...fields, client_id: XAI_CLIENT }, XAI_HEADERS);
      break;
    case 'kimi':
      response = await postForm(send, kimiHost(meta.region ?? 'cn') + '/api/oauth/token', {
        ...fields, client_id: KIMI_CLIENT,
      }, kimiHeaders(requiredText(meta.deviceId)));
      break;
    case 'openai_codex':
      response = await postJson(send, CODEX_AUTH + '/api/accounts/deviceauth/token', {
        device_auth_id: flow.device_code, user_code: flow.user_code,
      });
      if (response.status === 403 || response.status === 404) return { status: 'pending' };
      if (response.status === 410) return { status: 'expired' };
      break;
    case 'qwen':
      response = await postForm(send, QWEN_AUTH + '/token', {
        ...fields, client_id: QWEN_CLIENT, code_verifier: requiredText(meta.codeVerifier),
      });
      break;
  }

  const data = object(await response.json());
  switch (data.error) {
    case 'authorization_pending': return { status: 'pending' };
    case 'slow_down': return { status: 'slow_down' };
    case 'expired_token': return { status: 'expired' };
    case 'access_denied': return { status: 'denied' };
  }
  if (!response.ok || data.error) throw new Error('OAuth grant failed');
  if (flow.provider === 'openai_codex') {
    requiredText(data.authorization_code);
    requiredText(data.code_verifier);
  } else {
    requiredText(data.access_token);
  }
  return { status: 'granted', data };
}

function jwtClaims(token: unknown): JsonObject {
  const payload = text(token)?.split('.')[1];
  if (!payload) return {};
  try {
    const bytes = Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
    return object(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return {};
  }
}

function tokenExpiry(data: JsonObject, now: number): number | undefined {
  const duration = seconds(data.expires_in);
  const exp = seconds(jwtClaims(data.access_token).exp);
  return duration ? now + duration * 1000 : exp && exp * 1000;
}

async function copilotProfile(send: Send, domain: string, githubToken: string): Promise<ProfileDetails> {
  const apiBase = domain === 'github.com' ? 'https://api.github.com' : `https://${domain}/api/v3`;
  const headers = {
    Accept: 'application/json',
    Authorization: 'token ' + githubToken,
    'User-Agent': 'GitHubCopilotChat/0.38.2',
  };
  const [login, token] = await Promise.all([
    send(apiBase + '/user', { headers })
      .then(successJson).then((user) => text(user.login)).catch(() => undefined),
    send(apiBase + '/copilot_internal/v2/token', {
      headers: { ...headers, 'Editor-Version': 'vscode/1.110.1', 'Editor-Plugin-Version': 'copilot-chat/0.38.2' },
    }).then(successJson),
  ]);
  const expiresAt = seconds(token.expires_at);
  if (!expiresAt) throw new Error('Missing Copilot token expiry');
  return {
    id: 'github-copilot-oauth', presetId: 'github-copilot', name: 'GitHub Copilot (OAuth)',
    base: publicApiBase(object(token.endpoints).api) ??
      (domain === 'github.com' ? 'https://api.githubcopilot.com' : 'https://copilot-api.' + domain),
    protocol: 'chat', authStyle: 'bearer', model: 'gpt-4.1', models: ['gpt-4.1', 'claude-sonnet-4', 'gemini-2.5-pro'],
    accountLabel: login ? 'GitHub · ' + login : 'GitHub Copilot',
    oauth: { provider: 'github_copilot', githubToken, githubDomain: domain, expiresAt: expiresAt * 1000 },
    key: requiredText(token.token),
  };
}

async function profileFromGrant(
  send: Send, provider: DeviceOAuthProvider, meta: FlowMeta, data: JsonObject, now: number,
): Promise<ProfileDetails> {
  if (provider === 'github_copilot') {
    return copilotProfile(send, requiredText(meta.githubDomain), requiredText(data.access_token));
  }
  if (provider === 'openai_codex') {
    data = await successJson(await postForm(send, CODEX_AUTH + '/oauth/token', {
      grant_type: 'authorization_code',
      code: requiredText(data.authorization_code),
      redirect_uri: CODEX_AUTH + '/deviceauth/callback',
      client_id: CODEX_CLIENT,
      code_verifier: requiredText(data.code_verifier),
    }, CODEX_HEADERS));
  }

  const key = requiredText(data.access_token);
  const oauth = { provider, refreshToken: text(data.refresh_token), expiresAt: tokenExpiry(data, now) };
  switch (provider) {
    case 'xai': {
      const identity = jwtClaims(data.id_token);
      const access = jwtClaims(key);
      const label = text(identity.email) ?? text(access.email) ??
        text(identity.preferred_username) ?? text(access.preferred_username) ?? text(identity.sub) ?? text(access.sub);
      return {
        id: 'xai-oauth', presetId: 'xai', name: 'xAI Grok (OAuth)', base: 'https://api.x.ai/v1',
        protocol: 'responses', model: 'grok-3', models: ['grok-3', 'grok-3-mini'],
        accountLabel: label ? 'xAI · ' + label : 'xAI OAuth',
        oauth: { ...oauth, tokenEndpoint: meta.tokenEndpoint }, key,
      };
    }
    case 'kimi': {
      const region = meta.region ?? 'cn';
      const intl = region === 'intl';
      return {
        id: 'kimi-oauth', presetId: 'kimi', name: intl ? 'Kimi Global (OAuth)' : 'Kimi (OAuth)',
        base: intl ? 'https://api.kimi.ai/coding/v1' : 'https://api.kimi.com/coding/v1',
        protocol: 'anthropic', authStyle: 'bearer', model: 'kimi-k2.5', models: ['kimi-k2.5', 'kimi-k2-thinking'],
        accountLabel: intl ? 'Kimi Global OAuth' : 'Kimi OAuth',
        oauth: { ...oauth, region, deviceId: meta.deviceId }, key,
      };
    }
    case 'openai_codex': {
      const identity = jwtClaims(data.id_token);
      const access = jwtClaims(key);
      const authClaim = 'https://api.openai.com/auth';
      const accountId = text(identity.chatgpt_account_id) ?? text(object(identity[authClaim]).chatgpt_account_id) ??
        text(access.chatgpt_account_id) ?? text(object(access[authClaim]).chatgpt_account_id);
      const email = text(identity.email) ?? text(access.email);
      return {
        id: 'openai-codex-oauth', presetId: 'openai', name: 'OpenAI ChatGPT (OAuth)',
        base: 'https://chatgpt.com/backend-api/codex', protocol: 'responses',
        model: 'gpt-5.4', models: ['gpt-5.4', 'gpt-5.4-mini', 'o4-mini'],
        accountLabel: email ? 'ChatGPT · ' + email : 'ChatGPT OAuth',
        oauth: { ...oauth, accountId }, key,
      };
    }
    case 'qwen':
      return {
        id: 'qwen-oauth', presetId: 'qwen', name: '通义千问 Qwen (OAuth)', base: qwenBase(data.resource_url),
        protocol: 'chat', model: 'qwen3-coder-plus', models: ['qwen3-coder-plus', 'qwen3-max', 'qwen-plus'],
        accountLabel: 'Qwen OAuth', oauth, key,
      };
  }
}

async function saveProfile(bucket: R2Bucket, owner: string, details: ProfileDetails, secrets: readonly string[]) {
  const key = profilePath(owner);
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await bucket.get(key);
    const vault = current ? normalizeVault((await decodeVaultBytes(await current.arrayBuffer(), secrets)).raw) : null;
    const profiles = vault?.profiles ?? [];
    const index = profiles.findIndex((profile) => profile.id === details.id);
    if (index < 0 && profiles.length >= MAX_VAULT_PROFILES) {
      return json({ status: 'error', error: '服务商配置已达上限，请先删除一个配置。' }, 409);
    }

    const previous = profiles[index];
    const profile: StoredPersonalProfile = {
      ...details,
      model: previous?.model ?? details.model,
      models: previous?.models ?? details.models,
      vision: previous?.vision ?? false,
      visionModels: previous?.visionModels ?? [],
      revision: crypto.randomUUID(),
      endpointVersion: 2,
      authType: 'oauth',
    };
    if (index < 0) profiles.push(profile);
    else profiles[index] = profile;

    const nextVault = buildVault(profiles, profile.id);
    const encoded = await encodeVaultBytes(nextVault, secrets);
    const put = await bucket.put(key, encoded, {
      onlyIf: current ? { etagMatches: current.etag } : { etagDoesNotMatch: '*' },
    });
    if (put) return json({ status: 'connected', profile: publicProfile(nextVault), vault: publicVault(nextVault) });
  }
  return json({ status: 'error', error: '配置已被更新，请重新获取授权码。' }, 409);
}

export async function pollDeviceOAuth({
  flowId, db, bucket, owner, vaultSecrets, fetchImpl = fetch, now = Date.now(),
}: {
  flowId: unknown;
  db: D1Database;
  bucket: R2Bucket;
  owner: string | null | undefined;
  vaultSecrets?: readonly string[];
  fetchImpl?: typeof fetch;
  now?: number;
}): Promise<Response> {
  if (!owner?.trim()) return json({ error: '请先登录。' }, 401);
  if (typeof flowId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(flowId)) {
    return json({ error: '授权会话 ID 无效。' }, 400);
  }

  await ensureFlowTable(db);
  const flow = await db.prepare('SELECT * FROM provider_device_oauth_flows WHERE flow_id = ? AND owner = ?')
    .bind(flowId, owner).first<Flow>();
  if (!flow) return json(MISSING);
  if (now >= flow.expires_at) {
    await db.prepare('DELETE FROM provider_device_oauth_flows WHERE flow_id = ? AND owner = ? AND expires_at <= ?')
      .bind(flowId, owner, now).run();
    return json(EXPIRED);
  }

  const pending = (interval: number) => json({ status: 'pending', interval });
  if (now < flow.next_poll_at) return pending(flow.interval_secs);
  const meta = JSON.parse(flow.meta_json) as FlowMeta;
  if (meta.pollLeaseUntil && now < meta.pollLeaseUntil) return pending(flow.interval_secs);

  // The shared vault encoder supports legacy plaintext writes when no secret is configured.
  if (!vaultSecrets?.some((secret) => secret.trim())) {
    return json({ status: 'error', error: '凭据加密尚未配置。' }, 503);
  }

  // Reserve this poll across workers, including when the upstream call outlasts the interval.
  const lease = JSON.stringify({ ...meta, pollLeaseUntil: now + POLL_LEASE_MS });
  const claim = await db.prepare(
    `UPDATE provider_device_oauth_flows SET next_poll_at = ?, meta_json = ?
     WHERE flow_id = ? AND owner = ? AND next_poll_at = ? AND meta_json = ?`,
  ).bind(now + flow.interval_secs * 1000, lease, flowId, owner, flow.next_poll_at, flow.meta_json).run();
  if (claim.meta.changes !== 1) return pending(flow.interval_secs);

  delete meta.pollLeaseUntil;
  const release = (interval: number) => db.prepare(
    `UPDATE provider_device_oauth_flows SET next_poll_at = ?, interval_secs = ?, meta_json = ?
     WHERE flow_id = ? AND owner = ? AND meta_json = ?`,
  ).bind(now + interval * 1000, interval, JSON.stringify(meta), flowId, owner, lease).run();

  const send = oauthFetch(fetchImpl);
  let grant: Grant;
  try {
    grant = await requestGrant(send, flow, meta);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    await release(timedOut ? flow.interval_secs * 2 : flow.interval_secs);
    return json({ status: 'error', error: '服务商授权请求失败，请稍后重试。' }, 502);
  }
  if (grant.status === 'pending' || grant.status === 'slow_down') {
    const interval = flow.interval_secs + (grant.status === 'slow_down' ? 5 : 0);
    await release(interval);
    return pending(interval);
  }

  // Consume the grant before any further exchange or R2 write. Only its claimant can commit it.
  const consumed = await db.prepare('DELETE FROM provider_device_oauth_flows WHERE flow_id = ? AND owner = ? AND meta_json = ?')
    .bind(flowId, owner, lease).run();
  if (consumed.meta.changes !== 1) return json(MISSING);
  if (grant.status === 'expired') return json(EXPIRED);
  if (grant.status === 'denied') return json({ status: 'denied', error: '授权已被拒绝，请重新获取授权码。' });
  let profile: ProfileDetails;
  try {
    profile = await profileFromGrant(send, flow.provider, meta, grant.data, now);
  } catch {
    return json({ status: 'error', error: '无法换取服务商凭据，请重新获取授权码。' }, 502);
  }
  try {
    return await saveProfile(bucket, owner, profile, vaultSecrets);
  } catch {
    return json({ status: 'error', error: '无法保存服务商凭据，请重新获取授权码。' }, 500);
  }
}
