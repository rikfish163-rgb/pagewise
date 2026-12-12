import type {PersonalProtocol as Protocol} from './personal-api.ts';

type Wire = Record<string,unknown>;
type Image = {type:'image'; mime:string; data:string};
type Call = {type:'call'; id:string; name:string; args:Wire; thoughtSignature?:string};
export type GatewayBlock =
 | {type:'text'; text:string}
 | Image
 | {type:'thinking'; text:string; signature?:string; encrypted?:string; thoughtSignature?:string}
 | Call
 | {type:'result'; id:string; output:string};
export type GatewayMessage = {role:'user'|'assistant'; blocks:GatewayBlock[]};
type Tool = {name:string; description?:string; parameters:Wire};
export type GatewayRequest = {
 model:string; system:string; messages:GatewayMessage[]; tools?:Tool[];
 effort?:string; budget?:number; maxTokens?:number; stream?:boolean;
};

const object=(v:unknown):Wire=>v && typeof v==='object'&&!Array.isArray(v)?v as Wire:{};
const list=(v:unknown):Wire[]=>Array.isArray(v)?v.map(object):[];
const str=(v:unknown)=>typeof v==='string'?v:'';
const number=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)?v:undefined;
const asText=(v:unknown)=>typeof v==='string'?v:list(v).map(x=>str(x.text)).join('\n');
const output=(v:unknown)=>typeof v==='string'?v:JSON.stringify(v??'');
const budgets:Record<string,number>={minimal:2048,low:2048,medium:8192,high:16384,xhigh:24576,max:24576,ultra:24576};
const effortFor=(n:number)=>n<=0?'none':n<=2048?'low':n<=8192?'medium':n<=16384?'high':'xhigh';

export function normalizeImage(value:unknown, mediaType?:unknown): Image {
 const match=str(value).match(/^data:(image\/[\w+-]+);base64,([\s\S]*)$/i);
 const mime=(match?.[1]??str(mediaType)).toLowerCase().replace(/^image\/jpg$/,'image/jpeg');
 const data=(match?.[2]??str(value)).replace(/[\r\n\t ]/g,'');
 if(!/^image\/(png|jpeg|webp|gif)$/.test(mime)||!data||data.length>3000000)throw Error('图片格式无效。');
 const bytes=atob(data);
 if(btoa(bytes)!==data)throw Error('图片编码无效。');
 const detected=bytes.startsWith('\x89PNG')?'image/png':bytes.startsWith('\xff\xd8\xff')?'image/jpeg':
  bytes.startsWith('GIF8')?'image/gif':bytes.startsWith('RIFF')&&bytes.slice(8,12)==='WEBP'?'image/webp':undefined;
 if(!detected)throw Error('图片内容无效。');
 return {type:'image',mime:detected,data};
}

function parseArgs(raw:unknown):Wire {
 const args=typeof raw==='string'?JSON.parse(raw||'{}'):raw??{};
 if(!args||typeof args!=='object'||Array.isArray(args))throw Error('工具参数无效。');
 return args;
}

function decodeBlock(b:Wire):GatewayBlock|undefined {
 const type=b.type;
 if(type==='thinking'||type==='reasoning'||b.thought===true) {
  return {type:'thinking',text:str(b.thinking)||str(b.text)||asText(b.summary)||asText(b.content),
   signature:str(b.signature)||undefined,encrypted:str(b.encrypted_content)||undefined,thoughtSignature:str(b.thoughtSignature)||undefined};
 }
 if(type==='image_url'||type==='input_image')return normalizeImage(object(b.image_url).url??b.image_url);
 if(type==='image'||b.inlineData||b.inline_data) {
  const source=object(b.source??b.inlineData??b.inline_data);
  return normalizeImage(source.data,source.media_type??source.mimeType??source.mime_type);
 }
 if(type==='function_call'||type==='tool_use'||b.functionCall||b.function) {
  const f=object(b.functionCall??b.function??b);
  return {type:'call',id:str(b.call_id??f.id??b.id),name:str(f.name),args:parseArgs(f.arguments??f.args??b.input),
   thoughtSignature:str(b.thoughtSignature)||undefined};
 }
 if(type==='function_call_output'||type==='tool_result'||b.functionResponse) {
  const f=object(b.functionResponse);
  const value=object(f.response).output??f.response??b.output??b.content;
  return {type:'result',id:str(b.call_id??b.tool_use_id??f.id),output:Array.isArray(value)?asText(value):output(value)};
 }
 if(typeof b.text==='string'&&b.text)return {type:'text',text:b.text};
}

