import type {GatewayHealthResult} from '../lib/v3-contract.ts';
import {decodeRequest,encodeRequest,parseReply,readStream,type GatewayRequest} from './gateway-protocol.ts';
import {PersonalError,providerRequest,requestBase,isCodex,statusError,boundedText,boundedJson,
 type PersonalProfile,type PersonalProtocol,type StoredPersonalProfile} from './personal-api.ts';
import {assertPublicProvider} from './public-provider.ts';

type Wire=Record<string,unknown>;
export function mapModel(model:string,rules:Record<string,string>={}){
 if(Object.hasOwn(rules,model))return rules[model];
 const prefix=Object.keys(rules).filter(k=>k.endsWith('*')&&model.startsWith(k.slice(0,-1)))
  .sort((a,b)=>b.length-a.length)[0];
 const mapped=prefix?rules[prefix].replace('*',model.slice(prefix.length-1)):model;
 if(!/^[-\w./:@+]{1,180}$/.test(mapped))throw new PersonalError('映射后的模型 ID 无效。');
 return mapped;
}

export function rectifyRequest(protocol:PersonalProtocol,body:Wire,retry=false):Wire {
 const ir=decodeRequest(protocol,body);
 if(retry){
  ir.messages=ir.messages.map(m=>({...m,blocks:m.blocks.filter(b=>b.type!=='thinking').map(b=>{
   if(b.type==='call')delete b.thoughtSignature;
   return b;
  })}));
 }
 const fixed={...body,...encodeRequest(protocol,ir)};
 if(protocol==='anthropic'&&ir.budget!==undefined&&(ir.maxTokens??1800)<=1024)delete fixed.thinking;
 if(retry){
  delete fixed.previous_response_id;
  delete fixed.include;
  delete fixed.reasoning;
  delete fixed.reasoning_effort;
  if(protocol==='anthropic'&&ir.budget===undefined)delete fixed.thinking;
 }
 return fixed;
}

export const isTransient=(status?:number)=>status===429||status===408||(status??0)>=500;

export class CircuitBreaker {
 state:GatewayHealthResult['circuitState']='closed';
 private opened=0;
 private busy=false;
 private successes=0;
 private failures=0;
 private recent:boolean[]=[];
 allow(now=Date.now()){
  if(this.state==='open'){
   if(now-this.opened<60000)return false;
   this.state='half_open';
  }
  if(this.state==='half_open'){
   if(this.busy)return false;
   this.busy=true;
  }
  return true;
 }
 reset(){
  this.busy=false;
  this.successes=0;
  this.failures=0;
  this.recent=[];
  this.state='closed';
 }
 restore(state:GatewayHealthResult['circuitState'],ok:boolean,checkedAt:number){
  if(state==='open'){
   this.state='open';
   this.opened=checkedAt;
  }else if(state==='half_open'){
   this.state='half_open';
   this.successes=1;
  }else if(this.state!=='closed')this.reset();
  else this.record(ok,checkedAt);
 }
 record(ok:boolean,now=Date.now()){
  this.busy=false;
  if(this.state==='half_open'&&ok){
   if(++this.successes>=2)this.reset();
   return;
  }
  this.recent=[...this.recent.slice(-9),ok];
  this.failures=ok?0:this.failures+1;
  if(!ok&&(this.state==='half_open'||this.failures>=4||(this.recent.length===10&&this.recent.filter(x=>!x).length>=6))){
   this.state='open';this.opened=now;this.successes=0;
  }
 }
}

