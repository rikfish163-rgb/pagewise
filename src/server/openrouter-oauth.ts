import {
  buildVault,
  MAX_VAULT_PROFILES,
  normalizeVault,
  profilePath,
  type StoredPersonalProfile,
} from './personal-api.ts';
import { decodeVaultBytes, encodeVaultBytes, primaryVaultSecret } from './vault-crypto.ts';

const OPENROUTER_AUTHORIZE_URL = 'https://openrouter.ai/auth';
const OPENROUTER_EXCHANGE_URL = 'https://openrouter.ai/api/v1/auth/keys';
const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1';
const OPENROUTER_OAUTH_PROFILE_ID = 'openrouter-oauth';
const OPENROUTER_DEFAULT_MODELS = [
  'anthropic/claude-sonnet-4.5',
  'openai/gpt-5.4',
  'google/gemini-2.5-pro',
];

const TRANSACTION_TTL_SECONDS = 10 * 60;
const EXCHANGE_TIMEOUT_MS = 15_000;
const OPAQUE_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const EXCHANGE_CODE = /^[\x21-\x7e]{4,512}$/;
const KEY_PATTERN = /^[!-~]{8,4096}$/;

const HTTPS_COOKIE_NAME = '__Host-pagewise_provider_oauth';
const HTTP_COOKIE_NAME = 'pagewise_provider_oauth';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

async function sha256Hex(value: string): Promise<string> {
  return Array.from(await sha256Bytes(value), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function resolveProviderOAuthOrigin(request: Request, configuredOrigin?: string): string {
  if (configuredOrigin) {
    try {
      const parsed = new URL(configuredOrigin);
      if (parsed.protocol === 'https:' && parsed.pathname === '/' && !parsed.search && !parsed.hash) {
        return parsed.origin;
      }
    } catch {
      // Fallback to request origin below.
    }
  }
  return new URL(request.url).origin;
}

function cookieNameFor(origin: string): string {
  return origin.startsWith('https://') ? HTTPS_COOKIE_NAME : HTTP_COOKIE_NAME;
}

function formatCookie(origin: string, token: string, maxAge: number): string {
  const secure = origin.startsWith('https://') ? '; Secure' : '';
  return `${cookieNameFor(origin)}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly${secure}; SameSite=Lax`;
}

function readTransactionCookie(request: Request, origin: string): string | undefined {
  const name = cookieNameFor(origin);
  const matches =
    request.headers
      .get('Cookie')
      ?.split(';')
      .map((item) => item.trim())
      .filter((item) => item.startsWith(name + '=')) ?? [];
  if (matches.length !== 1) return undefined;
  const value = matches[0].slice(name.length + 1);
  return OPAQUE_TOKEN.test(value) ? value : undefined;
}

async function ensureTransactionTable(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS provider_oauth_transactions (
        state_hash TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        provider TEXT NOT NULL,
        code_verifier TEXT NOT NULL,
        cookie_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      )`,
    )
    .run();
}

export async function startOpenRouterOAuth(params: {
  request: Request;
  db: D1Database;
  owner: string;
  configuredOrigin?: string;
  now?: number;
}): Promise<Response> {
  const { request, db, owner, configuredOrigin, now = Date.now() } = params;
  if (!owner) {
    return Response.json(
      { error: '请先登录页边账号后再授权 OpenRouter。' },
      { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  await ensureTransactionTable(db);
  const origin = resolveProviderOAuthOrigin(request, configuredOrigin);
  const state = randomToken();
  const browserToken = randomToken();
  const codeVerifier = randomToken();
  const previousCookie = readTransactionCookie(request, origin);

  const [stateHash, cookieHash, challengeBytes, previousCookieHash] = await Promise.all([
    sha256Hex(state),
    sha256Hex(browserToken),
    sha256Bytes(codeVerifier),
    previousCookie ? sha256Hex(previousCookie) : Promise.resolve(null),
  ]);
  const codeChallenge = toBase64Url(challengeBytes);

  await db.batch([
    db
      .prepare('DELETE FROM provider_oauth_transactions WHERE expires_at <= ? OR cookie_hash = ?')
      .bind(now, previousCookieHash),
    db
      .prepare(
        `INSERT INTO provider_oauth_transactions
          (state_hash, owner, provider, code_verifier, cookie_hash, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(stateHash, owner, 'openrouter', codeVerifier, cookieHash, now + TRANSACTION_TTL_SECONDS * 1000),
  ]);

  const callbackUrl = new URL('/api/study/provider-oauth/openrouter/callback', origin);
  callbackUrl.searchParams.set('state', state);

  const authorize = new URL(OPENROUTER_AUTHORIZE_URL);
  authorize.searchParams.set('callback_url', callbackUrl.href);
  authorize.searchParams.set('code_challenge', codeChallenge);
  authorize.searchParams.set('code_challenge_method', 'S256');

  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'Set-Cookie': formatCookie(origin, browserToken, TRANSACTION_TTL_SECONDS),
  });
  return Response.json({ authorizeUrl: authorize.href }, { status: 200, headers });
}

function redirectResult(origin: string, status: 'connected' | 'error', reason?: string): Response {
  const target = new URL('/', origin);
  target.searchParams.set('provider_oauth', 'openrouter');
  target.searchParams.set('status', status);
  if (reason) target.searchParams.set('reason', reason);
  target.hash = '#home';
  const headers = new Headers({
    Location: target.href,
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'Set-Cookie': formatCookie(origin, '', 0),
  });
  return new Response(null, { status: 302, headers });
}

