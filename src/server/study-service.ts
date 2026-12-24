import {inflateRawSync} from 'node:zlib';
import { handleE2EEVault } from './e2ee-vault-service.ts';
import { handleCourseSkills } from './course-skills-service.ts';
import { handleLearnerProfile, buildDecoupledPromptContext, recordFollowUp } from './learner-profile-service.ts';
import { handleAcademicMcp } from './academic-mcp.ts';
import { handleStudyTools } from './study-tools.ts';
import { handleExternalSync } from './external-sync-service.ts';
import { handleFsrsReview } from './fsrs-review-service.ts';
import { handleFocus } from './focus-service.ts';
import { handleDailyDigest } from './daily-digest-service.ts';
import { handleMemoryRoutes } from './memory-routes.ts';
import { handleDevClockRequest, getLogicalNow } from './dev-clock.ts';
import {buildInvalidateEvidenceStmt,buildCancelMemoryJobsStmt,retrieveMemoryForAsk} from './memory-signals.ts';
import {manageProject,projectName,studyTables} from './study-projects.ts';
import {learningAccount,commitAnswer,changed,parseCreditCursor,validRequestId,requestFingerprint,claimCreditRequest,releaseCreditRequest,creditQuote,sitePricing,settleSiteAnswer} from './learning-credits.ts';
import {holdForOperation,openSiteOperation,runSiteCall,siteReceipt,UnpricedSiteUsage,type SiteOperation} from './site-billing.ts';
import {makeSearchTask, memoryMatches, memoryPromptData, type ModelTask, type MemorySourceRef} from '../lib/learning-memory.ts';
import {ProjectMemory, memorySourceRefs} from './project-memory.ts';
import {notebook,shelf} from './study-organizer.ts';
import {handleHighlights} from './study-highlights.ts';
import {handleNoteIntelligence} from './study-note-graph.ts';
import {handleNotes} from './study-notes.ts';
import {handleProviderSettings,selectedPersonalModel} from './provider-settings.ts';
import type {probeVision} from './vision-probe.ts';
import { askPersonal, type probePersonal, checkRuntimeEndpoint, loadActiveProfile, PersonalError, type PersonalProfile } from './personal-api.ts';
import {ensureFreshOAuthProfile,OAuthRefreshError} from './oauth-refresh.ts';
import { VaultDecryptionError } from './vault-crypto.ts';
import { resolveTutorSettings, type TutorModelDiscovery, type TutorProcessing, type TutorSettings } from '../lib/tutor-models.ts';
import type { TutorInput, TutorAnswer } from './tutor.ts';
import { lastAnsweredQuestion, memoryContent, difficultyQuestions, projectLearningContext, retrieveMemories } from './memory-retrieval.ts';
import {sanitizeMessageSources} from '../lib/workspace-sources.ts';
import type {MessageSource} from '../lib/workspace-model.ts';

type Message = { turnId?:string; requestId?:string; role: string; content: string; processing?:TutorProcessing; createdAt?:number; page?:number; excerpt?:string; memorySources?:MemorySourceRef[]; sources?:MessageSource[] };
type Context = { origin?:string; env?:Cloudflare.Env; waitUntil?:(task:Promise<unknown>)=>void; diagnose?:typeof probePersonal; probe?:typeof probeVision; db:D1Database|undefined; bucket:R2Bucket|undefined; owner:string; displayName?:string|null; key?:string; baseUrl?:string; defaultModel?:string; siteModelPause?:string; siteUsagePricing?:boolean; vaultSecrets?:readonly string[]; answer:(input:TutorInput)=>Promise<string|TutorAnswer>; models?:(key:string)=>Promise<TutorModelDiscovery>; latexCompilerFetch?:typeof fetch };
type Doc = {id:string; owner:string; name:string; kind:string; course:string; object_key:string};
type Thread = {version?:number;mastered?:string;id:string; created:number; owner:string; doc_id:string; page:number; selection_text:string|null; image:string|null; rect:string|null; messages:string; refs:string};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const pausedSiteModel=(message:string)=>json({error:message,code:'site_model_paused'},503);
const MAX_FILE=50*1024*1024;

function documentFileResponse(object:R2ObjectBody, length:number, headers:Headers, status=200):Response {
  headers.set('Content-Length', String(length));
  const body = typeof FixedLengthStream === 'function'
    ? object.body.pipeThrough(new FixedLengthStream(length))
    : object.body;
  return new Response(body,{status,headers});
}

async function readDocumentFile(request:Request, bucket:R2Bucket, doc:Doc):Promise<Response> {
  const range = request.headers.get('Range')?.match(/^bytes=(\d*)-(\d*)$/i);
  const validator = request.headers.get('If-None-Match');
  const hasRange = range && (range[1] || range[2]) &&
    (!range[1] || !range[2] || Number(range[1]) <= Number(range[2]));
  const metadata = hasRange || validator ? await bucket.head(doc.object_key) : await bucket.get(doc.object_key);
  if (!metadata) return json({error:'资料文件不可用。'},404);

  const headers = new Headers({
    'Content-Type': doc.kind === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
    'Cache-Control': 'private, no-cache, no-transform',
    'Accept-Ranges': 'bytes',
    'ETag': metadata.httpEtag,
    'X-Content-Type-Options': 'nosniff',
  });
  if (validator === '*' || validator?.match(/(?:W\/)?"[^"]*"/g)?.some(tag => tag.replace(/^W\//, '') === metadata.httpEtag)) {
    return new Response(null,{status:304,headers});
  }

  const {size} = metadata;
  const ifRange = request.headers.get('If-Range');
  if (hasRange && (!ifRange || ifRange === metadata.httpEtag)) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    if (start > end) {
      headers.set('Content-Range', `bytes */${size}`);
      return new Response(null,{status:416,headers});
    }
    const length = end - start + 1;
    const part = await bucket.get(doc.object_key,{range:{offset:start,length}});
    if (!part) return json({error:'资料文件不可用。'},404);
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    return documentFileResponse(part,length,headers,206);
  }

  const object = 'body' in metadata ? metadata as R2ObjectBody : await bucket.get(doc.object_key);
  if (!object) return json({error:'资料文件不可用。'},404);
  return documentFileResponse(object,object.size,headers);
}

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
function hasPdfHeader(bytes:ArrayBuffer){
  const header=new TextDecoder().decode(bytes.slice(0,1024));
  if(!header.startsWith('%PDF-'))return false;
  // A magic prefix alone (including an empty version line) is not a payload.
  const payload=header.slice(5);
  return /^\d/.test(payload)?/^(?:1\.[0-7]|2\.0)[\t ]*[\r\n]+\s*\S/.test(payload):payload.trim().length>=4;
}

