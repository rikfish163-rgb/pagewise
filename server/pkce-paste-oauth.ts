import { timingSafeEqual } from 'node:crypto';
import { hashSession, randomToken, readCookie } from './oidc.ts';
import { resolveProviderOAuthOrigin } from './openrouter-oauth.ts';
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
const GOOGLE_CALLBACK_PATH = '/api/study/provider-oauth/google-gemini/callback';
const GOOGLE_CONFIGURATION_ERROR = '尚未配置 Google Gemini OAuth 客户端密钥，请在 Worker 环境变量中配置 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET 或 GEMINI_OAUTH_CLIENT_ID。';
const CLAUDE_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const CLAUDE_REDIRECT_URI = 'https://console.anthropic.com/oauth/code/callback';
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

type PasteProvider = 'anthropic_claude' | 'deepseek';
type PasteFlow = {
  flow_id: string;
  provider: PasteProvider;
  state: string;
  code_verifier: string;
  redirect_uri: string;
};

type GoogleStart = {
  request: Request;
  db: D1Database;
  owner: string | null | undefined;
  clientId?: string;
  clientSecret?: string;
  configuredOrigin?: string;
  now?: number;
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

function googleCookieName(origin: string) {
  return origin.startsWith('https:') ? '__Host-pagewise_gemini_oauth' : 'pagewise_gemini_oauth';
}

function googleCookie(origin: string, token: string, maxAge: number) {
  const secure = origin.startsWith('https:') ? '; Secure' : '';
  return `${googleCookieName(origin)}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly${secure}; SameSite=Lax`;
}

async function ensureTransactionTable(db: D1Database) {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS provider_oauth_transactions (
      state_hash TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      provider TEXT NOT NULL,
      code_verifier TEXT NOT NULL,
      cookie_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
  ).run();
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

function tokenMeta(provider: 'google_gemini' | 'anthropic_claude', tokens: TokenResponse, now: number) {
  const refreshToken = credential(tokens.refresh_token);
  const expiresAt = typeof tokens.expires_in === 'number' && tokens.expires_in > 0
    ? now + tokens.expires_in * 1000
    : undefined;
  return { provider, refreshToken: refreshToken || undefined, expiresAt };
}

function idTokenEmail(token: unknown): string {
  if (typeof token !== 'string') return '';
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return text(payload?.email);
  } catch {
    return '';
  }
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

export async function startGoogleGeminiOAuth({
  request, db, owner, clientId, clientSecret, configuredOrigin, now = Date.now(),
}: GoogleStart): Promise<Response> {
  if (!owner) return reply({ error: '请先登录页边账号后再授权 Google Gemini。' }, 401);
  if (!clientId?.trim() || !clientSecret?.trim()) {
    return reply({ error: GOOGLE_CONFIGURATION_ERROR }, 503);
  }

  const origin = resolveProviderOAuthOrigin(request, configuredOrigin);
  const state = randomToken();
  const browserToken = randomToken();
  const verifier = randomToken();
  const previousCookie = readCookie(request, googleCookieName(origin));
  const [stateHash, cookieHash, challenge, previousCookieHash] = await Promise.all([
    hashSession(state),
    hashSession(browserToken),
    pkceChallenge(verifier),
    previousCookie ? hashSession(previousCookie) : null,
  ]);

  await ensureTransactionTable(db);
  await db.batch([
    db.prepare(
      `DELETE FROM provider_oauth_transactions
       WHERE provider = 'google_gemini' AND (expires_at <= ? OR (cookie_hash = ? AND owner = ?))`,
    ).bind(now, previousCookieHash, owner),
    db.prepare(
      `INSERT INTO provider_oauth_transactions
         (state_hash, owner, provider, code_verifier, cookie_hash, expires_at)
       VALUES (?, ?, 'google_gemini', ?, ?, ?)`,
    ).bind(stateHash, owner, verifier, cookieHash, now + FLOW_TTL_SECONDS * 1000),
  ]);

  const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorize.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: new URL(GOOGLE_CALLBACK_PATH, origin).href,
    response_type: 'code',
    scope: 'openid email https://www.googleapis.com/auth/generative-language.retriever',
    access_type: 'offline',
    prompt: 'consent select_account',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  return Response.json({ authorizeUrl: authorize.href }, {
    headers: { ...PRIVATE_HEADERS, 'Set-Cookie': googleCookie(origin, browserToken, FLOW_TTL_SECONDS) },
  });
}

export function redirectGoogleGeminiOAuth(origin: string, status: 'connected' | 'error', reason?: string) {
  const target = new URL('/', origin);
  target.searchParams.set('provider_oauth', 'google_gemini');
  target.searchParams.set('status', status);
  if (reason) target.searchParams.set('reason', reason);
  target.hash = '#home';
  return new Response(null, {
    status: 302,
    headers: { ...PRIVATE_HEADERS, Location: target.href, 'Set-Cookie': googleCookie(origin, '', 0) },
  });
}

export async function completeGoogleGeminiOAuth({
  request, db, bucket, owner, clientId, clientSecret, configuredOrigin, vaultSecrets,
  fetchImpl = fetch, now = Date.now(),
}: GoogleStart & {
  bucket: R2Bucket;
  vaultSecrets?: readonly string[];
  fetchImpl?: typeof fetch;
}): Promise<Response> {
  const origin = resolveProviderOAuthOrigin(request, configuredOrigin);
  const fail = (reason: string) => redirectGoogleGeminiOAuth(origin, 'error', reason);
  if (!owner) return fail('unauthenticated');
  if (!clientId?.trim() || !clientSecret?.trim()) return fail('not_configured');
  if (!hasVaultSecret(vaultSecrets)) return fail('vault_unconfigured');

  const url = new URL(request.url);
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  if (!OPAQUE_TOKEN.test(state) || !VISIBLE_ASCII.test(code)) return fail('missing_params');

  const browserToken = readCookie(request, googleCookieName(origin));
  if (!browserToken) return fail('invalid_state');

  try {
    await ensureTransactionTable(db);
    const [stateHash, cookieHash] = await Promise.all([hashSession(state), hashSession(browserToken)]);
    const transaction = await db.prepare(
      `DELETE FROM provider_oauth_transactions
       WHERE state_hash = ? AND cookie_hash = ? AND owner = ? AND provider = 'google_gemini' AND expires_at > ?
       RETURNING code_verifier`,
    ).bind(stateHash, cookieHash, owner, now).first<{ code_verifier: string }>();
    if (!transaction) return fail('invalid_state');

    const tokens = await upstreamJson<TokenResponse>(fetchImpl, 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: new URL(GOOGLE_CALLBACK_PATH, origin).href,
        code,
        code_verifier: transaction.code_verifier,
      }).toString(),
    });
    const key = credential(tokens?.access_token);
    if (!tokens || !key) return fail('exchange_failed');

    const email = idTokenEmail(tokens.id_token);
    const saved = await saveOAuthProfile(bucket, owner, {
      id: 'google-gemini-oauth',
      presetId: 'gemini',
      name: 'Google Gemini (OAuth)',
      base: 'https://generativelanguage.googleapis.com/v1beta',
      protocol: 'gemini',
      model: 'gemini-2.5-pro',
      models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
      accountLabel: email ? `Google · ${email}` : 'Google Gemini OAuth',
      oauth: tokenMeta('google_gemini', tokens, now),
      key,
    }, vaultSecrets);
    return typeof saved === 'string' ? fail(saved) : redirectGoogleGeminiOAuth(origin, 'connected');
  } catch {
    return fail('server_error');
  }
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
  if (provider !== 'anthropic_claude' && provider !== 'deepseek') {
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
    const redirectUri = provider === 'anthropic_claude' ? CLAUDE_REDIRECT_URI : DEEPSEEK_REDIRECT_URI;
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
