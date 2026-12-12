'use client';

import { useLocale } from './LocaleProvider';
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, BookOpen, ChevronRight, CircleCheck, Download, FileText, FolderOpen, History, Layers, MessageSquareText, MoreHorizontal, Network, NotebookPen, PencilLine, Plus, Quote, RotateCcw, Search, Target, X } from 'lucide-react';
import type { Discussion, StudyDoc } from '../lib/workspace-model';
import type { StudyNote } from '../lib/notebook-model';
import { noteExcerpt, noteNumber } from '../lib/notebook-model';
import { buildReview, type ReviewDocument, type ReviewEntry } from '../lib/review-model';
import { docTitle, searchStudy, type StudySearchResult } from '../lib/study-search';
import { bandLabels, computeProjectDiagnostics, computeTopicDiagnostics, errorTypeLabels, evidencePageLabel, stageLabels, type MasteryBand, type ProjectMemoryView, type TopicCard, type TopicDiagnostics } from '../lib/learning-memory';
import './study-home.css';
import { readProgress, subscribeReadingProgress } from './reading-progress';
import PaperLeaves from './PaperLeaves';
import { useTheme } from './ThemeProvider';
import { translate, type Locale } from '../lib/i18n';
import { useIsMobile } from '../hooks/use-mobile';
import { prefetchDocumentBytes } from '../lib/document-cache';
const warmReaderDoc = (doc: StudyDoc) => {
  void import('./ReaderBoundary');
  if (doc.id !== 'sample') prefetchDocumentBytes(`/api/study/docs/${doc.id}/file`);
};
import { m, useReducedMotion } from 'motion/react';
import MarkdownAnswer from './MarkdownAnswer';
import FlashcardSession from './FlashcardSession';
import MotionProvider from './MotionProvider';
import PointerSpotlight from './PointerSpotlight';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import { SPRING_GENTLE, resolveMotionTransition } from '../lib/motion-tokens';
import { buildFlashcards, indexFlashcardTopics, loadFlashcardStore, mergeRemoteSchedules, migrateLegacyFlashcardSchedules, type CourseTopicCard } from '../lib/flashcards-model';
import { getClientLogicalNow } from '../lib/dev-clock';
import type { HybridCardSchedule } from '../lib/v3-contract';
import TactileButton from './TactileButton';

export const OPEN_COMMAND_PALETTE_EVENT = 'pagewise:open-command-palette';

export type StudyHomeProps = {
  accountKey?: string;
  onFeedbackError?: (message:string) => void;
  onOpenDigest?: () => void;
  onOpenCommandPalette?: () => void;
  onProjectChange?: (project:string|null) => void;
  clockOffset?: number;
  docs: StudyDoc[];
  savedProjects?: string[];
  onCreateProject: (name:string) => Promise<string>;
  onManageProject: (action:'rename'|'delete',project:string,target?:string) => Promise<void>;
  threads?: Discussion[];
  notes?: StudyNote[];
  onOpenDoc: (doc: StudyDoc, page?: number, threadId?: string) => void;
  onViewSource?: (doc: StudyDoc, page: number, threadId?: string, highlightId?: string) => void;
  onOpenNote?: (noteId:string) => void;
  onPractice?: (doc:StudyDoc, threadId:string, round?:{page:number;question:string}) => void;
  onDrillWeakness?: (card: TopicCard) => void;
  onMarkTopicMastered?: (course: string, topicKey: string, mastered: boolean) => Promise<void>;
  loadMemory?: (project:string) => Promise<ProjectMemoryView>;
  memoryViews?: Record<string, ProjectMemoryView>;
  onMoveDoc: (doc: StudyDoc) => void;
  onPinDoc: (doc: StudyDoc) => void;
  onRemoveDoc: (doc: StudyDoc) => void;
  active: boolean;
  backgroundPaused: boolean;
  onImport: (course?: string) => void;
  onSample?: () => void;
  onOpenMemory?: (project:string) => void;
  onOpenNotebook?: (project?:string) => void;
  onOpenNetwork?: (project?:string) => void;
  onExportGuide?: (project?: string | null) => void;
  surfaceRequest?: { version: number; surface: 'library' | 'review'; reviewMode?: 'flashcards' | 'list'; project?: string | null };
  loading?: boolean;
  error?: string;
};

function dateLabel(value?: number, locale: Locale = 'zh-CN') {
  return value && Number.isFinite(value) ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(value) : translate(locale, '尚未阅读');
}
const title = (doc: StudyDoc) => docTitle(doc);

const BAND_PRIORITY: Record<MasteryBand, number> = {
  weak: 0,
  shaky: 1,
  developing: 2,
  mastered: 4,
};

export type PrioritizedReviewItem = {
  doc: StudyDoc;
  entry: ReviewEntry;
  card?: TopicCard;
  diagnostics?: TopicDiagnostics;
};

function matchTopicCardForEntry(
  entry: ReviewEntry,
  cards: readonly TopicCard[],
): { card: TopicCard; diagnostics: TopicDiagnostics } | null {
  let best: { card: TopicCard; diagnostics: TopicDiagnostics; rank: number } | null = null;
  for (const card of cards) {
    const linked = card.evidence.some(ev => ev.threadId === entry.threadId);
    if (!linked) continue;
    const diagnostics = card.diagnostics ?? computeTopicDiagnostics(card.evidence, card.stage === 'mastered');
    const rank = BAND_PRIORITY[diagnostics.band];
    if (
      !best
      || rank < best.rank
      || (rank === best.rank && diagnostics.weaknessScore > best.diagnostics.weaknessScore)
    ) {
      best = { card, diagnostics, rank };
    }
  }
  return best ? { card: best.card, diagnostics: best.diagnostics } : null;
}

export function prioritizeReviewEntries(
  reviewDocs: readonly ReviewDocument[],
  cards: readonly TopicCard[],
  cardsByCourse?: ReadonlyMap<string, readonly TopicCard[]>,
): { active: PrioritizedReviewItem[]; mastered: PrioritizedReviewItem[] } {
  const items: Array<PrioritizedReviewItem & { index: number }> = [];
  let index = 0;
  for (const { doc, entries } of reviewDocs) {
    for (const entry of entries) {
      const matched = matchTopicCardForEntry(entry, cardsByCourse ? cardsByCourse.get(doc.course) ?? [] : cards);
      items.push({
        doc,
        entry,
        ...(matched ? { card: matched.card, diagnostics: matched.diagnostics } : {}),
        index: index++,
      });
    }
  }
  const active: Array<PrioritizedReviewItem & { index: number }> = [];
  const mastered: Array<PrioritizedReviewItem & { index: number }> = [];
  for (const item of items) {
    if (item.diagnostics?.band === 'mastered' || item.card?.stage === 'mastered') mastered.push(item);
    else active.push(item);
  }
  active.sort((a, b) => {
    const rankA = a.diagnostics ? BAND_PRIORITY[a.diagnostics.band] : 3;
    const rankB = b.diagnostics ? BAND_PRIORITY[b.diagnostics.band] : 3;
    if (rankA !== rankB) return rankA - rankB;
    const weakA = a.diagnostics?.weaknessScore ?? -1;
    const weakB = b.diagnostics?.weaknessScore ?? -1;
    if (weakA !== weakB) return weakB - weakA;
    const dueA = a.diagnostics?.dueForReview ? 1 : 0;
    const dueB = b.diagnostics?.dueForReview ? 1 : 0;
    if (dueA !== dueB) return dueB - dueA;
    return a.index - b.index;
  });
  return {
    active: active.map(item => ({ doc: item.doc, entry: item.entry, ...(item.card ? { card: item.card } : {}), ...(item.diagnostics ? { diagnostics: item.diagnostics } : {}) })),
    mastered: mastered.map(item => ({ doc: item.doc, entry: item.entry, ...(item.card ? { card: item.card } : {}), ...(item.diagnostics ? { diagnostics: item.diagnostics } : {}) })),
  };
}

function Highlight({text, term}:{text:string; term:string}) {
  const index = term ? text.toLocaleLowerCase().indexOf(term.toLocaleLowerCase()) : -1;
  if (index < 0) return <>{text}</>;
  return <>{text.slice(0, index)}<mark>{text.slice(index, index + term.length)}</mark>{text.slice(index + term.length)}</>;
}

