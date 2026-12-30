'use client';
import { useLocale } from './LocaleProvider';
import {createPortal, flushSync} from 'react-dom';
import NoteWikiPreviewCard, { type WikiNote } from './NoteWikiPreviewCard';
import {useCallback,useId,useEffect,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent as ReactKeyboardEvent,type MouseEvent as ReactMouseEvent} from 'react';
import { Bold, Check, ChevronDown, ChevronLeft, ChevronRight, Columns2, Ellipsis, Eye, Italic, Type, Link2, List, Maximize2, PencilLine, Sigma, SpellCheck, SplitSquareVertical } from 'lucide-react';
import {DropdownMenu} from 'radix-ui';
import 'katex/dist/katex.min.css';
import './markdown-answer.css';
import {notebookNavigation, renderMarkdown} from '../lib/markdown';
import {
  noteNumber,
  enhanceSemanticHighlightsHtml,
  NOTE_SEMANTIC_HIGHLIGHTS,
  wrapSemanticHighlightText,
  type NoteSemanticHighlightKey,
} from '../lib/notebook-model';
import './notebook.css';
import type {LucideIcon} from 'lucide-react';

export type NotebookEditorMode = 'edit' | 'split' | 'preview';

const fontFamilies: Record<string,string> = {
 '界面字体': 'var(--font-sans)',
 'Google Sans': 'var(--type-google)',
 '系统黑体': 'var(--type-sans)',
 '霞鹜文楷': 'var(--type-kai)',
 '宋体': 'var(--type-song)',
 '等宽字体': 'var(--font-code)',
};
const preferencesKey='pagewise:note-typography:v1';
const previewModeKey='pagewise:note-preview-mode:v1';
const editorModeKey='pagewise:note-editor-mode:v2';
type Layout='continuous'|'standard'|'wide';
type Preferences={font:string;size:number;layout:Layout;spacing?:string};
const defaults:Preferences={font:'界面字体',size:12,layout:'continuous'};

function FormatTool({label,Icon,onAction}:{label:string;Icon:LucideIcon;onAction:()=>void}){
 const { t } = useLocale();
 return <button type="button" title={t(label)} aria-label={t(label)} onMouseDown={event=>event.preventDefault()} onClick={onAction}><Icon size={15} strokeWidth={1.7}/></button>;
}

function scrollPreview(event:ReactKeyboardEvent<HTMLDivElement>){
 if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
 if(event.defaultPrevented||event.nativeEvent.isComposing||event.altKey||event.ctrlKey||
    event.metaKey||event.shiftKey||event.target!==event.currentTarget)return;
 const preview=event.currentTarget;
 const slide=preview.querySelector<HTMLElement>('.nb-slide');
 const down=event.key==='ArrowDown';
 const canScrollSlide=slide&&(down?slide.scrollHeight-slide.clientHeight-slide.scrollTop>1:slide.scrollTop>0);
 const surface=canScrollSlide?slide:preview;
 event.preventDefault();
 surface.scrollTop+=down?48:-48;
}

// Use the browser's opacity crossfade between complete layouts. Dragging
// never enters a view transition and only updates the local column width.
export function switchNotebookMode(update: () => void) {
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update();
    return;
  }
  document.startViewTransition(() => flushSync(update));
}

