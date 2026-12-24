/**
 * AES-256-GCM envelope encryption for user API keys and OAuth credentials stored in R2.
 *
 * - Uses Web Crypto HKDF-SHA-256 to derive a domain-separated 256-bit AES-GCM key.
 * - Supports seamless secret rotation: decrypts with any configured secret in order,
 *   and re-encrypts with the primary secret on the next write.
 * - Reads legacy unencrypted plaintext JSON vaults transparently so existing users
 *   migrate with zero downtime.
 */

const ENVELOPE_VERSION = 'aes-256-gcm-v1';
const HKDF_SALT = new TextEncoder().encode('pagewise-provider-vault-salt-v1');
const HKDF_INFO = new TextEncoder().encode('pagewise-provider-vault-aes-256-gcm-v1');
const ENVELOPE_AAD = new TextEncoder().encode('pagewise:vault:v1');

type EncryptedVaultEnvelope = {
  enc: typeof ENVELOPE_VERSION;
  iv: string;
  ct: string;
};

export class VaultDecryptionError extends Error {
  constructor(message = '无法解密已保存的凭据，请重新配置或联系管理员检查密钥。') {
    super(message);
    this.name = 'VaultDecryptionError';
  }
}

export type VaultEnvSecrets = {
  PROVIDER_VAULT_KEY?: string;
  PROVIDER_VAULT_KEY_PREV?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_SECRET?: string;
  OPENAI_API_KEY?: string;
  hts01?: string;
};

export function vaultSecretsFromEnv(env: VaultEnvSecrets): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [
    env.PROVIDER_VAULT_KEY,
    env.PROVIDER_VAULT_KEY_PREV,
    env.GOOGLE_CLIENT_SECRET,
    env.GITHUB_CLIENT_SECRET,
    env.hts01,
    env.OPENAI_API_KEY,
  ]) {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function deriveAesKey(secret: string): Promise<CryptoKey> {
  const cached = keyCache.get(secret);
  if (cached) return cached;
  const promise = (async () => {
    const baseKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HKDF' },
      false,
      ['deriveKey'],
    );
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: HKDF_INFO },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  })();
  keyCache.set(secret, promise);
  return promise;
}

function isEncryptedEnvelope(value: unknown): value is EncryptedVaultEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.enc === ENVELOPE_VERSION &&
    typeof obj.iv === 'string' &&
    typeof obj.ct === 'string' &&
    obj.iv.length > 0 &&
    obj.ct.length > 0
  );
}

export const missingVaultKey = '服务端尚未配置凭据加密密钥，无法保存凭据。';

export function primaryVaultSecret(secrets?: readonly string[]) {
  return secrets?.find(item => typeof item === 'string' && item.trim())?.trim();
}

export async function encodeVaultBytes(
  payload: unknown,
  secrets?: readonly string[],
): Promise<Uint8Array> {
  const primary = primaryVaultSecret(secrets);
  if (!primary) throw new Error(missingVaultKey);
  const jsonText = JSON.stringify(payload);
  const key = await deriveAesKey(primary);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: ENVELOPE_AAD },
    key,
    new TextEncoder().encode(jsonText),
  );
  const envelope: EncryptedVaultEnvelope = {
    enc: ENVELOPE_VERSION,
    iv: toBase64Url(iv),
    ct: toBase64Url(new Uint8Array(encrypted)),
  };
  return new TextEncoder().encode(JSON.stringify(envelope));
}

export async function decodeVaultBytes(
  bytes: ArrayBuffer | Uint8Array,
  secrets?: readonly string[],
): Promise<{ raw: unknown; wasEncrypted: boolean; usedFallbackKey: boolean }> {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const parsed: unknown = JSON.parse(new TextDecoder().decode(view));
  if (!isEncryptedEnvelope(parsed)) {
    return { raw: parsed, wasEncrypted: false, usedFallbackKey: false };
  }
  const candidates = (secrets ?? []).map((item) => item.trim()).filter(Boolean);
  if (!candidates.length) {
    throw new VaultDecryptionError();
  }
  const iv = fromBase64Url(parsed.iv);
  const ct = fromBase64Url(parsed.ct);
  for (let index = 0; index < candidates.length; index++) {
    try {
      const key = await deriveAesKey(candidates[index]);
      const decrypted = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: iv as BufferSource,
          additionalData: ENVELOPE_AAD,
        },
        key,
        ct as BufferSource,
      );
      return {
        raw: JSON.parse(new TextDecoder().decode(new Uint8Array(decrypted))),
        wasEncrypted: true,
        usedFallbackKey: index > 0,
      };
    } catch {
      // Try next rotation secret.
    }
  }
  throw new VaultDecryptionError();
}
