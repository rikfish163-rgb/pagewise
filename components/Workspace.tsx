'use client';

import { useLocale } from './LocaleProvider';
import { translate, type Locale } from '../lib/i18n';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Reader from './ReaderBoundary';
import Notebook from './NotebookBoundary';
import type {NotebookView} from './Notebook';
import {currentNoteSource, noteNumber, type NotebookInsert, type NotebookInsertResult, type NoteSaveChoice, type NoteSaveIntent, type NoteSource, type NoteSourceInput, type StudyNote} from '@/lib/notebook-model';
import NoteSaveDialog, {type NoteSaveReceipt} from './NoteSaveDialog';
import Shelf from './Shelf';
import {MagpieModelPicker,localAnswer,localMemoryTask,type Gateway} from './Magpie';
import {combineImages,documentOverview,isOverview,requestedPages,type PageReader} from './study-context';
import './study-desk.css';
import PersonalModelPicker from './PersonalModelPicker';
import PersonalApi,{type PublicProfile} from './PersonalApi';
import DeskDivider from './DeskDivider';
import { TUTOR_MODELS, REASONING_LABELS, type TutorProcessing } from '@/lib/tutor-models';
import MarkdownAnswer from './MarkdownAnswer';
import ProjectMemory, {type MemoryRun} from './ProjectMemory';
import {makeSearchTask,memoryMatches,memoryPromptData,type Evidence,type IndexJob,type MemorySourceRef,type ProjectMemoryView,type TopicCard} from '@/lib/learning-memory';
import 'katex/dist/katex.min.css';
import './markdown-answer.css';
import { TutorControls, useTutorSettings } from './TutorControls';
import StudyHome from './StudyHome';
import StudyGuide, {GuideWelcome} from './StudyGuide';
import {readProgress,recentReader} from './reading-progress';
import StudyAccount from './StudyAccount';
import LanguageSwitcher from './LanguageSwitcher';
import { chargeLimit, creditNumber, useStudyCredits } from './useStudyCredits';
import {CircleUserRound, LibraryBig, NotebookPen, Search} from 'lucide-react';
import './workspace-nav.css';
/* Selection previews are local data URLs, not remotely optimized images. */
import { dismissSelection, discussionTitle, discussionTopic, latestQuestionTime, questionTime, documentThreads, selectionLabel, updateThread, type Discussion, type MessageSource, type Selection, type StudyDoc } from '@/lib/workspace-model';
import { citationFeedback, citationLimitFeedback, MAX_MESSAGE_SOURCES, messageSources, selectionSources } from '@/lib/workspace-sources';
import { discussionNoteBlocks, roundSourceLines } from '@/lib/workspace-notes';
import { draftForThread, draftStorageKey, draftsForDoc, emptyDraftBook, parseDraftBook, removeDraft, saveDraft, type DraftBook, type WorkspaceDraft } from '@/lib/workspace-drafts';
import { parseWorkspaceRoute, workspaceReaderStart, workspaceRouteUrl } from '@/lib/workspace-route';
import { practicePrompt } from '@/lib/practice-draft';

