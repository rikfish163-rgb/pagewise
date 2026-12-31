'use client';

import { getClientLogicalNow } from '../lib/dev-clock';
import { withChunkReload } from '../lib/chunk-reload';
import { useLocale } from './LocaleProvider';
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import type { ReaderV4Props } from '../lib/v4-memory-contract';
import { AlignLeft, BookOpen, Calculator, Download, Ellipsis, PanelRightClose, PanelRightOpen, PanelTopClose, PanelTopOpen, ChevronLeft, ChevronRight, Copy, Eye, EyeOff, Highlighter, ListTree, MessageSquare, Moon, Scan, Search, SlidersHorizontal, StickyNote, TextSelect, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useTheme } from './ThemeProvider';
import {
  buildFallbackPageOutline,
  extractPdfOutline,
  filterOutlineEntries,
  findActiveOutlineId,
  flattenOutline,
  type OutlineItem,
} from '../lib/pdf-outline';
import { MULTIMODAL_CROP_PRESETS, type MultimodalPresetId } from '../lib/multimodal-presets';
import { hasOpenModalDialog, isEditableEventTarget, isSingleKeyShortcutsDisabled } from '../lib/shortcuts-model';
import './reader-enhancements.css';
import {
  consumeHighlightAutoFocusToken,
  createHighlightAutoFocusToken,
  createHighlightMutationCoordinator,
  SIMPLE_HIGHLIGHT_COLORS,
  SIMPLE_HIGHLIGHT_LABELS,
  paletteToBaseColor,
  type HighlightPaletteColor,
  type HighlightStyle,
  highlightBounds,
  hitTestHighlights,
  isValidNormalizedRect,
  resolveHighlightAutoFocusToken,
  type HighlightAutoFocusToken,
  type HighlightColor,
  type HighlightCreateInput,
  type HighlightUpdateInput,
  type NormalizedRect,
  type StudyHighlight,
} from '../lib/highlights-model';
import { HighlightInspector, PageHighlightLayer } from './HighlightOverlay';
import SelectionMagicBar from './SelectionMagicBar';
import { normalizedRect, pixelRect, pageWithin, syncReaderPage, selectionMenuPosition, type Rect } from './reader-geometry';
import { locateAnchor, pageProgressAt, scrollTopFor, scrollTopForProgress, type PageBox } from './reading-position';
import { annotationsVisible, pageRenderState, pageWeakness } from './reader-page-state';
import { selectedTextPassage, snapTextSelection, textMarginCaret, type TextCaret, type TextPassage } from './reader-selection';
import { isSparseText, layoutPdfText, type PdfTextItem } from './reader-text';
import 'pdfjs-dist/web/pdf_viewer.css';
import './reader.css';
import {
  fetchDocumentBytesCached,
  getCachedDocumentBytesAsync,
  getCachedPptxDeck,
  setCachedDocumentBytes,
  setCachedPptxDeck,
} from '../lib/document-cache';
import {readProgress,recentReader,saveProgress,type ReadingProgress} from './reading-progress';

export type ReaderSelection = { page: number; text?: string; image?: string; rect?: number[]; rects?: Rect[]; prefix?: string; suffix?: string; captureId?:string };
type CropPresetSelection = { page: number; rect: number[]; captureId: string };
function markProgrammaticScroll(el: HTMLElement) {
  el.dataset.pwProgrammaticScroll = String(Date.now());
}
type CropFeedback = { message: string; page: number; rect: number[]; image?: string; acceptedCaptureId: string | null };
type ReaderContextMenu =
  | { kind: 'crop'; x: number; y: number; page: number; rect: number[]; image?: string }
  | { kind: 'selection'; x: number; y: number; text: string }
  | { kind: 'highlight'; x: number; y: number; highlight: StudyHighlight };
export type ReaderAnnotation = {id:string;page:number;label:string;rect?:number[]};
import type {ReaderLocation} from './study-context';
export type {ReaderLocation} from './study-context';
export type ReaderHandle = {
  startAreaSelect(): void;
  jumpTo(page: number): void;
};
export type Props = ReaderV4Props & {
  ref?: Ref<ReaderHandle>;
  documentId:string;
  navigation:{resume:boolean;revision:number;temporary?:boolean;spotlight?:boolean};
  lookup: React.RefObject<import('./study-context').PageReader|null>;
  url: string;
  localFile?: File;
  kind: 'pdf'|'pptx';
  page: number;
  canAppendToCurrent?: boolean;
  onVerifyFormula?: (formulaText: string) => void;
  onExtractFormula?: (page: number) => void;
  onSelect: (s:ReaderSelection,action?:'ask'|'add'|'save')=>void;
  onCrop: (s:ReaderSelection)=>boolean | void;
  onCropPreset?: (presetId: MultimodalPresetId, selection: CropPresetSelection) => void;
  onCropStart:()=>string;
  onCropState:(pending:boolean,captureId:string)=>void;
  onPage: (page:number)=>void;
  onDismiss:()=>void;
  onReady?:()=>void;
  focusRect?: number[];
  focusPage?: number;
  annotations?:ReaderAnnotation[];
  onOpenAnnotation?:(id:string,page:number)=>void;
  highlights?: StudyHighlight[];
  focusHighlightId?: string | null;
  onCreateHighlight?: (input: HighlightCreateInput) => Promise<StudyHighlight | null> | void;
  onUpdateHighlight?: (id: string, patch: HighlightUpdateInput) => Promise<StudyHighlight | null> | void;
  onDeleteHighlight?: (id: string) => Promise<void> | void;
  onAskHighlight?: (highlight: StudyHighlight) => void;
  onSaveHighlightToNote?: (highlight: StudyHighlight) => void;
  onOpenHighlightThread?: (threadId: string) => void;
  onOpenHighlightNote?: (noteId: string) => void;
};
type JumpRequest = { page: number; rect?: NormalizedRect; highlightId?: string; spotlight?: boolean; sequence: number };

export function shouldRenderJumpSpotlight(
  request: Pick<JumpRequest, 'rect' | 'highlightId' | 'spotlight'> | null | undefined,
): boolean {
  if (!request) return false;
  if (request.rect) {
    const [x, y, width, height] = request.rect;
    const isFullSheet = x <= 0.01 && y <= 0.01 && width >= 0.98 && height >= 0.98;
    return !isFullSheet;
  }
  return Boolean(request.highlightId || request.spotlight);
}
type PdfDocument = import('pdfjs-dist').PDFDocumentProxy;
type Deck = { pres: Awaited<ReturnType<typeof import('@office-kit/pptx').loadPresentation>>; slides: ReturnType<typeof import('@office-kit/pptx').getSlides> };