export type GatewayContext={db?:D1Database;owner?:string;timeoutMs?:number};
const circuits=new Map<string,CircuitBreaker>();
async function circuitFor(p:PersonalProfile,ctx:GatewayContext,protocol:PersonalProtocol,model:string){
 const id=(p as StoredPersonalProfile).id;
 const key=JSON.stringify([ctx.owner,id,p.revision,protocol,model,!!ctx.db]);
 if(!circuits.has(key)&&circuits.size>=1024)circuits.delete(circuits.keys().next().value!);
 if(!circuits.has(key)&&ctx.db&&ctx.owner&&id){
  const rows=await ctx.db.prepare(`SELECT ok,checked_at,circuit_state,status_code FROM gateway_health_logs
   WHERE owner=? AND profile_id=? AND protocol=? AND model=? AND (status_code IS NOT NULL OR ok=1) ORDER BY checked_at DESC,rowid DESC LIMIT 10`)
   .bind(ctx.owner,id,protocol,model).all<{ok:number;status_code:number|null;checked_at:number;circuit_state:GatewayHealthResult['circuitState']}>();
  const restored=new CircuitBreaker();
  for(const r of rows.results.reverse()){
   if(!r.ok&&(r.status_code===null||(r.status_code>=400&&!isTransient(r.status_code))))restored.reset();
   else restored.restore(r.circuit_state,!!r.ok,r.checked_at);
  }
  if(!circuits.has(key))circuits.set(key,restored);
 }
 if(!circuits.has(key)){
  circuits.set(key,new CircuitBreaker());
 }
 return circuits.get(key)!;
}