export function NotebookDivider({
  storageKey = 'pagewise:nb-split-ratio:v1',
  minPanePx = 200,
}: {
  storageKey?: string;
  minPanePx?: number;
} = {}) {
  const { t } = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const clampPercent = useCallback((value: number, hostWidth: number) => {
    let min = 25;
    let max = 75;
    if (hostWidth > 0) {
      const bound = Math.ceil(((minPanePx + 6) / hostWidth) * 100);
      min = Math.max(25, Math.min(50, bound));
      max = Math.min(75, Math.max(50, 100 - bound));
    }
    return Math.max(min, Math.min(max, value));
  }, [minPanePx]);
  const applyWidth = useCallback((handle: HTMLDivElement, raw: number, persist: boolean) => {
    const parent = handle.parentElement;
    if (!parent) return;
    const percent = clampPercent(raw, parent.getBoundingClientRect().width);
    const rounded = Math.round(percent);
    parent.style.setProperty('--nb-left', `${percent}%`);
    handle.setAttribute('aria-valuenow', String(rounded));
    handle.setAttribute('aria-valuetext', `${rounded}% / ${100 - rounded}%`);
    if (persist) {
      try { localStorage.setItem(storageKey, String(rounded)); } catch {}
    }
  }, [clampPercent, storageKey]);
  useEffect(() => {
    const handle = ref.current;
    if (!handle) return;
    try {
      const saved = Number(localStorage.getItem(storageKey));
      if (Number.isFinite(saved) && saved >= 25 && saved <= 75) {
        applyWidth(handle, saved, false);
      }
    } catch {}
  }, [applyWidth, storageKey]);
  return <div ref={ref} className="nb-divider" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={t('调整分屏宽度')} aria-valuemin={25} aria-valuemax={75} aria-valuenow={50}
    aria-valuetext="50% / 50%"
    onPointerDown={event => {
      if (event.button === 0) {
        event.currentTarget.dataset.dragging = 'true';
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    }}
    onPointerMove={event => {
      const handle = event.currentTarget;
      if (!handle.hasPointerCapture(event.pointerId)) return;
      const rect = handle.parentElement?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      applyWidth(handle, 100 * (event.clientX - rect.left) / rect.width, false);
    }}
    onPointerUp={event => {
      const handle = event.currentTarget;
      delete handle.dataset.dragging;
      const val = Number(handle.getAttribute('aria-valuenow'));
      if (Number.isFinite(val)) applyWidth(handle, val, true);
    }}
    onPointerCancel={event => { delete event.currentTarget.dataset.dragging; }}
    onLostPointerCapture={event => { delete event.currentTarget.dataset.dragging; }}
    onDoubleClick={event => applyWidth(event.currentTarget, 50, true)}
    onKeyDown={event => {
      const handle = event.currentTarget;
      const value = Number(handle.getAttribute('aria-valuenow'));
      if (event.key === 'ArrowLeft') applyWidth(handle, value - 5, true);
      else if (event.key === 'ArrowRight') applyWidth(handle, value + 5, true);
      else if (event.key === 'Home' || event.key === 'Enter') applyWidth(handle, 50, true);
      else return;
      event.preventDefault();
    }}
  />;
}

export function matchWikiNotes(notes: readonly WikiNote[], input: string) {
  const query = normalizeWikiTitleKey(input);
  if (!query) return notes.slice(0, 6);
  return notes.flatMap(note => {
    const title = normalizeWikiTitleKey(note.title);
    const number = noteNumber(note.number).slice(1);
    if (number.includes(query) || title.startsWith(query)) return [{ note, rank: 0 }];
    if (input.startsWith('#')) return [];
    if (title.includes(query)) return [{ note, rank: 1 }];
    let cursor = 0;
    for (const char of query) {
      const index = title.indexOf(char, cursor);
      if (index < 0) return [];
      cursor = index + char.length;
    }
    return [{ note, rank: 2 }];
  }).sort((a, b) => a.rank - b.rank).slice(0, 6).map(hit => hit.note);
}

function normalizeWikiTitleKey(value:string):string{
 return value.normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}]+/gu,'');
}

function normalizeLocalReaderLinksForPreview(segment:string):string{
 let out=segment.replace(/(?<!!)\[([^\]]+)\]\((https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(\/\?[^)\s]+))\)/gi,(_m,label:string,_fullUrl:string,rel:string)=>`[${label}](${rel})`);
 out=out.replace(/(?<![(\["'])https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(\/\?[^\s<>")]+)/gi,(_m,rel:string)=>{
  const pageMatch=rel.match(/[?&]page=(\d+)/);
  const label=pageMatch?`查看第 ${pageMatch[1]} 页原文`:'查看原文';
  return `[${label}](${rel})`;
 });
 return out;
}

