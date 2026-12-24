import { resolveLocale } from "@/lib/i18n";
import { normalizeLoginEmail, validatePasswordForm } from "@/lib/password-form";
import {
  EmailDeliveryError, emailIssuer, emailLoginConfig, emailRetryAfter, passwordLoginConfig, hasEmailChallenge, sendLoginEmail, verifyHuman,
} from "@/server/email-login";
import {
  authHeaders, createExternalSession, clearSessionCookie, safeAuthReturnTo, sameOriginAuthWrite, SessionCredentialChangedError,
} from "@/server/oidc";
import {
  completeEmailPassword, getPasswordCredential, PasswordAuthError, passwordAttemptRetryAfter, verifyPassword,
} from "@/server/password-login";
import { authError, authJson, bindings, linkForm, singleParam } from "../_shared";

export const dynamic = "force-dynamic";
const invalidCredentials = () => authError(401, "邮箱或密码不正确，请重试。");

export async function POST(request: Request): Promise<Response> {
  if (!sameOriginAuthWrite(bindings, request)) return authError(403, "跨站请求已拒绝。");
  const human = passwordLoginConfig(bindings);
  const db = bindings.DB;
  if (!human || !db) return authError(503, "邮箱登录暂未开通，请使用其他登录方式。");
  try {
    const data = await linkForm(request, 16 * 1024);
    if (!data) return authError(400, "登录请求无效。");
    const action = singleParam(data, "action");
    const email = normalizeLoginEmail(singleParam(data, "email"));
    const password = singleParam(data, "password") ?? "";
    const returnTo = safeAuthReturnTo(singleParam(data, "return_to"));
    if (!email) return authError(400, "请输入有效的邮箱地址。", { field: "email" });

    if (action === "login") {
      const validation = validatePasswordForm("login", { email, password });
      if (validation) return authError(400, validation.message, { field: validation.field });
      if (!await verifyHuman(human, singleParam(data, "human_token"), "password_login", request)) {
        return authError(400, "请完成人机验证后再试。", { field: "human" });
      }
      const retryAfter = await passwordAttemptRetryAfter(db, email, request);
      if (retryAfter) return authError(429, "登录尝试次数过多，请稍后再试。", { retryAfter });
      const credential = await getPasswordCredential(db, email);
      const verified = await verifyPassword(password, credential?.password_hash);
      if (!credential || !verified) return invalidCredentials();
      const cookie = await createExternalSession(db, request, {
        issuer: emailIssuer, subject: email, email, displayName: credential.display_name,
      }, { passwordHash: credential.password_hash });
      return authJson({ ok: true, redirect: returnTo }, cookie);
    }

    const config = emailLoginConfig(bindings);
    if (!config) return authError(503, "邮箱验证服务暂不可用。");
    if (action === "send_register" || action === "send_reset") {
      const purpose = action === "send_register" ? "register" : "reset";
      const priorProof = await hasEmailChallenge(db, request, email, purpose);
      if (!priorProof && !await verifyHuman(config, singleParam(data, "human_token"), `${purpose}_send`, request)) {
        return authError(400, "请完成人机验证后再试。", { field: "human" });
      }
      const cookie = await sendLoginEmail(db, config, email, returnTo, null, {
        purpose, locale: resolveLocale(singleParam(data, "locale")),
      });
      const retryAfter = await emailRetryAfter(db, email);
      if (!cookie) return authError(429, "发送次数已达上限，请稍后再试。", { retryAfter });
      return authJson({ ok: true, retryAfter }, cookie);
    }

    if (action !== "register" && action !== "reset") return authError(400, "登录请求无效。");
    const completed = await completeEmailPassword(db, config, request, {
      mode: action, email, password, name: singleParam(data, "name") ?? undefined,
      code: singleParam(data, "code") ?? "", requestId: singleParam(data, "request_id") ?? "",
    });
    // The consumed challenge remains browser-bound until expiry, allowing a lost response to be retried.
    if (action === "reset") {
      const search = new URLSearchParams({ auth: "password_reset" });
      if (completed.returnTo !== "/") search.set("return_to", completed.returnTo);
      return authJson({ ok: true, redirect: "/login?" + search }, clearSessionCookie());
    }
    const cookie = await createExternalSession(db, request, completed.identity, { passwordHash: completed.passwordHash });
    return authJson({ ok: true, redirect: safeAuthReturnTo(completed.returnTo) }, cookie);
  } catch (error) {
    if (error instanceof PasswordAuthError) return authError(error.status, error.message, { field: error.field });
    if (error instanceof SessionCredentialChangedError) return invalidCredentials();
    if (error instanceof EmailDeliveryError) {
      const headers = authHeaders();
      headers.append("Set-Cookie", error.cookie);
      return Response.json({
        error: "暂时无法确认邮件是否送达。如果收到验证码，你仍可以继续填写。",
        emailRequested: true,
        retryAfter: error.retryAfter,
      }, { status: 503, headers });
    }
    return authError(503, "登录服务暂时不可用，请稍后重试。");
  }
}
