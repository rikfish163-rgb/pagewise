import { env } from 'cloudflare:workers';
import { getSiteAccount } from '@/app/site-account';
import { startGoogleGeminiOAuth } from '@/server/pkce-paste-oauth';
import { sameOriginWrite } from '@/server/study-service';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!sameOriginWrite(request)) {
    return Response.json({ error: '跨站请求已拒绝。' }, { status: 403, headers });
  }
  const bindings = env as Cloudflare.Env;
  if (!bindings.DB || !bindings.BUCKET) {
    return Response.json({ error: '学习资料存储尚未配置。' }, { status: 503, headers });
  }
  const account = await getSiteAccount();
  if (!account) {
    return Response.json({ error: '请先登录。' }, { status: 401, headers });
  }
  return startGoogleGeminiOAuth({
    request,
    db: bindings.DB,
    owner: account.userId,
    clientId: bindings.GEMINI_OAUTH_CLIENT_ID || bindings.GOOGLE_CLIENT_ID,
    clientSecret: bindings.GEMINI_OAUTH_CLIENT_SECRET || bindings.GOOGLE_CLIENT_SECRET,
    configuredOrigin: bindings.SITE_AUTH_ORIGIN,
  });
}
