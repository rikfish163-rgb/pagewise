import { authCookie, hashSession, randomToken, readCookie, safeAuthReturnTo, siteOrigin, type OidcBindings } from "./oidc.ts";
import type { Locale } from "../lib/i18n.ts";
import { normalizeLoginEmail } from "../lib/password-form.ts";

export { normalizeLoginEmail } from "../lib/password-form.ts";
export const emailIssuer = "urn:pagewise:email";

const emailCookie = "__Host-pagewise_email";
const lifetime = 10 * 60;
export const emailCodeLifetimeMs = lifetime * 1000;
const hour = 3_600_000;
const day = 24 * hour;

export function passwordLoginConfig(bindings: OidcBindings) {
  const siteKey = bindings.TURNSTILE_SITE_KEY?.trim();
  const secretKey = bindings.TURNSTILE_SECRET_KEY?.trim();
  const origin = siteOrigin(bindings.SITE_AUTH_ORIGIN);
  if (!siteKey || !secretKey ||
      !origin || !/^[A-Za-z0-9_-]{1,256}$/.test(siteKey) || !/^[A-Za-z0-9_-]{1,256}$/.test(secretKey)) return;
  if (/^[123]x0+[A-F]{2}$/.test(siteKey) || /^[123]x0+[A-F]{2}$/.test(secretKey)) return;
  return { siteKey, secretKey, hostname: new URL(origin).hostname };
}

export function emailLoginConfig(bindings: OidcBindings) {
  const human = passwordLoginConfig(bindings);
  const key = bindings.RESEND_API_KEY;
  const from = normalizeLoginEmail(bindings.AUTH_EMAIL_FROM ?? null);
  if (!human || !key || !/^[A-Za-z0-9_-]{1,512}$/.test(key) || !from) return;
  return { ...human, key, from };
}

export type EmailConfig = NonNullable<ReturnType<typeof emailLoginConfig>>;
export type EmailPurpose = "login" | "register" | "reset" | "link";
export type EmailAction = "send" | "verify" | "password_login" | "register_send" | "reset_send";

export async function verifyHuman(
  config: NonNullable<ReturnType<typeof passwordLoginConfig>>, token: string | null, action: EmailAction, request: Request,
): Promise<boolean> {
  if (!token || token.length > 2048) return false;
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      secret: config.secretKey, response: token, idempotency_key: crypto.randomUUID(),
      ...(request.headers.get("CF-Connecting-IP") ? { remoteip: request.headers.get("CF-Connecting-IP")! } : {}),
    }),
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return false;
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || Array.isArray(result)) return false;
  const proof = result as { success?: unknown; hostname?: unknown; action?: unknown };
  return proof.success === true && proof.hostname === config.hostname && proof.action === `email_${action}`;
}