/** Inspect local headers as well as the directory. Only inflate bounded metadata. */
function safePptx(bytes:ArrayBuffer):boolean {
  const v=new DataView(bytes);const decoder=new TextDecoder();let end=-1;
  for(let p=v.byteLength-22;p>=Math.max(0,v.byteLength-65557);p--)if(v.getUint32(p,true)===0x06054b50){end=p;break;}
  if(end<0||v.getUint32(0,true)!==0x04034b50||v.getUint16(end+4,true)||v.getUint16(end+6,true))return false;
  const count=v.getUint16(end+10,true);let p=v.getUint32(end+16,true);let total=0;const names=new Set<string>();
  const directory=p;
  if(!count||count>3000||p>=end||p+v.getUint32(end+12,true)!==end)return false;
  for(let i=0;i<count;i++) {
    if(p+46>end||v.getUint32(p,true)!==0x02014b50||(v.getUint16(p+8,true)&1))return false;
    const compressed=v.getUint32(p+20,true),size=v.getUint32(p+24,true),len=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true);
    if(p+46+len+extra+comment>end||size>MAX_FILE||(size>1_000_000&&size>Math.max(1,compressed)*100))return false;
    total+=size;if(total>200*1024*1024)return false;
    const name=decoder.decode(bytes.slice(p+46,p+46+len));
    if(name.startsWith('/')||name.includes('\\')||name.split('/').includes('..')||names.has(name))return false;
    const local=v.getUint32(p+42,true),method=v.getUint16(p+10,true);
    if(local+30>directory||v.getUint32(local,true)!==0x04034b50||v.getUint16(local+8,true)!==method||
      (method!==0&&method!==8)||v.getUint16(local+26,true)!==len)return false;
    const data=local+30+len+v.getUint16(local+28,true);
    if(data+compressed>directory||decoder.decode(bytes.slice(local+30,local+30+len))!==name)return false;
    if(name==='[Content_Types].xml'||name==='ppt/presentation.xml'){
      if(!size||size>1024*1024)return false;
      const packed=new Uint8Array(bytes,data,compressed);
      let xml:Uint8Array;
      try{xml=method===0?packed:inflateRawSync(packed,{maxOutputLength:size});}
      catch(error){
        if(error instanceof Error&&'code' in error&&['Z_DATA_ERROR','Z_BUF_ERROR','ERR_BUFFER_TOO_LARGE'].includes(String(error.code)))return false;
        throw error;
      }
      if(xml.length!==size)return false;
      const text=decoder.decode(xml);
      if(name==='[Content_Types].xml'){
        const overrides=text.match(/<(?:\w+:)?Override\b[^>]*>/g)??[];
        if(!overrides.some(tag=>/\bPartName\s*=\s*["']\/ppt\/presentation\.xml["']/.test(tag)&&
          /\bContentType\s*=\s*["']application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation\.main\+xml["']/.test(tag)))return false;
      }else if(!/<(?:\w+:)?presentation\b/.test(text))return false;
    }
    names.add(name);p+=46+len+extra+comment;
  }
  return p===end&&names.has('[Content_Types].xml')&&names.has('ppt/presentation.xml');
}
const imageMime=(key:string)=>`image/${key.split('.').pop()}`;
function imageDataUri(key:string,buffer:ArrayBuffer):string {
  const bytes=new Uint8Array(buffer);let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return `data:${imageMime(key)};base64,${btoa(binary)}`;
}
const parseThread=(t:Thread)=>({id:t.id,version:t.version,createdAt:t.created,docId:t.doc_id,page:t.page,...(t.mastered&&t.mastered!=='[]'?{mastered:JSON.parse(t.mastered)}:{}),text:t.selection_text??undefined,image:t.image?`/api/study/threads/${t.id}/image`:undefined,rect:t.rect?JSON.parse(t.rect):undefined,messages:JSON.parse(t.messages),refs:JSON.parse(t.refs)});

/** Request identity is provided exclusively by the standalone session auth helper. */
export async function handleStudy(request:Request,path:string[],ctx:Context):Promise<Response> {
  if(!ctx.owner)return json({error:'请先登录。'},401);
  if(path.join('/')==='models'&&request.method==='GET') {
    if(ctx.siteModelPause)return json({status:'empty',models:[],message:ctx.siteModelPause});
    if(!ctx.key||!ctx.models)return json({status:'unconfigured',models:[],message:'站点默认模型未配置，可接入个人 API 或订阅账号。'});
    return json(await ctx.models(ctx.key));
  }
  if(path.join('/')==='account'&&request.method==='GET') {
    if(!ctx.db)return json({error:'学习账户存储尚未配置。'},503);
    try {if(new URL(request.url).searchParams.get('view')==='quote')return json(await creditQuote(ctx.db,ctx.owner));const cursor=parseCreditCursor(new URL(request.url).searchParams.get('cursor'));return json({displayName:ctx.displayName??null,...await learningAccount(ctx.db,ctx.owner,undefined,cursor)});}
    catch(error) {return error instanceof TypeError?json({error:'积分记录游标无效。'},400):json({error:'学习账户暂时不可用，请稍后重试。'},503);}
  }
  if(!ctx.db||!ctx.bucket)return json({error:'学习资料存储尚未配置。'},503);
  const {db,bucket,owner}=ctx;
  const origin = ctx.origin ?? new URL(request.url).origin;
  const personalOptions = { db, bucket, owner, vaultSecrets:ctx.vaultSecrets, requestUrl:request.url };
  const getDoc=(id:string)=>db.prepare('SELECT * FROM documents WHERE id=? AND owner=?').bind(id,owner).first<Doc>();
  const getThread=(id:string)=>db.prepare('SELECT * FROM threads WHERE id=? AND owner=?').bind(id,owner).first<Thread>();
  const masteryColumn="(SELECT json_group_array(m.question) FROM study_mastery m WHERE m.thread_id=t.id AND m.owner=t.owner) AS mastered";
  const ensureMastery=()=>db.prepare('CREATE TABLE IF NOT EXISTS study_mastery (owner TEXT NOT NULL, thread_id TEXT NOT NULL, question TEXT NOT NULL, mastered_at INTEGER, PRIMARY KEY(owner, thread_id, question), FOREIGN KEY(thread_id) REFERENCES threads(id) ON DELETE CASCADE)').run();
  async function projectCandidates(thread:Thread,course:string){
    await ensureMastery();
    // Evidence.turn is the assistant message index. Include exactly its user/assistant pair.
    const live=thread.version===undefined?'':' AND e.invalidated_at IS NULL';
    return (await db.prepare(`WITH pending AS (
      SELECT t.id,t.doc_id,t.page,t.created,t.selection_text,t.owner,d.name AS document_name,
        (SELECT json_group_array(json(m.value) ORDER BY m.key)
         FROM json_each(t.messages) m
         WHERE json_extract(m.value,'$.role') IN ('user','assistant')
           AND CASE json_extract(m.value,'$.role')
             WHEN 'user' THEN json_extract(t.messages,'$['||(m.key+1)||'].role')='assistant'
             ELSE m.key>0 AND json_extract(t.messages,'$['||max(0,m.key-1)||'].role')='user' END
           AND NOT EXISTS(SELECT 1 FROM memory_evidence e WHERE e.owner=t.owner AND e.thread_id=t.id
             AND e.turn=m.key+(json_extract(m.value,'$.role')='user')${live})) AS messages
      FROM threads t JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner
      WHERE t.owner=? AND d.course=? AND t.id<>?)
      SELECT t.*, ${masteryColumn} FROM pending t WHERE messages<>'[]' ORDER BY created DESC LIMIT 100`)
      .bind(owner,course,thread.id).all<Thread & {document_name:string}>()).results;
  }
  async function askMemory(thread:Thread,course:string,question:string,selectionText:string|null,context:string){
    const candidates=await projectCandidates(thread,course);
    const relevant=retrieveMemories({selection:selectionText,question},candidates);
    const learningContext=projectLearningContext(candidates,relevant);
    const query=question+' '+[selectionText,context].filter(Boolean).join('\n');
    const {topicKeys,snippets}=await retrieveMemoryForAsk({db,owner,course,threadId:thread.id,question,selectionText});
    const catalog=await projectMemory.searchCatalog(course,query,thread.id);
    const preferred=new Set(topicKeys);
    if(preferred.size)catalog.sort((a,b)=>Number(preferred.has(b.key))-Number(preferred.has(a.key)));
    return {candidates,relevant,learningContext,catalog,snippets};
  }
  const projectMemory=new ProjectMemory(db,owner);
  async function personalFor(source:unknown,revision:unknown,model:unknown){
    if(source===undefined)return null;
    if(source!=='personal')throw new PersonalError('模型来源无效。');
    const profile=await loadActiveProfile(bucket,owner,ctx.vaultSecrets);
    if(!profile||profile.revision!==revision)throw new PersonalError('自带 API 配置已变更，请重新打开模型来源。',409);
    const selected=await ensureFreshOAuthProfile({
      profile:selectedPersonalModel(profile,model),profileId:profile.id,bucket,owner,
      vaultSecrets:ctx.vaultSecrets,
    });
    checkRuntimeEndpoint(selected,request.url);
    return selected;
  }
  async function runMemoryModel(task:ModelTask,personal:PersonalProfile|null,settings:Partial<TutorSettings>,purpose:'retrieval'|'index',operation?:SiteOperation){
    const input={question:'整理项目学习记录',history:[],memories:[],modelTask:task};
    if(personal)return askPersonal(personal,input,undefined,undefined,personalOptions);
    if(!ctx.key||!operation)throw Error('站点模型未配置。');
    const result=await runSiteCall(db!,owner,operation,purpose,{...input,key:ctx.key,baseUrl:ctx.baseUrl,defaultModel:ctx.defaultModel,siteUsagePricing:ctx.siteUsagePricing,model:settings.model,reasoningEffort:'low'},ctx.answer);
    return typeof result==='string'?result:result.answer;
  }
  function questionMessage(now:number,question:string,page:unknown,excerpt:unknown):Message{
    return {role:'user',content:question,createdAt:now,
      ...(typeof page==='number'&&Number.isSafeInteger(page)&&page>0?{page}:{}),
      ...(typeof excerpt==='string'?{excerpt:excerpt.slice(0,700)}:{}),
    };
  }
  async function cleanupHighlights(statement:D1PreparedStatement){
    try{await statement.run();}
    catch(error){
      if(!(error instanceof Error)||!/no such table: (main\.)?study_highlights/i.test(error.message))throw error;
    }
  }
  const isDocumentUpload=request.method==='POST'&&path.length===1&&path[0]==='docs';
  const uploadStartedAt=isDocumentUpload?performance.now():0;
  let bodyReceivedAt=uploadStartedAt;
  try {
    if(request.method==='POST'||request.method==='PUT'||request.method==='PATCH') {
      const maxBody=request.method==='PATCH'
        ?128*1024
        :isDocumentUpload
          ?MAX_FILE+128*1024
          :path[0]==='personal-api'
            ?64*1024
            :path[0]==='tools'
              ?6_500_000
              :3_100_000;
      const body=await boundedBody(request,maxBody);
      if(!body)return json({error:'请求过大，请缩小文件或选区。'},413);
      if(isDocumentUpload)bodyReceivedAt=performance.now();
      request=new Request(request.url,{method:request.method,headers:request.headers,signal:request.signal,body:body as BodyInit});
    }
    if(path.join('/')==='notebook' && ['GET','POST'].includes(request.method))return notebook(request,db,owner);
    if(path[0]==='highlights')return await handleHighlights(request,path,db,owner);
    if(path[0]==='notes'&&(path[1]==='graph'||path[1]==='synthesize')) {
      return await handleNoteIntelligence(request,path,{
        db,bucket,owner,key:ctx.key,baseUrl:ctx.baseUrl,defaultModel:ctx.defaultModel,siteModelPause:ctx.siteModelPause,siteUsagePricing:ctx.siteUsagePricing,
        answer:ctx.answer,personalFor,runMemoryModel,
      });
    }
    if(path[0]==='notes')return await handleNotes(request,path,db,owner);
    if(path[0]==='vault-e2ee')return await handleE2EEVault(request,path,{db,owner});
    if(path[0]==='skills')return await handleCourseSkills(request,path,{db,owner});
    if(path[0]==='profile')return await handleLearnerProfile(request,path,{db,owner});
    if(path[0]==='mcp')return await handleAcademicMcp(request,path,{db,owner,origin,env:ctx.env as Record<string,unknown>|undefined,vaultSecrets:ctx.vaultSecrets});
    if(path[0]==='tools')return await handleStudyTools(request,path,{
      db,bucket,owner,key:ctx.key,baseUrl:ctx.baseUrl,defaultModel:ctx.defaultModel,
      siteModelPause:ctx.siteModelPause,siteUsagePricing:ctx.siteUsagePricing,
      vaultSecrets:ctx.vaultSecrets,requestUrl:request.url,answer:ctx.answer,personalFor,
      latexCompilerUrl:ctx.env?.LATEX_COMPILER_URL,
      latexCompilerSecret:ctx.env?.LATEX_COMPILER_SECRET,
      latexCompilerFetch:ctx.latexCompilerFetch,
    });
    if(path[0]==='sync')return await handleExternalSync(request,path,{db,owner,origin,env:ctx.env as Record<string,unknown>|undefined,vaultSecrets:ctx.vaultSecrets});
    if(path[0]==='review'&&path[1]==='fsrs')return await handleFsrsReview(request,path,{db,owner});
    if(path[0]==='focus')return await handleFocus(request,path,{db,owner});
    if(path[0]==='digest')return await handleDailyDigest(request,path,{db,owner,origin,env:ctx.env,vaultSecrets:ctx.vaultSecrets});
    if(path.join('/')==='dev/clock')return await handleDevClockRequest(request,db,owner);
    if(path[0]==='personal-api')return await handleProviderSettings(request,path,{db,bucket,owner,probe:ctx.probe,diagnose:ctx.diagnose,vaultSecrets:ctx.vaultSecrets});
    if(path[0]==='memory') {
      return await handleMemoryRoutes(request,path,{
        db,owner,key:ctx.key,baseUrl:ctx.baseUrl,defaultModel:ctx.defaultModel,siteModelPause:ctx.siteModelPause,
        ensureMastery,personalFor,runMemoryModel,
      });
    }
    if(path.join('/')==='projects'&&request.method==='POST') {
      const body=await request.json() as {name?:unknown}|null;
      const name=projectName(body?.name);
      if(!name)return json({error:'请输入 1 到 100 字的项目名称。'},400);
      await db.prepare('INSERT INTO study_projects(owner,name) VALUES(?,?) ON CONFLICT(owner,name) DO NOTHING').bind(owner,name).run();
      return json({name});
    }
    if(path.join('/')==='projects/manage'&&request.method==='POST'){
      const result=await manageProject(db,owner,await request.json());
      return json(result.body,result.status);
    }
    if(path.join('/')==='guide/dismiss'&&request.method==='POST') {
      await db.prepare('UPDATE site_accounts SET guide_dismissed_at=? WHERE owner=? AND guide_dismissed_at IS NULL')
        .bind(await getLogicalNow(db,owner),owner).run();
      return json({ok:true});
    }
    if(path.join('/')==='state'&&request.method==='GET') {
      await shelf(db);
      const docs=await db.prepare('SELECT id,name,kind,course,coalesce(s.pinned,0) pinned,coalesce(nullif(s.visited,0),created) visited FROM documents LEFT JOIN shelf s ON s.doc=id WHERE owner=? ORDER BY visited DESC').bind(owner).all<Pick<Doc,'id'|'name'|'kind'|'course'>>();
      await ensureMastery();
      const threads=await db.prepare('SELECT t.*, '+masteryColumn+' FROM threads t WHERE owner=? ORDER BY created').bind(owner).all<Thread>();
      const courses=new Map(docs.results.map(doc=>[doc.id,doc.course]));
      const saved=await db.prepare('SELECT name FROM study_projects WHERE owner=? ORDER BY name').bind(owner).all<{name:string}>();
      return json({projects:saved.results.map(row=>row.name),docs:docs.results,threads:threads.results.map(thread=>{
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
    if(isDocumentUpload) {
      const form=await request.formData();const file=form.get('file');const course=String(form.get('course')??'').trim();
      if(!(file instanceof File)||!course||course.length>100||file.name.length>200||!file.size||file.size>MAX_FILE)return json({error:'请选择不超过 50 MB 的文件，并填写课程（最多 100 字）。'},400);
      const kind=file.name.toLowerCase().split('.').pop();
      if(!['pdf','pptx'].includes(kind??''))return json({error:'仅支持 PDF 和 PPTX 文件。'},400);
      const mime=kind==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      const invalidFile=()=>json({error:'文件格式不符，或 PPTX 压缩包超过安全限制。'},400);
      if(file.type&&file.type!==mime&&file.type!=='application/octet-stream')return invalidFile();
      const content=await file.arrayBuffer();
      if(!(kind==='pdf'?hasPdfHeader(content):safePptx(content)))return invalidFile();
      const digest=await crypto.subtle.digest('SHA-256',content);
      const prefix='documents/'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')+'/';
      // Keep legacy samples reusable. New attempts always own distinct R2 keys,
      // so a losing conditional insert can only remove its own object.
      const duplicate=`SELECT id FROM documents WHERE owner=? AND name=? AND kind=? AND course=?
        AND (? OR substr(object_key, 1, ?) = ?) ORDER BY created LIMIT 1`;
      const identity=[owner,file.name,kind,course,Number(form.get('sample')==='1'),prefix.length,prefix];
      const lookup=()=>db.prepare(duplicate).bind(...identity).first<{id:string}>();
      const existing=await lookup();
      if(existing)return json(existing);
      const id=crypto.randomUUID(),objectKey=prefix+id;
      const r2StartedAt=performance.now();
      await bucket.put(objectKey,content);
      const d1StartedAt=performance.now();
      let inserted;
      try{
        inserted=await db.prepare(`INSERT INTO documents (id,owner,name,kind,course,object_key,created)
          SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (${duplicate})`)
          .bind(id,owner,file.name,kind,course,objectKey,await getLogicalNow(db,owner),...identity).run();
      }catch(error){
        // A lost D1 response can follow a successful commit.
        if(!await getDoc(id))await bucket.delete(objectKey);
        throw error;
      }
      if(!changed(inserted)){
        await bucket.delete(objectKey);
        const winner=await lookup();
        return winner?json(winner):json({error:'资料已变更，请重试。'},409);
      }
      const response=json({id});
      response.headers.set('Server-Timing',[
        `body;dur=${(bodyReceivedAt-uploadStartedAt).toFixed(1)}`,
        `validate;dur=${(r2StartedAt-bodyReceivedAt).toFixed(1)}`,
        `r2;dur=${(d1StartedAt-r2StartedAt).toFixed(1)}`,
        `d1;dur=${(performance.now()-d1StartedAt).toFixed(1)}`,
      ].join(', '));
      return response;
    }
    if(path[0]==='docs'&&path[1]) {
      const doc=await getDoc(path[1]);if(!doc)return json({error:'找不到这份资料。'},404);
      if(path.length===3 && path[2]==='organize' && request.method==='POST'){
        const v=await request.json() as {pinned?:boolean;course?:string;visit?:boolean;existingProject?:boolean};
        await shelf(db);
        if(v.course!==undefined){
          const target=projectName(v.course);
          if(!target)return json({error:'请选择有效的目标项目。'},400);
          if(target!==doc.course){
            const [,,updated]=await db.batch([
              db.prepare(`INSERT INTO study_projects(owner,name)
                SELECT ?,? WHERE (?=0 OR EXISTS(SELECT 1 FROM documents WHERE owner=? AND course=?))
                AND EXISTS(SELECT 1 FROM documents WHERE owner=? AND id=?)
                ON CONFLICT(owner,name) DO NOTHING`).bind(owner,target,Number(v.existingProject===true),owner,target,owner,doc.id),
              db.prepare(`INSERT INTO study_projects(owner,name)
                SELECT owner,course FROM documents WHERE owner=? AND id=?
                AND EXISTS(SELECT 1 FROM study_projects WHERE owner=? AND name=?)
                ON CONFLICT(owner,name) DO NOTHING`).bind(owner,doc.id,owner,target),
              db.prepare(`UPDATE documents SET course=? WHERE owner=? AND id=?
                AND EXISTS(SELECT 1 FROM study_projects WHERE owner=? AND name=?)`).bind(target,owner,doc.id,owner,target),
              db.prepare(`UPDATE study_note_sources SET project=? WHERE owner=? AND doc_id=?
                AND EXISTS(SELECT 1 FROM documents WHERE id=? AND owner=? AND course=?)`)
                .bind(target,owner,doc.id,doc.id,owner,target)
            ]);
            const changes=updated.meta?.changes??(updated as unknown as {changes:number}).changes;
            if(!changes)return json({error:'资料或目标项目已变更，请刷新后重试。'},409);
          }
        }
        if(typeof v.pinned==='boolean')await db.prepare('INSERT INTO shelf(doc,pinned) VALUES(?,?) ON CONFLICT(doc) DO UPDATE SET pinned=excluded.pinned').bind(doc.id,Number(v.pinned)).run();
        if(v.visit===true)await db.prepare('INSERT INTO shelf(doc,visited) VALUES(?,?) ON CONFLICT(doc) DO UPDATE SET visited=excluded.visited').bind(doc.id,await getLogicalNow(db,owner)).run();
        return json({ok:true});
      }
      if(path.length===3&&path[2]==='file'&&request.method==='GET') {
        return await readDocumentFile(request,bucket,doc);
      }
      if(path.length===2&&request.method==='DELETE') {
        const tables=await studyTables(db);
        const images=await db.prepare('SELECT image FROM threads WHERE doc_id=? AND owner=? AND image IS NOT NULL')
          .bind(doc.id,owner).all<{image:string}>();
        const keys=images.results.map(row=>row.image);
        const threads='SELECT id FROM threads WHERE owner=?1 AND doc_id=?2';
        // Reject a stale image snapshot inside the transaction. A selection arriving
        // after the commit must instead fail its document-existence check below.
        const deletes=[
          db.prepare(`INSERT INTO credit_settlement_guard(rejected)
            SELECT 1 WHERE EXISTS(SELECT 1 FROM threads WHERE owner=? AND doc_id=? AND image IS NOT NULL
              AND image NOT IN (SELECT value FROM json_each(?)))`).bind(owner,doc.id,JSON.stringify(keys)),
          db.prepare(`UPDATE threads SET refs=(SELECT json_group_array(value) FROM json_each(threads.refs)
            WHERE value NOT IN (${threads})) WHERE owner=?1 AND doc_id<>?2 AND refs<>'[]'`).bind(owner,doc.id),
        ];
        const cleanup:Record<string,string>={
          study_highlights:'doc_id=?2',
          study_flashcard_schedules:`doc_id=?2 OR thread_id IN (${threads})`,
          memory_signal_events:`doc_id=?2 OR thread_id IN (${threads})`,
          study_mastery:`thread_id IN (${threads})`,
          memory_evidence:`thread_id IN (${threads})`,
          memory_jobs:'course IN (SELECT course FROM documents WHERE owner=?1 AND id=?2)',
        };
        for(const [table,where] of Object.entries(cleanup)){
          if(tables.has(table))deletes.push(db.prepare(`DELETE FROM ${table} WHERE owner=?1 AND (${where})`).bind(owner,doc.id));
        }
        if(tables.has('shelf'))deletes.push(db.prepare('DELETE FROM shelf WHERE doc=?').bind(doc.id));
        if(tables.has('study_focus_sessions'))deletes.push(db.prepare('UPDATE study_focus_sessions SET doc_id=NULL WHERE owner=? AND doc_id=?').bind(owner,doc.id));
        // Preserve source snapshots on independent notes, and historical ledger rows.
        deletes.push(db.prepare('DELETE FROM threads WHERE doc_id=? AND owner=?').bind(doc.id,owner),
          db.prepare('DELETE FROM documents WHERE id=? AND owner=?').bind(doc.id,owner));
        try{await db.batch(deletes);}
        catch(error){
          if(error instanceof Error&&/CHECK constraint failed: credit_settlement_requires_live_hold/.test(error.message))
            return json({error:'资料选区已变更，请重新删除。'},409);
          throw error;
        }
        keys.push(doc.object_key);
        for(let i=0;i<keys.length;i+=1000)await bucket.delete(keys.slice(i,i+1000));
        return json({ok:true});
      }
    }
    if(path.length===1&&path[0]==='threads'&&request.method==='POST') {
      const v=await request.json() as Record<string,unknown>;
      const text=typeof v.text==='string'?v.text.trim():undefined;const image=typeof v.image==='string'?v.image:undefined;
      if(typeof v.docId!=='string'||!Number.isInteger(v.page)||Number(v.page)<1||(!text&&!image&&v.unanchored!==true)||(text?.length??0)>20000||(image&&(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image)||image.length>3_000_000)))return json({error:'请选择有效页码和文字或图片区域。'},400);
      if(v.rect!==undefined&&(!v.rect||typeof v.rect!=='object'||Object.values(v.rect).some(x=>typeof x!=='number'||!Number.isFinite(x))))return json({error:'图片区域无效。'},400);
      if(!await getDoc(v.docId))return json({error:'找不到这份资料。'},404);
      const creationId=v.requestId;
      if(creationId!==undefined&&!validRequestId(creationId))return json({error:'requestId 必须是 UUID。'},400);
      const creationKey=creationId?'create:'+creationId:undefined;
      let creationClaim:Awaited<ReturnType<typeof claimCreditRequest>>|undefined;
      if(creationKey){
        const payload={...v};delete payload.requestId;
        creationClaim=await claimCreditRequest(db,owner,creationKey,await requestFingerprint(payload));
        if(creationClaim.conflict)return json({error:'requestId 已用于其他选区。'},409);
        if(creationClaim.response)return json(JSON.parse(creationClaim.response));
        if(creationClaim.busy)return json({error:'选区正在保存，请稍后重试。'},409);
      }
      const id=crypto.randomUUID();let imageKey:string|null=null;
      try {
        if(image) {
          const [header,base64]=image.split(',');const extension=header.match(/^data:image\/(png|jpeg|webp);base64$/)![1];
          let binary:string;try{binary=atob(base64);}catch{return json({error:'图片数据无效。'},400);}
          imageKey=`selections/${id}.${extension}`;
          await bucket.put(imageKey,Uint8Array.from(binary,c=>c.charCodeAt(0)));
        }
        const values=[id,owner,v.docId,v.page,text??null,imageKey,v.rect?JSON.stringify(v.rect):null,'[]','[]',await getLogicalNow(db,owner)];
        const insert=db.prepare(`INSERT INTO threads (id,owner,doc_id,page,selection_text,image,rect,messages,refs,created)
          SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM documents WHERE id=? AND owner=?)
          ${creationKey?'AND EXISTS(SELECT 1 FROM credit_requests WHERE owner=? AND request_id=? AND token=? AND response IS NULL)':''}`)
          .bind(...values,v.docId,owner,...(creationKey?[owner,creationKey,creationClaim!.token]:[]));
        const inserted=creationKey?(await db.batch([insert,
          db.prepare('UPDATE credit_requests SET response=? WHERE owner=? AND request_id=? AND token=? AND changes()>0')
            .bind(JSON.stringify({id}),owner,creationKey,creationClaim!.token),
        ]))[0]:await insert.run();
        if(!changed(inserted)){
          if(imageKey)await bucket.delete(imageKey);
          return json({error:'资料已删除或选区保存冲突，请刷新。'},409);
        }
        return json({id});
      }catch(e){if(imageKey&&!await getThread(id))await bucket.delete(imageKey);throw e;}
      finally{if(creationKey&&creationClaim)await releaseCreditRequest(db,owner,creationKey,creationClaim.token);}
    }
    if(path[0]==='threads'&&path[1]) {
      const thread=await getThread(path[1]);if(!thread)return json({error:'找不到这个问题线程。'},404);
      if(path.length===3&&path[2]==='image'&&request.method==='GET') {
        if(!thread.image)return json({error:'这个线程没有图片选区。'},404);
        const object=await bucket.get(thread.image);if(!object)return json({error:'图片选区不可用。'},404);
        return new Response(object.body,{headers:{'Content-Type':imageMime(thread.image),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
      }
      if(path.length===2&&request.method==='DELETE') {
        await db.prepare('UPDATE threads SET refs=(SELECT json_group_array(value) FROM json_each(threads.refs) WHERE value<>?) WHERE owner=?').bind(thread.id,owner).run();
        await cleanupHighlights(db.prepare('UPDATE study_highlights SET thread_id=NULL, updated_at=? WHERE thread_id=? AND owner=?').bind(await getLogicalNow(db,owner),thread.id,owner));
        await db.prepare('DELETE FROM threads WHERE id=? AND owner=?').bind(thread.id,owner).run();
        if(thread.image)await bucket.delete(thread.image);
        return json({ok:true});
      }
      if(path.length===3&&path[2]==='mastery'&&request.method==='POST'){
        const {question,mastered}=await request.json() as {question:string;mastered:boolean};
        if(typeof mastered!=='boolean'||!difficultyQuestions(JSON.parse(thread.messages)).includes(question))return json({error:'找不到这条待巩固记录。'},400);
        await ensureMastery();
        if (mastered) {
          // Upgrade installations where the lazy table predates mastery timestamps.
          if (!await db.prepare("SELECT 1 FROM pragma_table_info('study_mastery') WHERE name='mastered_at'").first()) {
            try { await db.prepare('ALTER TABLE study_mastery ADD COLUMN mastered_at INTEGER').run(); }
            catch (error) {
              if (!/duplicate column name: mastered_at/i.test(String(error))) throw error;
            }
          }
          await db.prepare('INSERT OR IGNORE INTO study_mastery(owner,thread_id,question,mastered_at) VALUES(?,?,?,?)')
            .bind(owner,thread.id,question,await getLogicalNow(db,owner)).run();
        } else {
          await db.prepare('DELETE FROM study_mastery WHERE owner=? AND thread_id=? AND question=?').bind(owner,thread.id,question).run();
        }
        return json({ok:true});
      }
      if(path.length===3&&path[2]==='project-memory'&&request.method==='POST'){
        const {question,omitPrimaryText,context}=await request.json() as {question?:string;omitPrimaryText?:boolean;context?:string};
        if(typeof question!=='string'||question.length>4000)return json({error:'问题长度无效'},400);
        const doc=await getDoc(thread.doc_id);if(!doc)return json({error:'资料已删除。'},404);
        const {learningContext,catalog,snippets}=await askMemory(thread,doc.course,question,omitPrimaryText?null:thread.selection_text,typeof context==='string'?context.slice(0,3000):'');
        return json({learningContext,catalog,snippets});
      }
      if(path.length===3&&path[2]==='ask'&&request.method==='POST') {
        const v=await request.json() as {operationId?:unknown;requestId?:unknown;maxCredits?:unknown;sourcePage?:number;omitPrimaryImage?:boolean; omitPrimaryText?:boolean; context?:string; attachment?:string; source?:unknown; revision?:unknown; question?:unknown; model?:unknown; reasoningEffort?:unknown; speed?:unknown; sources?:unknown; replaceFromIndex?:unknown};const question=typeof v.question==='string'?v.question.trim():'';
        if(!question||question.length>4000)return json({error:'问题不能为空，且不超过 4000 字。'},400);
        const hasReplace=v.replaceFromIndex!==undefined;
        if(hasReplace&&(typeof v.replaceFromIndex!=='number'||!Number.isSafeInteger(v.replaceFromIndex)||v.replaceFromIndex<0))return json({error:'重发位置无效。'},400);
        const sources=sanitizeMessageSources(v.sources??[],thread.doc_id);
        if(!sources)return json({error:'本轮引用来源无效，请重新选择页面后再提问。'},400);
        if(v.context!==undefined&&(typeof v.context!=='string'||v.context.length>40000))return json({error:'引用过长，请减少页数。'},400);
        if(v.attachment!==undefined&&(typeof v.attachment!=='string'||v.attachment.length>2800000||!/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(v.attachment)))return json({error:'附图格式无效'},400);
        const primaryImage=v.omitPrimaryImage===true?null:thread.image;
        const personal=await personalFor(v.source,v.revision,v.model);
        if(personal&&(primaryImage||v.attachment)&&!personal.vision)return json({error:'自带模型未启用图片输入。'},400);
        let settings;
        try { settings=personal?{}:resolveTutorSettings(v,{
          allowCustomModel:Boolean(ctx.baseUrl),defaultModel:ctx.defaultModel,preferDefaultForLegacyOpenAi:Boolean(ctx.baseUrl),
        }); }
        catch(error) { return json({error:(error as Error).message},400); }
        let operation:SiteOperation|undefined;
        const cancelled=()=>json({error:'生成已停止，本次未扣费。'},499);
        if(request.signal.aborted)return cancelled();
        if((v.operationId!==undefined&&!validRequestId(v.operationId))||(v.requestId!==undefined&&!validRequestId(v.requestId)))return json({error:'请求标识无效。'},400);
        const requestId=v.operationId??v.requestId;
        const rawHistory:Message[]=JSON.parse(thread.messages);
        const from=hasReplace?v.replaceFromIndex as number:rawHistory.length;
        const sameTurn=hasReplace&&rawHistory[from]?.requestId===requestId&&requestId!==undefined;
        if(!personal){
          // Append evidence only when present so pre-source request fingerprints still replay.
          const parts=[thread.id,question,v.context??null,v.attachment??null,v.omitPrimaryImage??false,v.omitPrimaryText??false,v.sourcePage??null,settings,...(sources.length?[sources]:[])];
          const opened=await openSiteOperation(db,owner,requestId,parts,v.maxCredits,'answer',
            hasReplace?{index:from,retryOfAppend:sameTurn}:undefined);
          if(opened.reply)return opened.reply;
          operation=opened.operation;
        }
        // Cancellation and settlement compete on the same live claim, fenced by token.
        let release:Promise<void>|undefined;
        const cancel=()=>{
          if(!operation)return;
          release=releaseCreditRequest(db,owner,operation.id,operation.token);
          ctx.waitUntil?.(release);
        };
        request.signal.addEventListener('abort',cancel,{once:true});
        try {
          if(request.signal.aborted)return cancelled();
          if(operation){
            if(ctx.siteModelPause)return pausedSiteModel(ctx.siteModelPause);
            const rejected=await holdForOperation(db,owner,operation,v.maxCredits,sitePricing.answerCap);
            if(rejected)return rejected;
          }
          if(from>rawHistory.length||from<rawHistory.length&&rawHistory[from].role!=='user')
            return json({error:'讨论记录已变更，请刷新后重试。'},409);
          const history=rawHistory.slice(0,from);
          const retry=!hasReplace&&operation&&history.at(-1)?.role==='user'&&history.at(-1)?.requestId===operation.id
            ?history.pop():undefined;
          if(sameTurn&&from!==rawHistory.length-1)return json({error:'讨论记录已变更，请刷新后重试。'},409);
          const turnId=(sameTurn?rawHistory[from]:retry)?.turnId??crypto.randomUUID();
          const now=await getLogicalNow(db,owner);
          const updated=[...history,{...questionMessage(now,question,v.sourcePage,v.context??(v.omitPrimaryText?'':thread.selection_text)),turnId,...(operation?{requestId:operation.id}:{})}];
          const syncThreadPage=history.length===0&&!thread.image&&(!thread.selection_text||thread.selection_text==='按页提问')&&typeof v.sourcePage==='number'&&Number.isSafeInteger(v.sourcePage)&&v.sourcePage>0?v.sourcePage:thread.page;
          const pending=hasReplace?thread.messages:JSON.stringify(updated);
          if(request.signal.aborted)return cancelled();
          // Keep unanswered new questions recoverable. Edits stay entirely in memory.
          if(!hasReplace){
            const saved=await db.prepare(`UPDATE threads SET messages=?, page=? WHERE id=? AND owner=? AND messages=?${thread.version===undefined?'':' AND version=?'}`)
              .bind(pending,syncThreadPage,thread.id,owner,thread.messages,...(thread.version===undefined?[]:[thread.version])).run();
            if(!changed(saved))return json({error:'线程刚刚更新，请刷新后重新提问。'},409);
          }
          const savedHint=hasReplace?'原讨论已保留。':'问题已保存。';
          if(!personal&&!ctx.key)return json({error:savedHint+'管理员尚未配置站点模型密钥，请稍后重试。'},503);
          const doc=await getDoc(thread.doc_id);if(!doc)return json({error:'资料已删除。'},404);
          const primaryText=v.omitPrimaryText===true?null:thread.selection_text;
          const {candidates,relevant,learningContext,catalog,snippets}=await askMemory(thread,doc.course,question,primaryText,v.context??'');
          if(request.signal.aborted)return cancelled();
          const difficulty=candidates.find(t=>t.doc_id===doc.id&&!relevant.some(r=>r.id===t.id)&&difficultyQuestions(JSON.parse(t.messages)).some(q=>!JSON.parse(t.mastered??'[]').includes(q)));
          if(difficulty && relevant.length<3)relevant.push(difficulty);
          const text=[primaryText,v.context].filter(Boolean).join("\n")||undefined;
          let matching:ReturnType<typeof memoryMatches>|undefined;
          try{
            if(catalog.length){
              const task=makeSearchTask(question,text??'',history.findLast(message=>message.role==='user')?.content??'',catalog);
              const matches=memoryMatches(await runMemoryModel(task,personal,settings,'retrieval',operation),catalog);
              if(matches.length)matching=matches;
            }
           }catch{
            // An unusable model search can fall back to the existing context free of charge.
            const search=operation?.calls.find(call=>call.purpose==='retrieval');
            if(search)search.chargeable=false;
          }
          const local=matching?[]:relevant.slice(0,3);
          const refs=local.map(t=>t.id);
          const memories=[...local.map(memoryContent),...[...new Set(snippets)].slice(0,Math.max(0,3-local.length))];
          const memorySources=matching?.length?memorySourceRefs(matching):undefined;
          try {
            let image:string|undefined;
            if(primaryImage&&!v.attachment) {
              const object=await bucket.get(primaryImage);
              if(!object)return json({error:savedHint+'图片选区不可用，请重新框选。'},404);
              image=imageDataUri(primaryImage,await object.arrayBuffer());
            }
            const context = await buildDecoupledPromptContext(db,owner,doc.course).catch(error => {
              if (!/no such table/i.test(String(error))) console.warn('Learning context unavailable');
              return undefined;
            });
            const input={skillInstruction:context?.skillInstruction,learnerProfileInstruction:context?.learnerProfileInstruction,text,image:v.attachment??image,question,history:history.slice(-20),memories,learningContext:matching?undefined:learningContext,studyTopics:matching?memoryPromptData(matching):undefined};
            if(request.signal.aborted)return cancelled();
            const result=personal?await askPersonal(personal,input,undefined,undefined,personalOptions):await runSiteCall(db,owner,operation!,'answer',{...input,key:ctx.key!,baseUrl:ctx.baseUrl,defaultModel:ctx.defaultModel,siteUsagePricing:ctx.siteUsagePricing,...settings},ctx.answer);
            const {answer,processing}=typeof result==='string'?{answer:result,processing:undefined}:result;
            if(typeof answer!=='string'||!answer.trim())throw new Error('Empty answer');
            updated.push({role:'assistant',turnId,content:answer,...(processing?{processing}:{}),...(memorySources?{memorySources}:{}),...(sources.length?{sources}:{})});
            const usage=operation?siteReceipt(operation):undefined;
            const response={answer,refs,turnId,creditsCharged:usage?.creditsCharged??0,...(usage?.pricingStatus?{pricingStatus:usage.pricingStatus}:{}),...(processing?{processing}:{}),...(memorySources?{memorySources}:{}),...(sources.length?{sources}:{})};
            const following:D1PreparedStatement[]=[];
            if(hasReplace&&from<rawHistory.length){
              if(thread.version!==undefined){
                following.push(buildInvalidateEvidenceStmt(db,owner,thread.id,from,now));
                following.push(db.prepare(`UPDATE memory_signal_events SET invalidated_at=? WHERE owner=? AND thread_id=?
                  AND invalidated_at IS NULL AND turn_id IN (SELECT value->>'$.turnId' FROM json_each(?) WHERE key>=?)`)
                  .bind(now,owner,thread.id,thread.messages,from));
              }
              // The original indexer's primary key is (owner, thread_id, turn).
              // Free replaced slots so INSERT OR IGNORE can index the new answers.
              following.push(db.prepare(`DELETE FROM memory_evidence WHERE owner=? AND thread_id=? AND turn>=?
                  ${thread.version===undefined?'':'AND invalidated_at IS NOT NULL'}`).bind(owner,thread.id,from),
                buildCancelMemoryJobsStmt(db,owner,doc.course),
                db.prepare(`DELETE FROM study_mastery WHERE owner=? AND thread_id=?
                  AND NOT EXISTS(SELECT 1 FROM json_each(?) WHERE key<? AND value->>'$.role'='user' AND value->>'$.content'=study_mastery.question)`)
                  .bind(owner,thread.id,thread.messages,from));
            }
            const write={owner,threadId:thread.id,pending,version:thread.version,course:doc.course,page:syncThreadPage,
              messages:JSON.stringify(updated),refs:JSON.stringify(refs),following};
            if(request.signal.aborted)return cancelled();
            const committed=operation
              ?await settleSiteAnswer(db,{...write,requestId:operation.id,token:operation.token,charge:usage!.creditsCharged,
                response:JSON.stringify(response),detail:{course:doc.course,documentId:doc.id,documentName:doc.name,
                  threadId:thread.id,question,page:updated.at(-2)!.page??thread.page,model:usage!.calls.at(-1)?.model??settings.model,
                  source:'site',operation:'answer',...usage}})
              :await commitAnswer(db,write,now);
            if(!committed){
              if(request.signal.aborted)return cancelled();
              return json({error:'线程在回答期间发生变更，本次未扣费，请刷新后重试。'},409);
            }
            const signal = recordFollowUp({db,owner},doc.course,question).catch(error => {
              if (!/no such table/i.test(String(error))) console.warn('Could not record follow-up');
            });
            ctx.waitUntil?.(signal);
            return json(response);
          }catch(error){
            if(request.signal.aborted)return cancelled();
            if(personal)return json({error:savedHint+(error instanceof PersonalError?error.message:'自带 API 连接失败，请检查地址、接口格式或稍后重试。')},502);
            if(error instanceof UnpricedSiteUsage)return json({error:savedHint+'站点模型本次无法核算用量，回答未保存，未扣积分。'},502);
            const status=error instanceof Error?error.message.match(/^OpenAI 未完成讲解（(\d{3})）/)?.[1]:undefined;
            const message=status==='401'||status==='403'?'请管理员检查站点密钥及模型权限。':status==='429'?'API 配额或速率受限，请检查余额或稍后重试。':'AI 暂时无法回答。请稍后重试。';
            return json({error:savedHint+message},502);
          }
        }finally{
          request.signal.removeEventListener('abort',cancel);
          if(operation)await (release??releaseCreditRequest(db,owner,operation.id,operation.token));
        }
      }
    }
    return json({error:'找不到这个操作。'},404);
  } catch(error) {
    if(error instanceof OAuthRefreshError)return json({error:error.message},error.status);
    if(error instanceof PersonalError)return json({error:error.message},error.status===409?409:400);
    if(error instanceof VaultDecryptionError)return json({error:error.message},500);
    if(error instanceof SyntaxError||error instanceof TypeError)return json({error:'请求内容无效。'},400);
    return json({error:'资料服务暂时不可用，请稍后重试。'},503);
  }
}
