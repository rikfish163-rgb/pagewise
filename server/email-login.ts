import { authCookie, hashSession, randomToken, readCookie, safeAuthReturnTo, siteOrigin, type OidcBindings } from "./oidc.ts";

const emailCookie = "__Host-pagewise_email";
const lifetime = 10 * 60;
const hour = 3_600_000;
const day = 24 * hour;
const emailFormat = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i;

export function normalizeLoginEmail(input: string | null): string | undefined {
  const email = input?.trim().toLowerCase();
  if (email && email.length <= 254 && emailFormat.test(email)) return email;
}

export function emailLoginConfig(bindings: OidcBindings) {
  const key = bindings.RESEND_API_KEY;
  const from = normalizeLoginEmail(bindings.AUTH_EMAIL_FROM ?? null);
  const siteKey = bindings.TURNSTILE_SITE_KEY?.trim();
  const secretKey = bindings.TURNSTILE_SECRET_KEY?.trim();
  const origin = siteOrigin(bindings.SITE_AUTH_ORIGIN);
  if (!key || !/^[A-Za-z0-9_-]{1,512}$/.test(key) || !from || !siteKey || !secretKey ||
      !origin || !/^[A-Za-z0-9_-]{1,256}$/.test(siteKey) || !/^[A-Za-z0-9_-]{1,256}$/.test(secretKey)) return;
  if (/^[123]x0+[A-F]{2}$/.test(siteKey) || /^[123]x0+[A-F]{2}$/.test(secretKey)) return;
  return { key, from, siteKey, secretKey, hostname: new URL(origin).hostname };
}

type EmailConfig = NonNullable<ReturnType<typeof emailLoginConfig>>;
export type EmailAction = "send" | "verify";

export async function verifyHuman(
  config: EmailConfig, token: string | null, action: EmailAction, request: Request,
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

export function renderLoginEmail(code: string) {
  const subject = "页边验证码 / Your Pagewise code";
  const text = `页边 Pagewise

你的登录验证码 / Your sign-in code

${code}

请在刚才的浏览器中输入验证码，10 分钟内有效。
请勿向他人分享。如果并非你本人操作，请忽略这封邮件。

Enter this code in the browser where you requested it. It expires in 10 minutes.
Do not share it. If you did not request this code, ignore this email.`;
  const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${subject}</title>
  </head>
  <body style="margin:0;background:#f9f8f5;color:#24231f;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif">
    <table role="presentation" style="width:100%;border-collapse:collapse">
      <tr>
        <td align="center" style="padding:40px 16px">
          <table role="presentation" style="width:100%;max-width:480px;border:1px solid #e7e3dc;border-radius:12px;background:#fefdfa;border-spacing:0">
            <tr>
              <td style="padding:32px 24px">
                <p style="margin:0 0 28px;font-size:22px;font-weight:600;color:#a44c3d">
                  页边 <span style="color:#6d6a63;font-weight:400">Pagewise</span>
                </p>
                <p style="margin:0;font-size:16px">你的登录验证码</p>
                <p lang="en" style="margin:4px 0 0;font-size:14px;color:#6d6a63">Your sign-in code</p>
                <p style="margin:24px 0;font-family:'Courier New',monospace;font-size:36px;line-height:1.4;font-weight:600;letter-spacing:6px">${code}</p>
                <div style="font-size:14px;line-height:1.8;color:#6d6a63">
                  <p style="margin:0">请在刚才的浏览器中输入验证码，10 分钟内有效。</p>
                  <p style="margin:8px 0 0">请勿向他人分享。如果并非你本人操作，请忽略这封邮件。</p>
                </div>
                <hr style="margin:24px 0;border:0;border-top:1px solid #e7e3dc">
                <div lang="en" style="font-size:14px;line-height:1.7;color:#6d6a63">
                  <p style="margin:0">Enter this code in the browser where you requested it. It expires in 10 minutes.</p>
                  <p style="margin:8px 0 0">Do not share it. If you did not request this code, ignore this email.</p>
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

async function hashCode(config: EmailConfig, browser: string, code: string): Promise<string> {
  const encode = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encode.encode(config.key), {
    name: "HMAC", hash: "SHA-256",
  }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, encode.encode("pagewise email code:" + browser + ":" + code));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function verificationCode(): string {
  const draw = new Uint32Array(1);
  do {
    crypto.getRandomValues(draw);
  } while (draw[0] >= 4_294_000_000);
  return String(draw[0] % 1_000_000).padStart(6, "0");
}

export async function sendLoginEmail(
  db: D1Database, config: EmailConfig, email: string, returnTo: string, legacyOwner: string | null,
): Promise<string | null> {
  const now = Date.now();
  const browser = randomToken();
  const code = verificationCode();
  const [browserHash, codeHash] = await Promise.all([hashSession(browser), hashCode(config, browser, code)]);
  const [, inserted] = await db.batch([
    db.prepare("DELETE FROM site_email_challenges WHERE sent_at <= ?").bind(now - day),
    db.prepare(`INSERT INTO site_email_challenges (browser_hash, email, code_hash, return_to, legacy_owner, sent_at)
      SELECT ?, ?, ?, ?, ?, ? WHERE
      (SELECT COUNT(*) FROM site_email_challenges WHERE sent_at > ?) < 90
      AND (SELECT COUNT(*) FROM site_email_challenges WHERE email = ? AND sent_at > ?) < 3
      AND NOT EXISTS (SELECT 1 FROM site_email_challenges WHERE email = ? AND sent_at > ?)
      RETURNING browser_hash`).bind(browserHash, email, codeHash, safeAuthReturnTo(returnTo), legacyOwner, now,
      now - day, email, now - hour, email, now - 60_000),
  ]);
  if (!inserted.results.length) return null;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + config.key, "Content-Type": "application/json", "Idempotency-Key": browserHash },
    body: JSON.stringify({ from: config.from, to: [email], ...renderLoginEmail(code) }),
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Email delivery failed");
  return authCookie(emailCookie, browser, lifetime);
}

type VerifiedEmail = { email: string; return_to: string; legacy_owner: string | null; consumed: number };

export async function verifyLoginEmail(
  db: D1Database, config: EmailConfig, request: Request, code: string, legacyOwner: string | null,
): Promise<VerifiedEmail | null> {
  const browser = readCookie(request, emailCookie);
  if (!browser || !/^\d{6}$/.test(code)) return null;
  const [browserHash, codeHash] = await Promise.all([hashSession(browser), hashCode(config, browser, code)]);
  const row = await db.prepare(`UPDATE site_email_challenges
    SET attempts = attempts + 1, consumed = (code_hash = ?)
    WHERE browser_hash = ? AND sent_at > ? AND attempts < 5 AND consumed = 0
      AND legacy_owner IS ?
    RETURNING email, return_to, legacy_owner, consumed`)
    .bind(codeHash, browserHash, Date.now() - lifetime * 1000, legacyOwner).first<VerifiedEmail>();
  return row?.consumed === 1 ? row : null;
}

export const clearEmailCookie = () => authCookie(emailCookie, "", 0);
