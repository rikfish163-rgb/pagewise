import { env } from 'cloudflare:workers';
import { getSiteAccount } from '@/app/site-account';
import { completeOpenRouterOAuth, resolveProviderOAuthOrigin } from '@/server/openrouter-oauth';
import { vaultSecretsFromEnv } from '@/server/vault-crypto';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const bindings = env as Cloudflare.Env;
  if (!bindings.DB || !bindings.BUCKET) {
    const origin = resolveProviderOAuthOrigin(request, bindings.SITE_AUTH_ORIGIN);
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${origin}/?provider_oauth=openrouter&status=error&reason=server_error#home`,
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  }
  const account = await getSiteAccount();
  return completeOpenRouterOAuth({
    request,
    db: bindings.DB,
    bucket: bindings.BUCKET,
    owner: account?.userId,
    configuredOrigin: bindings.SITE_AUTH_ORIGIN,
    vaultSecrets: vaultSecretsFromEnv(bindings),
  });
}
