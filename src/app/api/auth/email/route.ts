import { getSiteAccount, registerSiteAccount } from "@/app/site-account";
import {
  clearEmailCookie, emailLoginConfig, normalizeLoginEmail, sendLoginEmail, verifyHuman, verifyLoginEmail,
} from "@/server/email-login";
import {
  createExternalSession, externalSessionOwner, linkExternalIdentity, safeAuthReturnTo, sameOriginAuthWrite,
} from "@/server/oidc";
import { authError, authRedirect, bindings, linkForm, singleParam } from "../_shared";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const { DB: db, SITE_AUTH_ORIGIN } = bindings;
  const config = emailLoginConfig(bindings);
  if (!config || !db || !SITE_AUTH_ORIGIN) return authError(503, "邮箱登录暂未开通。");
  if (!sameOriginAuthWrite(bindings, request)) return authError(403, "跨站请求已拒绝。");

  const search = new URLSearchParams();
  let verifying = false;
  try {
    const data = await linkForm(request, 16 * 1024);
    if (!data) return authError(400, "登录请求无效。");
    const returnTo = safeAuthReturnTo(singleParam(data, "return_to"));
    const link = singleParam(data, "intent") === "link";
    if (returnTo !== "/") search.set("return_to", returnTo);
    if (link) search.set("email_link", "1");
    const status = (value: string, ...cookies: string[]) => {
      search.set("auth", value);
      return authRedirect("/login?" + search, ...cookies);
    };

    const linkedAccount = link ? await getSiteAccount() : null;
    if (link) {
      const owner = await externalSessionOwner(db, request);
      if (!linkedAccount || !owner || owner !== linkedAccount.userId) return status("link_denied");
    }
    const legacyOwner = linkedAccount?.userId ?? null;

    if (singleParam(data, "action") === "send") {
      const email = normalizeLoginEmail(singleParam(data, "email"));
      if (!email) return status("email_invalid");
      const verified = await verifyHuman(config, singleParam(data, "cf-turnstile-response"), "send", request);
      if (!verified) return status("captcha_failed");
      const cookie = await sendLoginEmail(db, config, email, returnTo, legacyOwner);
      return cookie ? status("email_sent", cookie) : status("email_limited");
    }

    if (singleParam(data, "action") !== "verify") return authError(400, "登录请求无效。");
    verifying = true;
    const verified = await verifyHuman(config, singleParam(data, "cf-turnstile-response"), "verify", request);
    if (!verified) return status("email_verify_captcha_failed");
    const challenge = await verifyLoginEmail(db, config, request, singleParam(data, "code") ?? "", legacyOwner);
    if (!challenge) return status("email_failed");
    const identity = {
      issuer: "urn:pagewise:email", subject: challenge.email, displayName: challenge.email, email: challenge.email,
    };
    if (linkedAccount) {
      await registerSiteAccount(db, linkedAccount);
      const linked = await linkExternalIdentity(db, request, identity, linkedAccount.userId);
      return status(linked ? "linked" : "link_conflict", clearEmailCookie());
    }
    const session = await createExternalSession(db, request, identity);
    return authRedirect(safeAuthReturnTo(challenge.return_to), session, clearEmailCookie());
  } catch {
    search.set("auth", verifying ? "email_verify_unavailable" : "unavailable");
    return authRedirect("/login?" + search);
  }
}