// Strip active markup and non-embedded resources before displaying private documents.
async function safeSvg(markup: string) {
  const { default: purifier } = await import('dompurify');
  const clean = purifier.sanitize(markup, { USE_PROFILES: { svg:true, svgFilters:true }, FORBID_TAGS: ['a', 'foreignObject', 'style'] });
  const doc = new DOMParser().parseFromString(clean, 'image/svg+xml');
  doc.querySelectorAll('*').forEach(el => {
    for (const attr of [...el.attributes]) {
      if (/href$/i.test(attr.name) && !/^(#|data:image\/)/i.test(attr.value)) el.removeAttribute(attr.name);
      if (/url\(\s*['"]?(?!#|data:image\/)/i.test(attr.value)) el.removeAttribute(attr.name);
    }
  });
  const bounds=doc.documentElement.getAttribute('viewBox')?.split(/[ ,]+/).map(Number);
  if(bounds?.length===4 && bounds[2]>0 && bounds[3]>0) {
    // Explicit intrinsic dimensions prevent Image's 300×150 default and crop letterboxing.
    doc.documentElement.setAttribute('width',String(bounds[2]));
    doc.documentElement.setAttribute('height',String(bounds[3]));
  }
  return new XMLSerializer().serializeToString(doc.documentElement);
}

function addSlideTextLayer(layer: HTMLDivElement) {
  const base=layer.getBoundingClientRect();
  const overlay=document.createElement('div');overlay.className='pptx-text-overlay';
  layer.appendChild(overlay);
  layer.querySelectorAll('svg text').forEach(line=> {
    const box=line.getBoundingClientRect(), run=line.querySelector('tspan');
    if(!box.width || !box.height || !line.textContent) return;
    const span=document.createElement('span');span.textContent=line.textContent;
    const svgWidth=layer.querySelector('svg')!.viewBox.baseVal.width;
    const size=Number(run?.getAttribute('font-size') || 16);
    Object.assign(span.style,{
      left:`${(box.left-base.left)/base.width*100}%`,top:`${(box.top-base.top)/base.height*100}%`,
      fontSize:`${size/svgWidth*100}cqw`,lineHeight:`${box.height/base.width*100}cqw`,
      fontFamily:run?.getAttribute('font-family') || 'sans-serif',fontWeight:run?.getAttribute('font-weight') || '400',
    });
    overlay.appendChild(span);
    span.style.transform=`scaleX(${box.width/span.getBoundingClientRect().width})`;
  });
}

// Measure every page in scroll-content coordinates. Using live geometry instead
// of cached offsets keeps jumps and returns correct while canvases and slides
// acquire their real aspect ratios after the first paint.
function pageBoxes(reader: HTMLDivElement, pages: HTMLDivElement): PageBox[] {
  const viewport = reader.getBoundingClientRect();
  return Array.from(pages.children, child => {
    const rect = (child as HTMLElement).getBoundingClientRect();
    return { top: rect.top - viewport.top + reader.scrollTop, height: rect.height };
  });
}

const DEFAULT_ANNOTATION: Pick<StudyHighlight, 'color'> = { color: 'amber' };

const DARK_PAPER_KEY = 'pagewise:reader-dark-paper';
let darkPaperSession: boolean | undefined;
function subscribeDarkPaper(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === DARK_PAPER_KEY) {
      darkPaperSession = undefined;
      callback();
    }
  };
  window.addEventListener('pagewise:dark-paper-changed', callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('pagewise:dark-paper-changed', callback);
    window.removeEventListener('storage', onStorage);
  };
}
function readDarkPaper(): boolean {
  if (darkPaperSession !== undefined) return darkPaperSession;
  try {
    return window.localStorage.getItem(DARK_PAPER_KEY) === '1';
  } catch {
    return false;
  }
}

const NARROW_READER_MQ = '(max-width: 767px)';
function subscribeNarrowReader(onChange: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mql = window.matchMedia(NARROW_READER_MQ);
  mql.addEventListener?.('change', onChange);
  return () => mql.removeEventListener?.('change', onChange);
}
function readNarrowReader() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(NARROW_READER_MQ).matches;
}

export function containsFormula(text:string) {
  return /[=^∂∑∫√±×÷≈≠≤≥²³]|\\(?:frac|sum|int|partial|nabla|sqrt|lim|prod|cdot|times)|(?:\b(?:sin|cos|tan|log|ln|exp)\s*(?:\(|[²³^]))|(?<![a-zA-Z0-9])[a-zA-Z]_(?:\{[^}]+\}|[a-zA-Z0-9]{1,4})\b/i.test(text);
}

function areaText(viewport:HTMLElement|null,page:number,rect:number[]) {
  const sheet=viewport?.querySelector<HTMLElement>(`.reader-page[data-page="${page}"]`);
  if(!sheet)return '';
  const box=sheet.getBoundingClientRect();
  const [x,y,w,h]=rect;
  const left=box.left+x*box.width,right=left+w*box.width;
  const top=box.top+y*box.height,bottom=top+h*box.height;
  const range=document.createRange();
  const parts:string[]=[];
  for(const run of sheet.querySelectorAll('.textLayer span:not(.markedContent), .slideLayer text')){
    const bounds=run.getBoundingClientRect();
    if(bounds.right<=left||bounds.left>=right||bounds.bottom<=top||bounds.top>=bottom)continue;
    if(bounds.left>=left&&bounds.right<=right){
      parts.push(run.textContent??'');
      continue;
    }
    const walker=document.createTreeWalker(run,NodeFilter.SHOW_TEXT);
    let part='';
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      let offset=0;
      for(const char of node.textContent??''){
        range.setStart(node,offset);
        offset+=char.length;
        range.setEnd(node,offset);
        const r=range.getBoundingClientRect();
        if(r.right>left&&r.left<right&&r.bottom>top&&r.top<bottom)part+=char;
      }
    }
    if(part)parts.push(part);
  }
  return parts.join(' ').trim();
}

export default function Reader({
  ref,
  documentId,navigation,lookup:lookupRef,url,localFile,kind,page,canAppendToCurrent=false,onPage,onSelect,onVerifyFormula,onExtractFormula,onCrop,onCropPreset,onCropStart,onCropState,onDismiss,onReady,focusRect,focusPage,annotations=[],onOpenAnnotation,
  pageHighlights, onOpenPageWeakness,
  highlights=[],focusHighlightId=null,onCreateHighlight,onUpdateHighlight,onDeleteHighlight,onAskHighlight,onSaveHighlightToNote,onOpenHighlightThread,onOpenHighlightNote,
}: Props) {
  const { t, locale } = useLocale();
  const { resolvedTheme, resolved } = useTheme();
  const isDarkMode = resolvedTheme === 'dark' || resolved.background === 'black';
  const darkPaper = useSyncExternalStore(subscribeDarkPaper, readDarkPaper, () => false);
  const toggleDarkPaper = useCallback(() => {
    const next = !readDarkPaper();
    darkPaperSession = next;
    try { window.localStorage.setItem(DARK_PAPER_KEY, next ? '1' : '0'); } catch { /* Optional preference. */ }
    window.dispatchEvent(new Event('pagewise:dark-paper-changed'));
  }, []);
  const darkPaperActive = kind === 'pdf' && isDarkMode && darkPaper;
  const [pdf, setPdf] = useState<PdfDocument|null>(null);
  const [deck, setDeck] = useState<Deck|null>(null);
  const [outlineItems, setOutlineItems] = useState<OutlineItem[]>([]);
  const [outlineTab, setOutlineTab] = useState<'toc' | 'thumbs'>('toc');
  const [outlineQuery, setOutlineQuery] = useState('');
  const [outlineOpen, setOutlineOpen] = useState(false);
  const outlineMenu = useRef<HTMLDetailsElement>(null);
  const [count,setCount] = useState(0), [busy,setBusy] = useState(true), [error,setError] = useState('');
  const [zoom,setZoom] = useState(1), [mode,setMode] = useState<'text'|'crop'>('text');
  const isNarrowReader = useSyncExternalStore(subscribeNarrowReader, readNarrowReader, () => false);
  const [layoutOverride,setLayout]=useState<'continuous'|'single'|null>(null);
  const layout:'continuous'|'single' = layoutOverride ?? (kind==='pptx' || isNarrowReader ? 'single' : 'continuous');
  const [pageRatio,setPageRatio]=useState(kind==='pdf'?1/Math.SQRT2:16/9);
  const [showHighlights,setShowHighlights]=useState(true);
  const [activeHighlightState,setActiveHighlightState]=useState<{docId:string;id:string}|null>(null);
  const [autoFocusToken,setAutoFocusToken]=useState<HighlightAutoFocusToken|null>(null);
  const [optimisticHighlight,setOptimisticHighlight]=useState<StudyHighlight|null>(null);
  const [highlightScope,setHighlightScope]=useState<'page'|'doc'>('page');
  const [jumpRequest, setJumpRequest] = useState<JumpRequest | null>(null);
  const jumpSequence = useRef(0);
  const focusedId = useRef<string | null>(null);
  const cropTools = useRef<HTMLDivElement>(null);
  const highlightPatchQueues=useRef(new Map<string, Promise<unknown>>());
  const highlightPatchSeqs=useRef(new Map<string, number>());
  const highlightCoordinator=useRef(createHighlightMutationCoordinator());
  const highlightsMenu=useRef<HTMLDetailsElement>(null);
  const toolsMenu=useRef<HTMLDetailsElement>(null);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [compactHeader, setCompactHeader] = useState(false);
  useLayoutEffect(() => {
    const tools = toolsMenu.current!;
    const trigger = tools.querySelector('summary')!;
    // CSS decides when the tools fit. Only reset native disclosure on a breakpoint change.
    let inline: boolean | undefined;
    const sync = () => {
      const next = getComputedStyle(trigger).display === 'none';
      if (inline === next) return;
      inline = next;
      tools.open = inline;
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(tools.parentElement!);
    const outside = (event: Event) => {
      if (!inline && tools.open && event.target instanceof Node && !tools.contains(event.target)) tools.open = false;
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      observer.disconnect();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, []);

  function closeTools() {
    const tools = toolsMenu.current;
    const trigger = tools?.querySelector('summary');
    if (tools?.open && trigger?.getClientRects().length) {
      tools.open = false;
      trigger.focus();
    }
  }

  const [paletteColor, setPaletteColor] = useState<HighlightPaletteColor>(DEFAULT_ANNOTATION.color);
  const [highlightPaletteOpen, setHighlightPaletteOpen] = useState(false);
  const highlightAnchorRef = useRef<HTMLDivElement>(null);
  const viewMenuRef = useRef<HTMLDetailsElement>(null);
  const color = paletteToBaseColor(paletteColor);
  const activeStyle = useMemo<HighlightStyle>(
    () => ({ penType: 'highlight', strokeWidth: 'medium', paletteColor }),
    [paletteColor],
  );
  useEffect(() => {
    if (!highlightPaletteOpen) return;
    const onOutside = (event: Event) => {
      if (event.target instanceof Node && !highlightAnchorRef.current?.contains(event.target)) {
        setHighlightPaletteOpen(false);
      }
    };
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHighlightPaletteOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [highlightPaletteOpen]);
  const [ctxMenu, setCtxMenu] = useState<ReaderContextMenu | null>(null);
  const [ctxToast, setCtxToast] = useState('');
  const ctxToastTimer = useRef<number | null>(null);
  const [lastCropImage, setLastCropImage] = useState<{ page: number; rect: number[]; image?: string } | null>(null);
  const showCtxToast = useCallback((msg: string) => {
    setCtxToast(msg);
    if (ctxToastTimer.current !== null) window.clearTimeout(ctxToastTimer.current);
    ctxToastTimer.current = window.setTimeout(() => setCtxToast(''), 1800);
  }, []);
  useEffect(() => () => { if (ctxToastTimer.current !== null) window.clearTimeout(ctxToastTimer.current); }, []);

  const swatches = onCreateHighlight && (
    <div className="hl-pen-toolbar" aria-label={t('高亮标记')}>
      <div className="hl-color-swatches" role="group" aria-label={t('高亮颜色')}>
        {SIMPLE_HIGHLIGHT_COLORS.map(value => (
          <button
            type="button"
            key={value}
            className="reader-crop-color-option"
            title={t(SIMPLE_HIGHLIGHT_LABELS[value])}
            aria-label={t(SIMPLE_HIGHLIGHT_LABELS[value])}
            aria-pressed={paletteColor === value}
            onClick={() => setPaletteColor(value)}
          >
            <span className="hl-dot" data-color={value} aria-hidden="true" />
            <span>{t(SIMPLE_HIGHLIGHT_LABELS[value])}</span>
          </button>
        ))}
      </div>
    </div>
  );
  const [selectionAction,setSelectionAction]=useState<TextPassage|null>(null);
  const selectionTools=useRef<HTMLDivElement>(null);
  const [cropFeedback, setCropFeedback] = useState<CropFeedback | null>(null);
  const [cropAnnotationOpen, setCropAnnotationOpen] = useState(false);
  const [cropMoreOpen, setCropMoreOpen] = useState(false);
  const latestCropId = useRef<string | null>(null);
  const dismissCropFeedback = useCallback(() => {
    latestCropId.current = null;
    setCropAnnotationOpen(false);
    setCropMoreOpen(false);
    setCropFeedback(null);
  }, [setCropAnnotationOpen, setCropFeedback, setCropMoreOpen]);
  const exitCropMode = useCallback(() => {
    dismissCropFeedback();
    setMode('text');
  }, [dismissCropFeedback, setMode]);
  const toggleCropMode = useCallback(() => {
    if (mode === 'crop') exitCropMode();
    else { dismissCropFeedback(); setMode('crop'); }
  }, [mode, exitCropMode, dismissCropFeedback]);
  const feedbackTimer=useRef<number|null>(null);
  useEffect(()=>()=>{if(feedbackTimer.current!==null)window.clearTimeout(feedbackTimer.current);},[]);
  const [revision,setRevision] = useState(0);
  const [textReading,setTextReading]=useState(false);
  const [progress,setProgress]=useState({value:0,max:0});
  const textMode=textReading&&!!pdf&&kind==='pdf';
  const scrollDriven=layout==='continuous'&&!textMode;
  const [restoreToken,setRestoreToken]=useState(0);
  const pendingRestore=useRef<ReaderLocation|null>(null);
  const zoomAnchor=useRef<{anchorPage:number;fraction:number}|null>(null);
  const alignAfterText=useRef(false);
  const scroll=useRef<HTMLDivElement>(null);
  const stack=useRef<HTMLDivElement>(null);
  const current=+pageWithin(page,count);
  const weakness = count ? pageWeakness(pageHighlights, documentId, current) : undefined;
  const reported=useRef(0);
  const navigationSeen=useRef(-1);
  const layoutSeen=useRef(layout);
  const restoring=useRef<ReadingProgress|null>(null);
  const observer=useRef<ResizeObserver|null>(null);
  const programmaticScroll=useRef<number|null>(null);
  const scrollFrame=useRef(0);
  const viewportWidth=useRef(0);
  const selectionDrag=useRef<{top:number;x:number;y:number}|null>(null);
  const readerStartedAt=useRef<number|null>(null);
  const recordFirstPage=useCallback((renderStartedAt:number)=>{
    const start=readerStartedAt.current;
    if(start===null||renderStartedAt<start)return;
    const end=performance.now();
    performance.measure('pagewise:document-first-page-render',{start:renderStartedAt,end,detail:{kind}});
    performance.measure('pagewise:document-first-page-ready',{start,end,detail:{kind}});
    readerStartedAt.current=null;
  },[kind]);

  function stopRestoring(){
    restoring.current=null;
    observer.current?.disconnect();
    observer.current=null;
  }

  const updateProgress=useCallback((reader:HTMLDivElement,pages:HTMLDivElement)=>{
    const boxes=pageBoxes(reader,pages);
    // The viewport can already show the end of the last page. Measure the
    // reachable end so the slider still reaches its endpoint there.
    const max=pageProgressAt(boxes,Math.max(0,reader.scrollHeight-reader.clientHeight));
    const value=Math.min(max,pageProgressAt(boxes,reader.scrollTop));
    setProgress(previous=>previous.value===value&&previous.max===max?previous:{value,max});
  },[]);

  const alignTo=useCallback((reader:HTMLDivElement,pages:HTMLDivElement,targetPage:number,fraction=0)=>{
    const boxes=pageBoxes(reader,pages);
    if(!boxes.length)return;
    markProgrammaticScroll(reader);
    reader.scrollTop=scrollTopFor(boxes,pageWithin(targetPage,count||boxes.length),fraction);
    programmaticScroll.current=reader.scrollTop;
    updateProgress(reader,pages);
  },[count,updateProgress]);

  const startRestoring=useCallback((position:{anchorPage:number;fraction:number},reader:HTMLDivElement,pages:HTMLDivElement)=>{
    const anchorPage=pageWithin(position.anchorPage,count||1);
    const fraction=Math.max(0,Math.min(1,position.fraction));
    restoring.current={page:anchorPage,anchorPage,fraction};
    const restore=()=>{
      const saved=restoring.current;
      if(saved)alignTo(reader,pages,saved.anchorPage,saved.fraction);
    };
    restore();
    // Page shells resize when PDF canvases and slides acquire their real
    // dimensions; keep the same anchor instead of drifting to a neighbour.
    observer.current?.disconnect();
    observer.current=new ResizeObserver(restore);
    observer.current.observe(pages);
    const anchor=pages.children[anchorPage-1];
    if(anchor)observer.current.observe(anchor);
  },[alignTo,count]);

  const saveLocation=useCallback((reader:HTMLDivElement,pages:HTMLDivElement,visiblePage:number)=>{
    const anchor=locateAnchor(pageBoxes(reader,pages),reader.scrollTop);
    if(!navigation.temporary)saveProgress(documentId,{page:visiblePage,anchorPage:anchor.anchorPage,fraction:anchor.fraction});
  },[documentId,navigation.temporary]);

  function readScroll(){
    const reader=scroll.current,pages=stack.current;
    if(!scrollDriven||!reader||!pages||!count||pages.children.length!==count)return;
    if(selectionDrag.current||reader.clientWidth!==viewportWidth.current)return;
    const programmatic=programmaticScroll.current;
    // Ignore intermediate scroll events while page shells settle.
    if(restoring.current && programmatic!==null && Math.abs(reader.scrollTop-programmatic)>1)return;
    updateProgress(reader,pages);
    if(programmatic!==null&&Math.abs(reader.scrollTop-programmatic)<0.5)return;
    // A scroll produced by page shells changing height must not disconnect the
    // anchor observer. Explicit input ends the restore; scrollend catches a
    // scrollbar drag that produced no pointer/wheel event.
    if(restoring.current)return;
    programmaticScroll.current=null;
    const line=reader.getBoundingClientRect().top+Math.min(72,reader.clientHeight*.2);
    let first=0,last=count-1;
    while(first<last){
      const middle=(first+last)>>>1;
      if(pages.children[middle].getBoundingClientRect().bottom<=line)first=middle+1;
      else last=middle;
    }
    const atEnd=reader.scrollHeight>reader.clientHeight&&reader.scrollTop+reader.clientHeight>=reader.scrollHeight-2;
    const selected=atEnd?count:first+1;
    saveLocation(reader,pages,selected);
    if(selected!==current){reported.current=selected;onPage(selected);}
  }

  useLayoutEffect(()=>{
    const reader=scroll.current,pages=stack.current;
    if(!reader||!pages||!scrollDriven||!count)return;
    viewportWidth.current=reader.clientWidth;
    const resize=new ResizeObserver(()=>{
      if(!reader.clientWidth||reader.clientWidth===viewportWidth.current)return;
      viewportWidth.current=reader.clientWidth;
      if(restoring.current)return;
      startRestoring({anchorPage:reported.current||1,fraction:0},reader,pages);
    });
    resize.observe(reader);
    return ()=>resize.disconnect();
  },[count,scrollDriven,startRestoring]);

  function syncScroll(){
    const drag=selectionDrag.current;
    if(drag&&scroll.current){
      scroll.current.scrollTop=drag.top;
      return;
    }
    if(scrollFrame.current)return;
    scrollFrame.current=requestAnimationFrame(()=>{scrollFrame.current=0;readScroll();});
  }

  function goToPage(next:number){
    stopRestoring();
    setJumpRequest(null);
    const reader=scroll.current,pages=stack.current;
    if(layout==='continuous'&&!textMode&&reader&&pages&&count&&pages.children.length===count){
      startRestoring({anchorPage:next,fraction:0},reader,pages);
    }
    if(!navigation.temporary){
      saveProgress(documentId,{page:next,anchorPage:next,fraction:0});
    }
    if(textReading)scroll.current?.scrollTo({top:0});
    reported.current=next;
    onPage(next);
  }

  function goToProgress(next:number){
    const reader=scroll.current,pages=stack.current;
    if(!reader||!pages||!count||pages.children.length!==count)return;
    stopRestoring();
    markProgrammaticScroll(reader);
    reader.scrollTop=Math.min(
      Math.max(0,reader.scrollHeight-reader.clientHeight),
      scrollTopForProgress(pageBoxes(reader,pages),next),
    );
    programmaticScroll.current=null;
    readScroll();
  }

  function startCrop() {
    const captureId = onCropStart();
    latestCropId.current = captureId;
    setCropAnnotationOpen(false);
    setCropMoreOpen(false);
    setCropFeedback(null);
    if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
    return captureId;
  }

  function acceptCrop(selection: ReaderSelection & { captureId: string; rect: number[] }) {
    if (latestCropId.current !== selection.captureId) return;
    let accepted = false;
    let message: string;
    try {
      accepted = onCrop(selection) !== false;
      message = accepted
        ? (locale === 'en' ? `Captured page ${selection.page}` : `已截取第 ${selection.page} 页`)
        : t("引用已满，请在提问框删除后再添加");
    } catch {
      message = locale === 'en' ? 'Could not add the selection image.' : '无法添加选区图片。';
    }
    setLastCropImage({ page: selection.page, rect: selection.rect, image: selection.image });
    setCropFeedback({
      message,
      page: selection.page,
      rect: selection.rect,
      image: selection.image,
      acceptedCaptureId: accepted ? selection.captureId : null,
    });
    feedbackTimer.current = window.setTimeout(dismissCropFeedback, accepted && onCropPreset ? 9000 : onCreateHighlight ? 4800 : 2400);
  }

  function runCropPreset(presetId: MultimodalPresetId, selection: CropPresetSelection) {
    if (selection.captureId !== latestCropId.current) return;
    exitCropMode();
    setPanelCollapsed(false);
    onCropPreset?.(presetId, selection);
  }

  function saveCropImage() {
    if (!cropFeedback?.image) return;
    const link = document.createElement('a');
    link.href = cropFeedback.image;
    link.download = `pagewise-page-${cropFeedback.page}-capture.png`;
    link.click();
    showCtxToast(locale === 'en' ? 'Screenshot saved.' : '截图已保存。');
  }

  function chooseOutlinePage(targetPage: number) {
    if (textMode) goToPage(targetPage);
    else requestJump(targetPage);
    if (outlineMenu.current) {
      outlineMenu.current.open = false;
      outlineMenu.current.querySelector('summary')?.focus();
    }
    closeTools();
  }

  const changeZoom=useCallback((next:number)=>{
    const clamped=Math.round(Math.min(3,Math.max(0.5,next))*100)/100;
    const reader=scroll.current,pages=stack.current;
    if(layout==='continuous'&&reader&&pages&&count&&pages.children.length===count){
      zoomAnchor.current=locateAnchor(pageBoxes(reader,pages),reader.scrollTop);
    }
    setZoom(clamped);
  },[count,layout]);

  const mergedHighlights = useMemo(() => {
    if (!optimisticHighlight || optimisticHighlight.docId !== documentId) return highlights;
    return highlights.some(h => h.id === optimisticHighlight.id)
      ? highlights
      : [...highlights, optimisticHighlight];
  }, [highlights, optimisticHighlight, documentId]);

  const focusedHighlight = focusHighlightId
    ? mergedHighlights.find(item => item.id === focusHighlightId)
    : undefined;

  const requestJump = useCallback((requested: number, rect?: NormalizedRect, highlightId?: string, spotlight = false) => {
    stopRestoring();
    const targetPage = syncReaderPage(requested, count, page, onPage);
    if (highlightId) setShowHighlights(true);
    if (textMode) setTextReading(false);
    reported.current = targetPage;
    setJumpRequest({
      page: targetPage,
      rect,
      highlightId,
      spotlight: Boolean(spotlight || rect || highlightId),
      sequence: ++jumpSequence.current,
    });
    if (!navigation.temporary) saveProgress(documentId, { page: targetPage, anchorPage: targetPage, fraction: 0 });
  }, [count, page, documentId, navigation.temporary, onPage, textMode]);

  useImperativeHandle(ref, () => ({
    startAreaSelect() {
      if (textMode) {
        alignAfterText.current = true;
        setTextReading(false);
      }
      dismissCropFeedback();
      setMode('crop');
      closeTools();
    },
    jumpTo(targetPage: number) {
      if (textMode) goToPage(targetPage);
      else requestJump(targetPage, undefined, undefined, false);
    },
  }));

  // Center in the reader's own scrollport. Keep the target anchored as lazy
  // pages acquire real aspect ratios, without reporting intermediate pages.
  useLayoutEffect(() => {
    const reader = scroll.current, pages = stack.current;
    if (!jumpRequest || !reader || !pages) return;
    const surface = pages.querySelector<HTMLElement>(`.reader-page[data-page="${jumpRequest.page}"]`);
    if (!surface) return;
    const [x, y, width, height] = jumpRequest.rect ?? [0, 0, 1, 1];
    restoring.current = { page: jumpRequest.page, anchorPage: jumpRequest.page, fraction: 0 };
    let lastLeft: number | undefined;
    const center = () => {
      const pageBox = surface.getBoundingClientRect(), viewport = reader.getBoundingClientRect();
      if (!pageBox.width || !pageBox.height || !reader.clientHeight) return;
      const top = Math.max(0, Math.min(reader.scrollHeight - reader.clientHeight,
        reader.scrollTop + pageBox.top - viewport.top + (jumpRequest.rect
          ? (y + height / 2) * pageBox.height - reader.clientHeight / 2 : -12)));
      const left = Math.max(0, Math.min(reader.scrollWidth - reader.clientWidth,
        reader.scrollLeft + pageBox.left - viewport.left + (x + width / 2) * pageBox.width - reader.clientWidth / 2));
      if (lastLeft !== undefined && Math.abs(left - lastLeft) < 1 && Math.abs(top - (programmaticScroll.current ?? 0)) < 1) return;
      programmaticScroll.current = top;
      lastLeft = left;
      markProgrammaticScroll(reader);
      reader.scrollTo({ left, top, behavior: 'instant' });
      programmaticScroll.current = reader.scrollTop;
      updateProgress(reader,pages);
    };
    center();
    const resize = new ResizeObserver(center);
    observer.current = resize;
    resize.observe(reader);
    resize.observe(pages);
    resize.observe(surface);
    return () => {
      if (observer.current === resize) stopRestoring();
    };
  }, [jumpRequest,updateProgress]);

  const clearJump = useCallback((sequence: number) => {
    setJumpRequest(request => request?.sequence === sequence ? null : request);
  }, []);

  useLayoutEffect(()=>{
    if(!navigation.temporary)recentReader(documentId);
  },[documentId,navigation.temporary]);
  useLayoutEffect(()=>{
    return ()=>{cancelAnimationFrame(scrollFrame.current);stopRestoring();};
  },[documentId]);

  useLayoutEffect(()=>{
    const reader=scroll.current,pages=stack.current;
    if(!reader||!count)return;
    const explicit=navigationSeen.current!==navigation.revision;
    const newHighlight = focusedHighlight && focusedHighlight.id !== focusedId.current;
    const rect = (focusPage ?? current) === current && isValidNormalizedRect(focusRect) ? focusRect : undefined;
    const target = newHighlight || focusedHighlight?.page === current ? focusedHighlight : undefined;
    focusedId.current = focusedHighlight?.id ?? null;
    const jump = explicit && !navigation.resume && (!textMode || rect || target);
    if (!pendingRestore.current && (newHighlight || jump)) {
      navigationSeen.current = navigation.revision;
      layoutSeen.current = layout;
      const targetRect = target ? highlightBounds(target.rects) ?? rect : rect;
      requestJump(
        target?.page ?? page,
        targetRect,
        target?.id,
        Boolean(navigation.spotlight || targetRect || target?.id),
      );
      return;
    }
    const position = explicit && navigation.resume && scrollDriven ? readProgress(documentId) : null;
    const resolvedPage = syncReaderPage(position?.page ?? page, count, page, onPage);
    if(textMode){
      if(explicit||reported.current!==current){
        navigationSeen.current=navigation.revision;
        reported.current=current;
        markProgrammaticScroll(reader);
        reader.scrollTop=0;
        if(!navigation.temporary&&!(explicit&&navigation.resume)){
          saveProgress(documentId,{page:current,anchorPage:current,fraction:0});
        }
      }
      return;
    }
    if(!pages)return;
    const layoutChanged=layoutSeen.current!==layout;
    if(!explicit&&!layoutChanged&&reported.current===current)return;
    navigationSeen.current=navigation.revision;
    layoutSeen.current=layout;
    stopRestoring();
    if(layout==='single'){
      reported.current=current;
      if(!navigation.temporary&&!(explicit&&navigation.resume)){
        saveProgress(documentId,{page:current,anchorPage:current,fraction:0});
      }
      return;
    }
    const anchorPage=position?pageWithin(position.anchorPage,count):current;
    reported.current=resolvedPage;
    startRestoring({anchorPage,fraction:position?.fraction??0},reader,pages);
    if (!navigation.temporary && (!position || position.page !== resolvedPage || position.anchorPage !== anchorPage)) {
      saveProgress(documentId, { page: resolvedPage, anchorPage, fraction: position?.fraction ?? 0 });
    }
  },[count,current,page,scrollDriven,documentId,navigation.revision,navigation.resume,navigation.temporary,navigation.spotlight,layout,textMode,onPage,startRestoring,focusedHighlight,focusPage,focusRect,requestJump]);

  useEffect(()=>{
    function flush(){if(scrollFrame.current){cancelAnimationFrame(scrollFrame.current);scrollFrame.current=0;readScroll();}}
    window.addEventListener('pagehide',flush);
    return ()=>window.removeEventListener('pagehide',flush);
  });

  useEffect(()=>{
    const reader=scroll.current;
    if(!reader)return;
    const settle=()=>{
      if(!restoring.current)return;
      const target=programmaticScroll.current;
      if(target===null||Math.abs(reader.scrollTop-target)>2)stopRestoring();
    };
    reader.addEventListener('scrollend',settle);
    return ()=>reader.removeEventListener('scrollend',settle);
  },[]);

  useEffect(()=>{
    const viewport = scroll.current;
    if (!viewport || (!textMode && mode !== 'text')) return;
    let pointer: number | null = null;
    const read = () => {
      if (pointer === null && !selectionTools.current?.contains(document.activeElement)) {
        setSelectionAction(selectedTextPassage(viewport, window.getSelection()));
      }
    };
    const start = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || selectionTools.current?.contains(event.target)) return;
      setSelectionAction(null);
      if (viewport.contains(event.target) && event.pointerType !== 'touch' && event.button === 0) {
        pointer=event.pointerId;
        if(event.target instanceof Element && event.target.closest('.textLayer')){
          selectionDrag.current={top:viewport.scrollTop,x:event.clientX,y:event.clientY};
        }
      }
    };
    const move = (event: PointerEvent) => {
      const drag=selectionDrag.current;
      if(event.pointerId!==pointer||!drag)return;
      const dy=Math.abs(event.clientY-drag.y);
      if(dy>12&&dy>Math.abs(event.clientX-drag.x))selectionDrag.current=null;
    };
    const finish = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      if(selectionDrag.current)viewport.scrollTop=selectionDrag.current.top;
      selectionDrag.current=null;
      pointer = null;
      read();
    };
    document.addEventListener('pointerdown', start);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', finish);
    document.addEventListener('pointercancel', finish);
    document.addEventListener('selectionchange', read);
    return () => {
      document.removeEventListener('pointerdown', start);
      selectionDrag.current=null;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', finish);
      document.removeEventListener('pointercancel', finish);
      document.removeEventListener('selectionchange', read);
    };
  }, [textMode, mode]);

  const activeHighlightId = activeHighlightState?.docId === documentId ? activeHighlightState.id : null;
  const setActiveHighlightId = useCallback((id: string | null) => {
    setActiveHighlightState(id ? { docId: documentId, id } : null);
  }, [documentId]);

  const currentPageHighlights = useMemo(
    () => mergedHighlights.filter(h => h.page === current),
    [mergedHighlights, current],
  );

  const activeHighlight = useMemo(
    () => (activeHighlightId ? mergedHighlights.find(h => h.id === activeHighlightId) ?? null : null),
    [activeHighlightId, mergedHighlights],
  );

  const filteredHighlights = highlightScope === 'page' ? currentPageHighlights : mergedHighlights;

  function finishSelection(action?: 'ask' | 'add' | 'save') {
    setSelectionAction(null);
    const selected = window.getSelection();
    if (selected && scroll.current?.contains(selected.anchorNode)) selected.removeAllRanges();
    if (action && selectionAction) {
      setPanelCollapsed(false);
      onSelect(selectionAction.source, action);
    }
  }

  async function createTextAnnotation(overrideColor?: HighlightColor, openInspector = true) {
    if (!selectionAction || !onCreateHighlight) return;
    const { page: selPage, text: quote, rects, rect, prefix, suffix } = selectionAction.source;
    const finalRects: NormalizedRect[] = rects?.length ? rects : (rect?.length === 4 ? [rect as NormalizedRect] : []);
    if (!finalRects.length) return;
    const chosenColor = overrideColor ?? color;
    const chosenStyle: HighlightStyle = overrideColor
      ? { ...activeStyle, paletteColor: overrideColor }
      : activeStyle;
    const id = crypto.randomUUID();
    const now = getClientLogicalNow();
    const input: HighlightCreateInput = {
      id,
      docId: documentId,
      page: selPage,
      kind: 'text',
      color: chosenColor,
      style: chosenStyle,
      quote,
      ...(prefix ? { prefix } : {}),
      ...(suffix ? { suffix } : {}),
      rects: finalRects,
    };
    const optimistic: StudyHighlight = {
      id,
      docId: documentId,
      page: selPage,
      kind: 'text',
      color: chosenColor,
      style: chosenStyle,
      quote,
      ...(prefix ? { prefix } : {}),
      ...(suffix ? { suffix } : {}),
      rects: finalRects,
      createdAt: now,
      updatedAt: now,
    };
    setShowHighlights(true);
    setSelectionAction(null);
    const selected = window.getSelection();
    if (selected && scroll.current?.contains(selected.anchorNode)) selected.removeAllRanges();
    setOptimisticHighlight(optimistic);
    if (openInspector) {
      setAutoFocusToken(createHighlightAutoFocusToken(id));
    }
    const createPromise = Promise.resolve(onCreateHighlight(input)).then(saved => saved ?? null, () => null);
    highlightCoordinator.current.registerCreate(id, createPromise);
    if (openInspector) {
      setActiveHighlightId(id);
    }
    const saved = await createPromise;
    if (saved) {
      setOptimisticHighlight(prev => (prev && prev.id === id ? { ...saved, annotation: prev.annotation ?? saved.annotation } : saved));
      if (openInspector) {
        setAutoFocusToken(prev => resolveHighlightAutoFocusToken(prev, id, saved.id));
        setActiveHighlightState(prev => (prev && prev.docId === documentId && prev.id === id ? { docId: documentId, id: saved.id } : prev));
      }
    } else {
      setOptimisticHighlight(prev => (prev && prev.id === id ? null : prev));
      if (openInspector) {
        setAutoFocusToken(prev => resolveHighlightAutoFocusToken(prev, id, null));
        setActiveHighlightState(prev => (prev?.id === id ? null : prev));
      }
    }
  }

  async function createAreaHighlight(targetPage: number, rect: number[]) {
    if (!onCreateHighlight || rect.length !== 4) return;
    const id = crypto.randomUUID();
    const now = getClientLogicalNow();
    const normRect = rect as NormalizedRect;
    const input: HighlightCreateInput = {
      id,
      docId: documentId,
      page: targetPage,
      kind: 'area',
      color,
      style: { penType: 'highlight', strokeWidth: 'medium', paletteColor },
      rects: [normRect],
    };
    const optimistic: StudyHighlight = {
      id,
      docId: documentId,
      page: targetPage,
      kind: 'area',
      color,
      style: { penType: 'highlight', strokeWidth: 'medium', paletteColor },
      rects: [normRect],
      createdAt: now,
      updatedAt: now,
    };
    setShowHighlights(true);
    setCropFeedback(null);
    setOptimisticHighlight(optimistic);
    setAutoFocusToken(createHighlightAutoFocusToken(id));
    const createPromise = Promise.resolve(onCreateHighlight(input)).then(saved => saved ?? null, () => null);
    highlightCoordinator.current.registerCreate(id, createPromise);
    setActiveHighlightId(id);
    const saved = await createPromise;
    if (saved) {
      setOptimisticHighlight(prev => (prev && prev.id === id ? { ...saved, annotation: prev.annotation ?? saved.annotation } : saved));
      setAutoFocusToken(prev => resolveHighlightAutoFocusToken(prev, id, saved.id));
      setActiveHighlightState(prev => (prev && prev.docId === documentId && prev.id === id ? { docId: documentId, id: saved.id } : prev));
    } else {
      setOptimisticHighlight(prev => (prev && prev.id === id ? null : prev));
      setAutoFocusToken(prev => resolveHighlightAutoFocusToken(prev, id, null));
      setActiveHighlightState(prev => (prev?.id === id ? null : prev));
    }
  }

  async function copyImageDataUrl(dataUrl?: string, fallbackText?: string) {
    try {
      if (dataUrl && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const blob = await (await fetch(dataUrl)).blob();
        await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
        showCtxToast(t('已复制图片'));
        return;
      }
      if (fallbackText && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fallbackText);
        showCtxToast(t('已复制区域文字'));
        return;
      }
    } catch {
      if (fallbackText && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fallbackText).catch(() => {});
        showCtxToast(t('已复制区域文字'));
        return;
      }
    }
    showCtxToast(t('当前浏览器不支持直接复制图片'));
  }

  async function copyPlainText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      showCtxToast(t('已复制文字'));
    } catch {
      showCtxToast(t('复制失败'));
    }
  }

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtxMenu(null); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  function jumpToHighlight(target: StudyHighlight) {
    setActiveHighlightId(target.id);
    if (highlightsMenu.current) highlightsMenu.current.open = false;
    closeTools();
    requestJump(target.page, highlightBounds(target.rects) ?? undefined, target.id);
  }

  const handleUpdateHighlight = useCallback((id: string, patch: HighlightUpdateInput) => {
    const seq = (highlightPatchSeqs.current.get(id) ?? 0) + 1;
    highlightPatchSeqs.current.set(id, seq);
    setOptimisticHighlight(prev => (prev && prev.id === id ? {
      ...prev,
      ...(patch.color ? { color: patch.color } : {}),
      ...(patch.annotation !== undefined ? { annotation: patch.annotation ?? undefined } : {}),
      ...(patch.threadId !== undefined ? { threadId: patch.threadId ?? undefined } : {}),
      ...(patch.noteId !== undefined ? { noteId: patch.noteId ?? undefined } : {}),
      ...(patch.rects ? { rects: patch.rects } : {}),
      updatedAt: Date.now(),
    } : prev));
    if (!onUpdateHighlight) return Promise.resolve(null);
    const prevChain = highlightPatchQueues.current.get(id) ?? Promise.resolve();
    const nextTask = prevChain.catch(() => {}).then(async () => {
      const targetId = await highlightCoordinator.current.resolveTargetId(id);
      if (!targetId) return null;
      const updated = await onUpdateHighlight(targetId, patch);
      if (updated && highlightPatchSeqs.current.get(id) === seq) {
        setOptimisticHighlight(prev => (prev && (prev.id === id || prev.id === targetId) ? updated : prev));
      }
      return updated ?? null;
    });
    highlightPatchQueues.current.set(id, nextTask);
    return nextTask;
  }, [onUpdateHighlight]);

  async function handleDeleteHighlight(id: string) {
    setOptimisticHighlight(prev => (prev && prev.id === id ? null : prev));
    setAutoFocusToken(prev => (prev?.targetId === id ? null : prev));
    setActiveHighlightState(prev => (prev?.id === id ? null : prev));
    if (!onDeleteHighlight) return;
    const targetId = await highlightCoordinator.current.resolveTargetId(id);
    if (!targetId) return;
    await onDeleteHighlight(targetId);
  }

  const handleAskHighlight = useCallback((highlight: StudyHighlight) => {
    setPanelCollapsed(false);
    if (onAskHighlight) {
      onAskHighlight(highlight);
      return;
    }
    const bounds = highlightBounds(highlight.rects);
    if (highlight.quote) {
      onSelect({ page: highlight.page, text: highlight.quote, ...(bounds ? { rect: bounds } : {}) }, 'ask');
    }
  }, [onAskHighlight, onSelect, setPanelCollapsed]);

  const handleSaveHighlightToNote = useCallback((highlight: StudyHighlight) => {
    setPanelCollapsed(false);
    if (onSaveHighlightToNote) {
      onSaveHighlightToNote(highlight);
      return;
    }
    const bounds = highlightBounds(highlight.rects);
    if (highlight.quote) {
      onSelect({ page: highlight.page, text: highlight.quote, ...(bounds ? { rect: bounds } : {}) }, 'save');
    }
  }, [onSaveHighlightToNote, onSelect, setPanelCollapsed]);

  useEffect(()=>{
    function dismiss(e:KeyboardEvent) {
      if(e.key!=='Escape'||e.defaultPrevented||e.isComposing||hasOpenModalDialog()) return;
      if (outlineMenu.current?.open) {
        e.preventDefault();
        outlineMenu.current.open = false;
        setOutlineOpen(false);
        return;
      }
      if (highlightsMenu.current?.open) {
        e.preventDefault();
        highlightsMenu.current.open = false;
        return;
      }
      if (toolsMenu.current?.open && toolsMenu.current.querySelector('summary')?.getClientRects().length) {
        e.preventDefault();
        closeTools();
        return;
      }
      if (activeHighlightId) {
        e.preventDefault();
        setAutoFocusToken(null);
        setActiveHighlightId(null);
        return;
      }
      if (selectionAction) {
        e.preventDefault();
        finishSelection();
        return;
      }
      if (mode === 'crop') { exitCropMode(); return; }
      setMode('text');
      const range=window.getSelection();
      if(range?.anchorNode && scroll.current?.contains(range.anchorNode)) range.removeAllRanges();
      onDismiss();
    }
    document.addEventListener('keydown',dismiss);
    return ()=>document.removeEventListener('keydown',dismiss);
  });

  useEffect(()=>{
    if(!count||error)return;
    function navigateByKeyboard(event:KeyboardEvent){
      if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))return;
      if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
      const target=event.target;
      if(target instanceof HTMLElement&&(target.isContentEditable||target.closest('input,textarea,select,[role="textbox"],[role="slider"],[role="menu"]')))return;
      if(hasOpenModalDialog())return;
      if(event.key==='ArrowUp'||event.key==='ArrowDown'){
        const reader=scroll.current;
        if(!reader||(target!==document.body&&target!==document.documentElement))return;
        event.preventDefault();
        stopRestoring();
        reader.scrollTop+=event.key==='ArrowDown'?48:-48;
        return;
      }
      const next=pageWithin(current+(event.key==='ArrowLeft'?-1:1),count);
      if(next===current)return;
      event.preventDefault();
      goToPage(next);
    }
    document.addEventListener('keydown',navigateByKeyboard);
    return ()=>document.removeEventListener('keydown',navigateByKeyboard);
  });

  // Reader quick shortcuts: C toggles crop mode, O toggles Outline/TOC drawer, +/-/0 adjust zoom
  useEffect(() => {
    if (!count || error) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isSingleKeyShortcutsDisabled()) return;
      if (hasOpenModalDialog()) return;
      if (isEditableEventTarget(event.target)) return;
      const lower = event.key.toLowerCase();
      if (lower === 'c' && !textMode) {
        event.preventDefault();
        toggleCropMode();
      } else if (lower === 'o') {
        event.preventDefault();
        const outline = outlineMenu.current;
        const tools = toolsMenu.current;
        if (outline) {
          const open = !outline.open || tools?.open === false;
          if (open && tools && !tools.open) tools.open = true;
          if (!open) closeTools();
          outline.open = open;
          setOutlineOpen(open);
        }
      } else if (!textMode && (event.key === '+' || event.key === '=')) {
        event.preventDefault();
        changeZoom(zoom + 0.1);
      } else if (!textMode && (event.key === '-' || event.key === '_')) {
        event.preventDefault();
        changeZoom(zoom - 0.1);
      } else if (!textMode && event.key === '0') {
        event.preventDefault();
        changeZoom(1);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [count, error, textMode, toggleCropMode, zoom, changeZoom]);

  const fetchUrl = revision === 0 && localFile ? '' : url;
  useEffect(() => {
    let stopped = false;
    const abort = new AbortController();
    let pdfTask: import('pdfjs-dist').PDFDocumentLoadingTask|undefined;
    readerStartedAt.current=performance.now();
    // The external document changes here; reset its asynchronous loading state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBusy(true); setError(''); setCount(0); setPdf(null); setDeck(null); setOutlineItems([]); setProgress({value:0,max:0}); reported.current=0;
    setPageRatio(kind==='pdf'?1/Math.SQRT2:16/9);
    (async () => {
      const localRead = revision===0 && localFile
        ? localFile.arrayBuffer().catch(() => null)
        : null;
      if (kind === 'pdf') {
        const [lib, localBytes, persistedBytes] = await Promise.all([
          withChunkReload(() => import('pdfjs-dist')),
          localRead,
          revision === 0 && !localFile && fetchUrl ? getCachedDocumentBytesAsync(fetchUrl) : Promise.resolve(null),
        ]);
        if (stopped) return;
        if (localBytes && fetchUrl && !fetchUrl.includes('/local-')) setCachedDocumentBytes(fetchUrl, localBytes);
        const cachedBytes = localBytes ?? persistedBytes;
        lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        const start=performance.now();
        pdfTask=lib.getDocument({
          ...(cachedBytes ? {data:new Uint8Array(cachedBytes.slice(0))} : {url: fetchUrl, disableStream:true, disableAutoFetch:true}),
          isEvalSupported:false,
          cMapUrl:'/pdfjs/cmaps/', cMapPacked:true, standardFontDataUrl:'/pdfjs/standard_fonts/', wasmUrl:'/pdfjs/wasm/',
        });
        let receivedData=false;
        let downloadReported=false;
        pdfTask.onProgress=({loaded,total}:{loaded:number;total:number})=>{
          if(cachedBytes||stopped||downloadReported||loaded<=0)return;
          if(!receivedData){
            receivedData=true;
            performance.measure('pagewise:pdf-first-data',{start,detail:{loaded,total}});
          }
          if(total>0&&loaded>=total){
            downloadReported=true;
            performance.measure('pagewise:document-download',{start,detail:{kind,bytes:total}});
          }
        };
        const document=await pdfTask.promise.catch(error=>{
          if(error instanceof lib.ResponseException)throw new Error(`读取文件失败（${error.status}）`);
          throw error;
        });
        if (stopped) return;
        performance.measure('pagewise:pdf-initialize',{start,detail:{source:cachedBytes?'cache':'network'}});
        // The first page sets the shell ratio before canvases arrive. A4
        // portrait is 0.707, not 1.414; guessing landscape made every shell
        // half height and pulled early restores to the wrong anchor.
        try {
          const first=await document.getPage(1);
          const viewport=first.getViewport({scale:1});
          if(!stopped&&viewport.height>0)setPageRatio(viewport.width/viewport.height);
        } catch { /* Per-page render still sets the real ratio. */ }
        if (stopped) return;
        setPdf(document);setCount(document.numPages);setBusy(false);
        void extractPdfOutline(document).then(items => {
          if (!stopped) setOutlineItems(items);
        }).catch(() => {});
        if (!cachedBytes && fetchUrl) {
          void document.getData().then((raw) => {
            if (!stopped && raw.byteLength > 0) {
              const copy = new Uint8Array(raw.byteLength);
              copy.set(raw);
              setCachedDocumentBytes(fetchUrl, copy.buffer);
            }
          }).catch(() => {});
        }
      } else {
        const cachedDeck = revision === 0 && !localFile && fetchUrl ? getCachedPptxDeck<Deck>(fetchUrl) : null;
        if (cachedDeck) {
          setDeck(cachedDeck);setCount(cachedDeck.slides.length);setBusy(false);
          return;
        }
        const localBytes=await localRead;
        if (stopped) return;
        if (localBytes && fetchUrl && !fetchUrl.includes('/local-')) setCachedDocumentBytes(fetchUrl, localBytes);
        let bytes=localBytes;
        if(!bytes){
          const start=performance.now();
          bytes = await fetchDocumentBytesCached(fetchUrl, abort.signal);
          if(stopped)return;
          performance.measure('pagewise:document-download',{start,detail:{kind,bytes:bytes.byteLength}});
        }
        const lib = await withChunkReload(() => import('@office-kit/pptx'));
        if (stopped) return;
        const parseStartedAt=performance.now();
        const pres = await lib.loadPresentation(new Uint8Array(bytes)), slides = lib.getSlides(pres);
        if (!slides.length) throw new Error('这份 PPTX 没有可显示的幻灯片');
        if (!stopped) {
          const parsedDeck: Deck = { pres, slides };
          if (fetchUrl && !fetchUrl.includes('/local-')) setCachedPptxDeck(fetchUrl, parsedDeck);
          performance.measure('pagewise:pptx-initialize',{start:parseStartedAt,detail:{source:localBytes?'local':'network'}});
          setDeck(parsedDeck);setCount(slides.length);setBusy(false);
        }
      }
    })().catch(e=>{if(!stopped) {const message=e instanceof Error?e.message:'';setError(message&&!/failed to fetch|networkerror|load failed/i.test(message)?message:'无法读取文件，请检查网络后重新加载。');setBusy(false);}});
    return () => { stopped=true;abort.abort();void pdfTask?.destroy(); };
  },[fetchUrl,localFile,kind,revision]);


  useLayoutEffect(()=>{
    if(!pdf&&!deck)return;
    lookupRef.current={count,getLocation:()=>{
      const reader=scroll.current,pages=stack.current;
      const live=layout==='continuous'&&reader&&pages&&count&&pages.children.length===count
        ?locateAnchor(pageBoxes(reader,pages),reader.scrollTop)
        :{anchorPage:current,fraction:0};
      return {page:current,scrollTop:reader?.scrollTop??0,anchorPage:live.anchorPage,fraction:live.fraction,layout,zoom,textReading:textMode};
    },restoreLocation:(location:ReaderLocation)=>{
      setJumpRequest(null);
      pendingRestore.current=location;
      setTextReading(!!location.textReading);
      setLayout(location.layout);setZoom(location.zoom);
      const target=pageWithin(location.page,count||1);
      reported.current=target;onPage(target);
      setRestoreToken(token=>token+1);
    },read:async(n,includeImage=true)=>{
      if(!pdf&&!deck)throw Error('课件正在加载，请稍后重试。');
      if(n<1||n>count)throw Error(`讲义共 ${count} 页，找不到第 ${n} 页。`);
      let image:string|undefined,content:string;
      if(pdf){const p=await pdf.getPage(n);const data=await p.getTextContent();content=data.items.map(item=>'str' in item?item.str:'').join(' ');
        if(!includeImage)return {page:n,text:content.slice(0,4500)};
        const viewport=p.getViewport({scale:Math.min(2.2,1600/p.getViewport({scale:1}).width)});const c=document.createElement('canvas');c.width=viewport.width;c.height=viewport.height;await p.render({canvas:c,viewport}).promise;image=c.toDataURL('image/jpeg',.85);
      }else{const {renderSlideToSvg}=await import('@office-kit/pptx-preview');const markup=await safeSvg(renderSlideToSvg(deck!.pres,deck!.slides[n-1],{textLayout:'svg',eastAsianFamily:'sans-serif'}));content=Array.from(new DOMParser().parseFromString(markup,'image/svg+xml').querySelectorAll('text'),t=>t.textContent).join(' ');if(includeImage)image='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(markup);}
      return {page:n,text:content.slice(0,4500),image};
    }};
    onReady?.();
    return ()=>{lookupRef.current=null};
  },[pdf,deck,count,lookupRef,documentId,current,layout,zoom,textMode,onPage,onReady,saveLocation]);

  useLayoutEffect(()=>{
    const location=pendingRestore.current;
    const reader=scroll.current,pages=stack.current;
    if(!location||!reader||!count||pageWithin(location.page,count)!==current||!!location.textReading!==textMode)return;
    pendingRestore.current=null;
    stopRestoring();
    if(textMode){
      const text=reader.querySelector('.reader-text-reading');
      const restore=()=>{markProgrammaticScroll(reader);reader.scrollTop=Math.max(0,location.scrollTop);};
      restore();
      // Extracted text may finish loading after the reader switches back to this page.
      if(text){observer.current=new ResizeObserver(restore);observer.current.observe(text);}
      return;
    }
    if(!pages)return;
    if(location.layout==='continuous'&&count&&pages.children.length===count){
      startRestoring({anchorPage:location.anchorPage,fraction:location.fraction},reader,pages);
    }else{
      markProgrammaticScroll(reader);
      reader.scrollTop=Math.max(0,location.scrollTop);
    }
    // Persist the returned anchor so a later resume (no page param) does not
    // fall back to the page top written during the temporary navigation.
    if(!navigation.temporary){
      saveProgress(documentId,{
        page:pageWithin(location.page,count||1),
        anchorPage:pageWithin(location.anchorPage,count||1),
        fraction:Math.max(0,Math.min(1,location.fraction)),
      });
    }
  },[restoreToken,count,current,layout,textMode,startRestoring,documentId,navigation.temporary]);

  useLayoutEffect(()=>{
    if(!alignAfterText.current)return;
    alignAfterText.current=false;
    if(textReading||layout!=='continuous')return;
    const reader=scroll.current,pages=stack.current;
    if(!reader||!pages||!count||pages.children.length!==count)return;
    startRestoring({anchorPage:current,fraction:0},reader,pages);
  },[textReading,layout,current,count,startRestoring]);

  useLayoutEffect(()=>{
    const anchor=zoomAnchor.current;
    if(!anchor)return;
    zoomAnchor.current=null;
    const reader=scroll.current,pages=stack.current;
    if(!reader||!pages||!count||pages.children.length!==count)return;
    startRestoring(anchor,reader,pages);
  },[zoom,count,startRestoring]);


  const visiblePages=layout==='single'?[current]:Array.from({length:count},(_,index)=>index+1);
  const effectiveOutline = useMemo(
    () => (outlineItems.length > 0 ? outlineItems : buildFallbackPageOutline(count, locale)),
    [outlineItems, count, locale],
  );
  const flatOutline = useMemo(() => flattenOutline(effectiveOutline), [effectiveOutline]);
  const filteredOutline = useMemo(() => filterOutlineEntries(flatOutline, outlineQuery), [flatOutline, outlineQuery]);
  const activeOutlineId = findActiveOutlineId(flatOutline, current + 0);
  const hasNativeOutline = outlineItems.length > 0;

  // Give the document enough trailing desk that the last pages can still be
  // aligned to the top after an explicit jump, instead of stopping short.
  useEffect(()=>{
    if(layout!=='continuous'||!count||textMode)return;
    const reader=scroll.current,pages=stack.current;
    if(!reader||!pages)return;
    const sync=()=>{
      const last=pages.lastElementChild as HTMLElement|null;
      if(!last)return;
      const needed=Math.max(0,Math.round(reader.clientHeight-last.getBoundingClientRect().height));
      const value=needed?`${needed}px`:'';
      if(pages.style.paddingBottom!==value)pages.style.paddingBottom=value;
      updateProgress(reader,pages);
    };
    sync();
    const observer=new ResizeObserver(sync);
    observer.observe(reader);
    observer.observe(pages);
    return ()=>observer.disconnect();
  },[layout,count,textMode,zoom,updateProgress]);
  const acceptedCrop = cropFeedback?.acceptedCaptureId
    ? { page: cropFeedback.page, rect: cropFeedback.rect, captureId: cropFeedback.acceptedCaptureId }
    : null;

  useLayoutEffect(() => {
    const viewport = scroll.current;
    const tools = selectionAction ? selectionTools.current : cropTools.current;
    const root = tools?.parentElement;
    if (!tools || !viewport || !root) return;
    const page = cropFeedback && viewport.querySelector<HTMLElement>(`.reader-page[data-page="${cropFeedback.page}"]`);
    const visual = window.visualViewport;
    const position = () => {
      if (!selectionAction && typeof window !== 'undefined' && window.matchMedia?.('(max-width: 650px)').matches) {
        tools.style.top = '';
        tools.style.left = '';
        tools.style.maxWidth = '';
        tools.style.maxHeight = '';
        tools.style.visibility = 'visible';
        return;
      }
      if (selectionAction && typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches) {
        tools.style.top = '';
        tools.style.left = '';
        tools.style.maxWidth = '';
        tools.style.maxHeight = '';
        tools.style.visibility = 'visible';
        return;
      }
      const parent = root.getBoundingClientRect();
      const box = viewport.getBoundingClientRect();
      const left = Math.max(box.left, visual?.offsetLeft ?? 0);
      const top = Math.max(box.top, visual?.offsetTop ?? 0);
      const right = Math.min(box.left + viewport.clientWidth, visual ? visual.offsetLeft + visual.width : window.innerWidth);
      const bottom = Math.min(box.top + viewport.clientHeight, visual ? visual.offsetTop + visual.height : window.innerHeight);
      let anchor = selectionAction?.range.getBoundingClientRect();
      if (!selectionAction && page && cropFeedback) {
        const surface = page.getBoundingClientRect();
        const [x, y, w, h] = cropFeedback.rect;
        anchor = new DOMRect(surface.left + x * surface.width, surface.top + y * surface.height,
          w * surface.width, h * surface.height);
      }
      if (!anchor?.width || !anchor.height || anchor.right <= left || anchor.left >= right ||
          anchor.bottom <= top || anchor.top >= bottom || right - left <= 8 || bottom - top <= 8) {
        tools.style.visibility = 'hidden';
        return;
      }
      // Use the whole passage, including wrapped lines, for both flip decisions.
      const room = Math.max(anchor.top - top, bottom - anchor.bottom) - 12;
      const side = Math.max(anchor.left - left, right - anchor.right) - 12;
      const beside = room < 62 && side >= 180;
      const selectionLimit = tools.dataset.paletteOpen === 'true'
        ? 420
        : tools.dataset.formulaOpen === 'true'
          ? 388
          : 460;
      tools.style.maxWidth = Math.min(selectionAction ? selectionLimit : 360, beside ? side : right - left - 8) + 'px';
      tools.style.maxHeight = (beside ? bottom - top - 8 : Math.min(bottom - top - 8, Math.max(62, room))) + 'px';
      const pos = selectionMenuPosition(anchor, { top, left, right, bottom },
        { width: tools.offsetWidth, height: tools.offsetHeight });
      if (anchor.top - top >= tools.offsetHeight + 12) pos.top = anchor.top - 8 - tools.offsetHeight;
      if (beside) {
        pos.left = anchor.left - left > right - anchor.right ? anchor.left - 8 - tools.offsetWidth : anchor.right + 8;
        pos.left = Math.max(left + 4, Math.min(pos.left, right - 4 - tools.offsetWidth));
      }
      pos.top = Math.max(top + 4, Math.min(pos.top, bottom - 4 - tools.offsetHeight));
      tools.style.top = (pos.top - parent.top) + 'px';
      tools.style.left = (pos.left - parent.left) + 'px';
      tools.style.visibility = 'visible';
    };
    position();
    const resize = new ResizeObserver(position);
    resize.observe(viewport);
    resize.observe(tools);
    if (page) resize.observe(page);
    const attrObserver = new MutationObserver(position);
    attrObserver.observe(tools, { attributes: true, attributeFilter: ['data-palette-open', 'data-formula-open'] });
    viewport.addEventListener('scroll', position, { passive: true });
    visual?.addEventListener('resize', position);
    visual?.addEventListener('scroll', position);
    return () => {
      resize.disconnect();
      attrObserver.disconnect();
      viewport.removeEventListener('scroll', position);
      visual?.removeEventListener('resize', position);
      visual?.removeEventListener('scroll', position);
    };
  }, [selectionAction, cropFeedback, layout, current]);

  function commitPageJump(input: HTMLInputElement) {
    const raw = input.value.trim();
    if (!count || !/^\d+$/.test(raw)) {
      input.value = String(current);
      return;
    }
    const target = pageWithin(Number(raw), count);
    input.value = String(target);
    if (target === current) return;
    if (textMode) goToPage(target);
    else requestJump(target, focusedHighlight?.page === target
      ? highlightBounds(focusedHighlight.rects) ?? undefined
      : focusPage === target && isValidNormalizedRect(focusRect) ? focusRect : undefined);
  }

  const textToggle = kind === 'pdf' && (
    <button type="button" className="reader-text-toggle" aria-pressed={textMode} disabled={!pdf}
      aria-label={t("文字阅读")} title={t("文字阅读")} onClick={() => {
        if (textMode) {
          alignAfterText.current = true;
          setTextReading(false);
        } else {
          exitCropMode();
          stopRestoring();
          setTextReading(true);
          scroll.current?.scrollTo({ top: 0 });
        }
      }}>
      <AlignLeft size={16} aria-hidden="true"/>
      <span>{t("文字阅读")}</span>
    </button>
  );
  const panelLabel = panelCollapsed ? t("展开页边讨论") : t("收起页边讨论");
  const headerLabel = compactHeader ? t("展开顶栏") : t("收起顶栏");
  return <section className="document-reader" data-panel-collapsed={panelCollapsed} data-compact-header={compactHeader}
    data-paper={darkPaperActive ? 'inverted' : kind === 'pdf' && isDarkMode ? 'soft' : undefined} aria-label={t("文档阅读器")}>
    <div className="reader-toolbar" onKeyDown={event=>{
      if(event.key!=='Escape'||event.nativeEvent.isComposing||!(event.target instanceof Element))return;
      const menu=event.target.closest<HTMLDetailsElement>('details[open]');
      const trigger=menu?.querySelector('summary');
      if(!menu||!trigger?.getClientRects().length)return;
      event.preventDefault();event.stopPropagation();menu.open=false;if(menu===outlineMenu.current)setOutlineOpen(false);trigger.focus();
    }}>
      <div className="reader-pager"><button aria-label={t("上一页")} disabled={current<=1 || !count} onClick={()=>goToPage(current-1)}><ChevronLeft size={17}/></button>
      <form className="reader-jump" noValidate onSubmit={e=>{
        e.preventDefault();
        commitPageJump(e.currentTarget.elements.namedItem('page') as HTMLInputElement);
      }}>
        <label><input key={current} name="page" aria-label={t("目标页码")} title={t("输入页码后按回车跳转")} inputMode="numeric" enterKeyHint="go" pattern="[0-9]*" maxLength={9} defaultValue={current} disabled={!count} onFocus={e=>e.currentTarget.select()} onBlur={e=>commitPageJump(e.currentTarget)}/></label>
        <span className="reader-page-total">{t("/ {0} 页", { 0: count || '—' })}</span>
        <span className="reader-page-total-short" aria-hidden="true">/ {count || '—'}</span>
      </form>
      <button aria-label={t("下一页")} disabled={current>=count} onClick={()=>goToPage(current+1)}><ChevronRight size={17}/></button></div>
      {weakness && onOpenPageWeakness && <button className="reader-weakness" type="button"
        title={weakness.reasonShort} onClick={() => { setPanelCollapsed(false); onOpenPageWeakness(weakness); }}>
        <span>{t("薄弱点 · {0}", { 0: weakness.topic })}</span>
      </button>}
      <details ref={toolsMenu} className="reader-tools" onToggle={event => {
        if (!event.currentTarget.open) {
          event.currentTarget.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(menu => { menu.open = false; });
        }
      }}>
        <summary aria-label={t("更多阅读工具")} title={t("更多阅读工具")}><Ellipsis size={18} aria-hidden="true"/></summary>
        <div className="reader-tools-body">
          <details ref={outlineMenu} className="reader-outline-menu" onToggle={event => setOutlineOpen(event.currentTarget.open)}>
            <summary aria-label={t("打开文档大纲与缩略图")} title={t("大纲 / 缩略图")}>
              <ListTree size={15} aria-hidden="true" />
              <span>{t("大纲")}</span>
            </summary>
            <div className="reader-outline-popover">
              <div className="reader-outline-head">
                <div className="reader-outline-tabs" role="group" aria-label={t("导航视图")}>
                  <button type="button" aria-pressed={outlineTab === 'toc'} onClick={() => setOutlineTab('toc')}>
                    {hasNativeOutline ? t("章节大纲") : t("页面分段")}
                  </button>
                  <button type="button" aria-pressed={outlineTab === 'thumbs'} onClick={() => setOutlineTab('thumbs')}>
                    {t("全部页面 ({0})", { 0: count })}
                  </button>
                </div>
              </div>
              {outlineTab === 'toc' ? (
                <>
                  <label className="reader-outline-search">
                    <Search size={13} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label={t("搜索章节或页码")}
                      placeholder={t("搜索章节标题或页码…")}
                      value={outlineQuery}
                      onChange={e => setOutlineQuery(e.target.value)}
                    />
                  </label>
                  <div className="reader-outline-list" role="navigation" aria-label={t("文档章节大纲")}>
                    {filteredOutline.length === 0 ? (
                      <p className="reader-hl-empty">{t("没有匹配的章节")}</p>
                    ) : filteredOutline.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        className="reader-outline-item"
                        aria-current={item.id === activeOutlineId ? 'location' : undefined}
                        style={{ paddingLeft: `${9 + item.depth * 14}px` }}
                        onClick={() => chooseOutlinePage(item.page)}
                      >
                        <span className="reader-outline-item-title">{item.title}</span>
                        <span className="reader-outline-item-page">P{item.page}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : outlineOpen && (
                <ReaderThumbnails pdf={pdf} deck={deck} count={count} current={current} onChoose={chooseOutlinePage} />
              )}
            </div>
          </details>
          {mergedHighlights.length>0&&<details ref={highlightsMenu} className="reader-highlights-menu">
            <summary aria-label={t("页面批注列表")} title={t("页面批注列表")}>
              <StickyNote size={15} aria-hidden="true"/>
              <span>{currentPageHighlights.length>0?t("本页批注 · {0}", { 0: currentPageHighlights.length }):t("全篇批注 · {0}", { 0: mergedHighlights.length })}</span>
            </summary>
            <div className="reader-highlights-popover">
              <div className="reader-hl-popover-bar">
                <div className="reader-hl-scope" role="group" aria-label={t("批注范围")}>
                  <button type="button" aria-pressed={highlightScope==='page'} onClick={()=>setHighlightScope('page')}>{t("本页 ({0})", { 0: currentPageHighlights.length })}</button>
                  <button type="button" aria-pressed={highlightScope==='doc'} onClick={()=>setHighlightScope('doc')}>{t("全篇 ({0})", { 0: mergedHighlights.length })}</button>
                </div>
                <button type="button" className="reader-hl-visibility" aria-pressed={showHighlights} onClick={()=>setShowHighlights(v=>!v)}>
                  {showHighlights?<Eye size={14}/>:<EyeOff size={14}/>}
                  <span>{showHighlights?t("隐藏批注"):t("显示批注")}</span>
                </button>
              </div>
              <div className="reader-hl-list">
                {filteredHighlights.length===0
                  ? <p className="reader-hl-empty">{t("当前页面暂无批注")}</p>
                  : filteredHighlights.map(item=><button type="button" key={item.id} className="reader-hl-list-item" onClick={()=>jumpToHighlight(item)}>
                    <span className="hl-list-dot" data-color={item.color} aria-hidden="true"/>
                    <span className="reader-hl-list-body">
                      <span className="reader-hl-list-quote">{item.quote?.trim()||item.annotation?.trim()||t("区域批注")}</span>
                      {item.annotation?.trim()&&<span className="reader-hl-list-note"><StickyNote size={11} aria-hidden="true"/><span>{item.annotation.trim()}</span></span>}
                    </span>
                    <span className="reader-hl-list-page">P{item.page}</span>
                  </button>)}
              </div>
            </div>
          </details>}
          {annotations.some(item=>item.page===current)&&<details className="reader-annotation-list"><summary>{t("本页讨论 · {0}", { 0: annotations.filter(item=>item.page===current).length })}</summary><div>{annotations.filter(item=>item.page===current).map(item=><button type="button" key={item.id} onClick={()=>onOpenAnnotation?.(item.id,item.page)}>{item.label}</button>)}</div></details>}
          <div className="reader-mode">
            <button aria-pressed={mode==='text'} aria-label={t("选文字")} title={t("选文字")} onClick={()=>{exitCropMode();closeTools();}}><TextSelect size={15}/><span>{t("选文字")}</span></button>
            <button aria-pressed={mode==='crop'} aria-label={t("框选图片")} title={t("框选图片")} onClick={()=>{setTextReading(false);toggleCropMode();closeTools();}}><Scan size={15}/><span>{t("框选图片")}</span></button>
          </div>
          {onCreateHighlight && (
            <div ref={highlightAnchorRef} className="reader-highlight-anchor">
              <button
                type="button"
                className="reader-highlight-trigger"
                aria-pressed={highlightPaletteOpen}
                aria-expanded={highlightPaletteOpen}
                aria-label={t("高亮标记")}
                title={t("默认高亮颜色与显示")}
                onClick={() => setHighlightPaletteOpen(value => !value)}
              >
                <Highlighter size={15} aria-hidden="true"/>
                <span>{t("高亮")}</span>
                <span className="hl-dot reader-highlight-selected-dot" data-color={paletteColor} aria-hidden="true" />
              </button>
              {highlightPaletteOpen && (
                <div className="reader-highlight-quick-palette" role="group" aria-label={t("高亮选项")}>
                  {SIMPLE_HIGHLIGHT_COLORS.map(value => (
                    <button
                      key={value}
                      type="button"
                      className="reader-highlight-quick-option"
                      aria-pressed={paletteColor === value}
                      onClick={() => {
                        setPaletteColor(value);
                        setShowHighlights(true);
                        setHighlightPaletteOpen(false);
                      }}
                    >
                      <span className="hl-dot" data-color={value} aria-hidden="true" />
                      <span>{t(SIMPLE_HIGHLIGHT_LABELS[value])}</span>
                    </button>
                  ))}
                  <div className="reader-hl-popover-sep" role="separator" />
                  <button
                    type="button"
                    className="reader-highlight-quick-option"
                    aria-pressed={!showHighlights}
                    onClick={() => {
                      setShowHighlights(v => !v);
                      setHighlightPaletteOpen(false);
                    }}
                  >
                    {showHighlights ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                    <span>{showHighlights ? t("隐藏页面高亮") : t("显示页面高亮")}</span>
                  </button>
                </div>
              )}
            </div>
          )}
          <details ref={viewMenuRef} className="reader-view-menu">
            <summary aria-label={t("阅读显示选项")} title={t("阅读显示选项")}>
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span>{t("显示")}</span>
            </summary>
            <div className="reader-view-popover">
              {!textMode && (
                <>
                  <div className="reader-view-group" role="group" aria-label={t("翻页方式")}>
                    <button type="button" aria-pressed={layout==='continuous'} onClick={()=>{setLayout('continuous');if(viewMenuRef.current)viewMenuRef.current.open=false;}}>{t("连续滚动")}</button>
                    <button type="button" aria-pressed={layout==='single'} onClick={()=>{setLayout('single');if(viewMenuRef.current)viewMenuRef.current.open=false;}}>{t("单页翻阅")}</button>
                  </div>
                  <div className="reader-view-zoom-row">
                    <span>{t("缩放")}</span>
                    <input
                      type="range"
                      className="reader-zoom-slider"
                      min={0.5}
                      max={3}
                      step={0.01}
                      value={zoom}
                      style={{
                        '--zoom-progress': `${Math.min(100, Math.max(0, ((zoom - 0.5) / 2.5) * 100)).toFixed(2)}%`,
                      } as React.CSSProperties}
                      aria-label={t("缩放比例")}
                      title={t("拖动平滑缩放")}
                      onChange={e=>changeZoom(Number(e.target.value))}
                    />
                  </div>
                </>
              )}
              {textToggle && (
                <div className="reader-view-row" onClick={()=>{if(viewMenuRef.current)viewMenuRef.current.open=false;}}>
                  {textToggle}
                </div>
              )}
              {kind==='pdf'&&isDarkMode&&(
                <button type="button" className="reader-dark-paper-toggle" aria-pressed={darkPaper} aria-label={darkPaper?t('退出深色护眼页'):t('深色护眼页')} title={darkPaper?t('退出深色护眼页'):t('深色护眼页')} onClick={()=>{toggleDarkPaper();if(viewMenuRef.current)viewMenuRef.current.open=false;}}>
                  <Moon size={15} aria-hidden="true"/>
                  <span>{darkPaper?t('退出深色护眼页'):t('深色护眼页')}</span>
                </button>
              )}
            </div>
          </details>
        </div>
      </details>
      {kind === 'pdf' && (
        <button
          type="button"
          className="reader-mobile-text-toggle"
          aria-pressed={textMode}
          aria-label={textMode ? t('返回原版面') : t('文字阅读')}
          title={textMode ? t('返回原版面') : t('文字阅读')}
          disabled={!pdf || !count}
          onClick={() => {
            if (textMode) {
              alignAfterText.current = true;
              setTextReading(false);
            } else {
              exitCropMode();
              stopRestoring();
              setTextReading(true);
              scroll.current?.scrollTo({ top: 0 });
            }
          }}
        >
          <AlignLeft size={15} aria-hidden="true" />
          <span>{textMode ? t('原版面') : t('文字')}</span>
        </button>
      )}
      {!textMode && <div className="reader-zoom" role="group" aria-label={t("缩放比例")}>
        <button type="button" aria-label={t("缩小")} disabled={zoom<=0.5} onClick={()=>changeZoom(zoom-0.1)}><ZoomOut size={16}/></button>
        <button type="button" className="reader-zoom-value" aria-label={t("适应宽度")} title={t("点击适应宽度")} onClick={()=>changeZoom(1)}>{Math.round(zoom*100)}%</button>
        <button type="button" aria-label={t("放大")} disabled={zoom>=3} onClick={()=>changeZoom(zoom+0.1)}><ZoomIn size={16}/></button>
      </div>}
      <button type="button" className="reader-panel-toggle" aria-label={panelLabel} title={panelLabel}
        aria-controls="discussion-panel" aria-expanded={!panelCollapsed} onClick={()=>setPanelCollapsed(v=>!v)}>
        {panelCollapsed ? <PanelRightOpen size={17}/> : <PanelRightClose size={17}/>}
      </button>
      <button type="button" className="reader-header-toggle" aria-label={headerLabel} title={headerLabel}
        aria-expanded={!compactHeader} onClick={()=>setCompactHeader(v=>!v)}>
        {compactHeader ? <PanelTopOpen size={17}/> : <PanelTopClose size={17}/>}
      </button>
    </div>
    {error && <div className="reader-error" role="alert">{t(error)} <button onClick={()=>setRevision(r=>r+1)}>{t("重新加载")}</button></div>}
    <div className="reader-scroll" data-layout={layout} ref={scroll} tabIndex={0} role="region" aria-label={t("讲义页面")} onScroll={syncScroll} onWheel={event=>{stopRestoring();if(event.ctrlKey||event.metaKey){event.preventDefault();changeZoom(zoom-event.deltaY*0.0025);}}} onTouchStart={stopRestoring} onPointerDown={stopRestoring}
      onKeyDown={event=>{
        if(event.key==='Tab'&&!event.shiftKey&&selectionTools.current?.style.visibility==='visible'){
          event.preventDefault();
          selectionTools.current.querySelector('button')?.focus({preventScroll:true});
        }
        if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key))stopRestoring();
      }}>
      {!count&&busy && <div role="status" className="reader-loading">{t("正在解析文档…")}</div>}
      {textMode
        ? <TextReading key={current} pdf={pdf!} page={current} count={count} onExit={()=>{alignAfterText.current=true;setTextReading(false);}}/>
        : <div ref={stack} className="reader-page-stack">{visiblePages.map(pageNumber=><div className="reader-annotated-page" key={pageNumber}><ContinuousPage current={pageNumber} pdf={pdf} deck={deck}
        kind={kind} zoom={zoom} defaultRatio={pageRatio} mode={mode} onCrop={acceptCrop}
        onCropStart={startCrop} onCropState={onCropState}
        priority={Math.abs(pageNumber-current)<=1}
        onPageRendered={pageNumber===current?recordFirstPage:undefined}
        activeCropRect={cropFeedback?.page===pageNumber?cropFeedback.rect:undefined}
        focusRect={(focusPage??current)===pageNumber?focusRect:undefined}
        annotations={annotations.filter(item=>item.page===pageNumber)} onOpenAnnotation={onOpenAnnotation && ((id, n) => { setPanelCollapsed(false); onOpenAnnotation(id, n); })}
        highlights={showHighlights?mergedHighlights.filter(h=>h.page===pageNumber):[]}
        activeHighlightId={activeHighlightId}
        jumpRequest={jumpRequest?.page===pageNumber?jumpRequest:null}
        onJumpEnd={clearJump}
        onInspectHighlight={h=>setActiveHighlightId(h.id)}
        onPageContextMenu={(ctx)=>{setCtxMenu(ctx);}}
        lastCropImage={cropFeedback?.page===pageNumber?cropFeedback.image:lastCropImage?.page===pageNumber?lastCropImage.image:undefined}
        hasSelectionText={Boolean(selectionAction?.source.text?.trim())}/></div>)}</div>}
    </div>
    {cropFeedback&&!selectionAction&&<div ref={cropTools} className="reader-crop-actions" role="group" aria-label={locale === 'en' ? 'Crop actions' : '截图操作'}>
      <div className="reader-crop-actions-head">
        <div className="reader-crop-actions-title">
          <strong role="status" aria-live="polite">{cropFeedback.message}</strong>
          <span className="reader-crop-attachment-note">
            {cropFeedback.acceptedCaptureId
              ? (locale === 'en' ? 'Attached to the question draft.' : '已附在问题草稿中。')
              : (locale === 'en' ? 'Capture is available for saving.' : '截图可直接保存。')}
          </span>
        </div>
        <button type="button" className="icon-button" aria-label={t("关闭")} onClick={dismissCropFeedback}>
          <X size={13} aria-hidden="true" />
        </button>
      </div>
      <div className="reader-crop-primary-row">
        <button
          type="button"
          className="reader-crop-cmd is-primary"
          disabled={!onCropPreset || !acceptedCrop}
          onClick={() => acceptedCrop && runCropPreset('explain_diagram', acceptedCrop)}
        >
          <MessageSquare size={12} aria-hidden="true" />
          {locale === 'en' ? 'Ask tutor' : '问助教'}
        </button>
        <button type="button" className="reader-crop-cmd" disabled={!cropFeedback.image} onClick={saveCropImage}>
          <Download size={12} aria-hidden="true" />
          {locale === 'en' ? 'Save' : '保存截图'}
        </button>
        {onCreateHighlight && (
          <button
            type="button"
            className={`reader-crop-cmd ${cropAnnotationOpen ? 'is-primary' : ''}`}
            aria-expanded={cropAnnotationOpen}
            onClick={() => {
              setCropAnnotationOpen(value => !value);
              setCropMoreOpen(false);
            }}
          >
            <StickyNote size={12} aria-hidden="true" />
            {t('批注')}
          </button>
        )}
        {(onExtractFormula || onVerifyFormula || onCropPreset) && (
          <button
            type="button"
            className="reader-crop-cmd reader-crop-more-toggle"
            aria-expanded={cropMoreOpen}
            onClick={() => setCropMoreOpen(value => !value)}
          >
            {cropMoreOpen ? '⌃' : '⌄'} {locale === 'en' ? 'More' : '更多'}
          </button>
        )}
      </div>
      {cropAnnotationOpen && (
        <div className="reader-crop-annotation-tools">
          {swatches}
          {cropFeedback.rect.length === 4 && (
            <button type="button" className="reader-crop-cmd is-primary" onClick={() => createAreaHighlight(cropFeedback.page, cropFeedback.rect)}>
              <StickyNote size={12} aria-hidden="true" />{t('写页面批注')}
            </button>
          )}
        </div>
      )}
      {(onExtractFormula || onVerifyFormula || onCropPreset) && cropMoreOpen && (
        <div className="reader-crop-more">
          <div className="reader-crop-more-body">
            {onExtractFormula && acceptedCrop && (
              <button type="button" className="reader-crop-cmd" onClick={() => {
                const p = acceptedCrop.page;
                exitCropMode();
                onExtractFormula(p);
              }}>{t('提取公式 (图+TeX)')}</button>
            )}
            {onVerifyFormula && (
              <button type="button" className="reader-crop-cmd" onClick={() => {
                const text = areaText(scroll.current, cropFeedback.page, cropFeedback.rect);
                exitCropMode();
                onVerifyFormula(text);
              }}>{t('验算公式')}</button>
            )}
            {onCropPreset && acceptedCrop && MULTIMODAL_CROP_PRESETS
              .filter(preset => preset.id !== 'explain_diagram')
              .map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  className="reader-crop-cmd"
                  onClick={() => runCropPreset(preset.id, acceptedCrop)}
                >
                  {preset.id === 'save_figure_card' && <BookOpen size={12} aria-hidden="true" />}
                  {t(preset.shortLabel)}
                </button>
              ))}
            {onCreateHighlight && cropFeedback.rect.length === 4 && (
              <button type="button" className="reader-crop-cmd" onClick={() => {
                setCropAnnotationOpen(true);
                setCropMoreOpen(false);
              }}>{t('写页面批注')}</button>
            )}
            <button type="button" className="reader-crop-cmd" onClick={exitCropMode}>
              <TextSelect size={12} aria-hidden="true" />{t('回到选文字')}
            </button>
          </div>
        </div>
      )}
    </div>}
    {selectionAction && (
      <SelectionMagicBar
        key={`${selectionAction.source.page}:${selectionAction.source.text.slice(0, 64)}`}
        barRef={selectionTools}
        page={selectionAction.source.page}
        selectedText={selectionAction.source.text}
        hasGeometry={Boolean(selectionAction.source.rects?.length || selectionAction.source.rect?.length === 4)}
        canAppendToCurrent={canAppendToCurrent}
        canCreateHighlight={Boolean(onCreateHighlight)}
        hasFormula={containsFormula(selectionAction.source.text)}
        activeColor={paletteColor}
        onHighlightColor={(chosenColor) => { void createTextAnnotation(chosenColor, false); }}
        onAsk={() => { finishSelection('ask'); }}
        onAddToCurrent={() => { finishSelection('add'); }}
        onAnnotate={() => { void createTextAnnotation(); }}
        onSaveToNote={() => { finishSelection('save'); }}
        onOpenFullFormulaVerifier={onVerifyFormula}
        onClose={() => { finishSelection(); }}
      />
    )}
    {activeHighlight&&!selectionAction&&<HighlightInspector
      key={activeHighlight.id}
      highlight={activeHighlight}
      scrollRef={scroll}
      autoFocusNote={Boolean(autoFocusToken && autoFocusToken.targetId === activeHighlight.id)}
      onAutoFocusConsumed={()=>setAutoFocusToken(prev=>consumeHighlightAutoFocusToken(prev, activeHighlight.id))}
      onAutoFocusCancel={()=>setAutoFocusToken(null)}
      onClose={()=>{setAutoFocusToken(null);setActiveHighlightId(null);}}
      onUpdate={onUpdateHighlight?handleUpdateHighlight:undefined}
      onDelete={onDeleteHighlight?handleDeleteHighlight:undefined}
      onAsk={handleAskHighlight}
      onSaveToNote={handleSaveHighlightToNote}
      onOpenThread={onOpenHighlightThread && (id => { setPanelCollapsed(false); onOpenHighlightThread(id); })}
      onOpenNote={onOpenHighlightNote && (id => { setPanelCollapsed(false); onOpenHighlightNote(id); })}
    />}
    {count>0&&<div className="reader-pagination">
      <span aria-hidden="true">1</span>
      <input
        type="range"
        aria-label={t(scrollDriven?"拖动阅读进度":"拖动跳页")}
        aria-valuetext={t("第 {0} 页，共 {1} 页", { 0: current, 1: count })}
        min={scrollDriven?0:1}
        max={scrollDriven?progress.max:count}
        step={scrollDriven?"any":1}
        value={scrollDriven?progress.value:current}
        disabled={scrollDriven?progress.max===0:count===1}
        style={{
          '--reader-progress': `${(
            scrollDriven
              ? (progress.max > 0 ? Math.min(100, Math.max(0, (progress.value / progress.max) * 100)) : 0)
              : (count > 1 ? Math.min(100, Math.max(0, ((current - 1) / (count - 1)) * 100)) : 100)
          ).toFixed(2)}%`,
        } as React.CSSProperties}
        onChange={event=>scrollDriven?goToProgress(event.currentTarget.valueAsNumber):goToPage(event.currentTarget.valueAsNumber)}
      />
      <span aria-hidden="true">{count}</span>
    </div>}
    {ctxMenu && (
      <div
        className="reader-ctx-menu"
        role="menu"
        ref={menu => {
          if (!menu) return;
          const parent = menu.parentElement!.getBoundingClientRect();
          const viewport = scroll.current!.getBoundingClientRect();
          const { x, y } = ctxMenu;
          const position = selectionMenuPosition({ left: x, right: x, top: y, bottom: y }, viewport,
            { width: menu.offsetWidth, height: menu.offsetHeight });
          menu.style.left = `${position.left - parent.left}px`;
          menu.style.top = `${position.top - parent.top}px`;
        }}
        onPointerDown={e => e.stopPropagation()}
        onContextMenu={e => e.preventDefault()}
      >
        {ctxMenu.kind === 'crop' && (
          <>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const text = areaText(scroll.current, ctxMenu.page, ctxMenu.rect);
                setCtxMenu(null);
                void copyImageDataUrl(ctxMenu.image, text);
              }}
            >
              <Copy size={14} aria-hidden="true" />
              <span>{t('复制图片')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onClick={() => {
                setCtxMenu(null);
                setLastCropImage(null);
                exitCropMode();
                onDismiss();
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>{t('删除框选')}</span>
            </button>
          </>
        )}
        {ctxMenu.kind === 'selection' && (
          <>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const text = ctxMenu.text;
                setCtxMenu(null);
                void copyPlainText(text);
              }}
            >
              <Copy size={14} aria-hidden="true" />
              <span>{t('复制文字')}</span>
            </button>
            {onVerifyFormula && containsFormula(ctxMenu.text) && (
              <button type="button" role="menuitem" onClick={() => {
                setCtxMenu(null);
                finishSelection();
                onVerifyFormula(ctxMenu.text);
              }}>
                <Calculator size={14} aria-hidden="true"/>{t('送去验算')}
              </button>
            )}
            {onCreateHighlight && selectionAction && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCtxMenu(null);
                  void createTextAnnotation();
                }}
              >
                <Highlighter size={14} aria-hidden="true" />
                <span>{t('高亮 / 划线')}</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onClick={() => {
                setCtxMenu(null);
                finishSelection();
              }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>{t('取消选区')}</span>
            </button>
          </>
        )}
        {ctxMenu.kind === 'highlight' && (
          <>
            {(ctxMenu.highlight.quote || ctxMenu.highlight.annotation) && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const text = ctxMenu.highlight.quote || ctxMenu.highlight.annotation || '';
                  setCtxMenu(null);
                  void copyPlainText(text);
                }}
              >
                <Copy size={14} aria-hidden="true" />
                <span>{t('复制内容')}</span>
              </button>
            )}
            {onDeleteHighlight && (
              <button
                type="button"
                role="menuitem"
                className="is-danger"
                onClick={() => {
                  const id = ctxMenu.highlight.id;
                  setCtxMenu(null);
                  void handleDeleteHighlight(id);
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>{t('删除标注')}</span>
              </button>
            )}
          </>
        )}
      </div>
    )}
    {ctxToast && <div className="reader-ctx-toast" role="status">{ctxToast}</div>}
  </section>;
}

