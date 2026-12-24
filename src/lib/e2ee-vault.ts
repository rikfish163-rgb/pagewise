import type { E2EEVaultEnvelope } from './v3-contract.ts';

const encoder = new TextEncoder();
const defaultIterations = 310000;
const validCost = (n: number) => Number.isSafeInteger(n) && n >= 100000 && n <= 2000000;
const validRevision = (s: string) => typeof s === 'string' && /^[a-z0-9_-]{1,80}$/i.test(s) && !/sk-/i.test(s);

function base64(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

function decode(value: string) {
  const binary = atob(value);
  if (btoa(binary) !== value) throw new Error('Invalid base64');
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

export function isVaultEnvelope(value: unknown): value is E2EEVaultEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const e = value as E2EEVaultEnvelope;
  const fields = ['version','cipher','kdf','kdfIterations','salt','iv','ciphertext','keyCheck','revision','updatedAt'];
  if (Object.keys(e).some(k => !fields.includes(k)) || e.version !== 1 || e.cipher !== 'AES-256-GCM' ||
      e.kdf !== 'PBKDF2-SHA256' || !validCost(e.kdfIterations) || !validRevision(e.revision) ||
      !Number.isSafeInteger(e.updatedAt) || e.updatedAt <= 0) return false;
  try {
    return typeof e.salt === 'string' && typeof e.iv === 'string' && typeof e.ciphertext === 'string' && e.ciphertext.length <= 1500000 &&
      decode(e.salt).length === 16 && decode(e.iv).length === 12 &&
      (e.keyCheck === undefined || (typeof e.keyCheck === 'string' && decode(e.keyCheck).length === 32)) && decode(e.ciphertext).length > 16;
  } catch { return false; }
}

export function passphraseFeedback(phrase: string) {
  const characters = Array.from(phrase);
  const length = characters.length;
  const canUpload = length >= 12 && !!phrase.trim();
  const distinct = new Set(characters).size;
  const strength = !canUpload || distinct < 6 ? '弱' : length >= 18 && distinct >= 10 ? '强' : '中等';
  return { length, strength, canUpload };
}

export class VaultPassphraseError extends Error {
  constructor() {
    super('同步口令不正确或密文已损坏。');
    this.name = 'VaultPassphraseError';
  }
}

export async function deriveVaultKey(passphrase: string, saltBytes: Uint8Array, iterations = defaultIterations) {
  if (!passphrase || saltBytes.length < 16 || !validCost(iterations)) throw new Error('加密参数无效。');
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(saltBytes), iterations },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt'],
  );
}

// A domain-separated confirmation tag. Each snapshot derives a fresh key from a new salt.
async function confirmation(key: CryptoKey, iv: Uint8Array) {
  const nonce = new Uint8Array(iv);
  nonce[0] ^= 0x80;
  const tag = await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce}, key, encoder.encode('Pagewise vault v1'));
  return base64(new Uint8Array(await crypto.subtle.digest('SHA-256',tag)));
}

function aad(e: E2EEVaultEnvelope) {
  return encoder.encode(JSON.stringify([e.version,e.kdf,e.kdfIterations,e.cipher,e.salt,e.iv,e.keyCheck,e.revision,e.updatedAt]));
}

export async function encryptVaultPayload(payload: unknown, passphrase: string,
  { iterations = defaultIterations, revision = crypto.randomUUID() }: { iterations?:number; revision?:string } = {},
): Promise<E2EEVaultEnvelope> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveVaultKey(passphrase, salt, iterations);
  const e: E2EEVaultEnvelope = {
    version:1, kdf:'PBKDF2-SHA256', kdfIterations:iterations, cipher:'AES-256-GCM',
    salt:base64(salt), iv:base64(iv), keyCheck:await confirmation(key, iv), revision, updatedAt:Date.now(), ciphertext:'',
  };
  const data = encoder.encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(e)}, key, data);
  e.ciphertext = base64(new Uint8Array(encrypted));
  if (!isVaultEnvelope(e)) throw new Error('同步数据过大或版本无效。');
  return e;
}

export async function decryptVaultPayload<T = unknown>(e: E2EEVaultEnvelope, passphrase: string): Promise<T> {
  if (!isVaultEnvelope(e) || !passphrase) throw new VaultPassphraseError();
  const key = await deriveVaultKey(passphrase, decode(e.salt), e.kdfIterations);
  try {
    const iv = decode(e.iv);
    if (e.keyCheck !== undefined && await confirmation(key,iv) !== e.keyCheck) throw new VaultPassphraseError();
    const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(e)}, key, decode(e.ciphertext));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { throw new VaultPassphraseError(); }
}
