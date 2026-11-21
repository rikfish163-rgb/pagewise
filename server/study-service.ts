import {notebook,shelf} from './study-organizer.ts';
import {handleProviderSettings,selectedPersonalModel} from './provider-settings.ts';
import type {probeVision} from './vision-probe.ts';
import { askPersonal, type probePersonal, checkRuntimeEndpoint, loadProfile, PersonalError, type PersonalProfile } from './personal-api.ts';
import { resolveTutorSettings, type TutorModelDiscovery, type TutorProcessing } from '../lib/tutor-models.ts';
import type { TutorInput, TutorAnswer } from './tutor.ts';
import { lastAnsweredQuestion, memoryContent, difficultyQuestions, projectLearningContext, retrieveMemories } from './memory-retrieval.ts';

type Message = { role: string; content: string; processing?:TutorProcessing };
type Context = { diagnose?:typeof probePersonal; probe?:typeof probeVision; db:D1Database|undefined; bucket:R2Bucket|undefined; owner:string; key?:string; answer:(input:TutorInput)=>Promise<string|TutorAnswer>; models?:(key:string)=>Promise<TutorModelDiscovery> };
type Doc = {id:string; owner:string; name:string; kind:string; course:string; object_key:string};
type Thread = {mastered?:string;id:string; created:number; owner:string; doc_id:string; page:number; selection_text:string|null; image:string|null; rect:string|null; messages:string; refs:string};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const MAX_FILE=20*1024*1024;
export function sameOriginWrite(request:Request) {
  return request.headers.get('origin')===new URL(request.url).origin&&request.headers.get('sec-fetch-site')!=='cross-site';
}
async function boundedBody(request:Request,max:number):Promise<Uint8Array|null> {
  const declared=request.headers.get('content-length');
  if(declared&&(!/^\d+$/.test(declared)||Number(declared)>max))return null;
  const reader=request.body?.getReader();if(!reader)return new Uint8Array();
  const chunks:Uint8Array[]=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return null;}chunks.push(value);}
  const result=new Uint8Array(size);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;
}
/** Inspect ZIP directory without inflating untrusted PPTX entries. */
function safePptx(bytes:ArrayBuffer):boolean {
  const v=new DataView(bytes);const decoder=new TextDecoder();let end=-1;
  for(let p=v.byteLength-22;p>=Math.max(0,v.byteLength-65557);p--)if(v.getUint32(p,true)===0x06054b50){end=p;break;}
  if(end<0||v.getUint16(end+4,true)||v.getUint16(end+6,true))return false;
  const count=v.getUint16(end+10,true);let p=v.getUint32(end+16,true);let total=0;const names=new Set<string>();
  if(!count||count>3000||p>=end)return false;
  for(let i=0;i<count;i++) {
    if(p+46>end||v.getUint32(p,true)!==0x02014b50||(v.getUint16(p+8,true)&1))return false;
    const compressed=v.getUint32(p+20,true),size=v.getUint32(p+24,true),len=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true);
    if(p+46+len+extra+comment>end||size>MAX_FILE||(size>1_000_000&&size>Math.max(1,compressed)*100))return false;
    total+=size;if(total>50*1024*1024)return false;
    const name=decoder.decode(bytes.slice(p+46,p+46+len));
    if(name.startsWith('/')||name.includes('\\')||name.split('/').includes('..')||names.has(name))return false;
    names.add(name);p+=46+len+extra+comment;
  }
  return names.has('[Content_Types].xml')&&names.has('ppt/presentation.xml');
}
const imageMime=(key:string)=>`image/${key.split('.').pop()}`;
function imageDataUri(key:string,buffer:ArrayBuffer):string {
  const bytes=new Uint8Array(buffer);let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return `data:${imageMime(key)};base64,${btoa(binary)}`;
}
const parseThread=(t:Thread)=>({id:t.id,createdAt:t.created,docId:t.doc_id,page:t.page,...(t.mastered&&t.mastered!=='[]'?{mastered:JSON.parse(t.mastered)}:{}),text:t.selection_text??undefined,image:t.image?`/api/study/threads/${t.id}/image`:undefined,rect:t.rect?JSON.parse(t.rect):undefined,messages:JSON.parse(t.messages),refs:JSON.parse(t.refs)});