const sample: StudyDoc = { id:'sample',name:'采样与混叠.pdf',kind:'pdf',course:'信号与系统' };
/* Stable identity keeps draft persistence from re-running on every render. */
const EMPTY_CITATIONS:CitationItem[]=[];
const processingTiers={default:'标准',fast:'Fast',priority:'Fast',ultrafast:'Ultrafast',flex:'Flex',scale:'Scale'};
function processingLabel(processing:TutorProcessing, locale: Locale = 'zh-CN'){
 const model=TUTOR_MODELS.find(item=>item.id===processing.model)?.label??processing.model??translate(locale,'模型未记录');
 const effort=translate(locale,processing.reasoningEffort?REASONING_LABELS[processing.reasoningEffort]:'未记录');
 const tier=translate(locale,processing.serviceTier?processingTiers[processing.serviceTier]:'档位未回传');
 const speed=processing.tps==null?'TPS —':(processing.timingSource==='request'?translate(locale,'约 '):'')+processing.tps.toFixed(1)+' TPS'+(processing.answerTokens==null?translate(locale,'（旧口径）'):'');
 return [model,translate(locale,'思考 {effort}',{effort}),tier,speed].join(' · ');
}
function processingDetails(processing:TutorProcessing, locale: Locale = 'zh-CN'){
 const message=translate(locale,processing.message);
 if(processing.tps==null)return message+' '+translate(locale,'本次缺少可用于计算 TPS 的用量或计时。');
 if(processing.answerTokens==null||processing.durationMs==null)return message+' '+translate(locale,'旧口径包含推理 token。');
 const timing=translate(locale,processing.timingSource==='provider'?'OpenAI 处理耗时':'站点实测请求耗时');
 return message+' '+translate(locale,'{tokens} 个输出 token（已扣除推理用量） ÷ {seconds} 秒（{timing}）。',{
   tokens:processing.answerTokens,seconds:(processing.durationMs/1000).toFixed(3),timing,
 });
}
export type CitationItem = Selection & {attachmentId?: string; fromAnswer?: boolean};
/** Appended evidence for the current turn: every chip is visible, locatable and removable. */
export function CitationChips({items,disabled,notice,onLocate,onRemove,onPreview}:{
 items:CitationItem[]; disabled:boolean; notice?:string;
 onLocate:(item:Selection)=>void; onRemove:(attachmentId:string)=>void; onPreview:(item:Selection)=>void;
}){
  const { t } = useLocale();
 if(!items.length&&!notice)return null;
 return <>
  {items.some(item=>!!item.image)&&<div className="screenshot-attachments" aria-label={t("截图附件")}>{items.map(item=>item.image?<figure key={item.attachmentId}>
    <button type="button" className="screenshot-preview" onClick={()=>onPreview(item)} aria-label={t("预览第 {0} 页截图", { 0: item.page })}><img src={item.image} alt="" /><figcaption>{t("第 {0} 页", { 0: item.page })}</figcaption></button>
    <button type="button" className="screenshot-remove" disabled={disabled} onClick={()=>item.attachmentId&&onRemove(item.attachmentId)} aria-label={t("删除第 {0} 页截图", { 0: item.page })}>×</button>
  </figure>:null)}</div>}
  {items.map(item=>!item.image?<div className="citation-chip" key={item.attachmentId} title={item.text}>
    <button type="button" className="citation-locate" aria-label={t("定位第 {0} 页：{1}", { 0: item.page, 1: item.text })} onClick={()=>onLocate(item)}><small>P{item.page}</small><span>{item.text}</span></button>
    <button type="button" className="citation-remove" disabled={disabled} onClick={()=>item.attachmentId&&onRemove(item.attachmentId)} aria-label={t("移除引用：{0}", { 0: item.text })}>×</button>
  </div>:null)}
  {notice&&<p className="citation-notice" role="status">{t(notice)}</p>}
 </>;
}
/** Per-round evidence under an answer. Legacy rounds name their own question page. */
export function AnswerSources({sources,legacy,onLocate}:{sources:MessageSource[]; legacy:boolean; onLocate:(page:number)=>void}){
  const { t } = useLocale();
 if(!sources.length)return null;
 return <div className="answer-sources" aria-label={legacy?t("本轮起点页"):t("本轮引用页")}>
  <span>{legacy?t("本轮起点"):t("本轮引用")}</span>
  {sources.map((source,index)=><button type="button" key={`${source.page}-${index}`} title={source.text} onClick={()=>onLocate(source.page)}>
   <small>P{source.page}</small>{source.text&&<span>{source.text}</span>}
  </button>)}
 </div>;
}
const paths: Record<string,string> = { book:'M3 4h6c2 0 3 1 3 2v15c0-2-1-3-3-3H3z M21 4h-6c-2 0-3 1-3 2v15c0-2 1-3 3-3h6z', plus:'M12 5v14M5 12h14', close:'m6 6 12 12M18 6 6 18', send:'m5 12 7-7 7 7M12 5v15', file:'M14 3H5v18h14V8zM14 3v6h5M8 13h8M8 17h5', trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7', chevron:'m9 5 7 7-7 7', chat:'M4 4h16v13H9l-5 4zM8 9h8M8 13h5', lock:'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3', menu:'M4 6h16M4 12h16M4 18h16', back:'m14 5-7 7 7 7', arrow:'M5 12h14m-6-6 6 6-6 6', upload:'M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6' };
function Icon({name,size=18}:{name:string;size?:number}) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]||paths.file}/></svg>; }
class QuoteChangedError extends Error {}
async function request<T>(url:string, init?:RequestInit):Promise<T> {
 const res=await fetch(`/api/study${url}`,init); const data=await res.json().catch(()=>({error:'服务暂时无法响应，请稍后重试。'})) as {error?:string|{message?:string};message?:string;code?:string};
 if(res.status===401)throw new Error('请先登录，以保存讲义和讨论。');
 if(res.status===409&&data.code==='quote_changed')throw new QuoteChangedError('报价已变更，请核对最新上限后重试。');
 if(!res.ok) throw new Error(typeof data.error==='string'?data.error:data.error?.message||data.message||'操作失败，请重试。'); return data as T;
}
const json=(body:unknown)=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const loadProjectMemory=(project:string)=>request<ProjectMemoryView>('/memory?course='+encodeURIComponent(project));
const memoryPreference='pagewise:automatic-memory';
export default function Workspace({showAdmin=false,accountSource='chatgpt',accountKey=''}:{showAdmin?:boolean;accountSource?:'chatgpt'|'oidc';accountKey?:string}){
  const { t, locale } = useLocale();
 const credits=useStudyCredits();
 const [failedAsks,setFailedAsks]=useState<Record<string,{question:string;signature:string;cap:number;sent:boolean}>>({});
 const [receipts,setReceipts]=useState<Record<string,string>>({});
 const sending=useRef(new Set<string>());
 const attempts=useRef(new Map<string,{requestId:string;question:string;signature:string;threadId?:string;body?:Record<string,unknown>;creation?:Record<string,unknown>;optimistic?:boolean;history?:Discussion['messages'];localBody?:Record<string,unknown>}>());
 const [home,setHome]=useState(true);
 const [welcome,setWelcome]=useState(false);
 const [guideOpen,setGuideOpen]=useState(false);
 const [savingGuide,setSavingGuide]=useState(false);
 const [guideError,setGuideError]=useState('');
 async function dismissGuide(){
   if(!welcome){setGuideOpen(false);return true;}
   if(savingGuide)return false;
   setSavingGuide(true);setGuideError('');
   try{
     await request('/guide/dismiss',{method:'POST'});
     setWelcome(false);setGuideOpen(false);return true;
   }catch{
     setGuideError('暂时无法保存引导进度，请重试。');return false;
   }finally{setSavingGuide(false);}
 }
 const [notebookOpen,setNotebookOpen]=useState(false);
 const [notePanelHost,setNotePanelHost]=useState<HTMLDivElement|null>(null);
 const [noteView,setNoteView]=useState<NotebookView>({version:0});
 const notebookReturn=useRef<'home'|'reader'>('home');
 const [shelfOverlay,setShelfOverlay]=useState(false);
 const shelfTrigger=useRef<HTMLButtonElement>(null);
 const discussionTrigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
   const media=matchMedia('(max-width: 1169px)');
   const update=()=>{setShelfOverlay(media.matches);setLibrary(false);};
   update();
   media.addEventListener('change',update);
   return ()=>media.removeEventListener('change',update);
 },[]);
 const [account,setAccount]=useState(false);
 const [previewImage,setPreviewImage]=useState<{src:string;page:number}|null>(null);
 const previewDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
   const dialog=previewDialog.current;
   if(!dialog)return;
   if(previewImage&&!dialog.open)dialog.showModal();
   if(!previewImage&&dialog.open)dialog.close();
 },[previewImage]);
 const [libraryLoaded,setLibraryLoaded]=useState(false);
 const [libraryError,setLibraryError]=useState('');
 const [loadAttempt,reloadLibrary]=useState(0);
 useEffect(()=>{
   const update=()=>{
     const notebook=window.location.hash==='#notebook';
     setNotebookOpen(notebook);
     setHome(window.location.hash!=='#reader'&&!notebook);
   };
   update();
   window.addEventListener('hashchange',update);
   return ()=>window.removeEventListener('hashchange',update);
 },[]);
 function navigate(reading:boolean){
   setHome(!reading);
   setNotebookOpen(false);
   const hash=reading?'#reader':'#home';
   if(window.location.hash!==hash)window.location.hash=hash;
   setLibrary(false);
 }
 function openNotebook(project?:string,threadId?:string,noteId?:string){
   if(!notebookOpen)notebookReturn.current=home?'home':'reader';
   setNoteView(value=>({version:value.version+1,project,threadId,noteId}));
   setHome(false);setNotebookOpen(true);setLibrary(false);
   if(window.location.hash!=='#notebook')window.location.hash='#notebook';
 }
 function openMarginNotes(noteId?:string,filterThread=true){
   setNoteView(value=>({version:value.version+1,project:doc.course,
     ...(filterThread&&!thread.id.startsWith('draft-')?{threadId:thread.id}:{}),noteId}));
   setTab('note');setLibrary(false);setMobilePanel(true);
 }
 const [readerRequest,setReaderRequest]=useState({resume:true,revision:0});
 function lastPage(id:string){
   const checkpoint=readProgress(id);
   if(checkpoint)return checkpoint.page;
   try{return Math.max(1,Number(localStorage.getItem('pagewise:page:'+id))||1)}catch{return 1}
 }
 function requestReaderPage(value:number,resume=false){
   setReaderRequest(request=>({resume,revision:request.revision+1}));
   setPage(value);
 }
 function openDocument(item:StudyDoc, sourcePage?:number, threadId?:string){
   returnLocation.current=null;restoreAfterReaderReady.current=null;setCanReturnToReading(false);
   if(docId!==item.id||home){
     setDocId(item.id);
     requestReaderPage(sourcePage??lastPage(item.id),sourcePage===undefined);
     const draft=threads.find(thread=>thread.docId===item.id&&!thread.messages.length&&((thread.image&&!omitImage[thread.id])||thread.text||extras[thread.id]?.length||questions[thread.id]?.trim()));
     if(draft){setActive(draft.id);setTab('discussions');}
     else {
       const stored=draftsForDoc(draftsRef.current,item.id)[0];
       if(stored)applyDraft(stored,{known:threads});
       else newQuestion();
     }
   }else if(sourcePage!==undefined){requestReaderPage(sourcePage);}
   if(threadId){setActive(threadId);setTab('discussions');const saved=draftForThread(draftsRef.current,threadId);if(saved)applyDraftContent(saved);}
   setMobilePanel(!!threadId);navigate(true);void organize(item,{visit:true});
 }
 function openImport(project?:string){
   setCourse(project??'');setFile(null);
   setError('');setUpload(true);
 }
 const [personal,setPersonal]=useState<PublicProfile|null>(null);
 const [personalChoice,choosePersonal]=useState({revision:'',model:''});
 const personalModel=personal&&personalChoice.revision===personal.revision&&(personal.models??[personal.model]).includes(personalChoice.model)?personalChoice.model:personal?.model;
 const personalVision=!!(personal&&personalModel&&(personal.visionModels??(personal.vision?[personal.model]:[])).includes(personalModel));
 const [settings,changeSettings,availability]=useTutorSettings();
 const [savedProjects,setSavedProjects]=useState<string[]>([]);
 const [docs,setDocs]=useState<StudyDoc[]>([]),[threads,setThreads]=useState<Discussion[]>([]),[docId,setDocId]=useState('sample'),[active,setActive]=useState('draft-initial'),[page,setPage]=useState(1);
 const [questions,setQuestions]=useState<Record<string,string>>({}),[pending,setPending]=useState<Record<string,boolean>>({}),[errors,setErrors]=useState<Record<string,string>>({});
 const [draftBook,setDraftBook]=useState<DraftBook>(emptyDraftBook());
 const draftsRef=useRef<DraftBook>(emptyDraftBook());
 const draftsReady=useRef(false);
 const [cropPending,setCropPending]=useState(false);
 const [tab,setTab]=useState<'discussions'|'memory'|'note'>('discussions'),[upload,setUpload]=useState(false),[uploading,setUploading]=useState(false),[course,setCourse]=useState('信号与系统'),[file,setFile]=useState<File|null>(null),[error,setError]=useState(''),[library,setLibrary]=useState(false),[mobilePanel,setMobilePanel]=useState(false);
 const [remove,setRemove]=useState<{kind:'doc'|'thread';id:string;name:string}|null>(null),[deleting,setDeleting]=useState(false);
 const [quote,setQuote]=useState('');const [threadSearch,setThreadSearch]=useState('');const [citationNotice,setCitationNotice]=useState('');
 const [practiceDrafts,setPracticeDrafts]=useState<Record<string,boolean>>({});
 useEffect(()=>{setQuote('');setCitationNotice('');},[active]);
 const lookup=useRef<PageReader|null>(null);
 const currentDocumentId=useRef(docId);
 currentDocumentId.current=docId;
 const onReaderReady=useCallback(()=>{
   const target=restoreAfterReaderReady.current;
   if(target?.docId===currentDocumentId.current){
     lookup.current?.restoreLocation(target.location);
     restoreAfterReaderReady.current=null;
   }
 },[]);
 const cropTargets=useRef(new Map<string,{docId:string;activeId:string;question:string}>());
 const returnLocation=useRef<{docId:string;location:ReturnType<PageReader['getLocation']>;tab:typeof tab;panelOpen:boolean;threadId:string}|null>(null);
 const restoreAfterReaderReady=useRef<{docId:string;location:ReturnType<PageReader['getLocation']>}|null>(null);
 const [canReturnToReading,setCanReturnToReading]=useState(false);
 const [connection,setConnection]=useState<Gateway|null>(null),[gatewayActive,setGatewayActive]=useState(false),[collapsed,collapse]=useState(true);
 const gateway=gatewayActive?connection:null;
 const [memoryProject,setMemoryProject]=useState<string|null>(null);
 const freeQuestion=!!(gateway||personal);
 const modelSignature=JSON.stringify(gateway?{gateway:gateway.model}:personal?{source:'personal',revision:personal.revision,model:personalModel}:settings);
 const currentModel=useRef(modelSignature);
 useLayoutEffect(()=>{
   currentModel.current=modelSignature;
   return ()=>{currentModel.current='';};
 },[modelSignature]);
 const [personalAutomatic,setPersonalAutomatic]=useState(true);
 // Site consent is scoped to this open workspace. A legacy preference only covers personal sources.
 const [siteAutomatic,setSiteAutomatic]=useState(false);
 const siteAutomaticRef=useRef(false);
 const automaticMemory=freeQuestion?personalAutomatic:siteAutomatic;
 const answerLimit=chargeLimit(credits.account,'answerCap');
 const memoryLimit=chargeLimit(credits.account,'memoryCap');
 const insufficientCredits=!freeQuestion&&!!credits.account&&answerLimit===0;
 const creditBlocked=!freeQuestion&&(credits.loading||!credits.account||insufficientCredits);
 const sourceLabel=gateway?'Magpie':personal?t('个人 API'):t('站点模型');
 const pricing=credits.account?.pricing;
 const pricePending=credits.loading?t('正在读取积分报价…'):t(credits.error);
 const rateLabel=pricing?t('每 1 美元折合 {credits} 分',{credits:creditNumber.format(pricing.creditsPerUsd)}):'';
 const newAnswerPrice=freeQuestion?t('{source} · 0.000 站内积分',{source:sourceLabel}):credits.account?'':pricePending;
 const memoryPriceLabel=freeQuestion?t('{source}整理 · 0.000 站内积分',{source:sourceLabel}):availability.status==='empty'?t(availability.message):pricing?
   t('站点整理按实际用量和 OpenAI 官方单价计费（{rate}）。当前每批最多 {limit} 分。',{rate:rateLabel,limit:creditNumber.format(memoryLimit)}) :pricePending;
 const automaticPriceLabel=pricing?
   t('自动整理单独计费，每批最多 {limit} 分，以整理时的可用余额为限。',{limit:creditNumber.format(pricing.memoryCap)}):'';
 const refreshQuote=credits.refresh;
 const [memoryRevision,refreshMemory]=useState(0);
 const [memoryRuns,setMemoryRuns]=useState<Record<string,MemoryRun>>({});
 const memoryInFlight=useRef(new Set<string>());
 const personalAutomaticRef=useRef(true);
 useEffect(()=>{
   try{personalAutomaticRef.current=localStorage.getItem(memoryPreference)!=='off';}catch{ /* Use the session preference when storage is unavailable. */ }
   setPersonalAutomatic(personalAutomaticRef.current);
 },[]);
 function toggleAutomaticMemory(){
   if(!freeQuestion){
     siteAutomaticRef.current=!siteAutomaticRef.current;
     setSiteAutomatic(siteAutomaticRef.current);
     return;
   }
   personalAutomaticRef.current=!personalAutomaticRef.current;
   try{localStorage.setItem(memoryPreference,personalAutomaticRef.current?'on':'off');}catch{ /* The current session still updates. */ }
   setPersonalAutomatic(personalAutomaticRef.current);
 }
 const personalRevision=personal?.revision;
 const memoryReady=freeQuestion||!!(availability.ready&&!credits.loading&&memoryLimit>0);
 const failedIndexes=useRef(new Map<string,{signature:string;body:{requestId:string;course:string;model?:string;threadId?:string;maxCredits?:number}}>());
 // An interrupted request can replay its receipt even after the available balance changes.
 const indexProject=useCallback(async(project:string,priorityThread?:string,limit=memoryLimit)=>{
   const previous=failedIndexes.current.get(project);
   const replay=previous?.signature===modelSignature&&(!priorityThread||previous.body.threadId===priorityThread)?previous.body:undefined;
   if(currentModel.current!==modelSignature||memoryInFlight.current.has(project))return;
   if(!replay&&(!memoryReady||(!freeQuestion&&limit<=0)))return;
   memoryInFlight.current.add(project);
   setMemoryRuns(runs=>({...runs,[project]:{loading:true}}));
   let token:string|undefined;
   try{
     let busy=false,charged:number|undefined;
     if(gateway){
       const result=await request<{job:IndexJob|null;busy?:boolean}>('/memory/start',json({course:project,threadId:priorityThread}));
       busy=!!result.busy;
       if(result.job){
         token=result.job.token;
         const output=await localMemoryTask(gateway,result.job.task);
         await request('/memory/finish',json({course:project,token,output}));
       }
     }else{
       const body=replay??{
         requestId:crypto.randomUUID(),course:project,threadId:priorityThread,
         ...(personalRevision?{source:'personal',revision:personalRevision,model:personalModel}:{...settings,maxCredits:limit}),
       };
       failedIndexes.current.set(project,{signature:modelSignature,body});
       const result=await request<{busy:boolean;creditsCharged?:number}>('/memory/index',json(body));
       failedIndexes.current.delete(project);
       busy=result.busy;
       charged=result.creditsCharged;
     }
     setMemoryRuns(runs=>({...runs,[project]:{loading:false,busy,creditsCharged:charged}}));
   }catch(error){
     if(error instanceof QuoteChangedError)failedIndexes.current.delete(project);
     const retryCap=failedIndexes.current.get(project)?.body.maxCredits;
     if(token)void request('/memory/cancel',json({course:project,token})).catch(()=>{});
     setMemoryRuns(runs=>({...runs,[project]:{loading:false,error:(error as Error).message,retryCap,signature:modelSignature}}));
   }finally{
     if(!freeQuestion)await refreshQuote();
     memoryInFlight.current.delete(project);
     refreshMemory(value=>value+1);
   }
 },[gateway,memoryReady,memoryLimit,modelSignature,freeQuestion,refreshQuote,personalRevision,personalModel,settings]);
 const [inserts,setInserts]=useState<NotebookInsert[]>([]);
 const noteInsertId=useRef(0);
 const [noteResults,setNoteResults]=useState<Record<number,NotebookInsertResult>>({});
 const [saveIntent,setSaveIntent]=useState<NoteSaveIntent|null>(null);
 const [saveBusy,setSaveBusy]=useState(false);
 const [saveReceipt,setSaveReceipt]=useState<NoteSaveReceipt|undefined>(undefined);
 const saveInsert=useRef<number|null>(null);
 const [retryInsertId,setRetryInsertId]=useState<number|null>(null);
 const onNoteInsertResult=useCallback((result:NotebookInsertResult)=>{
   setNoteResults(previous=>({...previous,[result.id]:result}));
   if(saveInsert.current!==result.id)return;
   setRetryInsertId(null);
   setSaveReceipt({status:result.status,...(result.noteId?{noteId:result.noteId}:{}),...(result.noteTitle?{noteTitle:result.noteTitle}:{}),...(result.noteNumber?{noteNumber:result.noteNumber}:{}),...(result.error?{error:result.error}:{})});
   if(result.status!=='saving')setSaveBusy(false);
 },[]);
 const [notes,setNotes]=useState<StudyNote[]>([]);
 const onNotesChange=useCallback((next:StudyNote[])=>{
   setNotes(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);
 },[]);
 const [creatingConversationNote,setCreatingConversationNote]=useState(false);
 const latestInsert=inserts.at(-1);
 const latestNoteResult=latestInsert?noteResults[latestInsert.id]:undefined;
 const [extras,setExtras]=useState<Record<string,(Selection & {fromAnswer?:boolean;attachmentId:string})[]>>({});
 const [attachmentReads,setAttachmentReads]=useState<Record<string,number>>({});
 const citations=extras[active]??EMPTY_CITATIONS;
 const [omitPrimary,setOmitPrimary]=useState<Record<string,boolean>>({});
 const [omitImage,setOmitImage]=useState<Record<string,boolean>>({});
 const [missingDraftImages,setMissingDraftImages]=useState<Record<string,boolean>>({});
 const needsDraftImages=!!missingDraftImages[active];
 function addCitation(id:string,selection:Selection & {fromAnswer?:boolean}){
   const current=extras[id]||[];
   const primary=id===active?(primaryImage?1:0)+(primaryTextVisible?1:0):0;
   if(current.length+(attachmentReads[id]??0)+primary>=MAX_MESSAGE_SOURCES){
     if(id===active)setCitationNotice(citationLimitFeedback());
     return false;
   }
   attempts.current.delete(id);
   setExtras(v=>({...v,[id]:[...(v[id]||[]),{...selection,attachmentId:crypto.randomUUID()}]}));
   if(id===active)setCitationNotice(citationFeedback(1,current.length+1+primary));
   return true;
 }
 async function addImageAttachments(files:File[],pasted=false){
   if(!files.length||sending.current.has(active))return;
   const images=files.filter(file=>['image/png','image/jpeg','image/webp'].includes(file.type));
   const supported=images.filter(file=>file.size>0&&file.size<=8*1024*1024);
   const primary=(primaryImage?1:0)+(primaryTextVisible?1:0);
   const remaining=Math.max(0,MAX_MESSAGE_SOURCES-citations.length-(attachmentReads[active]??0)-primary);
   const accepted=supported.slice(0,remaining);
   if(images.length!==files.length)setError('请添加 PNG、JPEG 或 WebP 图片。');
   else if(supported.length!==images.length)setError('图片必须非空，且每张最多 8 MiB。');
   else if(accepted.length<supported.length){setError(citationLimitFeedback());setCitationNotice(citationLimitFeedback());}
   if(!accepted.length)return;

   setAttachmentReads(reads=>({...reads,[active]:(reads[active]??0)+accepted.length}));
   try{
     const result=await Promise.allSettled(accepted.map(file=>new Promise<Selection>((resolve,reject)=>{
       const reader=new FileReader();
       reader.onload=()=>resolve({page,image:String(reader.result),text:pasted?'粘贴的图片':file.name});
       reader.onerror=reader.onabort=()=>reject(reader.error);
       reader.readAsDataURL(file);
     })));
     for(const image of result){
       if(image.status==='fulfilled')addCitation(active,image.value);
     }
     const added=result.filter(image=>image.status==='fulfilled').length;
     if(added)setCitationNotice(citationFeedback(added,citations.length+added+primary));
     if(result.some(image=>image.status==='rejected'))setError('有图片读取失败，请重新添加。');
   }finally{
     setAttachmentReads(reads=>({...reads,[active]:(reads[active]??0)-accepted.length}));
   }
 }
 const [movingDoc,setMovingDoc]=useState<StudyDoc|null>(null);
 const moveDialog=useRef<HTMLDialogElement>(null);
 const [moveTarget,setMoveTarget]=useState('');
 const [moveError,setMoveError]=useState('');
 const [moving,setMoving]=useState(false);
 useEffect(()=>{if(movingDoc&&!moveDialog.current?.open)moveDialog.current?.showModal();},[movingDoc]);
 function chooseMove(item:StudyDoc){
   setMoveTarget('');setMoveError('');setMovingDoc(item);
 }
 async function changeDocument(item:StudyDoc,change:{course?:string;pinned?:boolean;visit?:boolean;existingProject?:boolean}){
   if(item.id==='sample')return;
   await request('/docs/'+item.id+'/organize',json(change));
   setDocs(all=>all.map(doc=>doc.id!==item.id?doc:{...doc,course:change.course??doc.course,pinned:change.pinned===undefined?doc.pinned:Number(change.pinned),visited:change.visit?Date.now():doc.visited}));
   if(change.course&&change.course!==item.course){
     const target=change.course;
     setSavedProjects(all=>[...new Set([...all,item.course,target])]);
     refreshMemory(value=>value+1);
   }
 }
 async function organize(item:StudyDoc,change:{course?:string;pinned?:boolean;visit?:boolean;existingProject?:boolean}){
   try{await changeDocument(item,change);}
   catch(error){setError((error as Error).message);}
 }
 async function submitMove(event:React.FormEvent){
   event.preventDefault();
   if(!movingDoc||!moveTarget||moving)return;
   setMoving(true);setMoveError('');
   try{await changeDocument(movingDoc,{course:moveTarget,existingProject:true});moveDialog.current?.close();}
   catch(error){setMoveError((error as Error).message);}
   finally{setMoving(false);}
 }
 function dropped(f:File,c?:string){if(!/\.(pdf|pptx)$/i.test(f.name)||f.size>20*1024*1024){setError('请选择 20 MiB 以内的 PDF 或 PPTX');return}setError('');setFile(f);if(c)setCourse(c);setUpload(true);}
 const samplePromise=useRef<Promise<string>|null>(null), savedDoc=useRef(''), bottom=useRef<HTMLDivElement>(null);
 const followDiscussion=useRef(true);
 const discussionSeen=useRef('');
 const [unseenReply,setUnseenReply]=useState(false);
 const question=questions[active]||''; const setQuestion=(value:string)=>setQuestions(v=>({...v,[active]:value}));
 const doc=docs.find(d=>d.id===docId)||sample; const allItems=documentThreads(threads,doc.id); const items=allItems.filter(t=>t.messages.length>0||notes.some(note=>note.sources.some(source=>source.threadId===t.id))); const existing=allItems.find(t=>t.id===active); const thread:Discussion=existing??{id:active,docId:doc.id,page,messages:[]}; const currentPending=!!pending[active];
 const primaryImage=omitImage[active]?undefined:thread?.image;
 const croppedImageCount=(primaryImage?1:0)+citations.filter(item=>!!item.image).length;
 const primaryTextVisible=!!thread.text&&thread.text!=='按页提问'&&!omitPrimary[active];
 const failedAsk=failedAsks[active]?.signature===modelSignature?failedAsks[active]:undefined;
 const replayQuestion=!!failedAsk&&failedAsk.question===question.trim();
 const replayLabel=failedAsk?t('重试原问题沿用上限 {limit} 分，已结算的请求不重复扣分。',{limit:creditNumber.format(failedAsk.cap)}):'';
 const priceLabel=replayQuestion?replayLabel:newAnswerPrice;
 const ready=!!gateway||(personal?(!primaryImage||personalVision):availability.ready);
 function removePrimaryImage(){attempts.current.delete(active);setOmitImage(value=>({...value,[active]:true}));}
 function writeDraftBook(update:(book:DraftBook)=>DraftBook){
   setDraftBook(current=>{
     const next=update(current);
     draftsRef.current=next;
     try{localStorage.setItem(draftStorageKey(accountKey),JSON.stringify(next));}catch{ /* Drafts stay in memory for this session. */ }
     return next;
   });
 }
 useEffect(()=>{
   try{draftsRef.current=parseDraftBook(localStorage.getItem(draftStorageKey(accountKey)));}
   catch{draftsRef.current=emptyDraftBook();}
   setDraftBook(draftsRef.current);
   draftsReady.current=true;
 },[accountKey]);
 useEffect(()=>{
   if(!draftsReady.current)return;
   const hasContent=!!question.trim()||citations.length>0||!!primaryImage||primaryTextVisible||needsDraftImages;
   const draft:WorkspaceDraft={docId:doc.id,threadId:active,text:question,
     selection:{page:thread.page,...(thread.text&&thread.text!=='按页提问'?{text:thread.text}:{}),...(thread.rect?{rect:thread.rect}:{}),...(primaryImage&&active.startsWith('draft-')?{image:primaryImage}:{})},
     citations:citations.map(item=>({page:item.page,text:item.text,rect:item.rect,kind:item.image?'attachment' as const:'selection' as const})),
     omitPrimary:!!omitPrimary[active],omitImage:!!omitImage[active],imageLost:needsDraftImages,updatedAt:Date.now()};
   writeDraftBook(book=>hasContent?saveDraft(book,draft):removeDraft(book,active));
 },[active,question,citations,doc.id,thread.page,thread.text,thread.rect,thread.image,primaryImage,primaryTextVisible,needsDraftImages,omitPrimary[active],omitImage[active],accountKey]);
 useEffect(()=>{
   if(!libraryLoaded)return;
   const hash=notebookOpen?'#notebook':home?'#home':'#reader';
   const route={document:docId,...(active&&!active.startsWith('draft-')?{discussion:active}:{}),...(Number.isSafeInteger(page)&&page>0?{page}:{})};
   const next=workspaceRouteUrl({pathname:window.location.pathname,hash},route);
   if(window.location.pathname+window.location.search+window.location.hash!==next)window.history.replaceState(null,'',next);
 },[libraryLoaded,docId,active,page,home,notebookOpen]);
 function applyDraftContent(draft:WorkspaceDraft){
   const hasLiveImages=extras[draft.threadId]?.some(item=>!!item.image)
     || (draft.threadId.startsWith('draft-')&&threads.some(item=>item.id===draft.threadId&&!!item.image));
   setQuestions(value=>({...value,[draft.threadId]:draft.text}));
   setExtras(value=>value[draft.threadId]?value:{...value,[draft.threadId]:draft.citations.map(item=>({...item,attachmentId:crypto.randomUUID()}))});
   setOmitPrimary(value=>({...value,[draft.threadId]:draft.omitPrimary}));
   setOmitImage(value=>({...value,[draft.threadId]:draft.omitImage}));
   setMissingDraftImages(value=>({...value,[draft.threadId]:value[draft.threadId]??(draft.imageLost&&!hasLiveImages)}));
 }
 function applyDraft(draft:WorkspaceDraft,{moveReader=false,known}:{moveReader?:boolean;known?:Discussion[]}={}){
   const list=known??threads;
   if(!draft.threadId.startsWith('draft-')&&!list.some(item=>item.id===draft.threadId))return false;
   setThreads(current=>current.some(item=>item.id===draft.threadId)?current:[...current,{id:draft.threadId,docId:draft.docId,page:draft.selection?.page??1,messages:[],
     ...(draft.selection?.text?{text:draft.selection.text}:{}),...(draft.selection?.rect?{rect:draft.selection.rect}:{})}]);
   setActive(draft.threadId);
   applyDraftContent(draft);
   if(moveReader&&draft.selection?.page)requestReaderPage(draft.selection.page);
   return true;
 }
 // Restoring text and citations must not move the reader: the saved reading
 // position (resume) already decided where the student was.
 function restoreDraft(docId:string,known:Discussion[],preferred?:string){
   const direct=preferred?draftForThread(draftsRef.current,preferred):undefined;
   if(direct)return applyDraft(direct,{known});
   if(preferred&&!preferred.startsWith('draft-'))return false;
   const fallback=draftsForDoc(draftsRef.current,docId)[0];
   if(!fallback)return false;
   return applyDraft(fallback,{known});
 }
 function openDraft(draft:WorkspaceDraft){
   setDocId(draft.docId);
   if(!applyDraft(draft,{moveReader:true})){
     writeDraftBook(book=>removeDraft(book,draft.threadId));
     setError('这条讨论已删除，未发送的草稿已移除。');
     return;
   }
   setTab('discussions');setMobilePanel(true);
 }
 function captureCrop(selection:Selection & {captureId?:string}){
   const {captureId,...screenshot}=selection;
   const target=(captureId?cropTargets.current.get(captureId):undefined)??{docId:doc.id,activeId:active,question};
   const currentContext=target.docId===doc.id&&target.activeId===active;
   const existingTarget=threads.find(item=>item.id===target.activeId&&item.docId===target.docId);
   const targetQuestion=currentContext?question:target.question;
   const targetCitations=extras[target.activeId]||[];
   const idBelongsToOtherDocument=threads.some(item=>item.id===target.activeId&&item.docId!==target.docId);
   const needsNewDraft=idBelongsToOtherDocument||!!pending[target.activeId]||(!targetQuestion.trim()&&!targetCitations.length&&!!existingTarget?.messages.length);
   let id=target.activeId;
   if(needsNewDraft){
     id='draft-'+crypto.randomUUID();
     setThreads(value=>[...value,{...screenshot,id,docId:target.docId,messages:[]}]);
     setQuestions(value=>({...value,[id]:''}));
     if(currentContext){setActive(id);setTab('discussions');}
   }else if(!existingTarget){
     setThreads(value=>value.some(item=>item.id===id&&item.docId===target.docId)?value:[...value,{...screenshot,id,docId:target.docId,messages:[]}]);
     attempts.current.delete(id);
     return true;
   }else if(!existingTarget.image&&!existingTarget.text&&!targetCitations.length&&!targetQuestion.trim()){
     setThreads(value=>updateThread(value,id,item=>({...item,page:screenshot.page,image:screenshot.image,rect:screenshot.rect})));
     setOmitImage(value=>({...value,[id]:false}));
     attempts.current.delete(id);
     return true;
   }
   if(needsNewDraft){
     setThreads(value=>updateThread(value,id,item=>({...item,page:screenshot.page,image:screenshot.image,rect:screenshot.rect})));
     attempts.current.delete(id);
     return true;
   }
   if(targetCitations.length+(attachmentReads[id]??0)+(existingTarget?.image&&!omitImage[id]?1:0)+(existingTarget?.text&&existingTarget.text!=='按页提问'&&!omitPrimary[id]?1:0)>=MAX_MESSAGE_SOURCES)return false;
   const imageNumber=(existingTarget?.image&&!omitImage[id]?1:0)+targetCitations.filter(item=>!!item.image).length+1;
   return addCitation(id,{...screenshot,text:`截图 ${imageNumber}`});
 }
 const beginCrop=useCallback(()=>{
   const id=crypto.randomUUID();
   cropTargets.current.set(id,{docId:doc.id,activeId:active,question});
   return id;
 },[doc.id,active,question]);
 const updateCropPending=useCallback((isPending:boolean,id:string)=>{
   if(isPending){setCropPending(true);return;}
   cropTargets.current.delete(id);
   setCropPending(cropTargets.current.size>0);
 },[]);

 useEffect(()=>{
   let current=true;
   setLibraryError('');
   request<{docs:StudyDoc[];threads:Discussion[];projects?:string[];showGuide?:boolean}>('/state').then(state=>{
     if(!current)return;
     setDocs(state.docs);setThreads(state.threads);setSavedProjects(state.projects??[]);
     const route=parseWorkspaceRoute(window.location.search);
     if(state.showGuide){
       setHome(true);setNotebookOpen(false);setWelcome(true);setLibraryLoaded(true);
       return;
     }
     const hash=window.location.hash;
     const source=hash==='#home'||hash==='#notebook'?undefined:route.document;
     const recent=[...state.docs].sort((a,b)=>(b.visited||0)-(a.visited||0))[0];
     const readerId=source??(window.location.hash==='#reader'?recentReader():null);
     const previous=readerId==='sample'?sample:state.docs.find(item=>item.id===readerId);
     const target=source?previous:previous??recent;
     if(target){
       setDocId(target.id);
       const savedPage=lastPage(target.id);
       const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
       const start=workspaceReaderStart(route.page,savedPage,navigation?.type);
       requestReaderPage(start.page,start.resume);
       const linked=route.discussion?state.threads.find(t=>t.docId===target.id&&t.id===route.discussion):undefined;
       if(linked)setActive(linked.id);
       restoreDraft(target.id,state.threads,route.discussion);
       if(source)setHome(false);
     }else if(source){
       setHome(true);
       setError('当前账户的资料库中找不到这份讲义。');
     }else if(hash==='#reader'){setHome(true);}
     setLibraryLoaded(true);
   }).catch(e=>{if(current)setLibraryError(e.message)});
   return ()=>{current=false};
 },[loadAttempt]);
 useEffect(()=>{if(!upload&&!remove)return;const previous=document.activeElement as HTMLElement|null;const dialog=document.querySelector<HTMLElement>('[role=dialog], [role=alertdialog]');if(!dialog)return;const focusable=()=>Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [href], textarea, select')).filter(el=>el.offsetParent!==null);focusable()[0]?.focus();function handle(e:KeyboardEvent){if(e.key==='Escape'&&!uploading&&!deleting){setUpload(false);setRemove(null);setError('');}if(e.key==='Tab'){const list=focusable();const first=list[0],last=list.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}document.addEventListener('keydown',handle);return()=>{document.removeEventListener('keydown',handle);previous?.focus();};},[upload,remove,uploading,deleting]);
 useEffect(()=>{
   const frame=requestAnimationFrame(()=>{
     if(discussionSeen.current!==active){
       discussionSeen.current=active;
       followDiscussion.current=true;
     }
     if(followDiscussion.current){bottom.current?.scrollIntoView({block:'nearest'});setUnseenReply(false);}
     else setUnseenReply(true);
   });
   return ()=>cancelAnimationFrame(frame);
 },[active,thread?.messages.length,currentPending]);
 function noteSource(sourcePage?:number){
   const link=new URL('/',window.location.origin);
   link.searchParams.set('document',doc.id);
   if(sourcePage)link.searchParams.set('page',String(sourcePage));
   if(!thread.id.startsWith('draft-'))link.searchParams.set('discussion',thread.id);
   link.hash='reader';
   return '['+(sourcePage?'查看第 '+sourcePage+' 页原文':'打开来源讲义')+']('+link.href+')';
 }
 const noteHeading=doc.name.replace(/\.(pdf|pptx)$/i,'');
 const hasAnswer=thread.messages.some(message=>message.role==='assistant');
 const excerpts=[...(primaryTextVisible&&!thread.image?[{page:thread.page,text:thread.text}]:[]),...citations.filter(item=>!item.fromAnswer)]
   .filter((item):item is Selection & {text:string}=>!('image' in item && item.image)&&!!item.text?.trim());
 function beginNoteSave(intent:NoteSaveIntent){
   saveInsert.current=null;setSaveReceipt(undefined);setSaveBusy(false);setSaveIntent(intent);
 }
 function closeNoteSave(){setSaveIntent(null);setSaveReceipt(undefined);setSaveBusy(false);saveInsert.current=null;}
 async function confirmNoteSave(choice:NoteSaveChoice){
   if(!saveIntent||saveBusy||saveReceipt?.status==='saved')return;
   setSaveBusy(true);
   if(saveInsert.current!==null){
     setRetryInsertId(saveInsert.current);
     return;
   }
   try{
     const sourceDoc=doc.id==='sample'?{...doc,id:await ensureSample()}:doc;
     const text=saveIntent.text.replace(/([?&])document=sample(?=[&)#])/g,'$1document='+sourceDoc.id);
     const sources=saveIntent.sources.map(source=>source.docId==='sample'?{...source,docId:sourceDoc.id}:source);
     const content={id:++noteInsertId.current,title:saveIntent.title,text,sources};
     const insert:NotebookInsert=choice.mode==='append'
       ?{...content,...choice,requestId:crypto.randomUUID()}
       :{...content,noteId:crypto.randomUUID(),mode:'create'};
     saveInsert.current=insert.id;
     setSaveReceipt({status:'saving'});
     setInserts(previous=>[...previous,insert]);
   }catch(error){setSaveBusy(false);setSaveReceipt({status:'error',error:(error as Error).message});}
 }
 function noteSourcesForDiscussion():NoteSourceInput[]{
   return [currentNoteSource(doc,thread),...thread.messages.flatMap((message,index)=>
     messageSources(message,doc.id,thread.messages[index-1]?.page)).map(source=>({project:doc.course,docId:doc.id,...(!thread.id.startsWith('draft-')?{threadId:thread.id}:{}),page:source.page}))];
 }
 function saveExcerpts(){
   const blocks=excerpts.map(item=>noteSource(item.page)+'\n\n'+item.text.split(/\r?\n/).map(line=>'> '+line).join('\n'));
   beginNoteSave({kind:'selection',title:noteHeading+' · 讲义摘录',text:blocks.join('\n\n'),
     sources:excerpts.map(item=>({project:doc.course,docId:doc.id,...(!thread.id.startsWith('draft-')?{threadId:thread.id}:{}),page:item.page}))});
 }
 async function appendNote(blocks:string[],sources?:NoteSourceInput[],title?:string){
   try{
     const sourceDoc=doc.id==='sample'?{...doc,id:await ensureSample()}:doc;
     const text=blocks.join('\n\n').replace(/([?&])document=sample(?=[&)])/g,'$1document='+sourceDoc.id);
     const entry:NotebookInsert={id:++noteInsertId.current,noteId:crypto.randomUUID(),
       title:title??blocks[0]?.replace(/^#{1,6}\s*/,'').trim().slice(0,120)??'未命名笔记',
       text,sources:sources??[currentNoteSource(sourceDoc,thread)]};
     setInserts(previous=>[...previous,entry]);
     return entry;
   }catch(error){setError((error as Error).message);}
 }
 async function createConversationNote(){
   if(creatingConversationNote||currentPending||cropPending)return;
   setCreatingConversationNote(true);
   try{
     const sourceDoc=doc.id==='sample'?{...doc,id:await ensureSample()}:doc;
     let sourceThread={...thread,docId:sourceDoc.id};
     if(thread.id.startsWith('draft-')){
       const result=await request<{id:string}>('/threads',json({
         docId:sourceDoc.id,page:thread.page,text:thread.text||'按页提问',
         ...(thread.image?{image:thread.image}:{}),...(thread.rect?{rect:thread.rect}:{}),
       }));
       sourceThread={...sourceThread,id:result.id,createdAt:Date.now()};
       const saved=sourceThread;
       setThreads(previous=>previous.some(item=>item.id===thread.id)
         ?previous.map(item=>item.id===thread.id?saved:item):[...previous,saved]);
       setQuestions(previous=>({...previous,[saved.id]:previous[thread.id]??''}));
       setExtras(previous=>({...previous,[saved.id]:previous[thread.id]??[]}));
       setOmitPrimary(previous=>({...previous,[saved.id]:previous[thread.id]??false}));
       setOmitImage(previous=>({...previous,[saved.id]:previous[thread.id]??false}));
       setActive(previous=>previous===thread.id?saved.id:previous);
       attempts.current.delete(thread.id);
     }
     const entry=await appendNote([],[currentNoteSource(sourceDoc,sourceThread)],'未命名笔记');
     if(entry){
       setNoteView(value=>({version:value.version+1,project:sourceDoc.course,threadId:sourceThread.id,noteId:entry.noteId}));
       setTab('note');setLibrary(false);setMobilePanel(true);
     }
   }catch(error){setError((error as Error).message);}
   finally{setCreatingConversationNote(false);}
 }
 function saveDiscussion(){
   beginNoteSave({kind:'discussion',title:noteHeading+' · 讨论笔记',
     text:discussionNoteBlocks(thread,doc.id,{heading:noteHeading,link:noteSource}).join('\n\n'),
     sources:noteSourcesForDiscussion()});
 }
 function addAnswerQuote(){
   addCitation(active,{page,text:'引自讲解：'+quote,fromAnswer:true});
   setQuote('');
   document.querySelector<HTMLTextAreaElement>('#question')?.focus({preventScroll:true});
 }
 function newQuestion(){setActive('draft-'+crypto.randomUUID());setTab('discussions');}
 function select(s:Selection,action:'ask'|'add'|'save'='ask'){
   if(action==='save'){
     if(!s.text)return;
     beginNoteSave({kind:'selection',title:doc.name+' · 第 '+s.page+' 页',
       text:s.text.split(/\r?\n/).map(line=>'> '+line).join('\n'),
       sources:[{project:doc.course,docId:doc.id,...(!thread.id.startsWith('draft-')?{threadId:thread.id}:{}),page:s.page}]});
     return;
   }
   if(action==='add'){
     if(existing&&currentPending){const id='draft-'+crypto.randomUUID();setActive(id);setThreads(v=>[...v,{...s,id,docId:doc.id,messages:[]}]);setCitationNotice(citationFeedback(1,1));}
     else if(existing)addCitation(active,s);
     else{setThreads(v=>[...v,{...s,id:active,docId:doc.id,messages:[]}]);setCitationNotice(citationFeedback(1,1));}
   }else{
     const id='draft-'+crypto.randomUUID();setThreads(v=>[...v,{...s,id,docId:doc.id,messages:[]}]);setActive(id);
   }
   setTab('discussions');setMobilePanel(true);
 }
 function captureReadingPosition(){
   if(!returnLocation.current&&lookup.current){returnLocation.current={docId:currentDocumentId.current,location:lookup.current.getLocation(),tab,panelOpen:mobilePanel,threadId:active};setCanReturnToReading(true);}
 }
 function locateSource(item:StudyDoc,sourcePage:number){
   captureReadingPosition();
   setDocId(item.id);
   requestReaderPage(sourcePage);
   setMobilePanel(false);
 }
 function followNotebookSource(event:React.MouseEvent<HTMLElement>){
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!(event.target instanceof Element))return;
   const link=event.target.closest<HTMLAnchorElement>('.nb a[href]');
   if(!link)return;
   const url=new URL(link.href);
   const id=url.searchParams.get('document');
   if(url.origin!==window.location.origin||url.pathname!=='/'||url.hash!=='#reader'||!id)return;
   event.preventDefault();
   const target=id==='sample'?sample:docs.find(item=>item.id===id);
   if(!target){setError('当前资料库中找不到这份讲义。');return;}
   link.closest('dialog')?.close();
   const targetPage=Number(url.searchParams.get('page'));
   const sourcePage=Number.isSafeInteger(targetPage)&&targetPage>0?targetPage:lastPage(target.id);
   if(notebookOpen){openDocument(target,sourcePage,url.searchParams.get('discussion')??undefined);setTab('discussions');}
   else locateSource(target,sourcePage);
 }
 function openNoteSource(source:NoteSource){
   const sourceDoc=docs.find(item=>item.id===source.docId);
   if(!sourceDoc){setError('来源资料已删除，笔记内容仍保留。');return;}
   openDocument(sourceDoc,source.page,source.threadId);setTab('discussions');
 }
 function openThread(t:Discussion,sourcePage=t.page){
   captureReadingPosition();
   setDocId(t.docId);requestReaderPage(sourcePage);setActive(t.id);setTab('discussions');setMobilePanel(true);
   const saved=draftForThread(draftsRef.current,t.id);
   if(saved)applyDraftContent(saved);
 }
 function returnToReading(){
   const target=returnLocation.current;
   if(target){
     if(docId===target.docId)lookup.current?.restoreLocation(target.location);
     else{
       restoreAfterReaderReady.current=target;
       setDocId(target.docId);
       setReaderRequest(request=>({resume:false,revision:request.revision+1}));
       setPage(target.location.page);
     }
   }
   if(target){setActive(target.threadId);setTab(target.tab);setMobilePanel(target.panelOpen);}
   returnLocation.current=null;setCanReturnToReading(false);
 }
 function openProjectMemory(project:string){
   const source=docs.find(item=>item.course===project);
   if(source){setDocId(source.id);requestReaderPage(lastPage(source.id),true);}
   setMemoryProject(project);setTab('memory');navigate(true);setMobilePanel(true);
 }
 async function ensureSample(){if(savedDoc.current)return savedDoc.current;if(!samplePromise.current){samplePromise.current=(async()=>{const response=await fetch('/lesson.pdf');if(!response.ok)throw new Error('示例讲义未能载入，请上传自己的讲义。');const form=new FormData();form.append('file',new File([await response.blob()],sample.name,{type:'application/pdf'}));form.append('course',sample.course);const result=await request<{id:string}>('/docs',{method:'POST',body:form});savedDoc.current=result.id;setDocs(v=>[...v,{...sample,id:result.id}]);setThreads(v=>v.map(t=>t.docId==='sample'?{...t,docId:result.id}:t));setDocId(current=>current==='sample'?result.id:current);return result.id;})().catch(e=>{samplePromise.current=null;throw e;});}return samplePromise.current;}
 async function ask(value=question){
 if(!ready||cropPending||needsDraftImages||!value.trim()||pending[thread.id]||attachmentReads[thread.id]||sending.current.has(thread.id))return;
 const snapshot=thread, key=snapshot.id, q=value.trim();
 const citationSnapshot=[...citations];
 const imageSnapshot=primaryImage;
 const signature=modelSignature;
 const previous=attempts.current.get(key);
 const retry=previous?.question===q&&previous.signature===signature;
 if(creditBlocked&&!(retry&&failedAsk?.sent&&failedAsk.question===q))return;
 const operation=retry?previous:{requestId:crypto.randomUUID(),question:q,signature,history:snapshot.messages};
 attempts.current.set(key,operation);
 sending.current.add(key);
 setPending(v=>({...v,[key]:true}));setErrors(v=>({...v,[key]:''}));setReceipts(v=>({...v,[key]:''}));let id=operation.threadId??key;

 let sentPaidAsk=false;
 let savedAnswer=false;
 let roundSources:MessageSource[]=[];
 const primaryText=omitPrimary[key]?undefined:snapshot.text;
 try{
 let context='',sourcePage=snapshot.page,visual:string|undefined;
 if(!operation.body){
 const pages=requestedPages(q);
 const reader=lookup.current;
 const hasSelection=!!citationSnapshot.length||!!imageSnapshot||!!(primaryText&&primaryText!=='按页提问');
 const asksCurrent=/本页|当前页|这一?页/.test(q);
 const overview=!pages.length&&!asksCurrent&&isOverview(q)&&(!hasSelection||/全文|整份|整篇|整本|课件|讲义/.test(q));
 const needsCurrent=asksCurrent||(!hasSelection&&!snapshot.messages.length);
 if(!existing)setThreads(v=>v.some(t=>t.id===key)?v:[...v,snapshot]);
 if(!pages.length&&!overview&&(needsCurrent||snapshot.text==='按页提问'))pages.push(page);
 if((pages.length||overview)&&!reader)throw Error('请等待讲义载入。');
 const extracts:Selection[]=[];for(const n of pages)extracts.push(await reader!.read(n));
 const outline=overview?await documentOverview(reader!):undefined;
 if(outline)extracts.push(...outline.images);
 const references=[...citationSnapshot,...extracts];
 context=[outline?.text,...references.map(s=>'第 '+s.page+' 页 · '+(s.text||'图片'))].filter(Boolean).join('\n').slice(0,39500);
 sourcePage=pages[0]??(hasSelection?snapshot.page:page);
 const pictures=references.flatMap(s=>s.image?[s.image]:[]);
 const attachment=await combineImages([...(imageSnapshot&&(pictures.length||gateway)?[imageSnapshot]:[]),...pictures]);
 if(personal&&!gateway&&!personalVision&&attachment&&(citationSnapshot.some(s=>s.image)||extracts.some(s=>!s.text?.trim())))throw Error('请选用支持图片输入的模型。');
 visual=personal&&!gateway&&!personalVision?undefined:attachment;
 const sourceDocId=snapshot.docId==='sample'?await ensureSample():snapshot.docId;
 const pageLimit=reader?.count??0;
 roundSources=selectionSources([
   ...(primaryText&&primaryText!=='按页提问'?[{page:snapshot.page,text:primaryText,kind:'selection' as const}]:[]),
   ...(imageSnapshot?[{page:snapshot.page,rect:snapshot.rect,kind:'attachment' as const}]:[]),
   ...citationSnapshot.map(item=>({page:item.page,text:item.text,rect:item.rect,kind:(item.image?'attachment':'selection') as 'attachment'|'selection'})),
   ...extracts.map(item=>({page:item.page,text:item.text,rect:item.rect,kind:'page' as const})),
 ].filter(item=>!pageLimit||item.page<=pageLimit),sourceDocId);
 operation.body={requestId:operation.requestId,question:q,context,sourcePage,omitPrimaryText:!!omitPrimary[key],omitPrimaryImage:!!omitImage[key],attachment:visual,...(roundSources.length?{sources:roundSources}:{}),...(!freeQuestion&&{maxCredits:answerLimit}),...(personal?{source:'personal',revision:personal.revision,model:personalModel}:settings)};
 }
 roundSources=Array.isArray(operation.body.sources)?operation.body.sources as MessageSource[]:[];
 context=operation.body.context as string;sourcePage=operation.body.sourcePage as number;visual=operation.body.attachment as string|undefined;
 if(key.startsWith('draft-')&&!operation.threadId){
   if(!operation.creation){
     const documentId=snapshot.docId==='sample'?await ensureSample():snapshot.docId;
     operation.creation={requestId:operation.requestId,docId:snapshot.docId==='sample'?documentId:snapshot.docId,page:snapshot.page,text:primaryText,unanchored:!primaryText&&!imageSnapshot,image:imageSnapshot,rect:imageSnapshot||(!snapshot.image&&primaryText)?snapshot.rect:undefined};
   }
   const created=await request<{id:string}>('/threads',json(operation.creation));
   operation.threadId=created.id;id=created.id;
   attempts.current.set(id,operation);
   sending.current.add(id);
   setThreads(v=>updateThread(v,key,t=>({...t,id,text:operation.creation!.text as string|undefined,image:operation.creation!.image as string|undefined,rect:operation.creation!.rect as Discussion['rect'],docId:operation.creation!.docId as string})));
   setActive(v=>v===key?id:v);setPending(v=>({...v,[key]:false,[id]:true}));
   setQuestions(v=>({...v,[id]:v[key]||q}));
 }
 if(!operation.optimistic){
   operation.optimistic=true;
   setThreads(v=>updateThread(v,id,t=>({...t,messages:[...t.messages,{role:'user',content:q,createdAt:Date.now(),page:sourcePage}]})));
 }
 let reply:{answer:string;refs:string[];creditsCharged?:number;processing?:TutorProcessing;memorySources?:MemorySourceRef[];sources?:MessageSource[]};
 if(gateway){
   if(!operation.localBody){
   const {learningContext,catalog}=await request<{learningContext:Parameters<typeof localAnswer>[5];catalog:TopicCard[]}>('/threads/'+id+'/project-memory',json({question:q,context,omitPrimaryText:!!omitPrimary[key]}));
   const excerpt=[primaryText,context].filter(Boolean).join('\n');
   let matches:TopicCard[]|undefined;
   if(catalog?.length){
     try{
       const task=makeSearchTask(q,excerpt,(operation.history??snapshot.messages).findLast(message=>message.role==='user')?.content??'',catalog);
       matches=memoryMatches(await localMemoryTask(gateway,task),catalog);
     }catch { /* Fall back to existing project context if retrieval is unavailable. */ }
   }
   const answer=await localAnswer(gateway,q,excerpt,visual,operation.history??snapshot.messages,matches?[]:learningContext,matches?memoryPromptData(matches):undefined);
   operation.localBody={requestId:operation.requestId,question:q,answer,previous:(operation.history??snapshot.messages).length,sourcePage,excerpt,memoryKeys:matches?.map(card=>card.key),...(roundSources.length?{sources:roundSources}:{})};
   }
   reply=await request('/threads/'+id+'/local-answer',json(operation.localBody));
 }else{
   sentPaidAsk=!freeQuestion;
   reply=await request('/threads/'+id+'/ask',json(operation.body));
 }
 if(typeof reply.answer!=='string'||!reply.answer.trim())throw Error('未收到完整回答，请重试原问题。');
 savedAnswer=true;
 attempts.current.delete(key);attempts.current.delete(id);
 setFailedAsks(v=>{const next={...v};delete next[key];delete next[id];return next;});
 setQuestions(v=>({...v,[key]:v[key]?.trim()===q?'':v[key]||'',[id]:v[id]?.trim()===q?'':v[id]||''}));
 writeDraftBook(book=>removeDraft(removeDraft(book,key),id));
 setPracticeDrafts(values=>{if(!values[id])return values;const next={...values};delete next[id];return next;});
 setReceipts(v=>({...v,[id]:typeof reply.creditsCharged==='number'?`回答已保存 · 本次扣 ${creditNumber.format(reply.creditsCharged)} 积分`:freeQuestion?'回答已保存 · 0.000 站内积分':'回答已保存 · 查看账户积分明细'}));
 setExtras(v=>({...v,[key]:[],[id]:[]}));setThreads(v=>updateThread(v,id,t=>({...t,messages:[...t.messages,{role:'assistant',content:reply.answer,processing:reply.processing,memorySources:reply.memorySources,...(reply.sources?.length?{sources:reply.sources}:{})}],refs:reply.refs})));
 refreshMemory(value=>value+1);
 if(freeQuestion&&personalAutomaticRef.current)void indexProject(doc.course,id);
 }catch(e){
   if(e instanceof QuoteChangedError){
     attempts.current.delete(key);attempts.current.delete(id);
     setFailedAsks(v=>{const next={...v};delete next[key];delete next[id];return next;});
     if(operation.optimistic)setThreads(v=>updateThread(v,id,t=>({...t,messages:t.messages.slice(0,-1)})));
   }else if(typeof operation.body?.maxCredits==='number'){
     const cap=operation.body.maxCredits;
     setFailedAsks(v=>({...v,[id]:{question:q,signature,cap,sent:sentPaidAsk}}));
   }
   setQuestions(v=>({...v,[id]:v[id]||q}));
   if(id!==key)setExtras(v=>({...v,[id]:citationSnapshot}));
   setErrors(v=>({...v,[id]:e instanceof Error?e.message:'发送失败，请重试。'}));
 }finally{
   sending.current.delete(key);sending.current.delete(id);
   setPending(v=>({...v,[key]:false,[id]:false}));
   const updated=await refreshQuote();
   if(savedAnswer&&!freeQuestion&&siteAutomatic&&siteAutomaticRef.current&&updated){
     void indexProject(doc.course,id,chargeLimit(updated,'memoryCap'));
   }
 }}
 async function uploadFile(e:React.FormEvent){e.preventDefault();if(!file||!course.trim())return;setUploading(true);setError('');try{const form=new FormData();form.append('file',file);form.append('course',course.trim());const r=await request<{id:string}>('/docs',{method:'POST',body:form});const d:StudyDoc={id:r.id,name:file.name,course:course.trim(),kind:file.name.toLowerCase().endsWith('.pptx')?'pptx':'pdf'};setDocs(v=>[...v,{...d,visited:Date.now()}]);void organize(d,{visit:true});setDocId(r.id);requestReaderPage(1);newQuestion();navigate(true);setMobilePanel(false);setUpload(false);setLibrary(false);setFile(null);}catch(e){setError(e instanceof Error?e.message:'上传失败');}finally{setUploading(false);}}
 async function confirmDelete(){if(!remove)return;setDeleting(true);try{if(!remove.id.startsWith('draft-'))await request(`/${remove.kind==='doc'?'docs':'threads'}/${remove.id}`,{method:'DELETE'});if(remove.kind==='doc'){if(remove.id===savedDoc.current){savedDoc.current='';samplePromise.current=null;}setDocs(v=>v.filter(d=>d.id!==remove.id));setThreads(v=>v.filter(t=>t.docId!==remove.id));if(docId===remove.id){setDocId('sample');newQuestion();setPage(1);}}else{setThreads(v=>v.filter(t=>t.id!==remove.id));if(active===remove.id)newQuestion();}setRemove(null);refreshMemory(value=>value+1);}catch(e){setError(e instanceof Error?e.message:'删除失败');}finally{setDeleting(false);}}
 const projects=[...new Set([doc.course,...docs.map(item=>item.course),...savedProjects])];
 const openProject=memoryProject&&projects.includes(memoryProject)?memoryProject:doc.course;
 const lastRun=memoryRuns[openProject];
 const projectRun=lastRun?.error&&lastRun.signature!==modelSignature?undefined:lastRun;
 function openMemorySource(source:Pick<Evidence,'threadId'|'page'>){
   const discussion=threads.find(item=>item.id===source.threadId);
   if(discussion)openThread(discussion,source.page);
   else setError('这条对话已移除，请重新打开项目记忆。');
 }
 function openPracticeDraft(item:StudyDoc,threadId:string){
   if(threadId.startsWith('draft-')){setError('先完成这条讨论的提问，再开始自测。');return;}
   const discussion=threads.find(thread=>thread.id===threadId&&thread.docId===item.id);
   if(!discussion||!discussion.messages.some(message=>message.role==='assistant')){
     setError('这条讨论还没有可自测的回答。');return;
   }
   const topic=discussionTopic(discussion);
   const question=discussion.messages.findLast(message=>message.role==='user')?.content.trim();
   captureReadingPosition();
   const draft='draft-'+crypto.randomUUID();
   setDocId(item.id);requestReaderPage(discussion.page);
   setThreads(values=>[...values,{id:draft,docId:item.id,page:discussion.page,messages:[]}]);
   setActive(draft);setTab('discussions');setMobilePanel(true);navigate(true);
   setPracticeDrafts(values=>({...values,[draft]:true}));
   setQuestions(values=>({...values,[draft]:practicePrompt(topic,question)}));
 }
 function startMemoryReview(card:TopicCard){
   const source=card.evidence.find(item=>item.kind==='gap')??card.evidence[0];
   const discussion=threads.find(item=>item.id===source.threadId);
   if(!discussion){setError('这条对话已移除，请重新打开项目记忆。');return;}
   captureReadingPosition();
   const draft='draft-'+crypto.randomUUID();
   setDocId(discussion.docId);requestReaderPage(source.page);setActive(draft);setTab('discussions');setMobilePanel(true);
   setPracticeDrafts(values=>({...values,[draft]:true}));
   setQuestions(values=>({...values,[draft]:`请围绕「${card.topic}」给我一道自测题，重点检查「${source.detail}」。等我作答后再给提示和解析。`}));
 }
 const allDocs=docs.length?docs:[sample];
 const notebookProjects=[...new Set([...docs.map(item=>item.course),...savedProjects])];
 const reading=!home&&!notebookOpen;
 const conversationNotes=notes.filter(note=>note.sources.some(source=>source.threadId===thread.id));
 const docDrafts=draftsForDoc(draftBook,doc.id).filter(draft=>draft.threadId!==active);
 function closeShelf(){setLibrary(false);shelfTrigger.current?.focus();}
 function closeDiscussion(){setMobilePanel(false);discussionTrigger.current?.focus();}
 return <main className="workspace" onClickCapture={followNotebookSource}>
 {canReturnToReading&&<button type="button" className="reader-return reader-return-floating" onClick={returnToReading}>{t("返回刚才的位置")}</button>}
 <header className={`masthead ${home?'is-home':''}`}>{reading&&<button ref={shelfTrigger} className="icon-button" aria-label={t("切换资料库")} aria-controls="study-library" aria-expanded={shelfOverlay?library:!collapsed} onClick={()=>{if(shelfOverlay)setLibrary(!library);else collapse(!collapsed);}}><Icon name="menu"/></button>}<a className="brand" href="#home" aria-label={t("页边首页")}><span className="brand-mark"><Icon name="book" size={24}/></span><span>{t("页边")}<span className="brand-en">MARGIN</span></span></a>{!home&&<a className="hub-link" href="#home" title={t("学习首页")}><LibraryBig size={16}/><span>{t("学习首页")}</span></a>}<button type="button" className="notebook-nav" title={t("笔记本")} aria-label={t("打开笔记本")} aria-current={notebookOpen?'page':undefined} onClick={()=>openNotebook()}><NotebookPen size={17}/><span>{t("笔记本")}</span></button><PersonalApi active={personal} connection={connection} gatewayActive={gatewayActive}
 onGateway={value=>{setConnection(value);setGatewayActive(!!value);if(value)setPersonal(null)}}
 onChange={profile=>{setGatewayActive(false);setPersonal(profile)}}/>{reading&&<button className="import-button" aria-label={t("导入讲义")} title={t("导入讲义")} onClick={()=>openImport(doc.course)}><Icon name="upload" size={17}/><span>{t("导入讲义")}</span></button>}<LanguageSwitcher compact/><button className="account-trigger" type="button" title={t("我的账户与学习积分")} aria-label={t("我的账户与学习积分")} onClick={()=>setAccount(true)}><CircleUserRound size={19}/><span>{t("我的账户")}</span></button></header>
 {guideOpen&&<StudyGuide pending={savingGuide} error={guideError} onExit={()=>void dismissGuide()}
   onFinish={async()=>{if(await dismissGuide())openDocument(sample,1);}}/>}
 {account&&<StudyAccount showAdmin={showAdmin} accountSource={accountSource} onClose={()=>{setAccount(false);void credits.refresh();}}/>}
 <div className="home-surface" hidden={!home} onScroll={event=>{event.currentTarget.dataset.scrolled=String(event.currentTarget.scrollTop>8);}}>{libraryLoaded?<StudyHome active={home} onGuide={()=>{setGuideError('');setGuideOpen(true);}}
 welcome={welcome?<GuideWelcome pending={savingGuide} error={guideError} onStart={()=>setGuideOpen(true)} onSkip={()=>void dismissGuide()}/>:undefined}
 backgroundPaused={guideOpen||account||upload||!!remove||!!previewImage} docs={docs} savedProjects={savedProjects} onCreateProject={async name=>{
   const created=await request<{name:string}>('/projects',json({name}));
   setSavedProjects(values=>[...new Set([...values,created.name])]);
   return created.name;
 }} onManageProject={async (action,project,target)=>{
   await request('/projects/manage',json({action,project,target}));
   if(target)setDocs(values=>values.map(item=>item.course===project?{...item,course:target}:item));
   setSavedProjects(values=>[...new Set([...values.filter(name=>name!==project),...(target?[target]:[])])]);
   setMemoryProject(current=>current===project?(target??null):current);
   refreshMemory(value=>value+1);
 }} onOpenMemory={openProjectMemory} onOpenNotebook={project=>openNotebook(project)} onMoveDoc={chooseMove} onPinDoc={item=>void organize(item,{pinned:!item.pinned})} onRemoveDoc={item=>setRemove({kind:'doc',id:item.id,name:item.name})} threads={threads} notes={notes} onOpenNote={id=>openNotebook(undefined,undefined,id)} onPractice={openPracticeDraft} loadMemory={loadProjectMemory} onOpenDoc={openDocument} onImport={openImport} onSample={()=>openDocument(sample,1)}/>:<section className="hub-loading" role="status">{libraryError||t("正在读取资料库…")}{libraryError&&<button onClick={()=>reloadLibrary(n=>n+1)}>{t("重试")}</button>}{libraryError.includes('登录')&&<a href="/login">{t("登录")}</a>}</section>}</div>
 <Notebook visible={notebookOpen||reading&&tab==='note'} full={notebookOpen} panelHost={notePanelHost}
   docs={docs} threads={threads} projects={notebookProjects} currentSource={doc.id==='sample'?undefined:currentNoteSource(doc,thread)}
   view={noteView} inserts={inserts} retryInsertId={retryInsertId} onInsertResult={onNoteInsertResult} onNotesChange={onNotesChange}
   onExpand={noteId=>openNotebook(undefined,undefined,noteId)} onClose={()=>navigate(notebookReturn.current==='reader')} onOpenSource={openNoteSource}/>
 <div className="desk" hidden={home||notebookOpen} data-folded={collapsed}>
 {library&&shelfOverlay&&<button type="button" className="reader-shelf-backdrop" tabIndex={-1} aria-label={t("关闭资料库")} onClick={closeShelf}/>}
 <aside id="study-library" className={`library ${library?'is-open':''}`} aria-label={t("资料库")} onKeyDown={event=>{if(event.key==='Escape'&&library){event.stopPropagation();closeShelf();}}}><div className="library-heading"><span>{t("我的资料库")}</span><button className="icon-button mobile-only" aria-label={t("关闭资料库")} onClick={closeShelf}><Icon name="close"/></button></div><Shelf docs={allDocs} current={doc.id} organize={organize} move={chooseMove} drop={dropped} remove={d=>setRemove({kind:'doc',id:d.id,name:d.name})} open={openDocument}/><button className="add-document" onClick={()=>openImport(doc.course)}><Icon name="plus" size={16}/>{t("添加课程资料")}</button></aside>
 <DeskDivider side="left"/><section className="reader-column" aria-label={t("讲义阅读区")}><div className="document-heading"><div><h1>{doc.name.replace(/\.(pdf|pptx)$/i,'')}</h1><span className="document-course" title={doc.course}>{doc.course}</span></div><span className="file-type">{doc.kind.toUpperCase()}</span></div><div className="reader-hint">{canReturnToReading&&<button type="button" className="reader-return-inline" onClick={returnToReading}>{t("返回刚才的位置")}</button>}{(croppedImageCount>0||cropPending)&&<button className="reader-draft-entry" type="button" aria-label={t("问题草稿，{0} 张截图", { 0: croppedImageCount })} onClick={()=>{setTab('discussions');setLibrary(false);setMobilePanel(true);}}>{t("问题草稿 · {0} 张截图{1}", { 0: croppedImageCount, 1: cropPending?t(' · 正在处理'):'' })}</button>}<button ref={discussionTrigger} className="mobile-only text-button" aria-controls="discussion-panel" aria-expanded={mobilePanel} onClick={()=>{setLibrary(false);setMobilePanel(true);requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('#discussion-panel .reader-return-button')?.focus());}}>{t("页边讨论{0}", { 0: items.length?` · ${items.length}`:'' })}</button></div><div className="reader-stage">{!home&&libraryLoaded&&<Reader lookup={lookup} key={doc.id} documentId={doc.id} navigation={{...readerRequest,temporary:canReturnToReading}} url={doc.id==='sample'?'/lesson.pdf':`/api/study/docs/${doc.id}/file`} kind={doc.kind} page={page} onPage={next=>{setPage(next);if(canReturnToReading)return;try{localStorage.setItem('pagewise:page:'+doc.id,String(next))}catch{}}} onSelect={select} onCrop={captureCrop} onCropStart={beginCrop} onCropState={updateCropPending} onDismiss={()=>{setThreads(v=>dismissSelection(v,active,currentPending,question));newQuestion();setMobilePanel(false);}} onReady={onReaderReady} focusPage={thread?.page} focusRect={thread?.docId===doc.id&&!omitImage[active]?thread.rect:undefined} annotations={items.filter(item=>item.messages.length>0).map(item=>({id:item.id,page:item.page,label:discussionTitle(item),rect:item.rect}))} onOpenAnnotation={(id,sourcePage)=>{const annotation=items.find(item=>item.id===id);if(annotation)openThread(annotation,sourcePage)}}/>}</div></section>
 <DeskDivider/><aside id="discussion-panel" data-empty-question={!thread.messages.length&&!primaryImage&&!primaryTextVisible&&!citations.length&&!currentPending&&!errors[active]} className={`margin-panel ${mobilePanel?'is-open':''}`} aria-label={t("页边讨论")} onClickCapture={followNotebookSource} onKeyDown={event=>{if(event.key==='Escape'&&mobilePanel&&!event.defaultPrevented&&!(event.target instanceof Element&&event.target.closest('dialog[open]'))){event.stopPropagation();closeDiscussion();}}}><div className="margin-header"><div className="panel-tabs"><button className={tab==='discussions'?'active':''} onClick={()=>{setTab('discussions');requestAnimationFrame(()=>document.querySelector<HTMLElement>('#discussion-panel .conversation')?.focus({preventScroll:true}));}}>{t("页边讨论")}<span>{items.length}</span></button><button className={tab==='memory'?'active':''} onClick={()=>{setMemoryProject(doc.course);setTab('memory')}}>{t("项目记忆")}</button><button className={tab==='note'?'active':''} onClick={()=>openMarginNotes(undefined,false)}>{t("笔记本")}</button></div>{canReturnToReading&&<button className="reader-return-button mobile-only" onClick={returnToReading}>{t("回到原位置")}</button>}<button className="reader-return-button mobile-only" onClick={closeDiscussion}>{t("返回第 {0} 页", { 0: page })}</button></div>
   <div className="note-panel-slot" ref={setNotePanelHost} hidden={tab!=='note'}/>{tab==='note'?null:tab==='memory'?<ProjectMemory key={openProject} course={openProject} courses={projects} changeCourse={setMemoryProject}
   automatic={automaticMemory} toggleAutomatic={toggleAutomaticMemory} canAnalyze={memoryReady}
   site={!freeQuestion} priceLabel={memoryPriceLabel} automaticPriceLabel={t(automaticPriceLabel)}
   canEnableAutomatic={memoryReady} retryQuote={!freeQuestion&&credits.error?refreshQuote:undefined}
   run={projectRun} revision={memoryRevision} load={loadProjectMemory}
   analyze={indexProject} mark={async(project,card,mastered)=>{await request('/memory/status',json({course:project,topic:card.key,mastered}));}}
   openSource={openMemorySource} startReview={startMemoryReview}/>:<>{items.length>0&&<div className="thread-strip"><button type="button" className="thread-add" aria-label={t("新提问")} title={t("新提问")} onClick={newQuestion}><Icon name="plus" size={18}/></button><details className="thread-picker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false}} onKeyDown={e=>{if(e.key==='Escape'&&e.currentTarget.open){e.stopPropagation();e.currentTarget.open=false;e.currentTarget.querySelector('summary')?.focus()}}}>
 <summary title={existing?discussionTitle(existing, locale):undefined}><span>{existing?discussionTitle(existing, locale):t("历史对话")}</span><Icon name="chevron" size={13}/></summary>
 <div className="thread-options" aria-label={t("历史对话")}>
  <label className="thread-search-label"><Search size={14}/><input aria-label={t("搜索历史讨论")} placeholder={t("搜索问题或页码")} value={threadSearch} onChange={event=>setThreadSearch(event.target.value)}/></label>
  {[...items].sort((a,b)=>latestQuestionTime(b)-latestQuestionTime(a)).filter(t=>!threadSearch.trim()||(`${discussionTitle(t)} ${t.page} ${t.messages.map(message=>message.content).join(' ')}`).toLocaleLowerCase().includes(threadSearch.trim().toLocaleLowerCase())).map(discussion=><button type="button" key={discussion.id} title={discussionTitle(discussion, locale)} aria-current={active===discussion.id} onClick={e=>{const picker=e.currentTarget.closest('details');if(picker){picker.open=false;picker.querySelector('summary')?.focus()}openThread(discussion)}}>{t("{0}{1} · 第 {2} 页", { 0: pending[discussion.id]?t('回答中 · '):'', 1: discussionTitle(discussion, locale), 2: discussion.page })}</button>)}
  {!items.some(t=>!threadSearch.trim()||(`${discussionTitle(t)} ${t.page} ${t.messages.map(message=>message.content).join(' ')}`).toLocaleLowerCase().includes(threadSearch.trim().toLocaleLowerCase()))&&<p className="thread-search-empty">{t("没有匹配的讨论")}</p>}
 </div>
 </details><button className="icon-button" aria-label={t("删除当前讨论")} disabled={!existing||currentPending} onClick={()=>thread&&setRemove({kind:'thread',id:thread.id,name:selectionLabel(thread)})}><Icon name="trash" size={15}/></button></div>}
 <details className="conversation-notes" aria-label={t("当前对话的笔记")}>
   <summary><NotebookPen size={14}/><span>{t("对话笔记{0}", { 0: conversationNotes.length?` · ${conversationNotes.length}`:'' })}</span><Icon name="chevron" size={12}/></summary>
   <div className="conversation-notes-body">
     <div className="conversation-notes-heading">
       <button type="button" disabled={creatingConversationNote||currentPending||cropPending} onClick={()=>{void createConversationNote();}}>{creatingConversationNote?t("创建中…"):t("新建笔记")}</button>
       <button type="button" disabled={thread.id.startsWith('draft-')} title={thread.id.startsWith('draft-')?t("先提问或新建笔记以保存对话"):t("选择跨项目的笔记，关联当前对话")} onClick={()=>openNotebook()}>{t("关联已有笔记")}</button>
     </div>
     {conversationNotes.length>0&&<div className="conversation-note-links">{conversationNotes.slice(0,3).map(note=><button type="button" key={note.id} onClick={()=>openMarginNotes(note.id)}><span>{noteNumber(note.number)} {note.title}</span></button>)}{conversationNotes.length>3&&<button type="button" onClick={()=>openMarginNotes()}>{t("查看全部 {0} 条", { 0: conversationNotes.length })}</button>}</div>}
   </div>
 </details>
 {(docDrafts.length>0||needsDraftImages)&&<div className="unsent-drafts" aria-label={t("未发送草稿")}>
   <span className="unsent-drafts-label" title={t("草稿只保存在本机此账户，换设备或换账户不会出现")}>{t("未发送草稿")}</span>
   {docDrafts.slice(0,4).map(draft=><button type="button" key={draft.threadId} title={draft.text||draft.selection?.text} onClick={()=>openDraft(draft)}>{draft.text.trim().slice(0,28)||draft.selection?.text?.slice(0,28)||t("第 {0} 页选区", { 0: draft.selection?.page??1 })}{draft.imageLost?t(" · 缺少图片"):''}</button>)}
   {needsDraftImages&&<>
     <p className="citation-notice" role="status">{t("草稿中的图片未保存在本机。请重新添加图片，或确认忽略缺失的图片。")}</p>
     <button type="button" onClick={()=>setMissingDraftImages(value=>({...value,[active]:false}))}>
       {croppedImageCount?t("确认当前图片"):t("忽略缺失图片")}
     </button>
   </>}
 </div>}
 {practiceDrafts[active]&&<div className="practice-draft" role="status">
   <div><strong>{t("自测草稿")}</strong><span>{t("先作答，再讲解 · 发送前显示本次报价，不会自动发送")}</span></div>
   <button type="button" onClick={()=>{if(canReturnToReading)returnToReading();else navigate(false);}}>{t("回到复习材料")}</button>
 </div>}
 {!thread.messages.length&&!primaryImage&&!citations.length&&!primaryTextVisible&&!currentPending&&!errors[active]&&<div className="discussion-empty" role="status">
   <p>{t("在讲义上选中文字，或框选图像，然后提问。")}</p>
   <p>{t("也可以直接输入问题；发送前会显示本次报价。")}</p>
   <button type="button" onClick={()=>document.querySelector<HTMLTextAreaElement>('#question')?.focus()}>{t("直接输入问题")}</button>
 </div>}
 <div className="conversation" role="region" aria-label={t("讨论正文")} tabIndex={0} onScroll={event=>{const view=event.currentTarget;followDiscussion.current=view.scrollHeight-view.clientHeight-view.scrollTop<=28;if(followDiscussion.current)setUnseenReply(false);}}>{primaryImage&&<div className="selected-passage"><div><span>{t("第 {0} 页 · 图像选区", { 0: thread.page })}</span><button className="text-button" onClick={()=>locateSource(doc,thread.page)}>{t("定位原文")}<Icon name="chevron" size={12}/></button><button type="button" className="image-remove" disabled={currentPending} onClick={removePrimaryImage} aria-label={t("移除首次框选的图片")} title={t("移除图片")}>×</button></div><img src={primaryImage} alt={t("第 {0} 页框选内容", { 0: thread.page })}/></div>}{!errors[active]&&thread.messages.length===0&&(primaryImage||citations.length>0||(primaryTextVisible))&&<div className="start-discussion"><p>{t("这段内容，你想弄懂什么？")}</p>{newAnswerPrice&&<p className="quick-question-price">{t(newAnswerPrice)}</p>}<div className="quick-actions"><button aria-describedby="question-price" disabled={currentPending||needsDraftImages||!ready||creditBlocked} onClick={()=>ask('请结合讲义上下文，解释这个选区的内容，并给出直观例子。')}>{t("解释一下")}</button><button aria-describedby="question-price" disabled={currentPending||needsDraftImages||!ready||creditBlocked} onClick={()=>ask('请把选区内容翻译成中文；如果原文已经是中文，请翻译成英文。保留公式与术语。')}>{t("翻译选区")}</button></div></div>}{thread.messages.map((m,i)=><div className={`message ${m.role==='user'?'user-message':'assistant-message'}`} key={i}><span className="message-label">{m.role==='user'?[t('我的问题'),questionTime(m.createdAt, locale)].filter(Boolean).join(' · '):t("页边")}</span>{m.role==='assistant'?<><div onMouseUp={e=>{const sel=window.getSelection();if(sel?.rangeCount&&e.currentTarget.contains(sel.getRangeAt(0).commonAncestorContainer)&&sel.toString().trim()){setQuote(sel.toString().trim().slice(0,5000));}}}><MarkdownAnswer content={m.content}/></div><AnswerSources sources={messageSources(m,doc.id,thread.messages[i-1]?.page)} legacy={!m.sources?.length} onLocate={sourcePage=>locateSource(doc,sourcePage)}/><button type="button" className="save-answer" onClick={()=>{
 const prompt=thread.messages.slice(0,i).findLast(item=>item.role==='user');
 beginNoteSave({kind:'answer',title:noteHeading+(prompt?.page?' · 第 '+prompt.page+' 页':''),
   text:[...(prompt?['### 问题\n\n'+prompt.content]:[]),'### 回答\n\n'+m.content,
     ...roundSourceLines(m,doc.id,prompt?.page,noteSource)].join('\n\n'),
   sources:[currentNoteSource(doc,thread),...messageSources(m,doc.id,prompt?.page).map(source=>({project:doc.course,docId:doc.id,...(!thread.id.startsWith('draft-')?{threadId:thread.id}:{}),page:source.page}))]});
 }}><NotebookPen size={14}/>{t("存入笔记")}</button>{!!m.memorySources?.length&&<div className="references"><span>{t("参考的学习主题")}</span>{m.memorySources.map(source=><button type="button" key={source.topic} onClick={()=>openMemorySource(source)}>{t("{0} · 第 {1} 页", { 0: source.topic, 1: source.page })}</button>)}</div>}{m.processing&&<details className="processing-receipt"><summary title={processingDetails(m.processing, locale)}>{t("{0} · 模型与用量", { 0: processingLabel(m.processing, locale).split(' · ')[0] })}</summary><small>{processingDetails(m.processing, locale)}</small></details>}</>:<div>{m.content}</div>}</div>)}{currentPending&&<div className="thinking" role="status"><span/><span/><span/>{t("正在沿着你的问题思考")}</div>}{receipts[active]&&<p className="question-receipt" role="status">{t(receipts[active])}</p>}{errors[active]&&<div className="thread-error" role="alert">{t(errors[active])} {failedAsk&&replayLabel}<button type="button" className="text-button" disabled={currentPending||needsDraftImages||!ready||(creditBlocked&&!failedAsk?.sent)} onClick={()=>void ask(attempts.current.get(active)?.question||question)}>{t("重试原问题")}</button><button className="text-button" onClick={()=>setQuestion(thread.messages.filter(m=>m.role==='user').at(-1)?.content||'请解释选区内容。')}>{t("重新编辑问题")}</button></div>}{!!thread.refs?.length&&<div className="references"><span>{t("参考了你的课程记忆")}</span>{thread.refs.map(id=>{const ref=threads.find(t=>t.id===id);return ref?<button key={id} onClick={()=>openThread(ref)}><Icon name="chat" size={13}/>{t("第 ")}{ref.page}{t(" 页 · ")}{selectionLabel(ref).slice(0,24)}<Icon name="chevron" size={12}/></button>:<span key={id}>{t("历史讨论 {0}", { 0: id.slice(0,8) })}</span>;})}</div>}<div ref={bottom}/></div>{unseenReply&&<button type="button" className="new-reply" onClick={()=>{followDiscussion.current=true;setUnseenReply(false);bottom.current?.scrollIntoView({block:'nearest'});}}>{t("查看新回复")}</button>}<div className="citation-tools">{quote&&<button type="button" className="citation-followup" disabled={currentPending||citations.length>=MAX_MESSAGE_SOURCES} title={t("将所选回答作为下一问的上下文")} onClick={addAnswerQuote}>{t("引用到追问")}</button>}{(excerpts.length>0||hasAnswer)&&<div className="note-save-actions" role="group" aria-label={t("存入笔记")}>{excerpts.length>0&&<button type="button" onClick={saveExcerpts} title={t("保存所选讲义文字和原文页码")}>{t("保存讲义摘录")}</button>}{hasAnswer&&<button type="button" onClick={saveDiscussion} title={t("保存当前讨论的所有问题与回答")}>{t("保存整段对话")}</button>}</div>}<label className="attach-file" title={t("支持 PNG、JPEG、WebP 图片，也可粘贴到提问框")}>{t("添加文件")}<input type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={event=>{
   const files=Array.from(event.currentTarget.files??[]);
   event.currentTarget.value='';
   void addImageAttachments(files);
 }}/></label>{((thread.text&&!omitPrimary[active]&&thread.text!=='按页提问')||primaryImage||citations.length>0||!!citationNotice)&&<div className="citation-list" aria-label={t("本次引用")}>
  {primaryImage&&<div className="screenshot-attachments" aria-label={t("截图附件")}><figure><button type="button" className="screenshot-preview" onClick={()=>setPreviewImage({src:primaryImage,page:thread.page})} aria-label={t("预览第 {0} 页截图", { 0: thread.page })}><img src={primaryImage} alt="" /><figcaption>{t("第 {0} 页", { 0: thread.page })}</figcaption></button><button type="button" className="screenshot-remove" disabled={currentPending} onClick={removePrimaryImage} aria-label={t("删除第 {0} 页截图", { 0: thread.page })}>×</button></figure></div>}
  {thread.text&&!omitPrimary[active]&&thread.text!=='按页提问'&&<div className="citation-chip" title={thread.text}><button type="button" className="citation-locate" aria-label={t("定位第 {0} 页：{1}", { 0: thread.page, 1: thread.text })} onClick={()=>locateSource(doc,thread.page)}><small>P{thread.page}</small><span>{thread.text}</span></button><button type="button" className="citation-remove" disabled={currentPending} aria-label={t("移除引用：{0}", { 0: thread.text })} onClick={()=>setOmitPrimary(v=>({...v,[active]:true}))}>×</button></div>}

 <CitationChips items={citations} disabled={currentPending} notice={t(citationNotice)}
   onLocate={item=>locateSource(doc,item.page)}
   onRemove={attachmentId=>setExtras(v=>({...v,[active]:(v[active]||[]).filter(citation=>citation.attachmentId!==attachmentId)}))}
   onPreview={item=>setPreviewImage({src:item.image!,page:item.page})}/></div>}</div>{latestInsert&&<div className="notebook-action-feedback"><span role="status">{latestNoteResult?.status==='saved'?t("笔记已保存"):latestNoteResult?.status==='error'?t("笔记未保存：{0}", { 0: latestNoteResult.error }):t("正在保存笔记…")}</span><button type="button" onClick={()=>openMarginNotes(latestNoteResult?.status==='saved'?latestNoteResult.noteId:undefined,false)}>{latestNoteResult?.status==='error'?t("打开笔记本重试"):t("查看笔记")}</button></div>}<form className="composer" onSubmit={e=>{e.preventDefault();void ask();}}><div className="question-price" id="question-price" role="status">{priceLabel&&<span>{t(priceLabel)}</span>}{!freeQuestion&&automaticMemory&&pricing&&<span>{t(automaticPriceLabel)}</span>}<button type="button" className="question-account-link" onClick={()=>setAccount(true)}>{t("积分账户")}</button>{!freeQuestion&&!!credits.error&&<button type="button" disabled={credits.loading} onClick={()=>void credits.refresh()}>{t("重新读取")}</button>}{insufficientCredits&&<><strong>{t("新提问的可用积分不足。保存学习笔记可获得积分，或改用 Magpie / 个人 API，站内扣分为 0.000。")}</strong><button type="button" onClick={()=>openMarginNotes(undefined,false)}>{t("写笔记赚积分")}</button><button type="button" onClick={()=>document.querySelector<HTMLButtonElement>('.source-trigger')?.click()}>{t("切换模型来源")}</button></>}{!freeQuestion&&credits.error?.includes('登录')&&<a href="/login">{t("登录")}</a>}</div><label className="sr-only" htmlFor="question">{t("向课件提问")}</label><textarea id="question" aria-describedby="question-price" onPaste={event=>{
   const clipboard=event.clipboardData;
   const files=Array.from(clipboard.files).filter(file=>file.type.startsWith('image/'));
   const images=files.length?files:Array.from(clipboard.items)
     .filter(item=>item.kind==='file'&&item.type.startsWith('image/'))
     .flatMap(item=>{const file=item.getAsFile();return file?[file]:[];});
   if(!images.length)return;
   event.preventDefault();
   void addImageAttachments(images,true);
 }} onKeyDown={event=>{
   if(event.key!=='Enter'||event.shiftKey||event.altKey||event.ctrlKey||event.metaKey||
      event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
   event.preventDefault();
   const form=event.currentTarget.form;
   const send=form?.querySelector<HTMLButtonElement>('button[type="submit"]');
   if(send&&!send.disabled)form?.requestSubmit(send);
 }} value={question} onChange={e=>setQuestion(e.target.value)} placeholder={thread.messages.length?t("继续追问，或换一种角度…"):t("输入问题，例如「第 3、5 页有什么联系？」或「梳理整份课件的大纲」")} rows={3}/><div className="composer-actions">{gateway?<MagpieModelPicker gateway={gateway} choose={model=>setConnection({...gateway,model})}/>:personal&&personalModel?<PersonalModelPicker profile={personal} model={personalModel} choose={model=>choosePersonal({model,revision:personal.revision})} image={!!primaryImage||citations.some(c=>!!c.image)}/>:<TutorControls value={settings} onChange={changeSettings} availability={availability}/>}<button title={t("发送问题")} className="send-button" disabled={!question.trim()||currentPending||needsDraftImages||cropPending||!!attachmentReads[active]||!ready||(creditBlocked&&!(replayQuestion&&failedAsk?.sent))} aria-describedby="question-price" aria-label={t("发送问题")} type="submit"><Icon name="send" size={17}/></button></div></form></>}
 </aside></div>
 <dialog className="move-document-dialog" ref={moveDialog} aria-labelledby="move-document-title"
   onCancel={event=>{if(moving)event.preventDefault();}} onClose={()=>setMovingDoc(null)}>
   {movingDoc&&<form onSubmit={submitMove}>
     <h2 id="move-document-title">{t("移动到项目")}</h2>
     <p className="delete-name">{movingDoc.name}</p>
     <label htmlFor="move-document-target">{t("目标项目")}</label>
     <select id="move-document-target" value={moveTarget} onChange={event=>setMoveTarget(event.target.value)} required disabled={moving}>
       <option value="" disabled hidden>{t("选择目标项目")}</option>
       {[...new Set([...docs.map(item=>item.course),...savedProjects])].filter(name=>name&&name!==movingDoc.course).map(name=><option key={name}>{name}</option>)}
     </select>
     {![...docs.map(item=>item.course),...savedProjects].some(name=>name&&name!==movingDoc.course)&&<p>{t("请先在学习首页新建目标项目。")}</p>}
     {moveError&&<p className="form-error" role="alert">{t(moveError)}</p>}
     <div className="dialog-actions">
       <button type="button" onClick={()=>moveDialog.current?.close()} disabled={moving}>{t("取消")}</button>
       <button className="primary-button" disabled={!moveTarget||moving}>{moving?t("移动中…"):t("确认移动")}</button>
     </div>
   </form>}
 </dialog>
 {error&&!upload&&<div className="global-error" role="alert">{t(error)}{error.includes('登录')&&<a href="/login">{t("登录")}</a>}<button className="icon-button" aria-label={t("关闭提示")} onClick={()=>setError('')}><Icon name="close" size={15}/></button></div>}
 {upload&&<div className="modal-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="upload-title"><button className="dialog-close icon-button" aria-label={t("关闭导入")} disabled={uploading} onClick={()=>setUpload(false)}><Icon name="close"/></button><span className="dialog-kicker">{t("我的资料库")}</span><h2 id="upload-title">{t("把讲义放到页边")}</h2><p>{t("PDF 或 PowerPoint，按课程收好。")}</p><form onSubmit={uploadFile}><label htmlFor="course">{t("归入项目")}</label><input list="import-projects" id="course" autoFocus maxLength={100} required value={course} onChange={e=>setCourse(e.target.value)} placeholder={t("选择已有项目或输入新项目名")}/><datalist id="import-projects">{[...new Set([...docs.map(d=>d.course),...savedProjects])].map(name=><option key={name} value={name}/>)}</datalist><label className="file-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(e.dataTransfer.files[0])dropped(e.dataTransfer.files[0])}} htmlFor="file-upload"><Icon name="upload" size={26}/><strong>{file?file.name:t("选择一份讲义")}</strong><span>{t("支持 .pdf、.pptx · 最多 20 MiB")}</span><input id="file-upload" type="file" accept=".pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation" onChange={e=>{const f=e.target.files?.[0]||null;if(f&&f.size>20*1024*1024){setError('文件超过 20 MiB，请选择较小的文件。');setFile(null);}else{setError('');setFile(f);}}}/></label>{error&&<p className="form-error" role="alert">{t(error)}{error.includes('登录')&&<a href="/login">{t(" 登录")}</a>}</p>}<button className="primary-button" disabled={!file||!course.trim()||uploading}>{uploading?t("正在导入…"):t("导入并开始阅读")}</button><small className="upload-privacy"><Icon name="lock" size={12}/>{t("资料与讨论保存在你的账户下")}</small></form></section></div>}
 <NoteSaveDialog intent={saveIntent} notes={notes} busy={saveBusy} receipt={saveReceipt} onConfirm={choice=>void confirmNoteSave(choice)} onClose={closeNoteSave}/>
 <dialog ref={previewDialog} className="screenshot-preview-dialog" aria-label={t("截图预览")} onClose={()=>setPreviewImage(null)}><header><span>{t("第 {0} 页截图", { 0: previewImage?.page })}</span><button type="button" className="icon-button" aria-label={t("关闭截图预览")} onClick={()=>setPreviewImage(null)}>×</button></header>{previewImage&&<img src={previewImage.src} alt={t("第 {0} 页截图", { 0: previewImage.page })} />}</dialog>
 {remove&&<div className="modal-backdrop"><section className="dialog delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title"><h2 id="delete-title">{t("删除这{0}？", { 0: remove.kind==='doc'?t('份讲义'):t('条讨论') })}</h2><p className="delete-name">{remove.name}</p><p>{t("{0}此操作无法撤销。", { 0: remove.kind==='doc'?t('这份讲义及其全部讨论和课程记忆将被删除。'):t('这条讨论及其课程记忆将被删除。') })}</p><div className="dialog-actions"><button disabled={deleting} onClick={()=>setRemove(null)}>{t("保留")}</button><button className="danger-button" disabled={deleting} onClick={()=>void confirmDelete()}>{deleting?t("正在删除…"):t("确认删除")}</button></div></section></div>}
 </main>;
}