function ReaderThumbnails({ pdf, deck, count, current, onChoose }: {
  pdf: PdfDocument | null;
  deck: Deck | null;
  count: number;
  current: number;
  onChoose: (page: number) => void;
}) {
  const { t } = useLocale();
  const gridRef = useRef<HTMLDivElement>(null);
  const pages = useMemo(() => Array.from({ length: count }, (_, index) => index + 1), [count]);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || (!pdf && !deck) || typeof IntersectionObserver === 'undefined') return;
    const tiles = grid.querySelectorAll<HTMLButtonElement>('.reader-thumb-cell');
    const queued = new Set<HTMLButtonElement>();
    type RenderJob = { cancelled: boolean; cancelRender?: () => void };
    const active = new Map<HTMLButtonElement, RenderJob>();
    let closed = false;

    async function renderThumbnail(tile: HTMLButtonElement, job: RenderJob) {
      const number = Number(tile.value);
      let preview: HTMLCanvasElement | HTMLImageElement;
      if (pdf) {
        const page = await pdf.getPage(number);
        if (job.cancelled) return;
        const original = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(144 / original.width, 192 / original.height) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const task = page.render({ canvas, viewport });
        job.cancelRender = () => task.cancel();
        await task.promise;
        preview = canvas;
      } else if (deck) {
        const { renderSlideToSvg } = await import('@office-kit/pptx-preview');
        if (job.cancelled) return;
        const svg = await safeSvg(renderSlideToSvg(deck.pres, deck.slides[number - 1], {
          textLayout: 'svg',
          eastAsianFamily: 'sans-serif',
        }));
        if (job.cancelled) return;
        const image = new Image();
        image.alt = '';
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        preview = image;
      } else {
        return;
      }
      if (!job.cancelled) tile.firstElementChild?.replaceChildren(preview);
    }

    function drainQueue() {
      if (closed) return;
      for (const tile of queued) {
        if (active.size >= 2) break;
        if (active.has(tile)) continue;
        queued.delete(tile);
        const job: RenderJob = { cancelled: false };
        active.set(tile, job);
        void renderThumbnail(tile, job)
          .catch(() => { /* The page jump stays available if its preview fails. */ })
          .finally(() => {
            active.delete(tile);
            drainQueue();
          });
      }
    }

    function cancel(job: RenderJob) {
      job.cancelled = true;
      job.cancelRender?.();
    }

    const observer = new IntersectionObserver(entries => {
      if (closed) return;
      for (const { target, isIntersecting } of entries) {
        const tile = target as HTMLButtonElement;
        const job = active.get(tile);
        if (isIntersecting) {
          if ((!job || job.cancelled) && !tile.firstElementChild?.firstElementChild) queued.add(tile);
        } else {
          queued.delete(tile);
          if (job) cancel(job);
          tile.firstElementChild?.replaceChildren();
        }
      }
      drainQueue();
    }, { root: grid, rootMargin: '72px 0px' });
    tiles.forEach(tile => observer.observe(tile));

    return () => {
      closed = true;
      observer.disconnect();
      queued.clear();
      active.forEach(cancel);
      tiles.forEach(tile => tile.firstElementChild?.replaceChildren());
    };
  }, [pdf, deck, count]);

  return (
    <div ref={gridRef} className="reader-thumb-grid" role="listbox" aria-label={t("选择页面")}>
      {pages.map(number => (
        <button
          key={number}
          type="button"
          role="option"
          className="reader-thumb-cell"
          aria-selected={current === number}
          value={number}
          onClick={() => onChoose(number)}
        >
          <div className="reader-thumb-preview" aria-hidden="true" />
          <span>{t("第 {0} 页", { 0: number })}</span>
        </button>
      ))}
    </div>
  );
}

