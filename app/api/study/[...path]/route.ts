import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { handleStudy, sameOriginWrite } from '@/server/study-service';
import { answerSelectionWithMetadata, projectKey } from '@/server/tutor';
import { discoverTutorModels } from '@/server/tutor-models';

export const dynamic='force-dynamic';
async function handle(request:Request,context:{params:Promise<{path:string[]}>}) {
  const user=await getChatGPTUser();
  const bindings=env as Cloudflare.Env;
  if(request.method!=='GET') {
    if(!sameOriginWrite(request))return Response.json({error:'跨站请求已拒绝。'},{status:403});
  }
  return handleStudy(request,(await context.params).path,{db:bindings.DB,bucket:bindings.BUCKET,owner:user?.userId??'',displayName:user?.displayName??null,siteModelPause:'站点模型暂时停用。供应商未提供逐笔费用，期间可使用 Magpie 或个人 API。',key:projectKey(bindings),answer:answerSelectionWithMetadata,models:discoverTutorModels});
}
export {handle as GET,handle as POST,handle as DELETE};
