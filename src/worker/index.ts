import { dispatchDueDigests } from "../server/daily-digest-service";
import handler from "vinext/server/fetch-handler";
export { LatexCompilerContainer } from "./latex-compiler-container";

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("Strict-Transport-Security")) {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (!headers.has("X-Content-Type-Options")) {
    headers.set("X-Content-Type-Options", "nosniff");
  }
  if (!headers.has("X-Frame-Options")) {
    headers.set("X-Frame-Options", "DENY");
  }
  if (!headers.has("Referrer-Policy")) {
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }
  if (!headers.has("Permissions-Policy")) {
    headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const worker = {
  async scheduled(_controller: ScheduledController, env: Cloudflare.Env, _ctx: ExecutionContext) {
    if (!env.DB || !env.SITE_AUTH_ORIGIN) throw new Error("Missing digest database or site origin");
    _ctx.waitUntil(dispatchDueDigests({ db: env.DB, origin: env.SITE_AUTH_ORIGIN, env }));
  },
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    const response = await handler.fetch(request, env, ctx);
    return withSecurityHeaders(response);
  },
};

export default worker;
