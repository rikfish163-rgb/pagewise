import { env } from 'cloudflare:workers';
import { getChatGPTUser } from '@/app/chatgpt-auth';
import { handleStudy, sameOriginWrite } from '@/server/study-service';
import { answerSelection } from '@/server/tutor';

export const dynamic='force-dynamic';
async function handle(request:Request,context:{params:Promise<{path:string[]}>}) {
  const user=await getChatGPTUser();
  const bindings=env as typeof env & {OPENAI_API_KEY?:string};
  if(request.method!=='GET') {
    if(!sameOriginWrite(request))return Response.json({error:'跨站请求已拒绝。'},{status:403});
  }
  return handleStudy(request,(await context.params).path,{db:bindings.DB,bucket:bindings.BUCKET,owner:user?.userId??'',key:bindings.OPENAI_API_KEY,answer:answerSelection});
}
export {handle as GET,handle as POST,handle as DELETE};
