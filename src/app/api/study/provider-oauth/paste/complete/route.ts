import { env } from 'cloudflare:workers';
import { getSiteAccount } from '@/app/site-account';
import { completePasteOAuth } from '@/server/pkce-paste-oauth';
import { sameOriginWrite } from '@/server/study-service';
import { vaultSecretsFromEnv } from '@/server/vault-crypto';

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
  const body = await request.json().catch(() => null) as { flowId?: unknown; pastedInput?: unknown } | null;
  return completePasteOAuth({
    flowId: body?.flowId,
    pastedInput: body?.pastedInput,
    db: bindings.DB,
    bucket: bindings.BUCKET,
    owner: account.userId,
    vaultSecrets: vaultSecretsFromEnv(bindings),
  });
}
