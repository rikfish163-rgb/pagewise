import { env } from 'cloudflare:workers';
import { getSiteAccount } from '@/app/site-account';
import { resolveProviderOAuthOrigin } from '@/server/openrouter-oauth';
import { completeGoogleGeminiOAuth, redirectGoogleGeminiOAuth } from '@/server/pkce-paste-oauth';
import { vaultSecretsFromEnv } from '@/server/vault-crypto';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const bindings = env as Cloudflare.Env;
  try {
    if (bindings.DB && bindings.BUCKET) {
      const account = await getSiteAccount();
      return await completeGoogleGeminiOAuth({
        request,
        db: bindings.DB,
        bucket: bindings.BUCKET,
        owner: account?.userId,
        clientId: bindings.GEMINI_OAUTH_CLIENT_ID || bindings.GOOGLE_CLIENT_ID,
        clientSecret: bindings.GEMINI_OAUTH_CLIENT_SECRET || bindings.GOOGLE_CLIENT_SECRET,
        configuredOrigin: bindings.SITE_AUTH_ORIGIN,
        vaultSecrets: vaultSecretsFromEnv(bindings),
      });
    }
  } catch {
    // Clear the transaction cookie even if loading the site account fails.
  }
  const origin = resolveProviderOAuthOrigin(request, bindings.SITE_AUTH_ORIGIN);
  return redirectGoogleGeminiOAuth(origin, 'error', 'server_error');
}
