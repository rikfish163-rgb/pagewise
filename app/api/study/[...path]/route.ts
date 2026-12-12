import { env, waitUntil } from 'cloudflare:workers';
import { getSiteAccount } from '@/app/site-account';
import { handleStudy, sameOriginWrite } from '@/server/study-service';
import { answerSelectionWithMetadata, projectKey } from '@/server/tutor';
import { discoverTutorModels } from '@/server/tutor-models';
import { vaultSecretsFromEnv } from '@/server/vault-crypto';

export const dynamic='force-dynamic';
async function handle(request:Request,context:{params:Promise<{path:string[]}>}) {
  const bindings=env as Cloudflare.Env;
  if(request.method!=='GET') {
    if(!sameOriginWrite(request))return Response.json({error:'跨站请求已拒绝。'},{status:403});
  }
  const user=await getSiteAccount();
  const baseUrl = bindings.OPENAI_BASE_URL?.trim() || undefined;
  const defaultModel = bindings.SITE_DEFAULT_MODEL?.trim() || undefined;
  return handleStudy(request,(await context.params).path,{
    db:bindings.DB, origin:new URL(request.url).origin, env:bindings, waitUntil,
    bucket:bindings.BUCKET,
    owner:user?.userId??'',
    displayName:user?.displayName??null,
    siteUsagePricing:!baseUrl,
    key:projectKey(bindings),
    baseUrl,
    defaultModel,
    vaultSecrets:vaultSecretsFromEnv(bindings),
    answer:answerSelectionWithMetadata,
    models:(key)=>discoverTutorModels(key,fetch,{baseUrl,defaultModel}),
  });
}
export {handle as GET,handle as POST,handle as PUT,handle as PATCH,handle as DELETE};