function linkifyWikiLinksForPreview(markdown:string,notes?:WikiNote[]):string{
 const hasWiki=Boolean(notes?.length&&markdown.includes('[['));
 const hasLocalUrl=/https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(markdown);
 if(!hasWiki&&!hasLocalUrl)return markdown;
 const byNumber=new Map<number,WikiNote>();
 const byTitle=new Map<string,WikiNote>();
 if(hasWiki&&notes){
  for(const item of notes){
   byNumber.set(item.number,item);
   const key=normalizeWikiTitleKey(item.title);
   if(key&&!byTitle.has(key))byTitle.set(key,item);
  }
 }
 let inFence='';
 return markdown.split('\n').map(line=>{
  const fence=line.trimStart().match(/^(`{3,}|~{3,}|\$\$)/)?.[0];
  if(fence){
   if(!inFence)inFence=fence;
   else if(fence.startsWith(inFence))inFence='';
   return line;
  }
  if(inFence)return line;
  // Leave inline code (`...`) and inline math ($...$) spans untouched
  return line.split(/(`[^`\n]+`|\$(?!\s)[^$\n]+?(?<!\s)\$)/g).map((segment,idx)=>{
   if(idx%2===1)return segment;
   const next=hasLocalUrl?normalizeLocalReaderLinksForPreview(segment):segment;
   if(!hasWiki||!next.includes('[['))return next;
   return next.replace(/\[\[([^\[\]\n]{1,120})\]\]/g,(full,raw:string)=>{
    const trimmed=raw.trim();
    const numMatch=trimmed.match(/^#?0*(\d{1,9})$/);
    const match=numMatch?byNumber.get(Number(numMatch[1])):byTitle.get(normalizeWikiTitleKey(trimmed));
    if(!match)return full;
    const numStr=`#${String(match.number).padStart(3,'0')}`;
    const shortTitle=(match.title||'').trim();
    const label=(shortTitle?`${numStr} ${shortTitle.slice(0,22)}${shortTitle.length>22?'…':''}`:numStr).replace(/[\[\]]/g,'');
    return `[${label}](#pagewise-note:${encodeURIComponent(match.id)})`;
   });
  }).join('');
 }).join('\n');
}

export default function NotebookEditor({body,title,number,status,blocked,saving,onChange,onReload,reloading,quickInsertNotes,onOpenWikiLink,preview:controlledPreview,onPreviewChange,editorMode:controlledEditorMode,onEditorModeChange,allowSplit=true}:{
 body:string;title:string;number:number;status:string;blocked:boolean;
 saving?:boolean;onChange:(body:string)=>void;onReload:()=>void;reloading:boolean;
 quickInsertNotes?:WikiNote[];
 onOpenWikiLink?:(noteId:string)=>void;
 preview?:boolean;
 onPreviewChange?:(preview:boolean)=>void;
 editorMode?:NotebookEditorMode;
 onEditorModeChange?:(mode:NotebookEditorMode)=>void;
 allowSplit?:boolean;
}){
  const { t, locale } = useLocale();
 const [localMode,setLocalMode]=useState<NotebookEditorMode>('edit');
 const [moreHighlightsOpen,setMoreHighlightsOpen]=useState(false);
 const isControlledMode=controlledEditorMode!==undefined;
 const isControlledPreview=!isControlledMode&&controlledPreview!==undefined;
 const [narrowViewport, setNarrowViewport] = useState(false);
 useEffect(() => {
  const mq = window.matchMedia('(max-width: 767px)');
  const sync = () => setNarrowViewport(mq.matches);
  sync();
  mq.addEventListener('change', sync);
  return () => mq.removeEventListener('change', sync);
 }, []);
 const rawMode:NotebookEditorMode=isControlledMode
  ?controlledEditorMode
  :isControlledPreview
   ?(controlledPreview?'preview':'edit')
   :localMode;
 const editorMode:NotebookEditorMode=(!allowSplit||narrowViewport)&&rawMode==='split'?'edit':rawMode;
 const showEditor=editorMode==='edit'||editorMode==='split';
 const showPreview=editorMode==='preview'||editorMode==='split';
 const changeMode=useCallback((next:NotebookEditorMode)=>{
  const effective=!allowSplit&&next==='split'?'edit':next;
  if(!isControlledMode){
   setLocalMode(effective);
   try{
    localStorage.setItem(editorModeKey,effective);
    localStorage.setItem(previewModeKey,effective==='preview'?'1':'0');
   }catch{}
  }
  onEditorModeChange?.(effective);
  onPreviewChange?.(effective==='preview');
 },[allowSplit,isControlledMode,onEditorModeChange,onPreviewChange]);
 useEffect(()=>{
  if(isControlledMode||isControlledPreview)return;
  let frame=0;
  try{
   const savedMode=localStorage.getItem(editorModeKey);
   if(savedMode==='edit'||savedMode==='split'||savedMode==='preview'){
    if(savedMode!=='edit')frame=requestAnimationFrame(()=>setLocalMode(savedMode));
   }else if(localStorage.getItem(previewModeKey)==='1'){
    frame=requestAnimationFrame(()=>setLocalMode('preview'));
   }
  }catch{}
  return()=>cancelAnimationFrame(frame);
 },[isControlledMode,isControlledPreview]);
 const [importError,setImportError]=useState('');
 const area=useRef<HTMLTextAreaElement>(null);
 function setBody(value:string|((previous:string)=>string)){onChange(typeof value==='function'?value(body):value);}
 const [prefs,setPrefs]=useState(defaults);
 const [page,setPage]=useState(0);
 const [menu,setMenu]=useState<'file'|'type'|null>(null);
 const listId = useId();
 const tooltipId = useId();
 const [wiki, setWiki] = useState<{ start:number; end:number; query:string; index:number } | null>(null);
 const query = wiki?.query;
 const suggestions = useMemo(() => query !== undefined && quickInsertNotes ? matchWikiNotes(quickInsertNotes, query) : [], [query, quickInsertNotes]);
 const selectedIndex = Math.min(wiki?.index ?? 0, suggestions.length - 1);
 const wikiByHref = useMemo(() => new Map(quickInsertNotes?.map(item => [`#pagewise-note:${encodeURIComponent(item.id)}`, item])), [quickInsertNotes]);
 const [hover, setHover] = useState<{ note:WikiNote; anchor:HTMLAnchorElement; style:CSSProperties } | null>(null);
 useEffect(() => {
   if (!hover) return;
   const dismiss = () => setHover(null);
   const escape = (event:KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
   hover.anchor.setAttribute('aria-describedby', tooltipId);
   window.addEventListener('scroll', dismiss, true);
   window.addEventListener('resize', dismiss);
   window.addEventListener('keydown', escape);
   return () => {
     hover.anchor.removeAttribute('aria-describedby');
     window.removeEventListener('scroll', dismiss, true);
     window.removeEventListener('resize', dismiss);
     window.removeEventListener('keydown', escape);
   };
 }, [hover, tooltipId]);
 function previewLink(target: EventTarget) {
   const anchor = (target as Element).closest<HTMLAnchorElement>('a[href^="#pagewise-note:"]');
   if (!anchor) return;
   const note = wikiByHref.get(anchor.hash);
   if (!note) return;
   const rect = anchor.getBoundingClientRect();
   const left = Math.max(12, Math.min(rect.left, window.innerWidth - 332));
   const style = rect.bottom + 188 < window.innerHeight
     ? { left, top: rect.bottom + 8 } : { left, bottom: window.innerHeight - rect.top + 8 };
   setHover({ note, anchor, style });
 }
 function updateWiki(el:HTMLTextAreaElement) {
   const end = el.selectionStart;
   const match = el.selectionEnd === end && el.value.slice(Math.max(0, end - 122), end).match(/\[\[([^\[\]\n]{0,120})$/);
   setWiki(match ? { start: end - match[0].length, end, query: match[1], index: 0 } : null);
 }
 function insertWiki(item:WikiNote) {
   if (!wiki || reloading) return;
   const link = `[[${noteNumber(item.number)}]]`;
   const next = body.slice(0, wiki.start) + link + body.slice(wiki.end).replace(/^\]\]/, '');
   if (next.length > 250000) { setImportError('每条笔记最多 25 万字。'); return; }
   setBody(next);
   setWiki(null);
   requestAnimationFrame(() => {
     area.current?.focus();
     area.current?.setSelectionRange(wiki.start + link.length, wiki.start + link.length);
   });
 }
 function editorKey(event:ReactKeyboardEvent<HTMLTextAreaElement>) {
   if (event.nativeEvent.isComposing) return;
   if (event.ctrlKey || event.metaKey) {
     const key = event.key.toLowerCase();
     if (key === 'b') {
       event.preventDefault();
       wrap('**', '**');
       return;
     }
     if (key === 'i') {
       event.preventDefault();
       wrap('*', '*');
       return;
     }
     if (key === 'k') {
       event.preventDefault();
       const el = area.current;
       if (!el || reloading) return;
       const start = el.selectionStart;
       const end = el.selectionEnd;
       const selected = body.slice(start, end);
       const token = selected ? `[[${selected}]]` : '[[#]]';
       const cursor = selected ? start + token.length : start + 3;
       setBody(body.slice(0, start) + token + body.slice(end));
       requestAnimationFrame(() => {
         const current = area.current;
         if (!current) return;
         current.focus();
         current.setSelectionRange(cursor, cursor);
         updateWiki(current);
       });
       return;
     }
     if (event.key === '\\') {
       event.preventDefault();
       const canSplit = allowSplit && !narrowViewport;
       const next: NotebookEditorMode = editorMode === 'edit'
         ? (canSplit ? 'split' : 'preview')
         : editorMode === 'split'
           ? 'preview'
           : 'edit';
       switchNotebookMode(() => changeMode(next));
       return;
     }
   }
   if (!wiki || !suggestions.length) return;
   if (event.key === 'Escape') setWiki(null);
   else if (event.key === 'Enter' || event.key === 'Tab') insertWiki(suggestions[selectedIndex]);
   else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
     const index = (selectedIndex + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length;
     setWiki({ ...wiki, index });
     document.getElementById(listId + index)?.scrollIntoView({ block: 'nearest' });
   } else return;
   event.preventDefault();
 }
 const editArea = showEditor && <div className="nb-write">
     <textarea ref={area} readOnly={reloading} aria-label={t("Markdown 学习笔记")} maxLength={250000}
       value={body} placeholder={t("写下你的笔记…")} onKeyDown={editorKey}
       aria-autocomplete="list" aria-controls={suggestions.length ? listId : undefined}
       aria-activedescendant={wiki && suggestions.length ? listId + selectedIndex : undefined}
       onBlur={() => setWiki(null)} onSelect={event => updateWiki(event.currentTarget)}
       onChange={event => { setBody(event.target.value); updateWiki(event.currentTarget); }}/>
     {wiki && suggestions.length > 0 && <div className="nb-complete" role="listbox" id={listId} aria-label={t('引用其他笔记')}>
       {suggestions.map((item, index) => <button type="button" role="option" tabIndex={-1}
         key={item.id} id={listId + index} aria-selected={index === selectedIndex}
         onMouseDown={event => event.preventDefault()} onClick={() => insertWiki(item)}>
         <span>{noteNumber(item.number)}</span>{item.title || t('未命名笔记')}
       </button>)}
     </div>}
   </div>;
 const actions=useRef<HTMLDivElement>(null),importFile=useRef<HTMLInputElement>(null),stage=useRef<HTMLDialogElement>(null);
 const [dialogPortal,setDialogPortal]=useState<HTMLElement|null>(null);
 const [expanded,setExpanded]=useState(false);
 const {pages,headings}=useMemo(()=>showPreview?notebookNavigation(body):{pages:[],headings:[]},[body,showPreview]);
 const editor=useRef<HTMLDivElement>(null),previewHost=useRef<HTMLDivElement>(null),expandedPreviewHost=useRef<HTMLDivElement>(null);
 const [outlineTarget,setOutlineTarget]=useState<number|null>(null);
 const [previewHostElement,setPreviewHostElement]=useState<HTMLDivElement|null>(null);
 const [expandedPreviewElement,setExpandedPreviewElement]=useState<HTMLDivElement|null>(null);
 useEffect(()=>{
   if(expanded)expandedPreviewHost.current?.focus({preventScroll:true});
 },[expanded]);
 const index=Math.min(page,Math.max(0,pages.length-1));
 useEffect(()=>{
   let frame=0;
   try{
     const saved=JSON.parse(localStorage.getItem(preferencesKey)||'null');
     if(saved && typeof saved.font==='string' && saved.font.length<=100 && Number.isInteger(saved.size)&&saved.size>=8&&saved.size<=72&&['continuous','standard','wide'].includes(saved.layout))frame=requestAnimationFrame(()=>setPrefs(saved));
   }catch{}
   return()=>cancelAnimationFrame(frame);
 },[]);
 function preference(change:Partial<Preferences>){
   const next={...prefs,...change};setPrefs(next);
   try{localStorage.setItem(preferencesKey,JSON.stringify(next))}catch{}
 }
 useEffect(()=>{
   if(!menu)return;
   function outside(e:PointerEvent){if(!actions.current?.contains(e.target as Node))setMenu(null)}
   function escape(e:KeyboardEvent){if(e.key==='Escape')setMenu(null)}
   document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
   return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)};
 },[menu]);
 function wrap(left:string,right:string,h=false){const el=area.current;if(!el||reloading)return;const start=h?body.lastIndexOf('\n',el.selectionStart-1)+1:el.selectionStart;const end=el.selectionEnd;const selected=body.slice(start,end);const before=h?selected.replace(/^#{1,6}\s+/,''):selected;setBody(body.slice(0,start)+left+before+right+body.slice(end));requestAnimationFrame(()=>{el.focus();el.setSelectionRange(start+left.length,start+left.length+before.length)});}
 function applySemanticHighlight(key:NoteSemanticHighlightKey){
  const el=area.current;if(!el||reloading)return;
  const start=el.selectionStart;const end=el.selectionEnd;
  const selected=body.slice(start,end);
  const {text,selectionOffset,selectionLength}=wrapSemanticHighlightText(selected,key);
  setBody(body.slice(0,start)+text+body.slice(end));
  requestAnimationFrame(()=>{
   el.focus();
   el.setSelectionRange(start+selectionOffset,start+selectionOffset+selectionLength);
  });
 }
 function download(){const url=URL.createObjectURL(new Blob([body],{type:'text/markdown;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=String(number).padStart(3,'0')+'-'+(title||'未命名笔记').replace(/[\\/:*?"<>|\x00-\x1f]/g,'-')+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}
 function normalize(){
   let fence='';
   setBody(body.split('\n').map(line=>{
     const marker=line.trimStart().match(/^(`{3,}|~{3,}|\$\$)/)?.[0];
     if(marker){if(!fence)fence=marker;else if(marker.startsWith(fence))fence='';return line;}
     return fence?line:line.replace(/^(#{1,6})([^#\s])/,'$1 $2').replace(/^([*+-])\s+/, '- ');
   }).join('\n'));
 }
 const font=fontFamilies[prefs.font]||(`"${prefs.font.replace(/["\\]/g,'')}", system-ui, sans-serif`);
 const style={'--note-font':font,'--note-size':prefs.size+'pt','--note-leading':prefs.spacing==='compact'?1.45:1.75,'--slide-ratio-number':prefs.layout==='wide'?16/9:4/3,'--slide-ratio':prefs.layout==='wide'?'16 / 9':'4 / 3'} as CSSProperties;
 const slide=prefs.layout!=='continuous';
 const handlePreviewClick=useCallback((event:ReactMouseEvent<HTMLDivElement>)=>{
   if(!onOpenWikiLink||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   const anchor=(event.target as Element|null)?.closest<HTMLAnchorElement>('a[href^="#pagewise-note:"]');
   if(!anchor)return;
   const target = wikiByHref.get(anchor.hash);
   if (!target) return;
   event.preventDefault();
   event.stopPropagation();
   stage.current?.close();
   onOpenWikiLink(target.id);
 },[onOpenWikiLink, wikiByHref]);
 const previewContentHtml=useMemo(()=>{
   if(!showPreview)return '';
   const rawContent=slide?pages[index]||'':body;
   const content=linkifyWikiLinksForPreview(rawContent,quickInsertNotes);
   if(!content.trim())return '';
   return enhanceSemanticHighlightsHtml(renderMarkdown(content),locale);
 },[showPreview,slide,pages,index,body,quickInsertNotes,locale]);
 const previewMarkup = useMemo(() => ({ __html: previewContentHtml }), [previewContentHtml]);
 function previewContent(){
   return <div key={slide?index:'document'} className={slide?'nb-slide':'nb-flow'} onClick={handlePreviewClick}
     onPointerOver={event => previewLink(event.target)} onFocus={event => previewLink(event.target)}
     onPointerOut={() => setHover(null)} onBlur={() => setHover(null)}>{previewContentHtml?<div className="markdown-answer" dangerouslySetInnerHTML={previewMarkup}/>:<p className="nb-empty">{t("在「编辑」中写下第一段笔记。")}</p>}</div>;
 }
 const onOutlineClose=useCallback((event:Event,inDialog:boolean)=>{
   const headingIndex=outlineTarget;
   setOutlineTarget(null);
   const host=inDialog?expandedPreviewElement:previewHostElement;
   if(headingIndex===null||!host)return;
   const position=slide?headings[headingIndex]?.position:headingIndex;
   event.preventDefault();
   host.focus({preventScroll:true});
   if(position!==undefined){
     const headingsInPreview=host.querySelectorAll<HTMLElement>('.markdown-answer :is(h1,h2,h3,h4,h5,h6)');
     headingsInPreview[position]?.scrollIntoView({block:'nearest'});
   }
 },[expandedPreviewElement,headings,outlineTarget,previewHostElement,slide]);
 function outline(inDialog=false){
   if(!headings.length)return null;
   return <DropdownMenu.Root modal={false}>
     <DropdownMenu.Trigger className="nb-outline-trigger" aria-label={t("笔记目录")}>{t("目录")}<ChevronDown size={14} aria-hidden="true"/>
     </DropdownMenu.Trigger>
     <DropdownMenu.Portal container={inDialog?dialogPortal:undefined}>
       <DropdownMenu.Content className="nb-outline-menu" align="end" sideOffset={4} collisionPadding={6}
         onCloseAutoFocus={event=>onOutlineClose(event,inDialog)}>
         {headings.map((heading,headingIndex)=><DropdownMenu.Item
           key={headingIndex}
           className="nb-outline-item"
           textValue={heading.text}
           title={heading.text}
           style={{'--heading-indent':Math.min(heading.level-1,3)*10+'px'} as CSSProperties}
           onSelect={()=>{
             setOutlineTarget(headingIndex);
             if(slide)setPage(heading.slide);
           }}>
           <span>{heading.text}</span>
         </DropdownMenu.Item>)}
       </DropdownMenu.Content>
     </DropdownMenu.Portal>
   </DropdownMenu.Root>;
 }
 function navigation(){
   return <div className="nb-pagination"><button type="button" aria-label={t("上一张")} disabled={index===0} onClick={()=>setPage(index-1)}><ChevronLeft size={16}/></button><span>{index+1} / {pages.length}</span><button type="button" aria-label={t("下一张")} disabled={index+1>=pages.length} onClick={()=>setPage(index+1)}><ChevronRight size={16}/></button></div>;
 }
 return <section className="nb" style={style} aria-label={t("笔记正文")}>
   {(saving ?? status === '保存中…') && <span className="nb-save-rail" aria-hidden="true"/>}
   {hover && createPortal(<NoteWikiPreviewCard note={hover.note} style={hover.style} id={tooltipId}/>, hover.anchor.closest('dialog') ?? document.body)}
   <div className={`nb-editor${editorMode==='split'?' is-split':''}`} ref={editor}>
     <div
       className="nb-modes"
       role="group"
       aria-label={locale === 'en' ? 'Editor layout with Edit + Preview' : '编辑器布局，编辑 + 预览'}
     >
       <button type="button" aria-pressed={editorMode==='edit'} onClick={()=>switchNotebookMode(() => changeMode('edit'))}><PencilLine size={15}/>{t("编辑")}</button>
       {allowSplit&&<button type="button" className="nb-mode-split" aria-pressed={editorMode==='split'} onClick={()=>switchNotebookMode(() => changeMode('split'))}><Columns2 size={15}/>{locale === 'en' ? 'Edit + Preview' : '编辑 + 预览'}</button>}
       <button type="button" aria-pressed={editorMode==='preview'} onClick={()=>switchNotebookMode(()=>{
         changeMode('preview');
         requestAnimationFrame(()=>previewHost.current?.focus({preventScroll:true}));
       })}><Eye size={16}/>{t("预览")}</button>
       {showPreview&&<button type="button" className="nb-expand" aria-label={t("放大预览")} title={t("放大预览")} onClick={()=>{setExpanded(true);stage.current?.showModal()}}><Maximize2 size={15}/></button>}
     <div className="nb-actions" ref={actions}>
       <button type="button" aria-label={t("排版设置")} title={t("排版设置")} aria-expanded={menu==='type'}
         onClick={()=>setMenu(menu==='type'?null:'type')}><Type size={16}/></button>
       <div className="nb-typography" hidden={menu!=='type'}><div className="nb-typebar">
       <label>{t("字体")}<select aria-label={t("笔记字体")} value={Object.hasOwn(fontFamilies,prefs.font)?prefs.font:'custom'} onChange={e=>preference({font:e.target.value==='custom'?'':e.target.value})}>{Object.keys(fontFamilies).map(f=><option key={f} value={f}>{t(f)}</option>)}<option value="custom">{t("自定义字体")}</option></select></label>
       <label>{t("字号")}<span className="nb-number"><input aria-label={t("笔记字号")} type="number" min={8} max={72} key={prefs.size} defaultValue={prefs.size} onBlur={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n))preference({size:Math.min(72,Math.max(8,Math.round(n)))});e.target.value=String(Number.isFinite(n)?Math.min(72,Math.max(8,Math.round(n))):prefs.size)}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/><span>pt</span></span></label>
       <label>{t("行距")}<select aria-label={t("笔记行距")} value={prefs.spacing??'normal'} onChange={e=>preference({spacing:e.target.value})}><option value="normal">{t("宽松")}</option><option value="compact">{t("紧凑")}</option></select></label>
       {!Object.hasOwn(fontFamilies,prefs.font)&&<input className="nb-custom" aria-label={t("本机字体名称")} placeholder={t("输入本机已安装的字体名")} maxLength={100} value={prefs.font} onChange={e=>preference({font:e.target.value})}/>}
       </div></div>
       <button className="nb-more" title={t("文件操作")} aria-label={t("文件操作")} aria-expanded={menu==='file'} onClick={()=>setMenu(menu==='file'?null:'file')}><Ellipsis size={18}/></button>
       {menu==='file'&&<div className="nb-menu"><button onClick={()=>{setMenu(null);importFile.current?.click()}}>{t("导入 Markdown")}</button><button onClick={()=>{setMenu(null);download()}}>{t("导出 Markdown")}</button></div>}
       <input hidden ref={importFile} type="file" accept=".md,.markdown,text/markdown" onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;if(f.size>750000){setImportError('文件过大');return}try{const imported=await f.text();if(body.length+imported.length+2>250000){setImportError('每条笔记最多 25 万字。');return}setImportError('');setBody(v=>[v,imported].filter(Boolean).join('\n\n'));changeMode('edit')}catch{setImportError('文件读取失败')}}}/>
     </div>
     </div>
     {showEditor&&<fieldset className="nb-format" aria-label={t("Markdown 格式")}>
       <select aria-label={t("插入标题")} value="" onChange={e=>wrap('#'.repeat(Number(e.target.value))+' ','',true)}><option value="" disabled>{t("标题")}</option>{[1,2,3,4,5,6].map(n=><option value={n} key={n}>H{n}</option>)}</select>
       <FormatTool label="加粗" Icon={Bold} onAction={()=>wrap('**','**')}/>
       <FormatTool label={locale === 'en' ? 'Italic' : '斜体'} Icon={Italic} onAction={()=>wrap('*','*')}/>
       <div className="nb-hl-palette" role="group" aria-label={t("常用高亮")}>
         {NOTE_SEMANTIC_HIGHLIGHTS.filter(item => item.key === 'key' || item.key === 'question').map(item=>(
           <button
             key={item.key}
             type="button"
             className={`nb-hl-swatch is-${item.color}`}
             title={t("高亮：{0}", { 0: t(item.tag) })}
             aria-label={t("高亮：{0}", { 0: t(item.tag) })}
             onMouseDown={event=>event.preventDefault()}
             onClick={()=>applySemanticHighlight(item.key)}
           >
             <span className="nb-hl-dot" data-hl={item.color} aria-hidden="true"/>
             <span className="nb-hl-tag">{t(item.tag)}</span>
           </button>
         ))}
         <span className="nb-hl-more-list" hidden={!moreHighlightsOpen}>
           {NOTE_SEMANTIC_HIGHLIGHTS.filter(item => item.key !== 'key' && item.key !== 'question').map(item=>(
             <button
               key={item.key}
               type="button"
               className={`nb-hl-swatch is-${item.color}`}
               title={t("高亮：{0}", { 0: t(item.tag) })}
               aria-label={t("高亮：{0}", { 0: t(item.tag) })}
               onMouseDown={event=>event.preventDefault()}
               onClick={()=>applySemanticHighlight(item.key)}
             >
               <span className="nb-hl-dot" data-hl={item.color} aria-hidden="true"/>
               <span className="nb-hl-tag">{t(item.tag)}</span>
             </button>
           ))}
         </span>
         <button
           type="button"
           className="nb-hl-more-toggle"
           aria-expanded={moreHighlightsOpen}
           aria-label={moreHighlightsOpen ? t("收起更多标记") : t("更多标记")}
           title={moreHighlightsOpen ? t("收起更多标记") : t("更多标记")}
           onMouseDown={event=>event.preventDefault()}
           onClick={()=>setMoreHighlightsOpen(v => !v)}
         >
           <ChevronDown size={13} className={moreHighlightsOpen ? 'is-open' : undefined} aria-hidden="true"/>
         </button>
       </div>
       <FormatTool label="公式" Icon={Sigma} onAction={()=>wrap('$','$')}/><FormatTool label="列表" Icon={List} onAction={()=>wrap('- ','',true)}/><FormatTool label="插入幻灯片分页线" Icon={SplitSquareVertical} onAction={()=>wrap('\n\n---\n\n','')}/><FormatTool label="规范排版" Icon={SpellCheck} onAction={normalize}/>
       {quickInsertNotes&&quickInsertNotes.length>0?<select className="nb-wiki-select" aria-label={t("引用其他笔记")} value="" onChange={e=>{if(e.target.value)wrap(`[[#${String(Number(e.target.value)).padStart(3,'0')}]]`,'');}}><option value="" disabled>{t("引用笔记")}</option>{quickInsertNotes.slice(0,30).map(item=>{const label=item.title||t('未命名笔记');return <option key={item.id} value={item.number}>{`#${String(item.number).padStart(3,'0')} ${label.length>20?label.slice(0,20)+'…':label}`}</option>;})}</select>:<FormatTool label="插入双链引用" Icon={Link2} onAction={()=>wrap('[[#',']]')}/>}
       {editorMode==='split'&&<span className="nb-split-tools">{outline()}</span>}
     </fieldset>}
     {editorMode==='preview'&&<div className="nb-layout"><label>{locale === 'en' ? 'Layout' : '版式'}<select value={prefs.layout} aria-label={t("预览版式")} onChange={e=>{setPage(0);preference({layout:e.target.value as Layout})}}><option value="continuous">{t("连续文档")}</option><option value="standard">{t("标准幻灯片 · 4:3")}</option><option value="wide">{t("宽屏幻灯片 · 16:9")}</option></select></label>{outline()}{slide&&navigation()}</div>}
     {editorMode==='split'?(
       <div className="nb-split-body">
         {editArea}
         <NotebookDivider/>
         <div ref={node=>{previewHost.current=node;setPreviewHostElement(node)}} className={'nb-preview nb-split-preview'+(slide?' paper-stage':'')} tabIndex={0}
           role="region" aria-label={t("实时笔记预览")} onKeyDown={scrollPreview}>{previewContent()}</div>
       </div>
     ):editorMode==='preview'?(
       <div ref={node=>{previewHost.current=node;setPreviewHostElement(node)}} className={'nb-preview'+(slide?' paper-stage':'')} tabIndex={0}
         role="region" aria-label={t("笔记预览")} onKeyDown={scrollPreview}>{previewContent()}</div>
     ):editArea}
   </div>
   {importError&&<p className="nb-import-error" role="alert">{t(importError)}</p>}
   {blocked&&<section className="nb-conflict" role="alert"><p>{t("笔记已在其他位置更新。导出当前编辑后，可重新读取已保存版本。")}</p><button type="button" onClick={download}>{t("导出当前编辑")}</button><button type="button" disabled={reloading} onClick={onReload}>{reloading?t("正在读取…"):t("用已保存版本替换当前编辑")}</button></section>}
   <footer className="nb-status">{(()=>{const isError=blocked||status==='保存失败'||status==='需要合并'||(!saving&&status!=='已同步'&&status!=='待保存'&&status!=='保存中…');return <span role={isError?'alert':'status'} className={isError?'nb-status-error':status==='已同步'?'nb-status-saved':''}>{status==='已同步'&&<Check size={13}/>} {t(status)}</span>;})()}<span>{t("{0} 字符", { 0: body.length.toLocaleString() })}</span></footer>
   <dialog ref={node=>{stage.current=node;if(node)setDialogPortal(node)}} className="nb-dialog" onClose={()=>setExpanded(false)}><header><strong>{title||t("未命名笔记")}</strong>{expanded&&outline(true)}{slide&&navigation()}<button aria-label={t("关闭放大预览")} onClick={()=>stage.current?.close()}>{t("关闭")}</button></header>{expanded&&<div ref={node=>{expandedPreviewHost.current=node;setExpandedPreviewElement(node)}} className={'nb-preview'+(slide?' paper-stage':'')}
     tabIndex={0} role="region" aria-label={t("放大的笔记预览")} onKeyDown={scrollPreview}>{previewContent()}</div>}</dialog>
 </section>
}