function JumpSpotlight({ request, onEnd }: { request: JumpRequest; onEnd: (sequence: number) => void }) {
  const showRing = shouldRenderJumpSpotlight(request);
  const [x, y, width, height] = request.rect ?? [0, 0, 1, 1];
  useEffect(() => {
    // A static cue needs the same lifetime even when animation events are disabled.
    const timer = window.setTimeout(() => onEnd(request.sequence), 2200);
    return () => window.clearTimeout(timer);
  }, [request.sequence, onEnd]);
  if (!showRing) return null;
  return <div className="pw-jump-spotlight-ring" aria-hidden="true"
    style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` }} />;
}

type ContinuousPageProps=Pick<Props,'kind'|'focusRect'|'annotations'|'onOpenAnnotation'> & {
  onCrop:(selection:ReaderSelection & { captureId: string; rect: number[] })=>void;onCropStart:()=>string;onCropState:(pending:boolean,captureId:string)=>void;
  onPageContextMenu?:(menu:ReaderContextMenu)=>void;
  lastCropImage?:string;
  hasSelectionText?:boolean;
  current:number;zoom:number;mode:'text'|'crop';pdf:PdfDocument|null;deck:Deck|null;priority:boolean;defaultRatio:number;
  activeCropRect?:number[];
  onPageRendered?:(startedAt:number)=>void;
  highlights?:StudyHighlight[];
  activeHighlightId?:string|null;
  jumpRequest: JumpRequest | null;
  onJumpEnd: (sequence: number) => void;
  onInspectHighlight?:(highlight:StudyHighlight)=>void;
};

function ContinuousPage({current,zoom,mode,kind,pdf,deck,priority,defaultRatio,activeCropRect,onCrop,onCropStart,onCropState,onPageContextMenu,lastCropImage,hasSelectionText=false,focusRect,annotations=[],onOpenAnnotation,onPageRendered,highlights=[],activeHighlightId=null,jumpRequest,onJumpEnd,onInspectHighlight}:ContinuousPageProps){
  const { t } = useLocale();
  const [busy,setBusy]=useState(true),[error,setError]=useState('');
  const [hasText,setHasText]=useState(kind!=='pdf'),[attempt,setAttempt]=useState(0);
  const [ratio,setRatio]=useState(defaultRatio);
  const [visible,setVisible]=useState(false);
  const nearby=priority||visible;
  const renderState=pageRenderState({busy,error,hasText});
  const [drag,setDrag]=useState<Rect|null>(null);
  const surface=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null),text=useRef<HTMLDivElement>(null);
  const start=useRef<number[]|null>(null),svg=useRef(''),rendered=useRef(0);
  const baseWidthRef=useRef(0);
  const [renderZoom,setRenderZoom]=useState(zoom);
  useEffect(()=>{
    if(zoom===renderZoom)return;
    const timer=window.setTimeout(()=>setRenderZoom(zoom),110);
    return ()=>window.clearTimeout(timer);
  },[zoom,renderZoom]);
  const pointerDownPos=useRef<[number,number]|null>(null);
  const renderStartedAt=useRef(0);
  const selectionFrame=useRef(0);
  const marginAnchor=useRef<TextCaret|undefined>(undefined);
  const cropId=useRef<string|null>(null);
  const gesture=useRef(0),cancelled=useRef(false);
  useEffect(()=>{
    const element=surface.current;
    if(!element)return;
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),
      {root:element.closest('.reader-scroll'),rootMargin:'800px 0px'});
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(mode==='crop')return;
    gesture.current++;cancelled.current=true;start.current=null;
    if(cropId.current){onCropState(false,cropId.current);cropId.current=null;}
  },[mode,onCropState]);
  useEffect(()=>{
    function cancelGesture(event:KeyboardEvent){
      if(event.key!=='Escape'||!start.current)return;
      start.current=null;setDrag(null);
      if(cropId.current){onCropState(false,cropId.current);cropId.current=null;}
    }
    document.addEventListener('keydown',cancelGesture);
    return ()=>{
      document.removeEventListener('keydown',cancelGesture);
      cancelAnimationFrame(selectionFrame.current);
      if(cropId.current){onCropState(false,cropId.current);cropId.current=null;}
    };
  },[onCropState]);
  useEffect(()=> {
    if(!nearby||!surface.current) return;
    const resize = new ResizeObserver(()=> {
      if(kind==='pdf' && text.current && baseWidthRef.current > 0) {
        const scale=surface.current!.getBoundingClientRect().width/baseWidthRef.current;
        text.current.style.setProperty('--total-scale-factor',String(scale));
      }
    });
    resize.observe(surface.current);return ()=>resize.disconnect();
  },[kind,pdf,current,nearby]);

  useEffect(()=> {
    if(!nearby||(!pdf&&!deck))return;
    let stopped=false; let task: {cancel:()=>void}|undefined;
    renderStartedAt.current=performance.now();
    // A virtualized page gets a new canvas and text node on re-entry.
    const isSamePageUpgrade = kind === 'pdf' && rendered.current === current && !!text.current?.hasChildNodes();
    if (!isSamePageUpgrade) {
      setBusy(true); setError(''); setHasText(kind!=='pdf'); rendered.current=0; setDrag(null);
      if(text.current)text.current.replaceChildren();
    }
    const layer=text.current;
    (async()=> {
      if(pdf) {
        const lib = await withChunkReload(() => import('pdfjs-dist')), p = await pdf.getPage(current);
        if(stopped)return;
        const baseViewport = p.getViewport({scale:1});
        baseWidthRef.current = baseViewport.width;
        if(!stopped)setRatio(baseViewport.width/baseViewport.height);
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 3);
        const cssWidth = Math.max(surface.current?.getBoundingClientRect().width || 0, 760 * renderZoom);
        const rawScale = (cssWidth * dpr) / Math.max(baseViewport.width, 1);
        const maxAreaScale = Math.sqrt(16_000_000 / Math.max(1, baseViewport.width * baseViewport.height));
        const renderScale = Math.min(4.0, maxAreaScale, Math.max(2.0, Math.ceil(rawScale * 4) / 4));
        const viewport = p.getViewport({scale:renderScale});
        const buffer = document.createElement('canvas');
        buffer.width=Math.max(1, Math.round(viewport.width));
        buffer.height=Math.max(1, Math.round(viewport.height));
        const render = p.render({canvas:buffer,viewport,intent:'display'});task=render;
        await render.promise;
        if(stopped || !canvas.current || !layer) return;
        canvas.current.width=buffer.width;canvas.current.height=buffer.height;
        const ctx = canvas.current.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(buffer,0,0);
        }
        if (!isSamePageUpgrade) {
          const content = await p.getTextContent();
          if(stopped || !layer) return;
          const textViewport = p.getViewport({scale:1.5});
          const temporary=document.createElement('div');
          temporary.style.setProperty('--scale-factor','1.5');
          temporary.style.setProperty('--total-scale-factor','1.5');
          const tl = new lib.TextLayer({textContentSource:content,container:temporary,viewport:textViewport});
          await tl.render();
          if(stopped) {tl.cancel();return;}
          layer.replaceChildren(...temporary.childNodes);layer.style.cssText=temporary.style.cssText;layer.style.width='100%';layer.style.height='100%';
          layer.style.setProperty('--total-scale-factor',String(surface.current!.getBoundingClientRect().width/baseViewport.width));
          if(!stopped)setHasText(content.items.some(item=>'str' in item&&item.str.trim().length>0));
        } else {
          layer.style.setProperty('--total-scale-factor',String(surface.current!.getBoundingClientRect().width/baseViewport.width));
        }
        svg.current='';
      } else if(deck && layer) {
        const {renderSlideToSvg} = await import('@office-kit/pptx-preview');
        const markup = await safeSvg(renderSlideToSvg(deck.pres,deck.slides[current-1],{textLayout:'svg',eastAsianFamily:'sans-serif'}));
        if(stopped) return;
        layer.innerHTML=markup;
        const element = layer.querySelector('svg')!;
        const view = element.viewBox.baseVal;
        const width=view.width||Number(element.getAttribute('width'));
        const height=view.height||Number(element.getAttribute('height'));
        if(width>0&&height>0)setRatio(width/height);
        addSlideTextLayer(layer);
        svg.current=markup;
      }
      if(!stopped) {rendered.current=current;setBusy(false);}
    })().catch(e=> {if(!stopped){setError(e instanceof Error?e.message:'页面渲染失败');setBusy(false);}});
    return ()=>{stopped=true;task?.cancel();};
  },[pdf,deck,current,nearby,attempt,kind,renderZoom]);

  useLayoutEffect(()=>{
    if(nearby&&!busy&&!error&&rendered.current===current)onPageRendered?.(renderStartedAt.current);
  },[nearby,busy,error,current,onPageRendered]);

  async function crop(rect:Rect,captureId:string) {
    const token=gesture.current;
    try {
      if(rendered.current!==current) return;
      const selectedPage=current; let source: CanvasImageSource; let width:number,height:number;
      if(kind==='pdf') {source=canvas.current!;width=canvas.current!.width;height=canvas.current!.height;}
      else {
        const image=new Image(), object=URL.createObjectURL(new Blob([svg.current],{type:'image/svg+xml'}));
        try { image.src=object;await image.decode(); } finally { URL.revokeObjectURL(object); }
        width=image.naturalWidth;height=image.naturalHeight;source=image;
      }
      const [x,y,w,h]=pixelRect(rect,width,height);
      if(w<12||h<12){setError('选区太小，请重新框选更大的区域。');return;}
      const output=document.createElement('canvas');
      output.width=w;output.height=h;output.getContext('2d')!.drawImage(source,x,y,w,h,0,0,w,h);
      if(token===gesture.current) onCrop({page:selectedPage,image:output.toDataURL('image/png'),rect,captureId});
    } catch {setError('选区图片生成失败，请重新框选或将文档导出为 PDF 后重试。');}
    finally {
      if(token===gesture.current)setDrag(null);
      onCropState(false,captureId);
    }
  }

  const highlight=(mode==='crop'?drag:null)??activeCropRect??focusRect;
  return <div ref={surface} data-page={current} className={`reader-page ${kind==='pdf'?'reader-pdf':'reader-pptx'} ${mode==='crop'?'reader-cropping':''}`} style={{width:`${zoom*100}%`,aspectRatio:ratio}}
        onContextMenu={event=>{
          if(!onPageContextMenu||!surface.current)return;
          const box=surface.current.getBoundingClientRect();
          if(box.width<=0||box.height<=0)return;
          const nx=(event.clientX-box.left)/box.width;
          const ny=(event.clientY-box.top)/box.height;
          // 1. Right-click inside an active cropped region
          const cropRect = activeCropRect ?? focusRect;
          if(cropRect && cropRect.length===4 && nx>=cropRect[0]-0.01 && nx<=cropRect[0]+cropRect[2]+0.01 && ny>=cropRect[1]-0.01 && ny<=cropRect[1]+cropRect[3]+0.01){
            event.preventDefault();
            event.stopPropagation();
            onPageContextMenu({kind:'crop',x:event.clientX,y:event.clientY,page:current,rect:cropRect,image:lastCropImage});
            return;
          }
          // 2. Right-click while text is selected on this page
          const selected=window.getSelection();
          const selectedText=selected&&!selected.isCollapsed?selected.toString().trim():'';
          if(selectedText || hasSelectionText){
            event.preventDefault();
            event.stopPropagation();
            onPageContextMenu({kind:'selection',x:event.clientX,y:event.clientY,text:selectedText});
            return;
          }
          // 3. Right-click on a saved highlight or freehand stroke
          const hit=hitTestHighlights(highlights,nx,ny,0.012);
          if(hit){
            event.preventDefault();
            event.stopPropagation();
            onPageContextMenu({kind:'highlight',x:event.clientX,y:event.clientY,highlight:hit});
          }
        }}
        onPointerDown={event=>{
          cancelAnimationFrame(selectionFrame.current);
          marginAnchor.current=undefined;
          pointerDownPos.current=event.button===0?[event.clientX,event.clientY]:null;
          cancelled.current=false;gesture.current++;
          if(!nearby||busy||error||event.button!==0)return;
          if(mode==='crop'){
            cropId.current=onCropStart();onCropState(true,cropId.current);
            start.current=[event.clientX,event.clientY];
            event.currentTarget.setPointerCapture(event.pointerId);event.preventDefault();
          }else if(text.current&&event.pointerType==='mouse'&&event.button===0&&!event.shiftKey){
            marginAnchor.current=textMarginCaret(text.current,event.target,event.clientX,event.clientY);
          }
        }}
        onPointerMove={e=>{
          if(start.current) {setDrag(normalizedRect(start.current,[e.clientX,e.clientY],e.currentTarget.getBoundingClientRect()));return;}
        }}
        onMouseMove={event=>{
          if(mode!=='text'||busy||error||event.buttons!==1)return;
          cancelAnimationFrame(selectionFrame.current);
          const {target,clientX,clientY}=event;
          // Chromium updates the native range after mousemove handlers run.
          selectionFrame.current=requestAnimationFrame(()=>{
            const selected=window.getSelection();
            if(selected&&text.current)snapTextSelection(selected,text.current,target,clientX,clientY,marginAnchor.current);
          });
        }}
        onPointerCancel={()=>{cancelAnimationFrame(selectionFrame.current);marginAnchor.current=undefined;pointerDownPos.current=null;if(cropId.current)onCropState(false,cropId.current);cropId.current=null;start.current=null;setDrag(null);}}
        onPointerUp={e=>{
          cancelAnimationFrame(selectionFrame.current);
          const anchor=marginAnchor.current;
          const downPos=pointerDownPos.current;
          marginAnchor.current=undefined;
          pointerDownPos.current=null;
          if(cancelled.current){window.getSelection()?.removeAllRanges();return;}
          if(start.current) {const rect=normalizedRect(start.current,[e.clientX,e.clientY],e.currentTarget.getBoundingClientRect());const captureId=cropId.current;start.current=null;cropId.current=null;if(rect&&captureId){setDrag(rect);void crop(rect,captureId);}else{setDrag(null);if(captureId)onCropState(false,captureId);}return;}
          if(mode!=='text'||busy||error||!nearby)return;
          const selected=window.getSelection();
          if(!selected?.rangeCount||selected.isCollapsed){
            if(downPos&&highlights.length>0&&onInspectHighlight&&surface.current&&!(e.target instanceof Element&&e.target.closest('button,a'))){
              const moved=Math.hypot(e.clientX-downPos[0],e.clientY-downPos[1]);
              if(moved<5){
                const box=surface.current.getBoundingClientRect();
                if(box.width>0&&box.height>0){
                  const hit=hitTestHighlights(highlights,(e.clientX-box.left)/box.width,(e.clientY-box.top)/box.height);
                  if(hit)onInspectHighlight(hit);
                }
              }
            }
            return;
          }
          if(e.pointerType==='mouse'&&e.button===0&&!e.shiftKey&&text.current)snapTextSelection(selected,text.current,e.target,e.clientX,e.clientY,anchor);
        }}>
        {nearby&&<>
          <canvas ref={canvas} hidden={kind!=='pdf'||busy}/>
          <div ref={text} data-selection-page={current} className={kind==='pdf'?'textLayer':'slideLayer'} style={{visibility:busy?'hidden':'visible'}}/>
        </>}
        {annotationsVisible(renderState)&&highlights.length>0&&onInspectHighlight&&(
          <PageHighlightLayer
            highlights={highlights}
            activeHighlightId={activeHighlightId}
            focusHighlightId={jumpRequest?.highlightId}
            onInspectHighlight={onInspectHighlight}
            onContextHighlight={onPageContextMenu ? (h, x, y) => onPageContextMenu({ kind: 'highlight', x, y, highlight: h }) : undefined}
          />
        )}
        {jumpRequest && annotationsVisible(renderState) && (
          <JumpSpotlight key={jumpRequest.sequence} request={jumpRequest} onEnd={onJumpEnd} />
        )}
        {nearby&&renderState==='loading'&&<div className="reader-page-status" role="status">{t("正在渲染第 {0} 页…", { 0: current })}</div>}
        {nearby&&renderState==='empty-text'&&<div className="reader-page-status is-empty" role="status">{t("本页没有可选择的文字，可用文字阅读或框选图片。")}</div>}
        {error&&nearby&&<div className="reader-error" role="alert" title={error}>{/[一-鿿]/.test(error)?t(error):t("第 {0} 页渲染失败，请重试。", { 0: current })}<button type="button" onClick={()=>setAttempt(n=>n+1)}>{t("重试")}</button></div>}
        {(highlight&&annotationsVisible(renderState)) && <div className="reader-highlight" style={{left:`${highlight[0]*100}%`,top:`${highlight[1]*100}%`,width:`${highlight[2]*100}%`,height:`${highlight[3]*100}%`}}/>}
        {annotationsVisible(renderState)&&annotations.length===1&&(()=>{
          const annotation=annotations[0];
          const topPercent=annotation.rect?Math.min(86,Math.max(11,annotation.rect[1]*100)):11;
          return <button
            type="button"
            className="reader-page-annotation"
            key={annotation.id}
            title={annotation.label}
            aria-label={t("查看本页讨论：{0}", { 0: annotation.label })}
            style={{right:8,top:`${topPercent}%`}}
            onPointerDown={event=>event.stopPropagation()}
            onClick={event=>{event.stopPropagation();onOpenAnnotation?.(annotation.id,annotation.page);}}
          >
            <MessageSquare size={13} aria-hidden="true"/>
            <span className="reader-page-annotation-count">1</span>
            <span className="reader-page-annotation-tip" aria-hidden="true">{annotation.label}</span>
          </button>;
        })()}
        {annotationsVisible(renderState)&&annotations.length>1&&<details className="reader-page-annotation-group" style={{right:8,top:'11%'}} onPointerDown={event=>event.stopPropagation()}>
          <summary className="reader-page-annotation" title={t("本页讨论 · {0}", { 0: annotations.length })} aria-label={t("本页讨论 · {0}", { 0: annotations.length })}>
            <MessageSquare size={13} aria-hidden="true"/>
            <span className="reader-page-annotation-count">{annotations.length}</span>
          </summary>
          <div className="reader-page-annotation-popover" role="menu" aria-label={t("本页讨论列表")}>
            {annotations.map(annotation=><button
              type="button"
              key={annotation.id}
              className="reader-page-annotation-item"
              title={annotation.label}
              onClick={event=>{
                const details=event.currentTarget.closest('details');
                if(details)details.open=false;
                onOpenAnnotation?.(annotation.id,annotation.page);
              }}
            >
              <MessageSquare size={12} aria-hidden="true"/>
              <span className="reader-page-annotation-label">{annotation.label}</span>
            </button>)}
          </div>
        </details>}
      </div>;
}

function TextReading({pdf,page,count,onExit}:{pdf:PdfDocument;page:number;count:number;onExit:()=>void}){
  const { t } = useLocale();
  const [state,setState]=useState<{status:'loading'|'error'|'ready';text:string;error:string}>({status:'loading',text:'',error:''});
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let stopped=false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset status for this page's text extraction.
    setState({status:'loading',text:'',error:''});
    (async()=>{
      const p=await pdf.getPage(page);
      const content=await p.getTextContent();
      if(stopped)return;
      setState({status:'ready',text:layoutPdfText(content.items as PdfTextItem[]),error:''});
    })().catch((e:unknown)=>{if(!stopped)setState({status:'error',text:'',error:e instanceof Error?e.message:'无法读取本页文字'});});
    return ()=>{stopped=true;};
  },[pdf,page,attempt]);
  const sparse=state.status==='ready'&&isSparseText(state.text);
  return <div className="reader-text-reading" role="region" aria-label={t("第 {0} 页文字阅读", { 0: page })}>
    <div className="reader-text-heading">
      <span>{t("第 {0} 页 · 文字阅读", { 0: page })}</span>
      <span className="reader-text-total">{t("共 {0} 页", { 0: count })}</span>
      <button type="button" onClick={onExit}>{t("查看原文图像")}</button>
    </div>
    {state.status==='loading'&&<div className="reader-text-status" role="status">{t("正在读取第 {0} 页文字…", { 0: page })}</div>}
    {state.status==='error'&&<div className="reader-text-status is-error" role="alert">{t(state.error)}<button type="button" onClick={()=>setAttempt(n=>n+1)}>{t("重试")}</button><button type="button" onClick={onExit}>{t("查看原文图像")}</button></div>}
    {state.status==='ready'&&(sparse
      ? <div className="reader-text-status" role="status">{t("本页没有足够的可提取文字（可能是扫描页或纯图表）。")}<button type="button" onClick={onExit}>{t("查看原文图像")}</button></div>
      : <>
          <p className="reader-text-note">{t("仅展示可提取文字，查看图表或公式请点「查看原文图像」。")}</p>
          <div className="reader-text-body" data-selection-page={page}>{state.text}</div>
        </>)}
  </div>;
}