/** Request identity is provided exclusively by the Sites server auth helper. */
export async function handleStudy(request:Request,path:string[],ctx:Context):Promise<Response> {
  if(!ctx.owner)return json({error:'请先使用 ChatGPT 登录。'},401);
  if(path.join('/')==='models'&&request.method==='GET') {
    if(!ctx.key||!ctx.models)return json({status:'unavailable',models:[],message:'管理员尚未配置模型列表查询。'},503);
    return json(await ctx.models(ctx.key));
  }
  if(!ctx.db||!ctx.bucket)return json({error:'学习资料存储尚未配置。'},503);
  const {db,bucket,owner}=ctx;
  const getDoc=(id:string)=>db.prepare('SELECT * FROM documents WHERE id=? AND owner=?').bind(id,owner).first<Doc>();
  const getThread=(id:string)=>db.prepare('SELECT * FROM threads WHERE id=? AND owner=?').bind(id,owner).first<Thread>();
  const masteryColumn="(SELECT json_group_array(m.question) FROM study_mastery m WHERE m.thread_id=t.id AND m.owner=t.owner) AS mastered";
  const ensureMastery=()=>db.prepare('CREATE TABLE IF NOT EXISTS study_mastery (owner TEXT NOT NULL, thread_id TEXT NOT NULL, question TEXT NOT NULL, PRIMARY KEY(owner, thread_id, question), FOREIGN KEY(thread_id) REFERENCES threads(id) ON DELETE CASCADE)').run();
  async function projectCandidates(thread:Thread,course:string){
    await ensureMastery();
    return (await db.prepare('SELECT t.*, '+masteryColumn+', d.name AS document_name FROM threads t JOIN documents d ON d.id=t.doc_id WHERE t.owner=? AND d.owner=? AND d.course=? AND t.id<>? ORDER BY t.created DESC LIMIT 100').bind(owner,owner,course,thread.id).all<Thread & {document_name:string}>()).results;
  }
  try {
    if(request.method==='POST') {
      const body=await boundedBody(request,path.join('/')==='docs'?MAX_FILE+128*1024:path[0]==='personal-api'?64*1024:3_100_000);
      if(!body)return json({error:'请求过大，请缩小文件或选区。'},413);
      request=new Request(request.url,{method:request.method,headers:request.headers,body:body as BodyInit});
    }
    if(path.join('/')==='notebook' && ['GET','POST'].includes(request.method))return notebook(request,db,owner);
    if(path[0]==='personal-api')return await handleProviderSettings(request,path,{bucket,owner,probe:ctx.probe,diagnose:ctx.diagnose});
    if(path.join('/')==='state'&&request.method==='GET') {
      await shelf(db);
      const docs=await db.prepare('SELECT id,name,kind,course,coalesce(s.pinned,0) pinned,coalesce(nullif(s.visited,0),created) visited FROM documents LEFT JOIN shelf s ON s.doc=id WHERE owner=? ORDER BY visited DESC').bind(owner).all<Pick<Doc,'id'|'name'|'kind'|'course'>>();
      await ensureMastery();
      const threads=await db.prepare('SELECT t.*, '+masteryColumn+' FROM threads t WHERE owner=? ORDER BY created').bind(owner).all<Thread>();
      const courses=new Map(docs.results.map(doc=>[doc.id,doc.course]));
      return json({docs:docs.results,threads:threads.results.map(thread=>{
        const parsed=parseThread(thread);
        if(!parsed.refs.length)return parsed;
        const question=lastAnsweredQuestion(parsed.messages);
        const course=courses.get(thread.doc_id);
        const storedRefs=new Set<string>(parsed.refs);
        const candidates=threads.results.filter(candidate=>candidate.id!==thread.id&&storedRefs.has(candidate.id)&&course!==undefined&&courses.get(candidate.doc_id)===course);
        const valid=new Set(question===undefined?[]:retrieveMemories({selection:thread.selection_text,question},candidates).map(candidate=>candidate.id));
        for(const candidate of candidates)if(candidate.doc_id===thread.doc_id&&/没懂|不懂|不会|不理解|搞不清|困惑/.test(lastAnsweredQuestion(JSON.parse(candidate.messages))??''))valid.add(candidate.id);
        return {...parsed,refs:parsed.refs.filter((id:string)=>valid.has(id))};
      })});
    }
    if(path.length===1&&path[0]==='docs'&&request.method==='POST') {
      const form=await request.formData();const file=form.get('file');const course=String(form.get('course')??'').trim();
      if(!(file instanceof File)||!course||course.length>100||file.name.length>200||!file.size||file.size>MAX_FILE)return json({error:'请选择不超过 20 MB 的文件，并填写课程（最多 100 字）。'},400);
      const kind=file.name.toLowerCase().split('.').pop();
      if(!['pdf','pptx'].includes(kind??''))return json({error:'仅支持 PDF 和 PPTX 文件。'},400);
      const bytes=await file.arrayBuffer();const magic=new Uint8Array(bytes,0,Math.min(5,bytes.byteLength));
      const mime=kind==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      if((file.type&&file.type!==mime&&file.type!=='application/octet-stream')||(kind==='pdf'?!new TextDecoder().decode(magic).startsWith('%PDF-'):!safePptx(bytes)))return json({error:'文件格式不符，或 PPTX 压缩包超过安全限制。'},400);
      const id=crypto.randomUUID();const objectKey=`documents/${id}`;
      await bucket.put(objectKey,bytes);
      try {await db.prepare('INSERT INTO documents (id,owner,name,kind,course,object_key,created) VALUES (?,?,?,?,?,?,?)').bind(id,owner,file.name,kind,course,objectKey,Date.now()).run();}
      catch(e){await bucket.delete(objectKey);throw e;}
      return json({id});
    }
    if(path[0]==='docs'&&path[1]) {
      const doc=await getDoc(path[1]);if(!doc)return json({error:'找不到这份资料。'},404);
      if(path.length===3 && path[2]==='organize' && request.method==='POST'){
        const v=await request.json() as {pinned?:boolean;course?:string;visit?:boolean};
        await shelf(db);
        if(typeof v.course==='string' && v.course.trim() && v.course.length<=100)await db.prepare('UPDATE documents SET course=? WHERE id=? AND owner=?').bind(v.course.trim(),doc.id,owner).run();
        if(typeof v.pinned==='boolean')await db.prepare('INSERT INTO shelf(doc,pinned) VALUES(?,?) ON CONFLICT(doc) DO UPDATE SET pinned=excluded.pinned').bind(doc.id,Number(v.pinned)).run();
        if(v.visit===true)await db.prepare('INSERT INTO shelf(doc,visited) VALUES(?,?) ON CONFLICT(doc) DO UPDATE SET visited=excluded.visited').bind(doc.id,Date.now()).run();
        return json({ok:true});
      }
      if(path.length===3&&path[2]==='file'&&request.method==='GET') {
        const object=await bucket.get(doc.object_key);if(!object)return json({error:'资料文件不可用。'},404);
        const mime=doc.kind==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.presentationml.presentation';
        return new Response(object.body,{headers:{'Content-Type':mime,'Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(doc.name)}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
      }
      if(path.length===2&&request.method==='DELETE') {
        // Delete the binary first: a storage failure leaves the record available for retry.
        const images=await db.prepare('SELECT image FROM threads WHERE doc_id=? AND owner=? AND image IS NOT NULL').bind(doc.id,owner).all<{image:string}>();
        for(const {image} of images.results)await bucket.delete(image);
        await bucket.delete(doc.object_key);
        await db.prepare('UPDATE threads SET refs=(SELECT json_group_array(value) FROM json_each(threads.refs) WHERE value NOT IN (SELECT id FROM threads WHERE doc_id=? AND owner=?)) WHERE owner=?').bind(doc.id,owner,owner).run();
        await db.prepare('DELETE FROM threads WHERE doc_id=? AND owner=?').bind(doc.id,owner).run();
        await db.prepare('DELETE FROM documents WHERE id=? AND owner=?').bind(doc.id,owner).run();
        return json({ok:true});
      }
    }
    if(path.length===1&&path[0]==='threads'&&request.method==='POST') {
      const v=await request.json() as Record<string,unknown>;
      const text=typeof v.text==='string'?v.text.trim():undefined;const image=typeof v.image==='string'?v.image:undefined;
      if(typeof v.docId!=='string'||!Number.isInteger(v.page)||Number(v.page)<1||(!text&&!image&&v.unanchored!==true)||(text?.length??0)>20000||(image&&(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image)||image.length>3_000_000)))return json({error:'请选择有效页码和文字或图片区域。'},400);
      if(v.rect!==undefined&&(!v.rect||typeof v.rect!=='object'||Object.values(v.rect).some(x=>typeof x!=='number'||!Number.isFinite(x))))return json({error:'图片区域无效。'},400);
      if(!await getDoc(v.docId))return json({error:'找不到这份资料。'},404);
      const id=crypto.randomUUID();let imageKey:string|null=null;
      if(image) {
        const [header,base64]=image.split(',');const extension=header.match(/^data:image\/(png|jpeg|webp);base64$/)![1];
        let binary:string;try{binary=atob(base64);}catch{return json({error:'图片数据无效。'},400);}
        imageKey=`selections/${id}.${extension}`;
        await bucket.put(imageKey,Uint8Array.from(binary,c=>c.charCodeAt(0)));
      }
      try {await db.prepare('INSERT INTO threads (id,owner,doc_id,page,selection_text,image,rect,messages,refs,created) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(id,owner,v.docId,v.page,text??null,imageKey,v.rect?JSON.stringify(v.rect):null,'[]','[]',Date.now()).run();}
      catch(e){if(imageKey)await bucket.delete(imageKey);throw e;}
      return json({id});
    }
    if(path[0]==='threads'&&path[1]) {
      const thread=await getThread(path[1]);if(!thread)return json({error:'找不到这个问题线程。'},404);
      if(path.length===3&&path[2]==='image'&&request.method==='GET') {
        if(!thread.image)return json({error:'这个线程没有图片选区。'},404);
        const object=await bucket.get(thread.image);if(!object)return json({error:'图片选区不可用。'},404);
        return new Response(object.body,{headers:{'Content-Type':imageMime(thread.image),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
      }
      if(path.length===2&&request.method==='DELETE') {
        if(thread.image)await bucket.delete(thread.image);
        await db.prepare('UPDATE threads SET refs=(SELECT json_group_array(value) FROM json_each(threads.refs) WHERE value<>?) WHERE owner=?').bind(thread.id,owner).run();
        await db.prepare('DELETE FROM threads WHERE id=? AND owner=?').bind(thread.id,owner).run();return json({ok:true});
      }
      if(path.length===3&&path[2]==='mastery'&&request.method==='POST'){
        const {question,mastered}=await request.json() as {question:string;mastered:boolean};
        if(typeof mastered!=='boolean'||!difficultyQuestions(JSON.parse(thread.messages)).includes(question))return json({error:'找不到这条待巩固记录。'},400);
        await ensureMastery();
        await db.prepare(mastered?'INSERT OR IGNORE INTO study_mastery(owner,thread_id,question) VALUES(?,?,?)':'DELETE FROM study_mastery WHERE owner=? AND thread_id=? AND question=?').bind(owner,thread.id,question).run();
        return json({ok:true});
      }
      if(path.length===3&&path[2]==='project-memory'&&request.method==='POST'){
        const {question,omitPrimaryText}=await request.json() as {question?:string;omitPrimaryText?:boolean};
        if(typeof question!=='string'||question.length>4000)return json({error:'问题长度无效'},400);
        const doc=await getDoc(thread.doc_id);if(!doc)return json({error:'资料已删除。'},404);
        const candidates=await projectCandidates(thread,doc.course);
        const preferred=retrieveMemories({selection:omitPrimaryText?null:thread.selection_text,question},candidates);
        return json({learningContext:projectLearningContext(candidates,preferred)});
      }
      if(path.length===3&&path[2]==='local-answer'&&request.method==='POST'){
        const {question,answer,previous}=await request.json() as {question:string;answer:string;previous:number};
        const history=JSON.parse(thread.messages);
        if(typeof question!=='string'||typeof answer!=='string'||!answer.trim()||!question.trim()||answer.length>100000||question.length>4000)return json({error:'问答长度无效'},400);
        if(previous!==history.length)return json({error:'讨论已更新，请刷新'},409);
        history.push({role:'user',content:question,createdAt:Date.now()},{role:'assistant',content:answer});
        const result=await db.prepare('UPDATE threads SET messages=? WHERE id=? AND owner=? AND messages=?').bind(JSON.stringify(history),thread.id,owner,thread.messages).run();
        return (result.meta?.changes??(result as unknown as {changes:number}).changes)?json({answer,refs:[]}):json({error:'讨论已更新，请刷新'},409);
      }
      if(path.length===3&&path[2]==='ask'&&request.method==='POST') {
        const v=await request.json() as {omitPrimaryImage?:boolean; omitPrimaryText?:boolean; context?:string; attachment?:string; source?:unknown; revision?:unknown; question?:unknown; model?:unknown; reasoningEffort?:unknown; speed?:unknown};const question=typeof v.question==='string'?v.question.trim():'';
        if(!question||question.length>4000)return json({error:'问题不能为空，且不超过 4000 字。'},400);
        if(v.context!==undefined&&(typeof v.context!=='string'||v.context.length>40000))return json({error:'引用过长，请减少页数。'},400);
        if(v.attachment!==undefined&&(typeof v.attachment!=='string'||v.attachment.length>2800000||!/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(v.attachment)))return json({error:'附图格式无效'},400);
        const primaryImage=v.omitPrimaryImage===true?null:thread.image;
        let personal:PersonalProfile|null=null;
        if(v.source!==undefined&&v.source!=='personal')return json({error:'模型来源无效。'},400);
        if(v.source==='personal'){personal=await loadProfile(bucket,owner);if(!personal||personal.revision!==v.revision)return json({error:'自带 API 配置已变更，请重新打开模型来源。'},409);personal=selectedPersonalModel(personal,v.model);checkRuntimeEndpoint(personal,request.url);if((primaryImage||v.attachment)&&!personal.vision)return json({error:'自带模型未启用图片输入。'},400);}
        let settings;
        try { settings=personal?{}:resolveTutorSettings(v); }
        catch(error) { return json({error:(error as Error).message},400); }
        const history:Message[]=JSON.parse(thread.messages);const updated=[...history,{role:'user',content:question,createdAt:Date.now()}];
        const pending=JSON.stringify(updated);
        const saved=await db.prepare('UPDATE threads SET messages=? WHERE id=? AND owner=? AND messages=?').bind(pending,thread.id,owner,thread.messages).run();
        if((saved.meta?.changes??(saved as unknown as {changes:number}).changes)===0)return json({error:'线程刚刚更新，请刷新后重新提问。'},409);
        if(!personal&&!ctx.key)return json({error:'问题已保存。管理员尚未配置 OpenAI API 密钥，请稍后重试。'},503);
        const doc=await getDoc(thread.doc_id);if(!doc)return json({error:'资料已删除。'},404);
        const candidates=await projectCandidates(thread,doc.course);
        const primaryText=v.omitPrimaryText===true?null:thread.selection_text;
        const relevant=retrieveMemories({selection:primaryText,question},candidates);
        const learningContext=projectLearningContext(candidates,relevant);
        const difficulty=candidates.find(t=>t.doc_id===doc.id&&!relevant.some(r=>r.id===t.id)&&difficultyQuestions(JSON.parse(t.messages)).some(q=>!JSON.parse(t.mastered??'[]').includes(q)));
        if(difficulty && relevant.length<3)relevant.push(difficulty);
        const refs=relevant.map(t=>t.id);const memories=relevant.map(memoryContent);
        try {
          let image:string|undefined;
          if(primaryImage&&!v.attachment) {
            const object=await bucket.get(primaryImage);
            if(!object)return json({error:'问题已保存，但图片选区不可用，请重新框选。'},404);
            image=imageDataUri(primaryImage,await object.arrayBuffer());
          }
          const input={text:[primaryText,v.context].filter(Boolean).join("\n")||undefined,image:v.attachment??image,question,history:history.slice(-20),memories,learningContext};
          const result=personal?await askPersonal(personal,input):await ctx.answer({...input,key:ctx.key!,...settings});
          const {answer,processing}=typeof result==='string'?{answer:result,processing:undefined}:result;
          updated.push({role:'assistant',content:answer,...(processing?{processing}:{})});const finished=await db.prepare('UPDATE threads SET messages=?,refs=? WHERE id=? AND owner=? AND messages=?').bind(JSON.stringify(updated),JSON.stringify(refs),thread.id,owner,pending).run();
          if((finished.meta?.changes??(finished as unknown as {changes:number}).changes)===0)return json({error:'线程在回答期间发生变更，问题仍已保存，请刷新后重试。'},409);
          return json({answer,refs,...(processing?{processing}:{})});
        }catch(error){
          if(personal)return json({error:'问题已保存。'+(error instanceof PersonalError?error.message:'自带 API 连接失败，请检查地址、接口格式或稍后重试。')},502);
          const status=error instanceof Error?error.message.match(/^OpenAI 未完成讲解（(\d{3})）/)?.[1]:undefined;
          const message=status==='401'||status==='403'?'问题已保存。请管理员检查 OpenAI 密钥及模型权限。':status==='429'?'问题已保存。API 配额或速率受限，请检查余额或稍后重试。':'问题已保存，但 AI 暂时无法回答。请稍后重试。';
          return json({error:message},502);
        }
      }
    }
    return json({error:'找不到这个操作。'},404);
  } catch(error) {
    if(error instanceof PersonalError)return json({error:error.message},400);
    if(error instanceof SyntaxError||error instanceof TypeError)return json({error:'请求内容无效。'},400);
    return json({error:'资料服务暂时不可用，请稍后重试。'},503);
  }
}