export function decodeRequest(protocol:Protocol, body:Wire, model=''):GatewayRequest {
 const gemini=protocol==='gemini';
 const config=object(body.generationConfig);
 const thinking=object(config.thinkingConfig);
 const budget=number(object(body.thinking).budget_tokens??thinking.thinkingBudget);
 const effort=str(body.reasoning_effort??object(body.reasoning).effort??object(body.output_config).effort??thinking.thinkingLevel).toLowerCase();
 const system=[asText(body.instructions??body.system??object(body.systemInstruction).parts)];
 const messages:GatewayMessage[]=[];
 const pending=new Map<string,string[]>();
 const items=gemini?body.contents:protocol==='responses'?body.input:body.messages;
 for(const item of typeof items==='string'?[{role:'user',content:items} as Wire]:list(items)){
  const content=item.content??item.parts;
  if(item.role==='system'||item.role==='developer'){system.push(asText(content));continue;}
  const role=item.role==='assistant'||item.role==='model'||item.type==='function_call'||item.type==='reasoning'?'assistant':'user';
  const parts:Wire[]=item.role==='tool'?[{type:'function_call_output',call_id:item.tool_call_id,output:content}]:
   item.type&&item.type!=='message'?[item]:[
    ...(item.reasoning_content?[{type:'thinking',thinking:item.reasoning_content}]:[]),
    ...(typeof content==='string'?[{text:content}]:list(content)),...list(item.tool_calls),
   ];
  const blocks:GatewayBlock[]=[];
  for(const part of parts){
   const b=decodeBlock(part);
   if(!b)continue;
   if(gemini&&b.type==='call'){
    b.id ||= crypto.randomUUID();
    pending.set(b.name,[...(pending.get(b.name)??[]),b.id]);
   }
   if(b.type==='result'&&part.functionResponse){
    const queue=pending.get(str(object(part.functionResponse).name));
    if(!b.id)b.id=queue?.shift()??'';
    else if(queue?.includes(b.id))queue.splice(queue.indexOf(b.id),1);
   }
   blocks.push(b);
  }
  if(blocks.length)messages.push({role,blocks});
 }
 const tools=list(body.tools).flatMap(t=>gemini?list(t.functionDeclarations):[object(t.function??t)])
  .filter(t=>str(t.name)).map(t=>({name:str(t.name),description:str(t.description)||undefined,parameters:object(t.parameters??t.input_schema)}));
 return {model:str(body.model)||model,system:system.filter(Boolean).join('\n'),messages,tools,
  maxTokens:number(body.max_tokens??body.max_completion_tokens??body.max_output_tokens??config.maxOutputTokens),
  budget,effort:effort||(budget!==undefined?effortFor(budget):undefined),stream:body.stream===true};
}