async function logHealth(db:D1Database,owner:string,r:GatewayHealthResult){
 await db.prepare(`INSERT INTO gateway_health_logs
  (id,owner,profile_id,protocol,model,ok,ttft_ms,total_ms,status_code,error_summary,circuit_state,checked_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),owner,r.profileId,r.protocol,r.model,
   Number(r.ok),r.ttftMs,r.totalMs,r.statusCode??null,r.ok?null:r.message,r.circuitState,r.checkedAt).run();
}

function scheduleHealth(ctx:GatewayContext,health:GatewayHealthResult){
 if(!ctx.db||!ctx.owner)return;
 const task=logHealth(ctx.db,ctx.owner,health).catch(()=>{
  console.warn('Gateway health log write failed',health.protocol,health.statusCode);
 });
 // Keep D1 alive after the response in Workers. Node tests use the same non-blocking insert.
 if(globalThis.navigator?.userAgent==='Cloudflare-Workers'){
  void import('cloudflare:workers').then(({waitUntil})=>waitUntil(task));
 }
}

function endpoint(p:PersonalProfile,protocol:PersonalProtocol,model:string,stream:boolean){
 const base=requestBase(p);
 if(protocol==='gemini')return base+'/models/'+encodeURIComponent(model.replace(/^models\//,''))+
  (stream?':streamGenerateContent?alt=sse':':generateContent');
 return base+({chat:'/chat/completions',responses:'/responses',anthropic:'/messages'})[protocol];
}

// Retry only explicit incompatibilities, and only if the retry changes the wire payload.
async function correction(protocol:PersonalProtocol,body:Wire,response:Response){
 if(![400,422].includes(response.status))return;
 if(!response.body)return;
 const detail=await boundedText(response);
 if(/(?:does not support|unsupported|不支持).{0,25}(?:image|vision|图片|图像)|(?:image input|vision|image_url).{0,25}not supported/i.test(detail))
  throw new PersonalError('此模型不支持图片输入。',response.status);
 if(!/thinking|thought.?signature|invalid.signature|encrypted[_ ](?:content|reasoning)|budget_tokens|reasoning[_ .]effort|previous_response_id/i.test(detail))return;
 if(!body.thinking&&!body.reasoning&&!body.reasoning_effort&&!body.include&&!body.previous_response_id&&
  !/"(?:signature|thoughtSignature|encrypted_content|thinking|reasoning_content)"/.test(JSON.stringify(body)))return;
 const next=rectifyRequest(protocol,body,true);
 if(body.max_completion_tokens)delete next.max_tokens;
 if(/budget_tokens|thinking.*(?:unsupported|not supported)/i.test(detail))delete next.thinking;
 return JSON.stringify(next)===JSON.stringify(body)?undefined:next;
}

export async function runGateway(p:PersonalProfile,ir:GatewayRequest,send:typeof fetch,verify:typeof assertPublicProvider,ctx:GatewayContext={},probe=false){
 const codex=isCodex(p);
 const protocol=codex?'responses':p.protocol;
 const profileId=(p as StoredPersonalProfile).id??p.revision;
 const model=mapModel(p.model,p.modelMap);
 const stream=!!ir.stream||codex;
 const body=encodeRequest(protocol,{...ir,model,stream});
 if(codex){
  delete body.max_output_tokens;
  Object.assign(body,{tools:[],parallel_tool_calls:true,include:['reasoning.encrypted_content']});
 }
 if(protocol==='chat'&&body.max_tokens&&new URL(p.base).hostname==='api.openai.com'){
  body.max_completion_tokens=body.max_tokens;
  delete body.max_tokens;
 }
 const url=endpoint(p,protocol,model,stream);
 const breaker=await circuitFor(p,ctx,protocol,model);
 const start=Date.now();
 const health:GatewayHealthResult={profileId,protocol,model,ok:false,ttftMs:null,totalMs:0,
  checkedAt:start,circuitState:breaker.state,message:'服务商暂时不可用。'};
 if(!breaker.allow(start)){
  health.message='熔断保护中，请稍后重试。';
  if(probe)scheduleHealth(ctx,health);
  return {health,error:new PersonalError(health.message,503)};
 }
 const post=(wire:Wire)=>providerRequest(p,url,{method:'POST',body:JSON.stringify(wire)},send,verify,ctx.timeoutMs);
 let answer='',error:PersonalError|undefined;
 try{
  let response=await post(body);
  health.statusCode=response.status;
  if(!response.ok){
   const fixed=await correction(protocol,body,response);
   if(fixed){
    response=await post(fixed);
    health.statusCode=response.status;
   }
  }
  if(!response.ok){
   if(!response.bodyUsed)await response.body?.cancel();
   throw statusError(response.status);
  }
  const sse=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='text/event-stream';
  if(probe&&!sse){
   await response.body?.cancel();
   throw new PersonalError('未收到流式响应。',502);
  }
  const result=sse?await readStream(protocol,response,()=>{health.ttftMs??=Date.now()-start;}):
   parseReply(protocol,await boundedJson<Wire>(response));
  answer=result.answer.trim();
  if(!answer||answer.length>100000||!result.complete||result.blocks.some(b=>b.type==='call')||(probe&&health.ttftMs===null))
   throw new PersonalError('未收到完整讲解。请检查接口格式或缩小选区。',502);
  health.ok=true;
  health.message='请求成功。';
 }catch(reason){
  error=reason instanceof PersonalError?reason:new PersonalError(reason instanceof Error&&reason.message==='服务商回复过大。'?reason.message:'服务商响应格式无效。',502);
  health.message=error.message;
  if(health.statusCode===undefined&&isTransient(error.status))health.statusCode=error.status;
 }
 health.totalMs=Date.now()-start;
 if(error&&!isTransient(error.status))breaker.reset();
 else breaker.record(health.ok);
 health.circuitState=breaker.state;
 scheduleHealth(ctx,health);
 return {health,answer,error};
}

export async function streamHealthCheck(profile:PersonalProfile,send:typeof fetch=fetch,verify=assertPublicProvider,ctx:GatewayContext={}){
 const ir:GatewayRequest={model:profile.model,system:'',stream:true,maxTokens:64,
  messages:[{role:'user',blocks:[{type:'text',text:'Reply only OK.'}]}]};
 return (await runGateway(profile,ir,send,verify,{timeoutMs:30000,...ctx},true)).health;
}

export function orderedBackups(primary:PersonalProfile,profiles:readonly StoredPersonalProfile[]){
 return profiles.filter(p=>p.backupEnabled===true&&p.id!==(primary as StoredPersonalProfile).id&&p.revision!==primary.revision)
  .sort((a,b)=>(a.failoverPriority??999)-(b.failoverPriority??999));
}
