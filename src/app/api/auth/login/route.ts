import { getSiteAccount } from "@/app/site-account";
import {
  authRequestOrigin, externalSessionOwner, oidcConfig, safeAuthReturnTo,
  sameOriginAuthWrite, startExternalLogin, type LoginIntent,
} from "@/server/oidc";
import { authError, authRedirect, bindings, linkForm, singleParam } from "../_shared";

export const dynamic = "force-dynamic";

async function start(request: Request, intent: LoginIntent): Promise<Response> {
  const requestUrl = new URL(request.url);
  const query = requestUrl.searchParams;
  const method = query.has("method") ? singleParam(query, "method") : "google";
  if (method !== "google" && method !== "github" && method !== "microsoft" && method !== "linuxdo" && method !== "x") {
    return authError(400, "请选择有效的登录方式。");
  }
  const config = oidcConfig(bindings, method);
  const db = bindings.DB;
  if (!config || !db) return authError(503, "外部登录暂未开通。");
  const requestedIntent = singleParam(query, "intent");
  if ((intent === "login" && query.has("intent") && requestedIntent !== "login") ||
      (intent === "link" && requestedIntent !== "link")) {
    return authError(400, "登录请求无效。");
  }

  // Create the transaction cookie on the same origin as the OAuth callback.
  if (intent === "login" && requestUrl.origin !== config.siteOrigin) {
    const canonicalLogin = new URL("/api/auth/login", config.siteOrigin);
    canonicalLogin.searchParams.set("method", method);
    const returnTo = safeAuthReturnTo(singleParam(query, "return_to"));
    if (returnTo !== "/") canonicalLogin.searchParams.set("return_to", returnTo);
    return authRedirect(canonicalLogin.href);
  }
  if (authRequestOrigin(bindings, request) !== config.siteOrigin ||
      (intent === "link" && !sameOriginAuthWrite(bindings, request))) {
    return authError(403, "跨站请求已拒绝。");
  }

  try {
    const form = intent === "link" ? await linkForm(request) : new URLSearchParams();
    if (!form) return authError(400, "登录请求无效。");
    if (form.has("method")) return authError(400, "请选择有效的登录方式。");

    let legacyOwner: string | undefined;
    if (intent === "link") {
      const [account, currentOwner] = await Promise.all([
        getSiteAccount(),
        externalSessionOwner(db, request),
      ]);
      if (!account || !currentOwner || currentOwner !== account.userId) {
        return authRedirect(config.siteOrigin + "/login?auth=link_denied");
      }
      legacyOwner = account.userId;
    }

    const returnTo = safeAuthReturnTo(singleParam(query, "return_to") ?? singleParam(form, "return_to"));
    const { location, cookie } = await startExternalLogin(db, config, request, {
      intent, legacyOwner, returnTo,
    });
    return authRedirect(location, cookie);
  } catch {
    return authRedirect(config.siteOrigin + "/login?auth=unavailable");
  }
}

export function GET(request: Request): Promise<Response> {
  return start(request, "login");
}

export function POST(request: Request): Promise<Response> {
  return start(request, "link");
}