const resultIcons = {
  project: FolderOpen, doc: FileText, question: MessageSquareText,
  answer: BookOpen, excerpt: Quote, note: NotebookPen,
} as const;

function RecallAnswer({answer, sourcePages, onViewPage}: {answer:string; sourcePages:number[]; onViewPage:(page:number)=>void}) {
  const {t} = useLocale();
  const [revealed, setRevealed] = useState(false);
  const answerId = useId();
  const pageButtons = revealed && sourcePages.map(page =>
    <button type="button" key={page} onClick={()=>onViewPage(page)}>{t("第 {0} 页", {0:page})}</button>
  );
  return <div className="sh-recall">
    <button type="button" className="sh-reveal" aria-expanded={revealed} aria-controls={answerId}
      onClick={() => setRevealed(value => !value)}>
      <ChevronRight size={15} aria-hidden="true"/>{revealed ? t("收起讲解") : t("回想后查看讲解")}
    </button>
    <div id={answerId} className="sh-explanation" hidden={!revealed}>
      {revealed && <>
        <MarkdownAnswer content={answer}/>
        {sourcePages.length > 6 ? <details className="sh-recall-sources">
          <summary>{t("本轮引用（{count} 页）", {count:sourcePages.length})}</summary>
          <div className="sh-review-actions">{pageButtons}</div>
        </details> : sourcePages.length > 0 && <div className="sh-review-actions">
          <span className="sh-review-meta">{t("本轮引用")}</span>{pageButtons}
        </div>}
      </>}
    </div>
  </div>;
}

export type StudyResumeCardProps = {
  doc: StudyDoc;
  page?: number;
  showCourse: boolean;
  onWarm: () => void;
  onOpen: () => void;
};

export function StudyResumeCard({ doc, page, showCourse, onWarm, onOpen }: StudyResumeCardProps) {
  const { t } = useLocale();
  return (
    <section className="sh-resume" aria-labelledby="sh-resume-title">
      <PointerSpotlight />
      <div className="sh-resume-body">
        <div className="sh-resume-label">
          <History size={15} aria-hidden="true" />
          {t('继续学习')}
        </div>
        <h2 id="sh-resume-title">{title(doc)}</h2>
        <p className="sh-resume-date">
          {[showCourse && doc.course, t('上次读到第 {0} 页', { 0: page })].filter(Boolean).join(' · ')}
        </p>
      </div>
      <button
        type="button"
        className="sh-resume-button"
        onMouseEnter={onWarm}
        onFocus={onWarm}
        onClick={onOpen}
      >
        {t('继续阅读')}
      </button>
    </section>
  );
}

const WIDE_DESKTOP_QUERY = '(min-width: 1024px)';

function subscribeWideDesktop(onStoreChange: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(WIDE_DESKTOP_QUERY);
  media.addEventListener('change', onStoreChange);
  return () => media.removeEventListener('change', onStoreChange);
}

function getWideDesktopSnapshot() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(WIDE_DESKTOP_QUERY).matches;
}

