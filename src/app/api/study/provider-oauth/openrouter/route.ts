import { env } from 'cloudflare:workers';
import { getSiteAccount } from '@/app/site-account';
import { sameOriginWrite } from '@/server/study-service';
import { startOpenRouterOAuth } from '@/server/openrouter-oauth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!sameOriginWrite(request)) {
    return Response.json(
      { error: '跨站请求已拒绝。' },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
  const bindings = env as Cloudflare.Env;
  if (!bindings.DB || !bindings.BUCKET) {
    return Response.json(
      { error: '学习资料存储尚未配置。' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
  const account = await getSiteAccount();
  if (!account) {
    return Response.json(
      { error: '请先登录。' },
      { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
  return startOpenRouterOAuth({
    request,
    db: bindings.DB,
    owner: account.userId,
    configuredOrigin: bindings.SITE_AUTH_ORIGIN,
  });
}