// Pair only preceding calls. An unmatched call in a reply is legitimate, but not in replayed history.
export function sanitizeHistory(messages:GatewayMessage[]) {
 const calls=new Map<string,Call>();
 const results=new Map<Call,GatewayBlock>();
 for(const {blocks,role} of messages)for(const b of blocks){
  if(b.type==='call'&&role==='assistant'&&b.id&&b.name&&!calls.has(b.id))calls.set(b.id,b);
  if(b.type==='result'&&role==='user'&&b.output.trim()){
   const call=calls.get(b.id);
   if(call){results.set(call,b);calls.delete(b.id);}
  }
 }

 // Responses lifts reasoning and each parallel call into its own item. Reunite the
 // batch and emit all matched outputs before any intervening assistant notices.
 const turns:GatewayMessage[]=[];
 for(const {role,blocks} of messages){
  const kept=blocks.filter(b=>b.type==='call'?results.has(b):b.type!=='result'&&(b.type!=='text'||b.text.trim()));
  if(!kept.length)continue;
  const previous=turns.at(-1);
  if(previous?.role==='assistant'&&role==='assistant'&&
    (kept.every(b=>b.type==='call')||previous.blocks.every(b=>b.type==='thinking')))previous.blocks.push(...kept);
  else turns.push({role,blocks:kept});
 }
 return turns.flatMap<GatewayMessage>(turn=>{
  const outputs=turn.blocks.flatMap(b=>b.type==='call'?[results.get(b)!]:[]);
  return outputs.length?[turn,{role:'user',blocks:outputs}]:[turn];
 });
}

export function encodeRequest(protocol:Protocol, ir:GatewayRequest):Wire {
 const {model,system,maxTokens,effort,tools=[]}=ir;
 const budget=ir.budget??(effort&&Object.hasOwn(budgets,effort)?budgets[effort]:undefined);
 const messages:Wire[]=[];
 const names=new Map<string,string>();
 const chat=protocol==='chat', responses=protocol==='responses', gemini=protocol==='gemini';
 if(chat&&system)messages.push({role:'system',content:system});
 for(const {role,blocks} of sanitizeHistory(ir.messages)){
  const content:Wire[]=[],calls:Wire[]=[];
  let reasoning='';
  function flush(){
   if(!content.length&&!calls.length&&!reasoning)return;
   const parts=content.splice(0);
   const simple=parts.length===1&&typeof parts[0].text==='string';
   if(gemini)messages.push({role:role==='assistant'?'model':'user',parts});
   else messages.push({role,content:(chat||responses)&&simple?parts[0].text:parts,
    ...(calls.length?{tool_calls:calls.splice(0)}:{}),...(reasoning?{reasoning_content:reasoning}:{})});
   reasoning='';
  }
  for(const b of blocks){
   if(b.type==='text')content.push(gemini?{text:b.text}:{type:responses?(role==='user'?'input_text':'output_text'):'text',text:b.text});
   if(b.type==='image'){
    const {mime,data}=normalizeImage(b.data,b.mime);
    const url='data:'+mime+';base64,'+data;
    content.push(chat?{type:'image_url',image_url:{url}}:responses?{type:'input_image',image_url:url}:
     gemini?{inlineData:{mimeType:mime,data}}:{type:'image',source:{type:'base64',media_type:mime,data}});
   }
   if(b.type==='thinking'){
    if(chat)reasoning+=b.text;
    else if(responses){
     flush();
     messages.push({type:'reasoning',summary:b.text?[{type:'summary_text',text:b.text}]:[],...(b.encrypted?{encrypted_content:b.encrypted}:{})});
    }else if(gemini)content.push({thought:true,text:b.text,thoughtSignature:b.thoughtSignature});
    else content.push({type:'thinking',thinking:b.text,signature:b.signature});
   }
   if(b.type==='call'){
    names.set(b.id,b.name);
    const fn={name:b.name,arguments:JSON.stringify(b.args)};
    if(chat)calls.push({type:'function',id:b.id,function:fn});
    else if(responses){flush();messages.push({type:'function_call',call_id:b.id,...fn});}
    else if(gemini)content.push({functionCall:{id:b.id,name:b.name,args:b.args},thoughtSignature:b.thoughtSignature});
    else content.push({type:'tool_use',id:b.id,name:b.name,input:b.args});
   }
   if(b.type==='result'){
    if(chat||responses){
     flush();
     messages.push(chat?{role:'tool',tool_call_id:b.id,content:b.output}:{type:'function_call_output',call_id:b.id,output:b.output});
    }else content.push(gemini?{functionResponse:{id:b.id,name:names.get(b.id),response:{output:b.output}}}:
     {type:'tool_result',tool_use_id:b.id,content:b.output});
   }
  }
  flush();
 }
 const base={model,...(ir.stream?{stream:true}:{})};
 if(chat)return {...base,messages,...(effort?{reasoning_effort:effort}:{}),...(maxTokens?{max_tokens:maxTokens}:{}),
  ...(tools.length?{tools:tools.map(fn=>({type:'function',function:fn}))}:{})};
 if(responses)return {...base,instructions:system,input:messages,store:false,...(effort?{reasoning:{effort}}:{}),
  ...(maxTokens?{max_output_tokens:maxTokens}:{}),...(tools.length?{tools:tools.map(t=>({type:'function',...t}))}:{})};
 if(gemini)return {contents:messages,...(system?{systemInstruction:{parts:[{text:system}]}}:{}),
  generationConfig:{maxOutputTokens:maxTokens??1800,...(budget!==undefined?{thinkingConfig:{thinkingBudget:budget}}:{})},
  ...(tools.length?{tools:[{functionDeclarations:tools}]}:{})};
 const limit=maxTokens??(budget?budget+1800:1800);
 return {...base,system,messages,max_tokens:limit,
  ...(budget&&budget>0&&limit>1024?{thinking:{type:'enabled',budget_tokens:Math.min(limit-1,Math.max(1024,budget))}}:{}),
  ...(tools.length?{tools:tools.map(({parameters,...t})=>({...t,input_schema:parameters}))}:{})};
}

