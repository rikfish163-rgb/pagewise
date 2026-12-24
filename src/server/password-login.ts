import { scrypt, timingSafeEqual } from "node:crypto";
import { normalizeLoginEmail, validatePasswordForm, type PasswordFormField } from "../lib/password-form.ts";
import {
  emailCodeLifetimeMs, emailIssuer, emailVerificationProof, hashEmailOperation, verifyLoginEmail,
  type EmailConfig,
} from "./email-login.ts";
import { hashSession, randomToken, type ExternalIdentity } from "./oidc.ts";

const scryptParameters = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
const storedHashFormat = /^scrypt\$32768\$8\$3\$([A-Za-z0-9_-]{43})\$([A-Za-z0-9_-]{43})$/;
const dummyHash = `scrypt$32768$8$3$${"A".repeat(43)}$${"A".repeat(43)}`;
const attemptWindowMs = 15 * 60_000;

export class PasswordAuthError extends Error {
  readonly status: number;
  readonly field?: PasswordFormField;

  constructor(message: string, status = 400, field?: PasswordFormField) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

function derivePassword(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, Buffer.from(salt, "base64url"), 32, scryptParameters, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomToken();
  const hash = await derivePassword(password, salt);
  return `scrypt$32768$8$3$${salt}$${hash.toString("base64url")}`;
}

export async function verifyPassword(password: string, encoded: string | undefined): Promise<boolean> {
  const parts = storedHashFormat.exec(encoded ?? dummyHash);
  if (!parts) throw new Error("Invalid stored password hash");
  const computed = await derivePassword(password, parts[1]);
  const equal = timingSafeEqual(computed, Buffer.from(parts[2], "base64url"));
  return encoded !== undefined && equal;
}

type PasswordCredential = { owner: string; password_hash: string; operation_id: string; display_name: string };

export async function getPasswordCredential(db: D1Database, email: string): Promise<PasswordCredential | null> {
  return db.prepare(`SELECT c.owner, c.password_hash, c.operation_id, a.display_name
    FROM site_password_credentials c JOIN site_accounts a ON a.owner = c.owner
    JOIN site_external_identities i ON i.owner = c.owner AND i.issuer = ? AND i.subject = c.email
    WHERE c.email = ?`).bind(emailIssuer, email).first<PasswordCredential>();
}

export async function reservePasswordAttempt(db: D1Database, email: string, request: Request): Promise<boolean> {
  return (await passwordAttemptRetryAfter(db, email, request)) === 0;
}

// Reserve the attempt and read the limiting windows in the same D1 batch.
export async function passwordAttemptRetryAfter(db: D1Database, email: string, request: Request) {
  const now = Date.now();
  const scopes = [{ value: "pagewise login email:" + email, limit: 10 }];
  const address = request.headers.get("CF-Connecting-IP");
  if (address) scopes.push({ value: "pagewise login address:" + address, limit: 30 });
  const hashes = await Promise.all(scopes.map(scope => hashSession(scope.value)));
  const statements = scopes.map((scope, index) => db.prepare(`INSERT INTO site_auth_rate_limits
      (scope_hash, window_start, attempts) VALUES (?, ?, 1)
    ON CONFLICT (scope_hash) DO UPDATE SET
      window_start = CASE WHEN site_auth_rate_limits.window_start <= ? THEN excluded.window_start ELSE site_auth_rate_limits.window_start END,
      attempts = CASE WHEN site_auth_rate_limits.window_start <= ? THEN 1 ELSE site_auth_rate_limits.attempts + 1 END
    WHERE site_auth_rate_limits.window_start <= ? OR site_auth_rate_limits.attempts < ?
    RETURNING scope_hash`).bind(hashes[index], now, now - attemptWindowMs, now - attemptWindowMs, now - attemptWindowMs, scope.limit));
  const [, ...reservations] = await db.batch<{window_start:number}>([
    db.prepare("DELETE FROM site_auth_rate_limits WHERE window_start <= ?").bind(now - 24 * 60 * 60_000),
    ...statements,
    db.prepare(`SELECT MAX(window_start) window_start FROM site_auth_rate_limits
      WHERE ${scopes.map(() => "(scope_hash=? AND attempts>=?)").join(" OR ")}`)
      .bind(...scopes.flatMap((scope, i) => [hashes[i], scope.limit])),
  ]);
  const window = reservations.pop()!.results[0];
  if (reservations.every(result => result.results.length === 1)) return 0;
  return Math.ceil((window.window_start + attemptWindowMs - now) / 1000);
}

type EmailPasswordInput = {
  mode: "register" | "reset";
  email: string;
  password: string;
  name?: string;
  code: string;
  requestId: string;
};

type CompletedPassword = { identity: ExternalIdentity; passwordHash: string; returnTo: string };
type CompletedRow = PasswordCredential & { return_to: string };
const invalidCode = () => new PasswordAuthError("验证码无效或已过期。请重试或重新发送。", 400, "code");

export async function completeEmailPassword(
  db: D1Database, config: EmailConfig, request: Request, input: EmailPasswordInput,
): Promise<CompletedPassword> {
  input = { ...input, email: normalizeLoginEmail(input.email) ?? "" };
  const validation = validatePasswordForm(input.mode, input);
  if (validation) throw new PasswordAuthError(validation.message, 400, validation.field);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId)) {
    throw new PasswordAuthError("注册或重置请求无效，请重新尝试。");
  }
  const proof = await emailVerificationProof(config, request, input.code);
  if (!proof) throw invalidCode();
  const { browserHash, codeHash } = proof;
  const name = input.name?.trim() ?? "";
  const operationHash = await hashEmailOperation(config, JSON.stringify([
    input.mode, input.email, name, input.password, input.requestId,
  ]));

  async function completedOperation(): Promise<CompletedPassword | null> {
    const row = await db.prepare(`SELECT c.owner, c.password_hash, c.operation_id, a.display_name, e.return_to
      FROM site_email_challenges e
      JOIN site_password_credentials c ON c.email = e.email AND c.operation_id = e.completion_id
      JOIN site_accounts a ON a.owner = c.owner
      JOIN site_external_identities i ON i.owner = c.owner AND i.issuer = ? AND i.subject = e.email
      WHERE e.browser_hash = ? AND e.code_hash = ? AND e.email = ? AND e.purpose = ?
        AND e.legacy_owner IS NULL AND e.consumed = 1 AND e.completion_id = ?
        AND e.completion_hash = ? AND e.sent_at > ?`)
      .bind(emailIssuer, browserHash, codeHash, input.email, input.mode,
        input.requestId, operationHash, Date.now() - emailCodeLifetimeMs).first<CompletedRow>();
    return row ? {
      identity: { issuer: emailIssuer, subject: input.email, email: input.email, displayName: row.display_name },
      passwordHash: row.password_hash, returnTo: row.return_to,
    } : null;
  }

  const priorCompletion = await completedOperation();
  if (priorCompletion) return priorCompletion;

  const challenge = await verifyLoginEmail(db, config, request, input.code, null, {
    purpose: input.mode, email: input.email, consume: false,
  });
  if (!challenge) {
    const concurrentCompletion = await completedOperation();
    if (concurrentCompletion) return concurrentCompletion;
    throw invalidCode();
  }
  const credential = await getPasswordCredential(db, input.email);
  if (input.mode === "register" && credential) {
    throw new PasswordAuthError("这个邮箱已设置密码，请登录或找回密码。", 409, "email");
  }
  if (input.mode === "reset") {
    const identity = await db.prepare("SELECT owner FROM site_external_identities WHERE issuer = ? AND subject = ?")
      .bind(emailIssuer, input.email).first();
    if (!identity) throw new PasswordAuthError("该邮箱尚未创建页边账号，请先注册。", 400, "email");
  }
  const passwordHash = await hashPassword(input.password);
  const now = Date.now();
  const statements = [
    db.prepare(`UPDATE site_email_challenges SET consumed = 1, completion_id = ?, completion_hash = ?
      WHERE browser_hash = ? AND code_hash = ? AND email = ? AND purpose = ?
        AND legacy_owner IS NULL AND consumed = 0 AND attempts <= 5 AND sent_at > ?`)
      .bind(input.requestId, operationHash, browserHash, codeHash, input.email, input.mode, now - emailCodeLifetimeMs),
    // A failed guard aborts the entire D1 batch, including code consumption.
    db.prepare(`INSERT INTO site_auth_completion_guard (rejected)
      SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM site_email_challenges
        WHERE browser_hash = ? AND code_hash = ? AND email = ? AND purpose = ?
          AND consumed = 1 AND completion_id = ? AND completion_hash = ? AND sent_at > ?)`)
      .bind(browserHash, codeHash, input.email, input.mode, input.requestId, operationHash, now - emailCodeLifetimeMs),
  ];
  if (input.mode === "register") {
    const newOwner = "account:" + crypto.randomUUID();
    statements.push(
      db.prepare(`INSERT INTO site_accounts (owner, display_name, email, created_at, last_seen)
        SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (
          SELECT 1 FROM site_external_identities WHERE issuer = ? AND subject = ?)`)
        .bind(newOwner, name, input.email, now, now, emailIssuer, input.email),
      db.prepare(`INSERT INTO site_external_identities (issuer, subject, owner)
        SELECT ?, ?, ? WHERE NOT EXISTS (
          SELECT 1 FROM site_external_identities WHERE issuer = ? AND subject = ?)`)
        .bind(emailIssuer, input.email, newOwner, emailIssuer, input.email),
      db.prepare(`INSERT INTO site_password_credentials (email, owner, password_hash, operation_id, changed_at)
        SELECT ?, owner, ?, ?, ? FROM site_external_identities WHERE issuer = ? AND subject = ?
        ON CONFLICT (email) DO NOTHING`)
        .bind(input.email, passwordHash, input.requestId, now, emailIssuer, input.email),
    );
  } else {
    statements.push(db.prepare(`INSERT INTO site_password_credentials (email, owner, password_hash, operation_id, changed_at)
      SELECT ?, owner, ?, ?, ? FROM site_external_identities WHERE issuer = ? AND subject = ?
      ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash,
        operation_id = excluded.operation_id, changed_at = excluded.changed_at
      WHERE site_password_credentials.owner = excluded.owner`)
      .bind(input.email, passwordHash, input.requestId, now, emailIssuer, input.email));
  }
  statements.push(db.prepare(`INSERT INTO site_auth_completion_guard (rejected)
    SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM site_password_credentials
      WHERE email = ? AND operation_id = ? AND password_hash = ?)`)
    .bind(input.email, input.requestId, passwordHash));
  if (input.mode === "register") {
    statements.push(db.prepare(`UPDATE site_accounts SET display_name = ?, last_seen = MAX(last_seen, ?)
      WHERE owner = (SELECT owner FROM site_password_credentials WHERE email = ? AND operation_id = ?)`)
      .bind(name, now, input.email, input.requestId));
  } else {
    statements.push(db.prepare(`DELETE FROM site_sessions
      WHERE owner = (SELECT owner FROM site_password_credentials WHERE email = ? AND operation_id = ?)`)
      .bind(input.email, input.requestId));
  }
  try {
    await db.batch(statements);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("site_auth_completion_requires_verification")) throw error;
    const concurrentCompletion = await completedOperation();
    if (concurrentCompletion) return concurrentCompletion;
    if (input.mode === "register" && await getPasswordCredential(db, input.email)) {
      throw new PasswordAuthError("这个邮箱已设置密码，请登录或找回密码。", 409, "email");
    }
    throw invalidCode();
  }
  const completed = await completedOperation();
  if (!completed) throw new Error("Password operation did not complete");
  return completed;
}