async function upsertOpenRouterOAuthProfile(params: {
  bucket: R2Bucket;
  owner: string;
  apiKey: string;
  accountLabel: string;
  vaultSecrets?: readonly string[];
}): Promise<'ok' | 'vault_full' | 'vault_conflict'> {
  const { bucket, owner, apiKey, accountLabel, vaultSecrets } = params;
  const key = profilePath(owner);

  for (let attempt = 0; attempt < 3; attempt++) {
    const object = await bucket.get(key);
    const existingVault = object
      ? normalizeVault((await decodeVaultBytes(await object.arrayBuffer(), vaultSecrets)).raw)
      : null;
    const existingProfiles = [...(existingVault?.profiles ?? [])];
    const matchIndex = existingProfiles.findIndex((item) => item.id === OPENROUTER_OAUTH_PROFILE_ID);
    const previous = matchIndex >= 0 ? existingProfiles[matchIndex] : undefined;

    if (matchIndex < 0 && existingProfiles.length >= MAX_VAULT_PROFILES) {
      return 'vault_full';
    }

    const models = previous?.models?.length ? previous.models : [...OPENROUTER_DEFAULT_MODELS];
    const model = previous?.model && models.includes(previous.model) ? previous.model : models[0];
    const nextProfile: StoredPersonalProfile = {
      id: OPENROUTER_OAUTH_PROFILE_ID,
      name: previous?.name || 'OpenRouter (OAuth)',
      presetId: 'openrouter',
      authType: 'oauth',
      accountLabel,
      base: OPENROUTER_API_BASE,
      protocol: previous?.protocol === 'anthropic' ? 'anthropic' : 'chat',
      ...(previous?.protocol === 'anthropic' ? { authStyle: 'x-api-key' as const } : {}),
      model,
      models,
      vision: previous?.vision ?? false,
      visionModels: previous?.visionModels ?? [],
      endpointVersion: 2,
      revision: crypto.randomUUID(),
      key: apiKey,
    };

    if (matchIndex >= 0) {
      existingProfiles[matchIndex] = nextProfile;
    } else {
      existingProfiles.push(nextProfile);
    }

    const nextVault = buildVault(existingProfiles, nextProfile.id);
    const encoded = await encodeVaultBytes(nextVault, vaultSecrets);
    const putResult = await bucket.put(
      key,
      encoded,
      object ? { onlyIf: { etagMatches: object.etag } } : { onlyIf: { etagDoesNotMatch: '*' } },
    );
    if (putResult) return 'ok';
  }
  return 'vault_conflict';
}

export async function completeOpenRouterOAuth(params: {
  request: Request;
  db: D1Database;
  bucket: R2Bucket;
  owner: string | null | undefined;
  configuredOrigin?: string;
  vaultSecrets?: readonly string[];
  fetchImpl?: typeof fetch;
  now?: number;
}): Promise<Response> {
  const {
    request,
    db,
    bucket,
    owner,
    configuredOrigin,
    vaultSecrets,
    fetchImpl = fetch,
    now = Date.now(),
  } = params;
  const origin = resolveProviderOAuthOrigin(request, configuredOrigin);

  if (!owner) {
    return redirectResult(origin, 'error', 'unauthenticated');
  }

  if (!primaryVaultSecret(vaultSecrets)) return redirectResult(origin, 'error', 'server_error');
  const url = new URL(request.url);
  const state = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  if (!OPAQUE_TOKEN.test(state) || !EXCHANGE_CODE.test(code)) {
    return redirectResult(origin, 'error', 'missing_params');
  }

  const browserToken = readTransactionCookie(request, origin);
  if (!browserToken) {
    return redirectResult(origin, 'error', 'invalid_state');
  }

  try {
    await ensureTransactionTable(db);
    const [stateHash, cookieHash] = await Promise.all([sha256Hex(state), sha256Hex(browserToken)]);
    const tx = await db
      .prepare(
        `DELETE FROM provider_oauth_transactions
         WHERE state_hash = ? AND cookie_hash = ? AND owner = ? AND provider = 'openrouter' AND expires_at > ?
         RETURNING code_verifier`,
      )
      .bind(stateHash, cookieHash, owner, now)
      .first<{ code_verifier: string }>();

    if (!tx?.code_verifier) {
      return redirectResult(origin, 'error', 'invalid_state');
    }

    const exchangeRes = await fetchImpl(OPENROUTER_EXCHANGE_URL, {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        code,
        code_verifier: tx.code_verifier,
        code_challenge_method: 'S256',
      }),
    });

    if (!exchangeRes.ok) {
      return redirectResult(origin, 'error', 'exchange_failed');
    }

    const payload = (await exchangeRes.json()) as { key?: unknown; user_id?: unknown };
    const apiKey = typeof payload?.key === 'string' ? payload.key.trim() : '';
    if (!KEY_PATTERN.test(apiKey)) {
      return redirectResult(origin, 'error', 'invalid_key');
    }

    const rawUserId = typeof payload?.user_id === 'string' ? payload.user_id.replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : '';
    const accountLabel = rawUserId ? `OpenRouter · ${rawUserId.slice(0, 28)}` : 'OpenRouter OAuth';

    const saved = await upsertOpenRouterOAuthProfile({
      bucket,
      owner,
      apiKey,
      accountLabel,
      vaultSecrets,
    });
    if (saved !== 'ok') {
      return redirectResult(origin, 'error', saved);
    }

    return redirectResult(origin, 'connected');
  } catch {
    return redirectResult(origin, 'error', 'server_error');
  }
}