export function convertRequest(from:Protocol,to:Protocol,body:Wire,model?:string) {
 return encodeRequest(to,decodeRequest(from,body,model));
}

function reply(blocks:GatewayBlock[],complete:boolean,separator=''){
 return {blocks,complete,answer:blocks.flatMap(b=>b.type==='text'?[b.text]:[]).join(separator)};
}

export function parseReply(protocol:Protocol, data:Wire) {
 const choice=list(data.choices)[0], candidate=list(data.candidates)[0];
 const source=protocol==='chat'?{messages:[choice?.message]}:protocol==='responses'?{input:data.output}:
  protocol==='anthropic'?{messages:[{role:'assistant',content:data.content}]}:{contents:[candidate?.content]};
 const complete=protocol==='chat'?!!choice&&(!choice.finish_reason||choice.finish_reason==='stop'||choice.finish_reason==='tool_calls'):
  protocol==='responses'?data.status==='completed':protocol==='anthropic'?['end_turn','stop_sequence','tool_use'].includes(str(data.stop_reason)):
  candidate?.finishReason==='STOP';
 const blocks=decodeRequest(protocol,source).messages.flatMap(m=>m.blocks);
 return reply(blocks,complete,'\n');
}

async function* frames(response:Response){
 const reader=response.body?.getReader();
 if(!reader)throw Error('空响应');
 const decoder=new TextDecoder();
 let buffer='',size=0;
 try{
  while(true){
   const {done,value}=await reader.read();
   size+=value?.byteLength??0;
   if(size>2000000)throw Error('服务商回复过大。');
   buffer+=decoder.decode(value,{stream:!done});
   const chunks=buffer.split(/\r?\n\r?\n/);
   buffer=done?'':chunks.pop()!;
   for(const frame of chunks){
    const lines=frame.split(/\r?\n/);
    const data=lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
    if(!data)continue;
    if(data.trim()==='[DONE]'){yield {type:'[DONE]'};return;}
    const event=object(JSON.parse(data));
    event.type??=lines.find(l=>l.startsWith('event:'))?.slice(6).trim();
    yield event;
   }
   if(done)break;
  }
 }finally{await reader.cancel();}
}