function StudyHomeContent({ accountKey = '', onFeedbackError, onOpenCommandPalette, onProjectChange, clockOffset, docs, savedProjects = [], onCreateProject, onManageProject, onMoveDoc, onPinDoc, onRemoveDoc, active, backgroundPaused, threads = [], notes = [], onOpenDoc, onViewSource = onOpenDoc, onOpenNote, onPractice, onDrillWeakness, onMarkTopicMastered, loadMemory, memoryViews, onImport, onSample, onOpenMemory, onOpenNotebook, onOpenNetwork, onExportGuide, surfaceRequest, loading = false, error }: StudyHomeProps) {
  const { t, locale } = useLocale();
  const { resolved } = useTheme();
  const reduced = Boolean(useReducedMotion());
  const surfaceTransition = resolveMotionTransition(SPRING_GENTLE, reduced);
  const hasUploadedDoc = docs.some(doc => doc.kind === 'pdf' || doc.kind === 'pptx');
  const samplePreference = 'pagewise:hide-sample:' + accountKey;
  const [sampleDismissed, setSampleDismissed] = useState(false);
  const storedSampleHidden = useSyncExternalStore(onChange => {
    window.addEventListener('storage', onChange);
    window.addEventListener('pagewise:hide-sample', onChange);
    return () => {
      window.removeEventListener('storage', onChange);
      window.removeEventListener('pagewise:hide-sample', onChange);
    };
  }, () => {
    try { return localStorage.getItem(samplePreference) === '1'; } catch { return false; }
  }, () => false);
  useEffect(() => {
    if (!hasUploadedDoc) return;
    try {
      if (localStorage.getItem(samplePreference) !== '1') {
        localStorage.setItem(samplePreference, '1');
        window.dispatchEvent(new Event('pagewise:hide-sample'));
      }
    } catch { /* Ignore storage errors. */ }
  }, [hasUploadedDoc, samplePreference]);
  const sampleHidden = sampleDismissed || storedSampleHidden || hasUploadedDoc;
  const importButton = useRef<HTMLButtonElement>(null);
  const canHoistImportRef = useRef(false);
  const restoreImportFocusRef = useRef(false);
  const subscribeWideDesktopPreservingFocus = useCallback((onStoreChange: () => void) => {
    return subscribeWideDesktop(() => {
      if (canHoistImportRef.current && importButton.current && document.activeElement === importButton.current) {
        restoreImportFocusRef.current = true;
      }
      onStoreChange();
    });
  }, []);
  const isWideDesktop = useSyncExternalStore(subscribeWideDesktopPreservingFocus, getWideDesktopSnapshot, () => false);
  const [query, setQuery] = useState('');
  const [project, setProject] = useState<string | null>(null);
  const [surface, setSurface] = useState<'library' | 'review'>('library');
  const [reviewMode, setReviewMode] = useState<'flashcards' | 'list'>('flashcards');
  const [surfaceSwitched, setSurfaceSwitched] = useState(false);
  const [reviewModeSwitched, setReviewModeSwitched] = useState(false);
  const [showAllRecent, setShowAllRecent] = useState(false);
  const [lastSurfaceReq, setLastSurfaceReq] = useState(surfaceRequest?.version ?? 0);
  if (surfaceRequest && surfaceRequest.version !== lastSurfaceReq) {
    setLastSurfaceReq(surfaceRequest.version);
    if (surfaceRequest.surface !== surface) {
      setSurfaceSwitched(true);
      setReviewModeSwitched(false);
    } else if (surfaceRequest.reviewMode && surfaceRequest.reviewMode !== reviewMode) {
      setReviewModeSwitched(true);
    }
    setSurface(surfaceRequest.surface);
    if (surfaceRequest.reviewMode) setReviewMode(surfaceRequest.reviewMode);
    if (surfaceRequest.project !== undefined) setProject(surfaceRequest.project);
  }
  function selectSurface(next: 'library' | 'review') {
    if (next !== surface) {
      setSurfaceSwitched(true);
      setReviewModeSwitched(false);
      setSurface(next);
    }
  }
  function selectReviewMode(next: 'flashcards' | 'list') {
    if (next !== reviewMode) {
      setReviewModeSwitched(true);
      setReviewMode(next);
    }
  }
  const [mobileProjects, setMobileProjects] = useState(false);
  const isMobile = useIsMobile();
  const projectDialog = useRef<HTMLDialogElement>(null);
  const projectTrigger=useRef<HTMLButtonElement>(null);
  const projectClose=useRef<HTMLButtonElement>(null);
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const [reviewSort, setReviewSort] = useState<'weakness' | 'document'>('weakness');
  const [markingTopic, setMarkingTopic] = useState<string | null>(null);
  const searchId = useId();
  const viewsGroupId = useId();
  const reviewModeGroupId = useId();
  const docSortGroupId = useId();
  const reviewSortGroupId = useId();
  const navGroupId = useId();
  const searchDialog=useRef<HTMLDialogElement>(null);
  const searchButton=useRef<HTMLButtonElement>(null);
  const searchInput=useRef<HTMLInputElement>(null);
  const returningToSearch=useRef(false);
  const [searching,setSearching]=useState(false);
  const [searchAll,setSearchAll]=useState(false);
  const [composing,setComposing]=useState(false);
  const [name,setName]=useState('');
  const [creating,setCreating]=useState(false);
  const [createError,setCreateError]=useState('');
  const createDialog=useRef<HTMLDialogElement>(null);
  const nameId=useId();
  const projects = useMemo(
    () => [...new Set([...docs.map(doc => doc.course), ...savedProjects])],
    [docs, savedProjects],
  );

  async function create(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!name.trim()||creating)return;
    setCreating(true);
    setCreateError('');
    try{
      const created=await onCreateProject(name.trim());
      setProject(created);
      setQuery('');
      createDialog.current?.close();
      closeProjects();
    }catch(error){
      setCreateError(error instanceof Error?error.message:'创建项目失败，请重试。');
    }finally{
      setCreating(false);
    }
  }
  const [manage,setManage]=useState<{action:'rename'|'delete';project:string}|null>(null);
  const [destination,setDestination]=useState('');
  const manageDialog=useRef<HTMLDialogElement>(null);
  const manageId=useId();
  useEffect(()=>{if(manage&&!manageDialog.current?.open)manageDialog.current?.showModal();},[manage]);
  const fileCount=manage?docs.filter(doc=>doc.course===manage.project).length:0;

  function openManage(action:'rename'|'delete',projectName:string,event:React.MouseEvent<HTMLButtonElement>){
    event.currentTarget.closest('details')?.removeAttribute('open');
    setManage({action,project:projectName});
    setDestination(action==='rename'?projectName:'');
    setCreateError('');
  }

  async function saveManage(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!manage||creating)return;
    const target=destination.trim();
    if((manage.action==='rename'||fileCount>0)&&(!target||target===manage.project))return;
    setCreating(true);
    setCreateError('');
    try{
      await onManageProject(manage.action,manage.project,target||undefined);
      setProject(previous=>previous===manage.project?(target||null):previous);
      setQuery('');
      manageDialog.current?.close();
      closeProjects();
    }catch(error){
      setCreateError(error instanceof Error?error.message:'项目更新失败，请重试。');
    }finally{
      setCreating(false);
    }
  }

  const activeProject = project !== null && projects.includes(project) ? project : null;
  const search = query.trim().toLocaleLowerCase();
  const ordered = useMemo(() => [...docs].sort((a, b) => (b.visited || 0) - (a.visited || 0) || a.name.localeCompare(b.name, locale)), [docs, locale]);
  const checkpointState=useSyncExternalStore(subscribeReadingProgress,()=>ordered.flatMap(doc=>{
    const progress=readProgress(doc.id);
    return progress?[`${doc.id}:${progress.page}`]:[];
  }).join('|'),()=> '');
  const checkpoints=new Map(checkpointState.split('|').filter(Boolean).map(entry=>{
    const separator=entry.lastIndexOf(':');
    return [entry.slice(0,separator),Number(entry.slice(separator+1))] as const;
  }));
  useEffect(()=>onProjectChange?.(activeProject),[activeProject,onProjectChange]);
  const visible = ordered.filter(doc=>activeProject===null||doc.course===activeProject);
  const recent = visible.find(doc=>checkpoints.has(doc.id));
  const searchScope=searchAll?null:activeProject;
  const searchGroups = useMemo(() => search
    ? searchStudy({docs: ordered, threads, notes, query, project: searchScope ?? '', locale})
    : [], [ordered, threads, notes, search, searchScope, query, locale]);
  const hasSavedSample = docs.some(doc => doc.name === '采样与混叠.pdf' && doc.kind === 'pdf' && doc.course === '信号与系统');
  const sampleMatches = onSample && !hasSavedSample && searchScope === null && search && [t('示例讲义'), t('采样与混叠')]
    .some(label => label.toLocaleLowerCase().includes(search));
  const recentDocs = showAllRecent ? ordered : ordered.slice(0, 5);
  const sortedVisible = sort === 'name'
    ? [...visible].sort((a, b) => a.name.localeCompare(b.name, locale, { numeric: true, sensitivity: 'base' }) || a.id.localeCompare(b.id))
    : [...visible].sort((a,b)=>Number(b.pinned??false)-Number(a.pinned??false));

  const review = useMemo(()=>buildReview({docs:ordered, threads, notes, project:activeProject}), [ordered, threads, notes, activeProject]);
  const [memoryTick,setMemoryTick]=useState(0);
  const [memoryResult,setMemoryResult]=useState<{course:string; request:number; view?:ProjectMemoryView; error?:string}|null>(null);
  const cachedProjectMemory = activeProject ? memoryViews?.[activeProject] : undefined;
  const hasSharedMemory = !!memoryViews;
  const memoryProject = active && loadMemory && activeProject && !cachedProjectMemory ? activeProject : null;
  const memory = memoryResult?.course === activeProject && memoryResult?.request === memoryTick ? memoryResult : null;
  const effectiveProjectMemory = memoryViews ? cachedProjectMemory : memory?.view;
  const memoryError = effectiveProjectMemory ? undefined : memory?.error;
  const memoryLoading = surface === 'review' && !!memoryProject && !effectiveProjectMemory && !memoryError;
  useEffect(() => {
    if (!memoryProject || !loadMemory) return;
    let current = true;
    loadMemory(memoryProject)
      .then(view => {
        if (current && !hasSharedMemory) setMemoryResult({ course: memoryProject, request: memoryTick, view });
      })
      .catch(reason => {
        if (current) setMemoryResult({
          course: memoryProject,
          request: memoryTick,
          error: reason instanceof Error ? reason.message : '主题暂时无法读取。',
        });
      });
    return () => { current = false; };
  }, [memoryProject, loadMemory, memoryTick, hasSharedMemory]);

  const inFlightCourses = useRef(new Set<string>());
  const [failedPreloads, setFailedPreloads] = useState<ReadonlySet<string>>(() => new Set());
  const flashcardsVisible = active && surface === 'review' && reviewMode === 'flashcards';
  const preloadEnabled = active && (activeProject === null || flashcardsVisible);
  useEffect(() => {
    if (!preloadEnabled || !loadMemory || !memoryViews) return;
    const inFlight = inFlightCourses.current;
    const missing = projects
      .filter(course => course && course !== activeProject && !Object.hasOwn(memoryViews, course)
        && !inFlight.has(course) && !failedPreloads.has(course))
      .slice(0, Math.max(0, 8 - inFlight.size));
    for (const course of missing) {
      inFlight.add(course);
      const settle = (failed: boolean) => {
        inFlight.delete(course);
        setFailedPreloads(previous => {
          const next = new Set(previous);
          if (failed) next.add(course);
          else next.delete(course);
          return next;
        });
      };
      void loadMemory(course).then(() => settle(false), () => settle(true));
    }
  }, [preloadEnabled, activeProject, loadMemory, projects, memoryViews, failedPreloads]);

  useEffect(() => {
    if (!memoryViews || ![...failedPreloads].some(course => Object.hasOwn(memoryViews, course))) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- A course may also be loaded by the export dialog.
    setFailedPreloads(previous => new Set([...previous].filter(course => !Object.hasOwn(memoryViews, course))));
  }, [memoryViews, failedPreloads]);

  const preloadError = preloadEnabled && projects.some(course => course !== activeProject
    && failedPreloads.has(course) && !memoryViews?.[course]);
  const topicCatalogLoaded = !!memoryViews && projects.every(course => Object.hasOwn(memoryViews, course));
  const topicCatalog = useMemo<CourseTopicCard[]>(() => {
    if (!memoryViews) {
      return activeProject ? (effectiveProjectMemory?.cards ?? []).map(card => ({ course: activeProject, card })) : [];
    }
    return projects.flatMap(course => (memoryViews[course]?.cards ?? []).map(card => ({ course, card })));
  }, [activeProject, effectiveProjectMemory, memoryViews, projects]);

  const homeWeaknessSummary = useMemo(() => {
    const scopedTopics = activeProject === null ? topicCatalog : topicCatalog.filter(({ course }) => course === activeProject);
    const byKey = new Map(scopedTopics.map(({ course, card }) => [`${course}::${card.key}`, card]));
    const cards = [...byKey.values()];
    if (!cards.length) return null;
    const diagnostics = computeProjectDiagnostics([...byKey].map(([key, card]) => ({ ...card, key })));
    const attentionCount = diagnostics.weakCount + diagnostics.shakyCount;
    if (attentionCount === 0 && diagnostics.dueCount === 0) return null;
    const topWeak = diagnostics.topWeaknesses[0];
    const topCard = (topWeak ? byKey.get(topWeak.topicKey) : undefined)
      ?? cards.find(card => {
        const diag = card.diagnostics ?? computeTopicDiagnostics(card.evidence, card.stage === 'mastered');
        return diag.dueForReview && card.stage !== 'mastered';
      })
      ?? cards.find(card => card.stage !== 'mastered');
    if (!topCard) return null;
    const totalCards = cards.length;
    const masteryPct = totalCards > 0 ? Math.round((diagnostics.masteredCount / totalCards) * 100) : 0;
    return { diagnostics, attentionCount, totalCards, masteryPct, topWeak, topCard };
  }, [activeProject, topicCatalog]);

  function openSearchResult(doc:StudyDoc,page?:number,threadId?:string){
    searchDialog.current?.close();
    onOpenDoc(doc,page,threadId);
  }
  function openNoteResult(note:StudyNote,docId?:string,page?:number,threadId?:string){
    if(onOpenNote){searchDialog.current?.close();onOpenNote(note.id);return;}
    const doc=ordered.find(item=>item.id===docId);
    if(doc)openSearchResult(doc,page,threadId);
  }
  function openSearchHit(result:StudySearchResult){
    if(result.kind==='project'){setProject(result.title);selectSurface('library');searchDialog.current?.close();return;}
    const doc=ordered.find(item=>item.id===result.docId);
    if(result.kind==='note'){
      const note=notes.find(item=>item.id===result.noteId);
      if(note)openNoteResult(note,result.docId,result.page,result.threadId);
      return;
    }
    if(doc)openSearchResult(doc,result.page,result.threadId);
  }
  function openReviewNote(note:StudyNote,docId?:string,page?:number,threadId?:string){
    if(onOpenNote){onOpenNote(note.id);return;}
    const doc=ordered.find(item=>item.id===docId);
    if(doc)onOpenDoc(doc,page,threadId);
    else onOpenNotebook?.(activeProject??undefined);
  }
  function openProjects(){
    if (!projectDialog.current || projectDialog.current.open) return;
    projectDialog.current.showModal();
    projectClose.current?.focus();
    setMobileProjects(true);
  }
  function closeProjects(){projectDialog.current?.close();}
  useEffect(()=>{
    if(!active || !isMobile) projectDialog.current?.close();
  },[active,isMobile]);

  useEffect(()=>{
    if(!active)return;
    const open=()=>{
      const dialog=searchDialog.current;
      if(dialog&&!dialog.open){dialog.showModal();searchInput.current?.focus();setSearching(true);}
    };
    if(returningToSearch.current){returningToSearch.current=false;open();}
  },[active]);

  useEffect(()=>{
    if(!searching)return;
    function onEscape(event:KeyboardEvent){
      if(event.key==='Escape'&&!event.isComposing&&searchDialog.current?.open){
        event.preventDefault();
        searchDialog.current.close();
      }
    }
    window.addEventListener('keydown',onEscape,true);
    return ()=>window.removeEventListener('keydown',onEscape,true);
  },[searching]);

  const {documents:reviewDocs, notes:reviewNotes} = review;
  const [queue,setQueue] = useState<{now:number; schedules:HybridCardSchedule[]; offline:boolean}>();
  useEffect(()=>{
    if (!active || surface !== 'library') return;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch('/api/study/review/fsrs',{cache:'no-store',signal:controller.signal});
        if (!response.ok) throw new Error('Review sync failed');
        const {schedules,now} = await response.json() as {schedules:HybridCardSchedule[];now:number};
        if (!controller.signal.aborted) setQueue({schedules,now,offline:false});
      } catch {
        if (!controller.signal.aborted) setQueue({schedules:[],now:getClientLogicalNow(),offline:true});
      }
    };
    void refresh();
    window.addEventListener('focus',refresh);
    return ()=>{controller.abort();window.removeEventListener('focus',refresh);};
  },[accountKey,active,surface,clockOffset]);
  const due = useMemo(()=>{
    if (!queue) return;
    const {now,schedules} = queue;
    const topicIndex = indexFlashcardTopics(topicCatalog,now);
    const merged = mergeRemoteSchedules(loadFlashcardStore(accountKey,now),schedules);
    const store = topicCatalogLoaded ? migrateLegacyFlashcardSchedules(merged,topicIndex.legacyIds) : merged;
    return buildFlashcards({reviewDocs,notes,topicIndex,store,project:activeProject,now}).filter(card=>card.due).length;
  },[queue,topicCatalog,topicCatalogLoaded,accountKey,reviewDocs,notes,activeProject]);
  const cardsByCourse = useMemo(() => {
    const groups = new Map<string, TopicCard[]>();
    for (const { course, card } of topicCatalog) {
      const cards = groups.get(course) ?? [];
      cards.push(card);
      groups.set(course, cards);
    }
    return groups;
  }, [topicCatalog]);
  const reviewCards = activeProject === null ? [] : cardsByCourse.get(activeProject) ?? [];
  const hasWeaknessData = activeProject === null ? topicCatalog.length > 0 : reviewCards.length > 0;
  const effectiveReviewSort = hasWeaknessData ? reviewSort : 'document';
  const prioritizedReview = useMemo(
    () => prioritizeReviewEntries(reviewDocs, [], cardsByCourse),
    [reviewDocs, cardsByCourse],
  );
  const reviewEmpty = !reviewDocs.length && !reviewNotes.length && !hasWeaknessData;

  const [masteryError, setMasteryError] = useState(false);
  async function toggleTopicMastery(course: string, card: TopicCard, mastered: boolean) {
    if (!onMarkTopicMastered || markingTopic) return;
    setMarkingTopic(`${course}::${card.key}`);
    setMasteryError(false);
    try {
      await onMarkTopicMastered(course, card.key, mastered);
      if (!memoryViews) setMemoryTick(value => value + 1);
    } catch {
      setMasteryError(true);
    } finally {
      setMarkingTopic(null);
    }
  }

  function triggerWeaknessDrill(card: TopicCard) {
    if (onDrillWeakness) {
      onDrillWeakness(card);
      return;
    }
    const evidence = card.evidence.find(source => source.kind === 'gap') ?? card.evidence[0];
    const thread = evidence ? threads.find(item => item.id === evidence.threadId) : undefined;
    const doc = thread ? ordered.find(item => item.id === thread.docId) : undefined;
    if (doc && evidence && onPractice) {
      onPractice(doc, evidence.threadId);
      return;
    }
    if (activeProject && onOpenMemory) onOpenMemory(activeProject);
  }

  const weaknessBanner = homeWeaknessSummary && <section className="sh-weakness-banner" aria-label={t("薄弱点诊断")}>
    <PointerSpotlight />
    <div className="sh-weakness-main">
      <div className="sh-weakness-gauge" aria-hidden="true">
        <svg viewBox="0 0 44 44" width="44" height="44">
          <circle className="sh-gauge-track" cx="22" cy="22" r="17" />
          <circle
            className="sh-gauge-fill"
            cx="22"
            cy="22"
            r="17"
            strokeDasharray={`${Math.round((homeWeaknessSummary.masteryPct / 100) * 106.81)} 106.81`}
          />
        </svg>
        <span>{homeWeaknessSummary.masteryPct}%</span>
      </div>
      <div className="sh-weakness-body">
        <div className="sh-weakness-kicker">
          <AlertTriangle size={14} aria-hidden="true"/>
          <span>{t("薄弱点诊断")}</span>
          {homeWeaknessSummary.attentionCount > 0 && <small>{t("{0} 个待巩固", { 0: homeWeaknessSummary.attentionCount })}</small>}
          {homeWeaknessSummary.diagnostics.dueCount > 0 && <small>{t("{0} 项待复习", { 0: homeWeaknessSummary.diagnostics.dueCount })}</small>}
        </div>
        <strong>{homeWeaknessSummary.topCard.topic}</strong>
        {(homeWeaknessSummary.topWeak?.misconception || homeWeaknessSummary.topCard.evidence[0]?.detail) && (
          <p>{homeWeaknessSummary.topWeak?.misconception ?? homeWeaknessSummary.topCard.evidence[0]?.detail}</p>
        )}
      </div>
    </div>
    <div className="sh-weakness-actions">
      <button type="button" className="sh-weakness-drill" onClick={() => triggerWeaknessDrill(homeWeaknessSummary.topCard)}>
        <Target size={15} aria-hidden="true"/>{t("针对性巩固")}
      </button>
      {surface !== 'review' && <button type="button" className="sh-memory-link" onClick={() => selectSurface('review')}>{t("查看复习")}</button>}
    </div>
  </section>;

  const resumeCard = recent && (
    <StudyResumeCard
      doc={recent}
      page={checkpoints.get(recent.id)}
      showCourse={activeProject === null}
      onWarm={() => warmReaderDoc(recent)}
      onOpen={() => onOpenDoc(recent)}
    />
  );

  function renderReviewEntryItem(doc: StudyDoc, entry: ReviewEntry, showDocName: boolean, matched?: { card?: TopicCard; diagnostics?: TopicDiagnostics }) {
    const resolvedMatch = matched ?? matchTopicCardForEntry(entry, cardsByCourse.get(doc.course) ?? []) ?? undefined;
    const card = resolvedMatch?.card;
    const diag = resolvedMatch?.diagnostics;
    const isMastered = card?.stage === 'mastered' || diag?.band === 'mastered';
    return <li className="sh-review-entry" key={entry.key} data-band={diag?.band}>
      <button type="button" className="sh-review-page" onClick={()=>onViewSource(doc,entry.page,entry.threadId)}>
        {entry.threadStart ? t("讨论起点 · 第 {0} 页", {0:entry.page}) : t("第 {0} 页", {0:entry.page})}
      </button>
      <div className="sh-round">
        {(showDocName || (card && diag)) && <div className="sh-review-tags">
          {card && diag && <span className="sh-review-band" data-band={diag.band}>
            {t(bandLabels[diag.band])}{diag.latestErrorType && !isMastered ? ` · ${t(errorTypeLabels[diag.latestErrorType])}` : ''}
          </span>}
          {card && <span className="sh-review-topic-tag">{card.topic}</span>}
          {showDocName && <span className="sh-review-doc-tag">{title(doc)}</span>}
        </div>}
        <h3>{entry.question}</h3>
        {entry.answer ? <RecallAnswer answer={entry.answer} sourcePages={entry.sourcePages}
          onViewPage={page=>onViewSource(doc,page,entry.threadId)}/>
          : <span className="sh-review-meta">{t("还没有回答")}</span>}
        <div className="sh-review-actions">
          <button type="button" onClick={()=>onViewSource(doc,entry.page,entry.threadId)}><BookOpen size={14} aria-hidden="true"/>{t("回到原文")}</button>
          <button type="button" onClick={()=>onOpenDoc(doc,entry.page,entry.threadId)}><MessageSquareText size={14} aria-hidden="true"/>{t("查看讨论")}</button>
          {entry.answer && onPractice && <button type="button" onClick={()=>onPractice(doc,entry.threadId,{page:entry.page,question:entry.question})}><PencilLine size={14} aria-hidden="true"/>{t("自测")}</button>}
          {card && onMarkTopicMastered && <button type="button" className="sh-mastery-toggle" disabled={markingTopic===`${doc.course}::${card.key}`}
            onClick={()=>void toggleTopicMastery(doc.course,card,!isMastered)}>
            <CircleCheck size={14} aria-hidden="true"/>{isMastered ? t("移回待巩固") : t("标记已掌握")}
          </button>}
        </div>
      </div>
      {entry.noteIds.length>0&&<div className="sh-review-note-links">{entry.noteIds.map(id=>{
        const note=notes.find(item=>item.id===id);
        return note?<button type="button" key={id} onClick={()=>openReviewNote(note,doc.id,entry.page,entry.threadId)}>{noteNumber(note.number)} {note.title||t("未命名笔记")}</button>:null;
      })}</div>}
    </li>;
  }

  function reviewSurface(){
    if(reviewEmpty && !memoryLoading && !memoryError && !preloadError) return <div className="sh-review-empty">
      <h2>{t("还没有可复习的内容")}</h2>
      <p>{t("在讲义里提问，或把选区存入笔记。")}</p>
      <button type="button" onClick={()=>selectSurface('library')}>{t("项目资料")}</button>
      {activeProject && onOpenMemory && <button type="button" onClick={()=>onOpenMemory(activeProject)}>{t("复习主题")}</button>}
    </div>;
    return <div className="sh-review">
      {masteryError && <p className="sh-review-error" role="alert">{t('掌握状态同步失败，请重试')}</p>}
      {memoryError && <div className="sh-review-error" role="alert">
        <span>{t(memoryError)}</span>
        <button type="button" onClick={() => setMemoryTick(value => value + 1)}>{t('重新读取')}</button>
      </div>}
      <m.div
        key={reviewMode}
        className="sh-review-stage"
        initial={reduced || !reviewModeSwitched ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={surfaceTransition}
      >
      {reviewMode === 'flashcards' ? (
        <FlashcardSession
          key={activeProject ?? '__all__'}
          accountKey={accountKey}
          docs={ordered}
          reviewDocs={reviewDocs}
          notes={notes}
          topicCards={topicCatalog}
          topicCatalogLoaded={topicCatalogLoaded}
          active={flashcardsVisible}
          project={activeProject}
          onFeedbackError={onFeedbackError}
          onViewSource={onViewSource}
          onOpenNote={onOpenNote}
          onPractice={onPractice}
          onMarkTopicMastered={onMarkTopicMastered}
        />
      ) : <>
      {reviewDocs.length>0&&<section className="sh-review-docs" aria-labelledby="sh-review-docs-title">
        <div className="sh-document-toolbar">
          <h2 id="sh-review-docs-title">{effectiveReviewSort==='weakness'?t("薄弱优先复习"):t("按资料和页码")}</h2>
          {hasWeaknessData && (
            <SpringLayoutGroup id={reviewSortGroupId}>
              <div className="sh-segmented has-spring-pill" role="group" aria-label={t("复习排序方式")}>
                <button type="button" aria-pressed={effectiveReviewSort==='weakness'} onClick={()=>setReviewSort('weakness')}>
                  {effectiveReviewSort==='weakness' && <SpringPill layoutId={`${reviewSortGroupId}-pill`} className="sh-segmented-pill" />}
                  <span className="sh-pill-label">{t("薄弱优先")}</span>
                </button>
                <button type="button" aria-pressed={effectiveReviewSort==='document'} onClick={()=>setReviewSort('document')}>
                  {effectiveReviewSort==='document' && <SpringPill layoutId={`${reviewSortGroupId}-pill`} className="sh-segmented-pill" />}
                  <span className="sh-pill-label">{t("按资料和页码")}</span>
                </button>
              </div>
            </SpringLayoutGroup>
          )}
        </div>
        {effectiveReviewSort==='weakness' ? <>
          {prioritizedReview.active.length>0 && <ul className="sh-review-flat">
            {prioritizedReview.active.map(item=>renderReviewEntryItem(item.doc,item.entry,true,item))}
          </ul>}
          {prioritizedReview.mastered.length>0 && <details className="sh-review-mastered" open={prioritizedReview.active.length===0}>
            <summary>{t("已掌握的复习记录 ({0})", { 0: prioritizedReview.mastered.length })}</summary>
            <ul className="sh-review-flat">
              {prioritizedReview.mastered.map(item=>renderReviewEntryItem(item.doc,item.entry,true,item))}
            </ul>
          </details>}
        </> : reviewDocs.map(({doc,entries})=><article className="sh-review-doc" key={doc.id}>
          <header><button type="button" onClick={()=>onViewSource(doc,entries[0].page)}><FileText size={16} aria-hidden="true"/><strong>{title(doc)}</strong><small>{doc.course}</small></button></header>
          <ul>{entries.map(entry=>renderReviewEntryItem(doc,entry,false))}</ul>
        </article>)}
      </section>}
      {activeProject&&loadMemory&&<section className="sh-review-topics" aria-labelledby="sh-review-topics-title">
        <div className="sh-document-toolbar"><h2 id="sh-review-topics-title">{t("知识主题")}</h2>
          {onOpenMemory&&<button type="button" className="sh-memory-link" onClick={()=>onOpenMemory(activeProject)}>{t("在项目记忆中查看")}</button>}</div>
        {memoryLoading?<p className="sh-review-hint" role="status">{t("正在读取项目主题…")}</p>
          :memoryError?null
          :reviewCards.length>0?<ul className="sh-topic-list">{reviewCards.map(card=>{
            const diag=card.diagnostics??computeTopicDiagnostics(card.evidence,card.stage==='mastered');
            const evidence=card.evidence.find(source=>source.kind==='gap')??card.evidence[0];
            const thread=evidence?threads.find(item=>item.id===evidence.threadId):undefined;
            const doc=thread?ordered.find(item=>item.id===thread.docId):undefined;
            const isMastered=card.stage==='mastered';
            return <li key={card.key} data-stage={card.stage} data-band={diag.band}>
              <span className="sh-topic-stage">{t(card.diagnostics?bandLabels[diag.band]:stageLabels[card.stage])}</span>
              <strong>{card.topic}</strong>
              {evidence&&<small>{evidence.file} · {evidencePageLabel(evidence, locale)}</small>}
              <div className="sh-review-actions">
                {!isMastered&&(onDrillWeakness||(doc&&evidence&&onPractice))&&<button type="button" onClick={()=>triggerWeaknessDrill(card)}><Target size={14} aria-hidden="true"/>{t("针对性巩固")}</button>}
                {doc&&evidence&&<button type="button" onClick={()=>onViewSource(doc,evidence.page,evidence.threadId)}>{t("回到来源")}</button>}
                {onMarkTopicMastered&&<button type="button" className="sh-mastery-toggle" disabled={markingTopic===`${activeProject}::${card.key}`}
                  onClick={()=>void toggleTopicMastery(activeProject,card,!isMastered)}>
                  <CircleCheck size={14} aria-hidden="true"/>{isMastered?t("移回待巩固"):t("标记已掌握")}
                </button>}
              </div>
            </li>;
          })}</ul>
          :<p className="sh-review-hint">{t("完成一轮课件问答后，学习主题会整理到这里。已掌握状态在项目记忆中切换。")}</p>}
      </section>}
      {reviewNotes.length>0&&<section className="sh-review-notebook" aria-labelledby="sh-review-notebook-title">
        <div className="sh-document-toolbar"><h2 id="sh-review-notebook-title">{t("笔记")}</h2><span className="sh-review-meta">{t("{0} 条已保存", { 0: reviewNotes.length })}</span></div>
        <ul className="sh-note-review">{reviewNotes.map(item=>{
          const sourceDoc = ordered.find(doc=>doc.id===item.docId);
          const page = item.page;
          return <li key={item.note.id}>
            <button type="button" className="sh-note-content" onClick={()=>openReviewNote(item.note,item.docId,page,item.threadId)}>
              <span className="sh-review-number">{noteNumber(item.note.number)}</span>
              <span className="sh-review-copy"><strong>{item.note.title||t("未命名笔记")}</strong><span>{noteExcerpt(item.note.body)||t("还没有正文")}</span></span>
              <small>{[item.project,!sourceDoc && page ? t("第 {0} 页",{0:page}) : ''].filter(Boolean).join(' · ') || t("独立笔记")}</small>
            </button>
            {sourceDoc && page && <button type="button" className="sh-review-page" title={t("回到原文")}
              onClick={()=>onViewSource(sourceDoc,page,item.threadId)}>{t("第 {0} 页", {0:page})}</button>}
          </li>;
        })}</ul>
      </section>}
      </>}
      </m.div>
    </div>;
  }

  function renderProjectNavigation(scope: 'desktop-projects' | 'mobile-projects') {
    const groupId = `${navGroupId}-${scope}`;
    const pillLayoutId = `${groupId}-pill`;
    return (
      <SpringLayoutGroup id={groupId}>
        <button type="button" className="sh-nav-item" aria-current={activeProject === null ? 'page' : undefined} onClick={() => {setProject(null);closeProjects();}}>
          {activeProject === null && <SpringPill layoutId={pillLayoutId} className="sh-nav-pill" />}
          <FolderOpen size={18} /><span>{t("全部项目")}</span><small>{projects.length}</small>
        </button>
        {onOpenNotebook&&<button type="button" className="sh-nav-item" onClick={()=>{closeProjects();onOpenNotebook();}}><NotebookPen size={17}/><span>{t("笔记本")}</span></button>}
        {onOpenNetwork&&<button type="button" className="sh-nav-item" onClick={()=>{closeProjects();onOpenNetwork(activeProject??undefined);}}><Network size={17} aria-hidden="true"/><span>{t("知识网络")}</span></button>}
        <div className="sh-project-heading">
          <span>{t("我的项目")}</span>
          <button type="button" className="sh-create" onClick={()=>{setName('');setCreateError('');createDialog.current?.showModal();}}><Plus size={15} aria-hidden="true"/>{t("新建项目")}</button>
        </div>
        <nav aria-label={t("选择学习项目")}>
          {projects.map((projectName,index)=><div className="sh-project-row" key={projectName}>
            <button type="button" className="sh-nav-item" aria-current={activeProject===projectName?'page':undefined} onClick={()=>{setProject(projectName);closeProjects();}}>
              {activeProject===projectName && <SpringPill layoutId={pillLayoutId} className="sh-nav-pill" />}
              <span className="sh-project-dot" data-tone={index%4}/><span>{projectName||t("未分类项目")}</span><small>{docs.filter(doc=>doc.course===projectName).length}</small>
            </button>
            {projectName&&<details className="sh-project-menu" name="study-project-actions">
              <summary aria-label={t("管理项目 {0}", { 0: projectName })}><MoreHorizontal size={17} aria-hidden="true"/></summary>
              <div className="sh-project-actions">
                <button type="button" onClick={event=>openManage('rename',projectName,event)}>{t("重命名")}</button>
                <button type="button" onClick={event=>openManage('delete',projectName,event)}>{t("删除")}</button>
              </div>
            </details>}
          </div>)}
        </nav>
      </SpringLayoutGroup>
    );
  }

  const showSampleCard = Boolean(onSample && !sampleHidden);
  const canHoistImport = !loading && surface === 'library' && visible.length > 0;
  const hoistCompactImport = canHoistImport && isWideDesktop;
  useEffect(() => {
    canHoistImportRef.current = canHoistImport;
  }, [canHoistImport]);
  useEffect(() => {
    if (!restoreImportFocusRef.current) return;
    restoreImportFocusRef.current = false;
    importButton.current?.focus({ preventScroll: true });
  }, [isWideDesktop, hoistCompactImport]);

  const intake = hoistCompactImport && !showSampleCard ? null : (
    <section className={`sh-intake ${visible.length ? 'is-compact' : 'is-empty'}`} aria-label={t("添加课程资料")}>
      {!visible.length && <figure className="sh-empty-art" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- Pre-sized gallery still-life vignette */}
        <img src="/art/study-empty.webp" width={1200} height={900} alt="" loading="eager"/>
      </figure>}
      {!hoistCompactImport && <div className="sh-import">
        {!visible.length && <h2>{activeProject === null ? t("添加课程资料") : t("这个项目还没有资料")}</h2>}
        <button type="button" ref={importButton} className="sh-primary" onClick={()=>onImport(activeProject??undefined)}><Plus size={17} aria-hidden="true"/>{t("导入资料")}</button>
        {!visible.length && <small>{t("支持 .pdf、.pptx · 最多 20 MB")}</small>}
      </div>}
      {showSampleCard && <div className="sh-example-card">
        <PointerSpotlight />
        <button type="button" className="sh-example" onClick={onSample}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Pre-sized preview of the actual lecture. */}
          <img src="/lesson-cover.webp" width={756} height={519} alt="" loading={visible.length?'lazy':'eager'}/>
          <span className="sh-example-caption"><strong>{t("打开示例讲义")}</strong></span>
        </button>
        <button type="button" className="sh-example-dismiss" aria-label={t('不再提示示例讲义')} onClick={() => {
          setSampleDismissed(true);
          try {
            localStorage.setItem(samplePreference, '1');
            window.dispatchEvent(new Event('pagewise:hide-sample'));
          } catch { /* Keep the choice for this visit. */ }
          importButton.current?.focus();
        }}>{t('不再提示')}</button>
      </div>}
    </section>
  );

  return <section className="study-home" aria-label={t("学习项目首页")} aria-busy={loading}>
    <PaperLeaves active={active&&activeProject===null&&surface==='library'} paused={backgroundPaused||searching||mobileProjects||resolved.motion==='off'}/>
    {!isMobile && <aside className="sh-sidebar" aria-label={t("项目导航")}>
      <div className="sh-space"><span className="sh-space-icon"><BookOpen size={20}/></span><strong>{t("我的学习空间")}</strong></div>
      {renderProjectNavigation('desktop-projects')}
    </aside>}
    <dialog id="home-projects" ref={projectDialog} className="sh-project-dialog" aria-label={t("项目导航")}
      onClose={()=>{
        setMobileProjects(false);
        if(active && isMobile && !document.querySelector('dialog[open]')) projectTrigger.current?.focus();
      }}
      onClick={event=>{if(event.target===event.currentTarget)closeProjects();}}>
      <div className="sh-drawer-content">
        <div className="sh-project-drawer-heading"><strong>{t("选择学习项目")}</strong><button ref={projectClose} type="button" aria-label={t("关闭项目目录")} onClick={closeProjects}><X size={18}/></button></div>
        {isMobile && mobileProjects && renderProjectNavigation('mobile-projects')}
      </div>
    </dialog>
    <dialog className="sh-create-dialog" ref={createDialog} aria-labelledby={nameId+'-heading'} onCancel={event=>{if(creating)event.preventDefault();}}>
      <form onSubmit={create}>
        <h2 id={nameId+'-heading'}>{t("新建项目")}</h2>
        <label htmlFor={nameId}>{t("项目名称")}</label>
        <input id={nameId} value={name} onChange={event=>setName(event.target.value)} autoFocus maxLength={100} required disabled={creating}/>
        {createError&&<p className="sh-create-error" role="alert">{t(createError)}</p>}
        <div className="sh-create-actions">
          <button type="button" onClick={()=>createDialog.current?.close()} disabled={creating}>{t("取消")}</button>
          <button className="sh-primary" disabled={creating||!name.trim()}>{creating?t("创建中…"):t("创建项目")}</button>
        </div>
      </form>
    </dialog>
    <dialog ref={manageDialog} className="sh-create-dialog" aria-labelledby={manageId+'-title'} onCancel={event=>{if(creating)event.preventDefault();}}>
      {manage&&<form onSubmit={saveManage}>
        <h2 id={manageId+'-title'}>{manage.action==='rename'?t("重命名项目"):t("删除项目")}</h2>
        {manage.action==='rename'?<>
          <label htmlFor={manageId}>{t("项目名称")}</label>
          <input id={manageId} maxLength={100} required autoFocus value={destination} disabled={creating} onChange={event=>setDestination(event.target.value)}/>
        </>:<>
          <p>{t("确认删除「{0}」？", { 0: manage.project })}</p>
          {fileCount>0&&<>
            <p>{t("项目里有 {0} 份资料。请选择移入的项目，资料和讨论会一起保留。", { 0: fileCount })}</p>
            <label htmlFor={manageId}>{t("移入项目")}</label>
            <select id={manageId} required disabled={creating} value={destination} onChange={event=>setDestination(event.target.value)}>
              <option value="" disabled hidden>{t("选择目标项目")}</option>
              {projects.filter(name=>name&&name!==manage.project).map(name=><option key={name} value={name}>{name}</option>)}
            </select>
            {projects.filter(name=>name&&name!==manage.project).length===0&&<p>{t("请先新建一个目标项目，再回来移资料。")}</p>}
          </>}
        </>}
        {createError&&<p className="sh-create-error" role="alert">{t(createError)}</p>}
        <div className="sh-create-actions">
          <button type="button" disabled={creating} onClick={()=>manageDialog.current?.close()}>{t("取消")}</button>
          <button className={manage.action==='rename'?'sh-primary':'sh-project-delete'}
            disabled={creating||((manage.action==='rename'||fileCount>0)&&(!destination.trim()||destination.trim()===manage.project))}>
            {creating?t("处理中…"):manage.action==='rename'?t("保存名称"):fileCount?t("移动资料并删除"):t("确认删除")}
          </button>
        </div>
      </form>}
    </dialog>
    <div className="sh-main">
      <header className="sh-header"><h1>{activeProject === null ? t("学习首页") : activeProject || t("未分类项目")}</h1><div className="sh-header-actions">
        <button ref={projectTrigger} type="button" className="sh-project-switch" aria-label={t("选择学习项目")} aria-controls="home-projects" aria-haspopup="dialog" aria-expanded={mobileProjects} onClick={openProjects}><FolderOpen size={16}/>{t("项目")}</button>
        <button
          ref={searchButton}
          type="button"
          className="sh-search-trigger"
          aria-label={t("搜索资料库")}
          aria-haspopup="dialog"
          onClick={() => {
            if (onOpenCommandPalette) {
              onOpenCommandPalette();
            } else if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent(OPEN_COMMAND_PALETTE_EVENT));
            }
          }}
        >
          <Search size={17}/><span>{t("搜索")}</span><kbd className="sh-search-shortcut" aria-hidden="true">⌘K</kbd>
        </button>
        {hoistCompactImport && (
          <button type="button" ref={importButton} className="sh-primary" onClick={()=>onImport(activeProject??undefined)}><Plus size={17} aria-hidden="true"/>{t("导入资料")}</button>
        )}
      </div></header>
      {surface==='library' && (visible.length > 0 || (due ?? 0) > 0 || notes.length > 0 || threads.length > 0) && (
        <div className="sh-review-strip">
          <TactileButton variant="ghost" onClick={()=>{selectSurface('review');selectReviewMode('flashcards');}}>
            <Layers aria-hidden="true"/><span>{t('今日待复习')}</span>
            <strong aria-live="polite">{due??'…'}</strong>{queue?.offline&&<small>{t('离线')}</small>}
          </TactileButton>
        </div>
      )}
      <div className="sh-viewbar">
        <SpringLayoutGroup id={viewsGroupId}>
          <div className="sh-views" role="group" aria-label={t("资料与复习")}>
            <button type="button" aria-pressed={surface==='library'} onClick={()=>selectSurface('library')}>
              {surface==='library' && <SpringPill layoutId={`${viewsGroupId}-pill`} className="sh-view-pill" />}
              <span className="sh-view-label"><FileText size={16} aria-hidden="true"/>{t("资料")}</span>
            </button>
            <button type="button" aria-pressed={surface==='review'} onClick={()=>selectSurface('review')}>
              {surface==='review' && <SpringPill layoutId={`${viewsGroupId}-pill`} className="sh-view-pill" />}
              <span className="sh-view-label"><RotateCcw size={16} aria-hidden="true"/>{t("复习")}</span>
            </button>
          </div>
        </SpringLayoutGroup>
        {surface==='review' && !reviewEmpty && (
          <div className="sh-viewbar-actions">
            <SpringLayoutGroup id={reviewModeGroupId}>
              <div className="sh-review-mode-tabs" role="group" aria-label={t("复习模式")}>
                <button type="button" aria-pressed={reviewMode==='flashcards'} onClick={()=>selectReviewMode('flashcards')}>
                  {reviewMode==='flashcards' && <SpringPill layoutId={`${reviewModeGroupId}-pill`} className="sh-review-mode-pill" />}
                  <span className="sh-pill-label"><Layers size={14} aria-hidden="true"/>{t("闪卡自测")}</span>
                </button>
                <button type="button" aria-pressed={reviewMode==='list'} onClick={()=>selectReviewMode('list')}>
                  {reviewMode==='list' && <SpringPill layoutId={`${reviewModeGroupId}-pill`} className="sh-review-mode-pill" />}
                  <span className="sh-pill-label"><FileText size={14} aria-hidden="true"/>{t("复习清单")}</span>
                </button>
              </div>
            </SpringLayoutGroup>
            {onExportGuide && (
              <button type="button" className="sh-memory-link" onClick={()=>onExportGuide(activeProject)}>
                <Download size={14} aria-hidden="true"/>{t("导出讲义")}
              </button>
            )}
          </div>
        )}
      </div>
      {error && <div className="sh-error" role="alert"><strong>{t("资料暂时未能完整载入")}</strong><span>{t(error)}</span><span>{t("请刷新页面后重试。")}</span></div>}
      {preloadError && <div className="sh-review-error" role="alert">
        <span>{t('同步失败，请重试')}</span>
        <button type="button" onClick={() => setFailedPreloads(new Set())}>{t('重试')}</button>
      </div>}
      {loading ? <div className="sh-loading" role="status"><BookOpen size={26} /><p>{t("正在载入你的学习项目…")}</p></div>
        : (
        <m.div
          key={surface}
          className="sh-surface-stage"
          initial={reduced || !surfaceSwitched ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={surfaceTransition}
        >
        {surface==='review' ? (!error || !reviewEmpty) && <>
        {weaknessBanner}{reviewSurface()}</>
        : !visible.length ? !error && <>{weaknessBanner}{intake}</> : <>
        {(resumeCard || weaknessBanner) && <div className="sh-bento-hero">
          {resumeCard}
          {weaknessBanner}
        </div>}
        <section className="sh-documents" aria-label={activeProject === null ? t("最近资料") : t("项目资料")}>
          <div className="sh-materials-head">
            <div className="sh-document-toolbar"><h2>{activeProject === null ? t("最近资料") : t("项目资料")}</h2></div>
            <div className="sh-materials-actions">
              {activeProject===null && ordered.length > 5 && (
                <button type="button" className="sh-memory-link" onClick={()=>setShowAllRecent(v=>!v)}>
                  {showAllRecent ? t("收起最近 5 份") : t("查看全部 ({0})", { 0: ordered.length })}
                </button>
              )}
              {activeProject!==null && (
                <SpringLayoutGroup id={docSortGroupId}>
                  <div className="sh-segmented has-spring-pill" role="group" aria-label={t("文件排序方式")}>
                    <button type="button" aria-pressed={sort==='recent'} onClick={()=>setSort('recent')}>
                      {sort==='recent' && <SpringPill layoutId={`${docSortGroupId}-pill`} className="sh-segmented-pill" />}
                      <span className="sh-pill-label">{t("最近活动")}</span>
                    </button>
                    <button type="button" aria-pressed={sort==='name'} onClick={()=>setSort('name')}>
                      {sort==='name' && <SpringPill layoutId={`${docSortGroupId}-pill`} className="sh-segmented-pill" />}
                      <span className="sh-pill-label">{t("文件名称")}</span>
                    </button>
                  </div>
                </SpringLayoutGroup>
              )}
              {intake}
            </div>
          </div>
          <div className="sh-material-list">
          {(activeProject === null ? recentDocs : sortedVisible).map(doc => {
            const isSampleCover = doc.name.includes('采样与混叠');
            return <div className="sh-material-row" key={doc.id}>
            <button type="button" className="sh-document" title={doc.name} onMouseEnter={()=>warmReaderDoc(doc)} onFocus={()=>warmReaderDoc(doc)} onClick={()=>onOpenDoc(doc)}>
              <span className={`sh-file ${isSampleCover ? 'is-cover' : ''}`} aria-hidden="true">
                {isSampleCover ? (
                  /* eslint-disable-next-line @next/next/no-img-element -- Thumbnail preview of the lecture cover. */
                  <img src="/lesson-cover.webp" width={88} height={60} alt="" loading="lazy" />
                ) : (
                  <span className="sh-page-thumb">
                    <i className="sh-page-thumb-head" />
                    <i />
                    <i />
                    <i className="sh-page-thumb-short" />
                  </span>
                )}
                <small>{doc.kind.toUpperCase()}</small>
              </span>
              <span className="sh-document-copy">
                <strong>{title(doc)}</strong>
                <span className="sh-document-meta">
                  <span className="sh-meta-chip">{doc.course}</span>
                  {checkpoints.has(doc.id) && <span className="sh-meta-chip is-page">{t("第 {0} 页", { 0: checkpoints.get(doc.id) })}</span>}
                </span>
              </span>
              <time>{dateLabel(doc.visited, locale)}</time><ChevronRight size={16}/>
            </button>
            <details className="sh-project-menu" name="study-material-actions">
              <summary aria-label={t("整理 {0}", { 0: doc.name })}><MoreHorizontal size={17} aria-hidden="true"/></summary>
              <div className="sh-project-actions">
                <button type="button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');onMoveDoc(doc);}}>{t("移动到项目")}</button>
                <button type="button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');onPinDoc(doc);}}>{doc.pinned?t("取消置顶"):t("置顶")}</button>
                <button type="button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');onRemoveDoc(doc);}}>{t("删除")}</button>
              </div>
            </details>
          </div>;
          })}
          </div>
        </section>
      </>}
        </m.div>
      )}
    </div>
    <dialog ref={searchDialog} className="sh-search-dialog" aria-labelledby={searchId+'-title'}
      onCancel={event=>{event.preventDefault();searchDialog.current?.close();}}
      onClose={()=>{setSearching(false);if(active)searchButton.current?.focus();}}
      onKeyDown={event=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing){event.preventDefault();searchDialog.current?.close();}}}
      onClick={event=>{if(event.target===event.currentTarget)searchDialog.current?.close();}}>
      <div className="sh-search-sheet">
        <header><h2 id={searchId+'-title'}>{t("搜索资料库")}</h2><button type="button" aria-label={t("关闭搜索")} onClick={()=>searchDialog.current?.close()}><X size={18}/></button></header>
        <div className="sh-search-tools">
          <label className="sh-search" htmlFor={searchId}><Search size={17}/><span className="sh-sr-only">{t("搜索项目、资料、提问、回答、摘录或笔记")}</span>
            <input ref={searchInput} id={searchId} type="search" autoFocus value={query} placeholder={t("搜索项目、资料、提问、回答、摘录或笔记")}
              onKeyDown={event=>{if(event.key==='Escape'&&!event.nativeEvent.isComposing){event.preventDefault();searchDialog.current?.close();}}}
              onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)} onChange={event=>setQuery(event.target.value)}/>
            {query&&<button type="button" aria-label={t("清除搜索")} onClick={()=>{setQuery('');searchInput.current?.focus();}}><X size={16}/></button>}
          </label>
          {activeProject!==null&&<div className="sh-segmented sh-search-scope" role="group" aria-label={t("搜索范围")}>
            <button type="button" aria-pressed={!searchAll} onClick={()=>setSearchAll(false)}>{t("当前项目")}</button>
            <button type="button" aria-pressed={searchAll} onClick={()=>setSearchAll(true)}>{t("全部项目")}</button>
          </div>}
        </div>
        {search&&!composing&&<div className="sh-search-results">
          {searchGroups.map(group=><section key={group.kind} aria-label={group.label}><h3>{group.label}</h3>{group.results.map(result=>{
            const Icon=resultIcons[result.kind];
            return <button type="button" key={result.key} title={result.title} onClick={()=>openSearchHit(result)}>
              <Icon size={16} aria-hidden="true" className="sh-result-icon"/>
              <span className="sh-result-copy">
                <span><Highlight text={result.title} term={query.trim()}/></span>
                {result.snippet&&<span className="sh-result-snippet"><Highlight text={result.snippet} term={query.trim()}/></span>}
                <small>{result.meta}</small>
              </span>
            </button>;
          })}</section>)}
          {sampleMatches && <section aria-label={t('示例讲义')}>
            <h3>{t('示例讲义')}</h3>
            <button type="button" onClick={() => { returningToSearch.current = true; searchDialog.current?.close(); onSample(); }}>
              <BookOpen size={16} aria-hidden="true" className="sh-result-icon"/>
              <span className="sh-result-copy"><span><Highlight text={t('采样与混叠')} term={query.trim()}/></span></span>
            </button>
          </section>}
          {!searchGroups.length&&!sampleMatches&&<p role="status">{t("没有找到匹配的项目、资料、提问、回答、摘录或笔记。")}</p>}
        </div>}
        <footer className="sh-search-footer"><kbd>Esc</kbd><span>{t("关闭")}</span></footer>
      </div>
    </dialog>
  </section>;
}

export default function StudyHome(props: StudyHomeProps) {
  return (
    <MotionProvider>
      <StudyHomeContent {...props} />
    </MotionProvider>
  );
}
