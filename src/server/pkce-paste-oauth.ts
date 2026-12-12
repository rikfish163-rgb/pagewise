import { timingSafeEqual } from 'node:crypto';
import { hashSession, randomToken } from './oidc.ts';
import {
  buildVault,
  MAX_VAULT_PROFILES,
  normalizeVault,
  profilePath,
  publicProfile,
  publicVault,
  type PersonalProfileVault,
  type StoredPersonalProfile,
} from './personal-api.ts';
import { decodeVaultBytes, encodeVaultBytes } from './vault-crypto.ts';

const FLOW_TTL_SECONDS = 600;
const UPSTREAM_TIMEOUT_MS = 15_000;
const OPAQUE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const VISIBLE_ASCII = /^[!-~]+$/;
const CLAUDE_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const CLAUDE_REDIRECT_URI = 'https://console.anthropic.com/oauth/code/callback';
const CODEX_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const CODEX_REDIRECT_URI = 'http://localhost:1455/auth/callback';
const CODEX_ORIGINATOR = 'codex_cli_rs';
const DEEPSEEK_ORIGIN = 'https://platform.deepseek.com';
const DEEPSEEK_REDIRECT_URI = 'http://127.0.0.1:49152/oauth/callback';
const DEEPSEEK_IDENTITY_HEADERS = {
  'x-client-platform': 'web',
  'x-client-bundle-id': '',
  'x-client-locale': 'zh_CN',
  'x-client-timezone-offset': '28800',
};

const PRIVATE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
};

type PasteProvider = 'anthropic_claude' | 'deepseek' | 'openai_codex';
type PasteFlow = {
  flow_id: string;
  provider: PasteProvider;
  state: string;
  code_verifier: string;
  redirect_uri: string;
};

type TokenResponse = {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  id_token?: unknown;
};

type DeepSeekResponse<T> = { code?: unknown; data?: { biz_data?: T } };

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: PRIVATE_HEADERS });
}

async function pkceChallenge(verifier: string): Promise<string> {
  return Buffer.from(await hashSession(verifier), 'hex').toString('base64url');
}

async function ensurePasteTable(db: D1Database) {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS provider_paste_oauth_flows (
      flow_id TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      provider TEXT NOT NULL,
      state TEXT NOT NULL,
      code_verifier TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
  ).run();
}