export function renderLoginEmail(code: string, purpose: EmailPurpose = "login", locale?: Locale) {
  if (!/^\d{6}$/.test(code)) throw new Error("Invalid email verification code");
  const titles = {
    login: ["你的登录验证码", "Your sign-in code"],
    register: ["验证邮箱，完成注册", "Verify your email to create your account"],
    reset: ["重设页边登录密码", "Reset your Pagewise password"],
    link: ["关联你的邮箱", "Link your email address"],
  } as const;
  const [chineseTitle, englishTitle] = titles[purpose];
  const englishOnly = locale === "en";
  const bilingual = locale === undefined;
  const title = englishOnly ? englishTitle : chineseTitle;
  const subject = englishOnly ? `Pagewise · ${englishTitle}` : `页边 Pagewise · ${chineseTitle}`;
  const chineseHelp = "请在刚才的浏览器中输入验证码，10 分钟内有效。";
  const englishHelp = "Enter this code in the browser where you requested it. It expires in 10 minutes.";
  const chinesePrivacy = "请勿向他人分享验证码。如果并非你本人操作，请忽略这封邮件。";
  const englishPrivacy = "Keep this code private. If you did not request it, you can ignore this email.";
  const help = englishOnly ? englishHelp : chineseHelp;
  const privacy = englishOnly ? englishPrivacy : chinesePrivacy;
  const text = `页边 Pagewise\n\n${title}\n\n${code}\n\n${help}\n${privacy}` +
    (bilingual ? `\n\n${englishTitle}\n${englishHelp}\n${englishPrivacy}` : "");
  const html = `<!doctype html>
<html lang="${englishOnly ? "en" : "zh-CN"}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${subject}</title>
  </head>
  <body style="margin:0;background:#f4f2ed;color:#141416;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif">
    <div style="display:none;max-height:0;overflow:hidden">${title} · ${englishOnly ? "Valid for 10 minutes" : "10 分钟内有效"}</div>
    <table role="presentation" style="width:100%;border-collapse:collapse">
      <tr>
        <td align="center" style="padding:40px 16px">
          <table role="presentation" style="width:100%;max-width:480px;border:1px solid #e5e3de;border-radius:16px;background:#fcfbf9;border-spacing:0">
            <tr>
              <td style="padding:36px 28px">
                <p style="margin:0 0 32px;font-size:22px;font-weight:650;color:#141416">
                  页边 <span style="margin-left:6px;color:#52525b;font-size:16px;font-weight:400">Pagewise</span>
                </p>
                <h1 style="margin:0;font-size:23px;line-height:1.5;font-weight:600;color:#141416">${title}</h1>
                ${bilingual ? `<p lang="en" style="margin:6px 0 0;font-size:15px;color:#52525b">${englishTitle}</p>` : ""}
                <p style="margin:24px 0;padding:20px 12px;border:1px solid #d6e2f5;border-radius:10px;background:#f3f7fd;color:#1c54b2;text-align:center;font-family:'Courier New',monospace;font-size:34px;line-height:1.4;font-weight:700;letter-spacing:7px">${code}</p>
                <div style="font-size:15px;line-height:1.8;color:#52525b">
                  <p style="margin:0">${help}</p>
                </div>
                <hr style="margin:26px 0;border:0;border-top:1px solid #e5e3de">
                <div style="font-size:14px;line-height:1.7;color:#52525b">
                  <p style="margin:0">${privacy}</p>
                  ${bilingual ? `<div lang="en"><p style="margin:18px 0 0">${englishHelp}</p><p style="margin:8px 0 0">${englishPrivacy}</p></div>` : ""}
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  return { subject, text, html };
}

async function keyedDigest(config: EmailConfig, value: string): Promise<string> {
  const encode = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encode.encode(config.key), {
    name: "HMAC", hash: "SHA-256",
  }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, encode.encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export const hashEmailOperation = (config: EmailConfig, value: string) =>
  keyedDigest(config, "pagewise password operation:" + value);

export async function emailVerificationProof(config: EmailConfig, request: Request, code: string) {
  const browser = readCookie(request, emailCookie);
  if (!browser || !/^\d{6}$/.test(code)) return null;
  const [browserHash, codeHash] = await Promise.all([
    hashSession(browser), keyedDigest(config, "pagewise email code:" + browser + ":" + code),
  ]);
  return { browserHash, codeHash };
}

function verificationCode(): string {
  const draw = new Uint32Array(1);
  do {
    crypto.getRandomValues(draw);
  } while (draw[0] >= 4_294_000_000);
  return String(draw[0] % 1_000_000).padStart(6, "0");
}

// The send guard below caps each rolling window. The last window to
// reopen decides the first instant at which another send can be accepted.
export async function emailRetryAfter(db: D1Database, email: string) {
  const now = Date.now();
  const row = await db.prepare(`SELECT MAX(
    COALESCE(MAX(CASE WHEN email=?1 THEN sent_at END)+60000,0),
    CASE WHEN COUNT(*) FILTER (WHERE email=?1 AND sent_at>?2)>=3
      THEN MIN(sent_at) FILTER (WHERE email=?1 AND sent_at>?2)+?3 ELSE 0 END,
    CASE WHEN COUNT(*)>=90 THEN MIN(sent_at)+?4 ELSE 0 END
  ) AS until FROM site_email_challenges WHERE sent_at>?5`)
    .bind(email, now-hour, hour, day, now-day).first<{until:number}>();
  return Math.max(0, Math.ceil((row!.until-now)/1000));
}

export async function sendLoginEmail(
  db: D1Database, config: EmailConfig, email: string, returnTo: string, legacyOwner: string | null,
  options: { purpose?: EmailPurpose; locale?: Locale } = {},
): Promise<string | null> {
  const now = Date.now();
  const browser = randomToken();
  const code = verificationCode();
  const purpose = options.purpose ?? "login";
  const [browserHash, codeHash] = await Promise.all([
    hashSession(browser), keyedDigest(config, "pagewise email code:" + browser + ":" + code),
  ]);
  const [, inserted] = await db.batch([
    db.prepare("DELETE FROM site_email_challenges WHERE sent_at <= ?").bind(now - day),
    db.prepare(`INSERT INTO site_email_challenges (browser_hash, email, code_hash, return_to, legacy_owner, sent_at, purpose)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE
      (SELECT COUNT(*) FROM site_email_challenges WHERE sent_at > ?) < 90
      AND (SELECT COUNT(*) FROM site_email_challenges WHERE email = ? AND sent_at > ?) < 3
      AND NOT EXISTS (SELECT 1 FROM site_email_challenges WHERE email = ? AND sent_at > ?)
      RETURNING browser_hash`).bind(browserHash, email, codeHash, safeAuthReturnTo(returnTo), legacyOwner, now, purpose,
      now - day, email, now - hour, email, now - 60_000),
  ]);
  if (!inserted.results.length) return null;

  const cookie = authCookie(emailCookie, browser, lifetime);
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + config.key, "Content-Type": "application/json", "Idempotency-Key": browserHash },
      body: JSON.stringify({ from: config.from, to: [email], ...renderLoginEmail(code, purpose, options.locale) }),
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Email delivery failed");
  } catch {
    throw new EmailDeliveryError(cookie, await emailRetryAfter(db,email));
  }
  return cookie;
}

export class EmailDeliveryError extends Error {
  readonly cookie: string;
  readonly retryAfter: number;
  constructor(cookie: string, retryAfter: number) {
    super("Email delivery could not be confirmed");
    this.cookie = cookie;
    this.retryAfter = retryAfter;
  }
}

type VerifiedEmail = {
  browser_hash: string; email: string; code_hash: string; return_to: string;
  legacy_owner: string | null; consumed: number; purpose: EmailPurpose;
};

export async function hasEmailChallenge(db: D1Database, request: Request, email: string, purpose: EmailPurpose) {
  const browser = readCookie(request, emailCookie);
  if (!browser) return false;
  return Boolean(await db.prepare(`SELECT browser_hash FROM site_email_challenges
    WHERE browser_hash = ? AND email = ? AND purpose = ? AND legacy_owner IS NULL
      AND sent_at > ? AND consumed = 0`).bind(await hashSession(browser), email, purpose, Date.now() - lifetime * 1000).first());
}

export async function verifyLoginEmail(
  db: D1Database, config: EmailConfig, request: Request, code: string, legacyOwner: string | null,
  options: { purpose?: EmailPurpose; email?: string; consume?: boolean } = {},
): Promise<VerifiedEmail | null> {
  const proof = await emailVerificationProof(config, request, code);
  if (!proof) return null;
  const { browserHash, codeHash } = proof;
  const row = await db.prepare(`UPDATE site_email_challenges
    SET attempts = attempts + 1, consumed = (? = 1 AND code_hash = ?)
    WHERE browser_hash = ? AND sent_at > ? AND attempts < 5 AND consumed = 0
      AND legacy_owner IS ? AND purpose = ? AND (? IS NULL OR email = ?)
    RETURNING browser_hash, email, code_hash, return_to, legacy_owner, consumed, purpose`)
    .bind(options.consume === false ? 0 : 1, codeHash, browserHash, Date.now() - lifetime * 1000,
      legacyOwner, options.purpose ?? "login", options.email ?? null, options.email ?? null).first<VerifiedEmail>();
  return row?.code_hash === codeHash ? row : null;
}

export const clearEmailCookie = () => authCookie(emailCookie, "", 0);