export async function readStream(protocol:Protocol,response:Response,onToken?:(block:GatewayBlock)=>void){
 const blocks:GatewayBlock[]=[];
 const calls=new Map<number,{call:Call;raw:string}>();
 let complete=false,failed=false;
 function append(b?:GatewayBlock){
  if(!b)return;
  blocks.push(b);
  if((b.type==='text'||b.type==='thinking')&&b.text)onToken?.(b);
 }
 function tool(index:unknown,id:unknown,name:unknown,fragment:unknown){
  const i=number(index)??0;
  let entry=calls.get(i);
  if(!entry){
   entry={call:{type:'call',id:'',name:'',args:{}},raw:''};
   calls.set(i,entry);
   append(entry.call);
  }
  entry.call.id ||= str(id);
  entry.call.name+=str(name);
  entry.raw+=str(fragment);
 }
 for await(const event of frames(response)){
  const type=str(event.type);
  if(event.error||['error','response.failed','response.incomplete'].includes(type)){failed=true;break;}
  if(type==='[DONE]'){complete=protocol==='chat'||protocol==='responses'||complete;break;}
  if(protocol==='chat'){
   const choice=list(event.choices)[0];
   if(!choice)continue;
   const d=object(choice.delta);
   if(d.reasoning_content)append({type:'thinking',text:str(d.reasoning_content)});
   if(d.content)append({type:'text',text:str(d.content)});
   for(const part of list(d.tool_calls)){
    const fn=object(part.function);
    tool(part.index,part.id,fn.name,fn.arguments);
   }
   if(choice.finish_reason){complete=['stop','tool_calls'].includes(str(choice.finish_reason));failed=!complete;}
  }else if(protocol==='responses'){
   if(type==='response.output_text.delta')append({type:'text',text:str(event.delta)});
   if(type==='response.reasoning_summary_text.delta'||type==='response.reasoning_text.delta')append({type:'thinking',text:str(event.delta)});
   if(type==='response.output_item.added'){
    const item=object(event.item);
    if(item.type==='function_call')tool(event.output_index,item.call_id,item.name,item.arguments);
   }
   if(type==='response.function_call_arguments.delta')tool(event.output_index,null,null,event.delta);
   if(type==='response.completed'){
    const final=object(event.response);
    complete=!final.status||final.status==='completed';
    if(list(final.output).length){
     const parsed=parseReply('responses',{...final,status:complete?'completed':'incomplete'});
     if(parsed.answer||parsed.blocks.some(b=>b.type==='call'))return parsed;
    }
    break;
   }
  }else if(protocol==='anthropic'){
   const delta=object(event.delta);
   if(type==='content_block_start'){
    const b=object(event.content_block);
    if(b.type==='tool_use')tool(event.index,b.id,b.name,Object.keys(object(b.input)).length?JSON.stringify(b.input):'');
    else append(decodeBlock(b));
   }
   if(delta.type==='text_delta')append({type:'text',text:str(delta.text)});
   if(delta.type==='thinking_delta')append({type:'thinking',text:str(delta.thinking)});
   if(delta.type==='input_json_delta')tool(event.index,null,null,delta.partial_json);
   if(delta.type==='signature_delta'){
    const last=blocks.at(-1);
    if(last?.type==='thinking')last.signature=str(delta.signature);
   }
   if(delta.stop_reason)failed=!['end_turn','stop_sequence','tool_use'].includes(str(delta.stop_reason));
   if(type==='message_stop'){complete=true;break;}
  }else{
   const candidate=list(event.candidates)[0];
   for(const b of list(object(candidate?.content).parts))append(decodeBlock(b));
   if(candidate?.finishReason){complete=candidate.finishReason==='STOP';failed=!complete;}
  }
 }
 for(const {call,raw} of calls.values())call.args=parseArgs(raw);
 return reply(blocks,complete&&!failed);
}