async function upstreamJson<T>(send: typeof fetch, url: string, init: RequestInit): Promise<T | null> {
  try {
    const response = await send(url, {
      ...init,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    return response.ok ? await response.json() as T : null;
  } catch {
    return null;
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : '';
}

function credential(value: unknown): string {
  return typeof value === 'string' && VISIBLE_ASCII.test(value) ? value : '';
}

function jwtClaims(token: unknown): Record<string, unknown> {
  if (typeof token !== 'string') return {};
  const payload = token.split('.')[1];
  if (!payload) return {};
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function tokenMeta(provider: 'anthropic_claude' | 'openai_codex', tokens: TokenResponse, now: number) {
  const refreshToken = credential(tokens.refresh_token);
  const exp = jwtClaims(tokens.access_token).exp;
  const expiresAt = typeof tokens.expires_in === 'number' && tokens.expires_in > 0
    ? now + tokens.expires_in * 1000
    : typeof exp === 'number' && Number.isSafeInteger(exp) && exp > 0
      ? exp * 1000
      : undefined;
  return { provider, refreshToken: refreshToken || undefined, expiresAt };
}

function hasVaultSecret(secrets?: readonly string[]) {
  return secrets?.some((secret) => secret.trim().length > 0) ?? false;
}

type OAuthProfile =
  Omit<StoredPersonalProfile, 'authType' | 'vision' | 'visionModels' | 'endpointVersion' | 'revision'>;

async function saveOAuthProfile(
  bucket: R2Bucket,
  owner: string,
  profile: OAuthProfile,
  vaultSecrets?: readonly string[],
): Promise<PersonalProfileVault | 'vault_full' | 'vault_conflict'> {
  const nextProfile: StoredPersonalProfile = {
    ...profile,
    authType: 'oauth',
    vision: false,
    visionModels: [],
    endpointVersion: 2,
    revision: crypto.randomUUID(),
  };
  const key = profilePath(owner);
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await bucket.get(key);
    const existing = current
      ? normalizeVault((await decodeVaultBytes(await current.arrayBuffer(), vaultSecrets)).raw)
      : null;
    const profiles = [...(existing?.profiles ?? [])];
    const index = profiles.findIndex((item) => item.id === profile.id);
    if (index === -1) {
      if (profiles.length >= MAX_VAULT_PROFILES) return 'vault_full';
      profiles.push(nextProfile);
    } else {
      profiles[index] = nextProfile;
    }

    const vault = buildVault(profiles, nextProfile.id);
    const encoded = await encodeVaultBytes(vault, vaultSecrets);
    const onlyIf = current ? { etagMatches: current.etag } : { etagDoesNotMatch: '*' };
    if (await bucket.put(key, encoded, { onlyIf })) return vault;
  }
  return 'vault_conflict';
}

async function deepSeekPlatform<T>(send: typeof fetch, path: string, init: RequestInit): Promise<T | undefined> {
  const response = await upstreamJson<DeepSeekResponse<T>>(send, DEEPSEEK_ORIGIN + path, {
    ...init,
    headers: { ...DEEPSEEK_IDENTITY_HEADERS, ...init.headers },
  });
  return response?.code === 0 ? response.data?.biz_data : undefined;
}

function deepSeekAuthorizeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (
      url.origin === DEEPSEEK_ORIGIN && url.pathname === '/dsh/authorize'
      && !url.username && !url.password && !url.href.includes('#')
    ) return url.href;
  } catch {
    // Invalid URLs are rejected with other unexpected authorization pages.
  }
}

export async function startPasteOAuth({
  provider, db, owner, fetchImpl = fetch, now = Date.now(),
}: {
  provider: unknown;
  db: D1Database;
  owner: string | null | undefined;
  fetchImpl?: typeof fetch;
  now?: number;
}): Promise<Response> {
  if (!owner) return reply({ error: '请先登录页边账号后再授权。' }, 401);
  if (provider !== 'anthropic_claude' && provider !== 'deepseek' && provider !== 'openai_codex') {
    return reply({ error: '不支持此授权服务商。' }, 400);
  }

  try {
    await ensurePasteTable(db);
    await db.prepare('DELETE FROM provider_paste_oauth_flows WHERE owner = ? AND expires_at <= ?')
      .bind(owner, now).run();

    const flowId = randomToken();
    const state = randomToken();
    const verifier = randomToken();
    const challenge = await pkceChallenge(verifier);
    const redirectUri = provider === 'anthropic_claude'
      ? CLAUDE_REDIRECT_URI
      : provider === 'openai_codex'
        ? CODEX_REDIRECT_URI
        : DEEPSEEK_REDIRECT_URI;
    let authorizeUrl: string;
    let hint: string;
    let expiresIn = FLOW_TTL_SECONDS;

    if (provider === 'anthropic_claude') {
      const authorize = new URL('https://claude.ai/oauth/authorize');
      authorize.search = new URLSearchParams({
        code: 'true',
        client_id: CLAUDE_CLIENT_ID,
        response_type: 'code',
        redirect_uri: redirectUri,
        scope: 'org:create_api_key user:profile user:inference',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
      }).toString();
      authorizeUrl = authorize.href;
      hint = '在浏览器完成 Claude 授权后，复制页面显示的 code#state 字符串（或回调网址）粘贴到下方。';
    } else if (provider === 'openai_codex') {
      const authorize = new URL('https://auth.openai.com/oauth/authorize');
      authorize.search = new URLSearchParams({
        response_type: 'code',
        client_id: CODEX_CLIENT_ID,
        redirect_uri: redirectUri,
        scope: 'openid profile email offline_access api.connectors.read api.connectors.invoke',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
        id_token_add_organizations: 'true',
        codex_cli_simplified_flow: 'true',
        originator: CODEX_ORIGINATOR,
      }).toString();
      authorizeUrl = authorize.href;
      expiresIn = 900;
      hint = '在浏览器完成 ChatGPT 登录后，页面会跳转至 localhost:1455（显示无法访问属正常现象），请复制浏览器地址栏完整 URL 粘贴到下方。';
    } else {
      const data = await deepSeekPlatform<{ authorize_url?: unknown; expires_in?: unknown }>(
        fetchImpl, '/auth-api/v0/dsh/auth_init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code_challenge: challenge,
            code_challenge_method: 'S256',
            state,
            redirect_uri: redirectUri,
            locale: 'zh_CN',
            login_source: 'web',
          }),
        },
      );
      const url = deepSeekAuthorizeUrl(data?.authorize_url);
      if (!url) return reply({ error: 'DeepSeek 登录失败：平台未返回有效的官方授权地址。' }, 502);
      authorizeUrl = url;
      if (typeof data?.expires_in === 'number' && data.expires_in > 0) {
        expiresIn = Math.min(FLOW_TTL_SECONDS, data.expires_in);
      }
      hint = '在浏览器完成 DeepSeek 登录后，页面会跳转至本机回调地址（显示无法访问属正常现象），请复制浏览器地址栏完整 URL 粘贴到下方。';
    }

    await db.prepare(
      `INSERT INTO provider_paste_oauth_flows
        (flow_id, owner, provider, state, code_verifier, redirect_uri, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(flowId, owner, provider, state, verifier, redirectUri, now + Math.round(expiresIn * 1000)).run();
    return reply({ flowId, provider, authorizeUrl, expiresIn, hint });
  } catch {
    return reply({ error: '无法开始授权，请稍后重试。' }, 500);
  }
}

function parsePaste(input: string): { code: string; state?: string } | undefined {
  let url: URL | undefined;
  try {
    url = new URL(input);
  } catch {
    // A plain code or code#state does not need to be a URL.
  }
  if (url) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    const [code, ...extraCodes] = url.searchParams.getAll('code');
    const [state, ...extraStates] = url.searchParams.getAll('state');
    if (code && VISIBLE_ASCII.test(code) && !extraCodes.length && !extraStates.length) return { code, state };
    return;
  }
  if (/^https?:/i.test(input)) return;
  const [code, state, ...extra] = input.split('#');
  if (!VISIBLE_ASCII.test(code) || extra.length) return;
  if (state !== undefined) return state ? { code, state } : undefined;
  if (code.length >= 8) return { code };
}

async function exchangeClaude(flow: PasteFlow, code: string, send: typeof fetch, now: number): Promise<OAuthProfile | null> {
  const tokens = await upstreamJson<TokenResponse>(send, 'https://console.anthropic.com/v1/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code,
      state: flow.state,
      client_id: CLAUDE_CLIENT_ID,
      redirect_uri: flow.redirect_uri,
      code_verifier: flow.code_verifier,
    }),
  });
  const key = credential(tokens?.access_token);
  if (!tokens || !key) return null;
  return {
    id: 'anthropic-claude-oauth',
    presetId: 'anthropic',
    name: 'Anthropic Claude (OAuth)',
    base: 'https://api.anthropic.com/v1',
    protocol: 'anthropic',
    authStyle: 'bearer',
    model: 'claude-sonnet-4-5',
    models: ['claude-sonnet-4-5', 'claude-opus-4-5', 'claude-haiku-4-5'],
    accountLabel: 'Claude OAuth',
    oauth: tokenMeta('anthropic_claude', tokens, now),
    key,
  };
}

async function exchangeCodex(flow: PasteFlow, code: string, send: typeof fetch, now: number): Promise<OAuthProfile | null> {
  const tokens = await upstreamJson<TokenResponse>(send, 'https://auth.openai.com/oauth/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': 'pagewise-codex-oauth',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: flow.redirect_uri,
      client_id: CODEX_CLIENT_ID,
      code_verifier: flow.code_verifier,
    }).toString(),
  });
  const key = credential(tokens?.access_token);
  if (!tokens || !key) return null;
  const identity = jwtClaims(tokens.id_token);
  const access = jwtClaims(key);
  const authClaim = 'https://api.openai.com/auth';
  const idAuth = identity[authClaim] && typeof identity[authClaim] === 'object' ? identity[authClaim] as Record<string, unknown> : {};
  const accessAuth = access[authClaim] && typeof access[authClaim] === 'object' ? access[authClaim] as Record<string, unknown> : {};
  const accountId = text(identity.chatgpt_account_id) || text(idAuth.chatgpt_account_id)
    || text(access.chatgpt_account_id) || text(accessAuth.chatgpt_account_id) || undefined;
  const email = text(identity.email) || text(access.email);
  return {
    id: 'openai-codex-oauth',
    presetId: 'openai',
    name: 'OpenAI ChatGPT (OAuth)',
    base: 'https://chatgpt.com/backend-api/codex',
    protocol: 'responses',
    model: 'gpt-5.4',
    models: ['gpt-5.4', 'gpt-5.4-mini', 'o4-mini'],
    accountLabel: email ? `ChatGPT · ${email}` : 'ChatGPT OAuth',
    oauth: { ...tokenMeta('openai_codex', tokens, now), ...(accountId ? { accountId } : {}) },
    key,
  };
}

async function exchangeDeepSeek(flow: PasteFlow, code: string, send: typeof fetch): Promise<OAuthProfile | null> {
  const exchange = await deepSeekPlatform<{ token?: unknown }>(send, '/auth-api/v0/dsh/auth_exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      code_verifier: flow.code_verifier,
      redirect_uri: flow.redirect_uri,
      device_id: 'pagewise-web-' + flow.flow_id.slice(0, 12),
      device_model: 'web-browser',
      os_version: 'web',
    }),
  });
  const key = credential(exchange?.token);
  if (!key) return null;

  const account = await deepSeekPlatform<{
    id_profile?: { name?: unknown };
    mobile?: unknown;
    mobile_number?: unknown;
    email?: unknown;
  }>(send, '/auth-api/v0/users/current', {
    method: 'GET',
    headers: { 'x-dsh-auth-token': key },
  });
  const label = text(account?.id_profile?.name) || text(account?.mobile) || text(account?.mobile_number) || text(account?.email);
  return {
    id: 'deepseek-oauth',
    presetId: 'deepseek',
    name: 'DeepSeek (OAuth)',
    base: 'https://api.deepseek.com/v1',
    protocol: 'chat',
    model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    accountLabel: label ? `DeepSeek · ${label}` : 'DeepSeek OAuth',
    oauth: { provider: 'deepseek' },
    key,
  };
}

export async function completePasteOAuth({
  flowId, pastedInput, db, bucket, owner, vaultSecrets, fetchImpl = fetch, now = Date.now(),
}: {
  flowId: unknown;
  pastedInput: unknown;
  db: D1Database;
  bucket: R2Bucket;
  owner: string | null | undefined;
  vaultSecrets?: readonly string[];
  fetchImpl?: typeof fetch;
  now?: number;
}): Promise<Response> {
  if (!owner) return reply({ error: '请先登录页边账号后再授权。' }, 401);
  if (typeof flowId !== 'string' || !OPAQUE_TOKEN.test(flowId) || typeof pastedInput !== 'string') {
    return reply({ error: '请提供授权流程与回调内容。' }, 400);
  }

  const pasted = parsePaste(pastedInput.trim());
  if (!pasted) return reply({ error: '请粘贴有效的授权代码或完整回调地址。' }, 400);
  if (!hasVaultSecret(vaultSecrets)) return reply({ error: '凭据加密尚未配置。' }, 503);

  const expired = () => reply({ error: '此授权流程已失效，请重新开始。' }, 400);
  try {
    await ensurePasteTable(db);
    const pending = await db.prepare(
      `SELECT state FROM provider_paste_oauth_flows
       WHERE flow_id = ? AND owner = ? AND expires_at > ?`,
    ).bind(flowId, owner, now).first<{ state: string }>();
    if (!pending) return expired();
    if (pasted.state !== undefined && (
      !OPAQUE_TOKEN.test(pasted.state) || !timingSafeEqual(Buffer.from(pasted.state), Buffer.from(pending.state))
    )) return reply({ error: '授权状态不匹配，请粘贴本次授权返回的内容。' }, 400);

    const flow = await db.prepare(
      `DELETE FROM provider_paste_oauth_flows
       WHERE flow_id = ? AND owner = ? AND expires_at > ?
       RETURNING *`,
    ).bind(flowId, owner, now).first<PasteFlow>();
    if (!flow) return expired();

    const profile = flow.provider === 'anthropic_claude'
      ? await exchangeClaude(flow, pasted.code, fetchImpl, now)
      : flow.provider === 'openai_codex'
        ? await exchangeCodex(flow, pasted.code, fetchImpl, now)
        : await exchangeDeepSeek(flow, pasted.code, fetchImpl);
    if (!profile) return reply({ error: '服务商未返回有效的授权令牌，请重新授权。' }, 502);

    const saved = await saveOAuthProfile(bucket, owner, profile, vaultSecrets);
    if (saved === 'vault_full') return reply({ error: '配置数量已达上限。' }, 409);
    if (saved === 'vault_conflict') return reply({ error: '配置已被其他请求更新，请重新授权。' }, 409);
    return reply({ status: 'connected', profile: publicProfile(saved), vault: publicVault(saved) });
  } catch {
    return reply({ error: '无法完成授权，请重新授权。' }, 500);
  }
}
