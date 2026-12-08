import { clearEmailCookie } from "@/server/email-login";
import {
  authRequestOrigin, clearSessionCookie, clearTransactionCookie,
  revokeExternalSession, sameOriginAuthWrite,
} from "@/server/oidc";
import { authError, authRedirect, bindings } from "../_shared";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const origin = authRequestOrigin(bindings, request);
  if (!origin || !sameOriginAuthWrite(bindings, request)) return authError(403, "跨站请求已拒绝。");
  try {
    await revokeExternalSession(bindings, request);
    return authRedirect(origin + "/login", clearSessionCookie(), clearTransactionCookie(), clearEmailCookie());
  } catch {
    return authError(503, "暂时无法退出，请重试。");
  }
}
