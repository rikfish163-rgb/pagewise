'use client';

import { useLocale } from './LocaleProvider';
import { translate, type Locale } from '../lib/i18n';
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type ComponentProps } from 'react';
import { AnimatePresence, LayoutGroup, m, useReducedMotion } from 'motion/react';
import MotionProvider from './MotionProvider';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import { resolveMotionTransition, SPRING_SNAPPY } from '../lib/motion-tokens';
import type {NoteAiRequestParams, NotebookSurfaceMode, NotebookView} from './Notebook';
import {currentNoteSource, noteSaveSources, notebookInsertMode, notebookInsertRequest, type NotebookInsert, type NotebookInsertResult, type NoteSaveChoice, type NoteSaveIntent, type NoteSource, type NoteSourceInput, type StudyNote} from '@/lib/notebook-model';
import {type NoteSynthesisInput, type NoteSynthesisStyle, type SynthesizedNoteDraft} from '@/lib/note-synthesis';
import {noteFormatToSynthesisStyle} from '@/lib/learner-profile';
import type {HybridCardSchedule, LearnerProfileState} from '@/lib/v3-contract';
import type {
  AutoPilotBudgetMinutes,
  AutoPilotFlowPlan,
  AutoPilotFlowStep,
  DrawerState,
  FlashcardSessionV4Props,
  FlowLaunchRequest,
  MemoryFeedbackRequest,
  MemoryInsightsResponse,
  NoteGraphV4Props,
  PageHighlightBadge,
  ReaderV4Props,
  StudyHomeV4Props,
  TodayReviewItem,
  TopicMasteryDelta,
  UploadEntry,
} from '@/lib/v4-memory-contract';
import { applyFlowFeedback, buildAutoPilotFlowPlan, type AutoPilotFlashcardInput } from '@/lib/auto-pilot-flow';
import { deriveLumenState } from '@/lib/lumen-state';
import { buildReview } from '@/lib/review-model';
import {
  applyFlashcardRating,
  buildFlashcards,
  dequeuePendingReviewEvents,
  enqueuePendingReviewEvent,
  indexFlashcardTopics,
  loadFlashcardStore,
  mergeRemoteSchedules,
  saveFlashcardStore,
  type CourseTopicCard,
  type FlashcardRating,
  type StudyFlashcard,
  type PendingReviewEvent,
} from '@/lib/flashcards-model';
import { FSRS_V5_ALGORITHM_VERSION, type FsrsCardSchedule } from '@/lib/fsrs-ebbinghaus';
import { getClientLogicalNow } from '@/lib/dev-clock';
import {
  buildNoteAiRouteKey,
  resolveNoteAiRoute,
  resolveSiteNoteTutorSettings,
  useNoteAiSettings,
  type NoteAiAttempt,
  type NoteAiModelOption,
  type NoteAiSourceKind,
} from '@/lib/note-ai-settings';
import {highlightBounds, type HighlightCreateInput, type HighlightUpdateInput, type StudyHighlight} from '@/lib/highlights-model';
import type {NoteSaveReceipt} from './NoteSaveDialog';
import FocusModeCapsule from './FocusModeCapsule';
import DevTimeTravelBar from './DevTimeTravelBar';
import TactileButton from './TactileButton';
import LumenRing from './LumenRing';
import ContextDrawer from './ContextDrawer';
import GentleToast, { showToast } from './GentleToast';
import FlowStage from './FlowStage';

import Shelf from './Shelf';
import {combineImages,documentOverview,planQuestionSources,type PageReader} from './study-context';
import './study-desk.css';
import PersonalApi, { type PublicProfile } from './PersonalApi';
import DeskDivider from './DeskDivider';
import { buildCompatFallbackModels, PPIO_FALLBACK_MODELS, TUTOR_MODELS, type TutorModel, type TutorProcessing } from '@/lib/tutor-models';
import {useProjectMemory} from './useProjectMemory';
import {weaknessDrillPrompt,type Evidence,type MemorySourceRef,type PendingSignal,type ProjectMemoryView,type TopicCard} from '@/lib/learning-memory';
import { useTutorSettings } from './TutorControls';
import StudyHome from './StudyHome';
import {readProgress,recentReader} from './reading-progress';
import { chargeLimit, creditNumber, useStudyCredits } from './useStudyCredits';
import {Brain, ChevronDown, CircleUserRound, Download, Globe, GraduationCap, LogOut, MessageSquareText, Moon, MoreHorizontal, Newspaper, NotebookPen, Search, Sigma, SlidersHorizontal, Sun, Timer, X} from 'lucide-react';
import PagewiseLogo from './PagewiseLogo';
import { useTheme } from './ThemeProvider';
import { CommandPalette, ShortcutHelpDialog, type AcademicToolTab } from './CommandPalette';
import ExportGuideDialog from './ExportGuideDialog';
import {
  buildFigureCardNoteContent,
  buildMultimodalPresetPrompt,
  type MultimodalPresetId,
} from '@/lib/multimodal-presets';
import { hasOpenModalDialog, isEditableEventTarget, isSingleKeyShortcutsDisabled } from '@/lib/shortcuts-model';
import {
  localStudyDateKey,
  mergeTodayStudySeconds,
  readStoredStudySeconds,
  shouldAccrueStudySecond,
  writeStoredStudySeconds,
} from '@/lib/real-study-time';
import './workspace-nav.css';
/* Selection previews are local data URLs, not remotely optimized images. */
import { dismissSelection, discussionTitle, discussionTopic, documentThreads, updateThread, type Discussion, type MessageSource, type Selection, type StudyDoc } from '@/lib/workspace-model';
import { citationLimitFeedback, deduplicateRoundExtracts, extractTurnRetryCitations, MAX_MESSAGE_SOURCES, messageSources, pickDocumentDraftTarget, resolveQuestionSourcePage, selectionSources } from '@/lib/workspace-sources';
import { buildNoteSourceLink, discussionNoteBlocks, roundSourceLines } from '@/lib/workspace-notes';
import { ANSWER_QUOTE_PREFIX, MAX_ANSWER_QUOTE_LENGTH, answerQuotePage, citationText, draftForThread, draftStorageKey, draftsForDoc, emptyDraftBook, migrateDraftsDocId, moveDraft, parseDraftBook, removeDraft, restoreAnswerCitation, saveDraft, type DraftBook, type DraftCitation, type WorkspaceDraft } from '@/lib/workspace-drafts';
import { notebookHashForMode, parseNotebookHash, parseWorkspaceRoute, shouldAllowSampleRoute, workspaceReaderStart, workspaceRouteUrl } from '@/lib/workspace-route';
import { practicePrompt } from '@/lib/practice-draft';
import { evictCachedDocument, setCachedDocumentBytes } from '@/lib/document-cache';
import type { ReaderHandle } from './ReaderBoundary';
import MarginPanel, { AnswerSources, CitationChips, type CitationItem } from './MarginPanel';

export { AnswerSources, CitationChips, type CitationItem };

const loadReader = () => import('./ReaderBoundary');
const loadNotebook = () => import('./NotebookBoundary');
const loadStudyAccount = () => import('./StudyAccount');
const loadAppearanceDialog = () => import('./AppearanceDialog');
const loadNoteSaveDialog = () => import('./NoteSaveDialog');

const Reader = lazy(loadReader);
const Notebook = lazy(loadNotebook);
const StudyAccount = lazy(loadStudyAccount);
const AppearanceDialog = lazy(loadAppearanceDialog);
const NoteSaveDialog = lazy(loadNoteSaveDialog);

const CourseSkillPanel = lazy(() => import('./CourseSkillPanel'));
const LearnerProfilePanel = lazy(() => import('./LearnerProfilePanel'));
const AcademicMcpPanel = lazy(() => import('./AcademicMcpPanel'));
const DailyDigestModal = lazy(() => import('./DailyDigestModal'));
const ProjectMemoryPanel = lazy(() => import('./ProjectMemory'));

type StudyHomeViewProps = ComponentProps<typeof StudyHome> & StudyHomeV4Props & Pick<FlashcardSessionV4Props, 'budgetLimit' | 'onMasteryDelta'>;
type ReaderViewProps = ComponentProps<typeof Reader> & ReaderV4Props;
type NotebookViewProps = ComponentProps<typeof Notebook> & NoteGraphV4Props;
type AcademicMcpViewProps = ComponentProps<typeof AcademicMcpPanel> & { hasNotes?: boolean; noteCount?: number };

const StudyHomeView = StudyHome as ComponentType<StudyHomeViewProps>;
const ReaderView = Reader as unknown as ComponentType<ReaderViewProps>;
const NotebookView = Notebook as unknown as ComponentType<NotebookViewProps>;
const AcademicMcpView = AcademicMcpPanel as unknown as ComponentType<AcademicMcpViewProps>;

const studyPanels = [
  { id:'skills', label:'课程辅导', icon:GraduationCap },
  { id:'profile', label:'学习习惯', icon:Brain },
  { id:'mcp', label:'工具箱', icon:Sigma },
] as const;
type StudyPanel = typeof studyPanels[number]['id'];

const sample: StudyDoc = { id:'sample',name:'采样与混叠.pdf',kind:'pdf',course:'信号与系统' };
const subscribePlatform = () => () => {};
const getIsMacPlatform = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);
const getIsMacPlatformServer = () => true;
const isSampleDoc = (item: Pick<StudyDoc,'name'|'kind'|'course'>) => item.name===sample.name&&item.kind===sample.kind&&item.course===sample.course;
/* Stable identity keeps draft persistence from re-running on every render. */
const EMPTY_CITATIONS:CitationItem[]=[];
const INTERNAL_TEST_TUTOR_RE = /^pagewise-local-/i;
export function friendlySiteModelLabel(id:string, locale: Locale = 'zh-CN', availableModels?:readonly TutorModel[]){
 if(INTERNAL_TEST_TUTOR_RE.test(id))return translate(locale,'站点默认助教');
 const found=availableModels?.find(item=>item.id===id)?.label;
 if(found&&!INTERNAL_TEST_TUTOR_RE.test(found))return found;
 return PPIO_FALLBACK_MODELS.find(item=>item.id===id)?.label
   ??TUTOR_MODELS.find(item=>item.id===id||item.snapshots.includes(id))?.label
   ??id.slice(id.indexOf('/')+1);
}
function siteModelLabel(id:string, availableModels?:readonly TutorModel[], locale: Locale = 'zh-CN'){
 return friendlySiteModelLabel(id,locale,availableModels);
}
export function documentTextExcerpts(items: DraftCitation[]) {
  return items.filter((item): item is DraftCitation & {text:string} =>
    (!item.kind || item.kind === 'selection' || item.kind === 'page') && !item.image && !!item.text?.trim());
}

export function resolveActiveSourceLabel(
  personal: PublicProfile | null,
  locale: Locale = 'zh-CN',
  _siteProviderName?: string,
): string {
  if (personal) {
    if (personal.name?.trim()) return personal.name.trim();
    try { return new URL(personal.base).hostname; } catch { return translate(locale, '个人 API'); }
  }
  void _siteProviderName;
  return translate(locale, '站点模型');
}

export function resolveActiveModelLabel(
  personal: PublicProfile | null,
  personalModel: string | undefined,
  settingsModel: string,
  locale: Locale = 'zh-CN',
  siteProviderName?: string,
  availableModels?: readonly TutorModel[],
): string {
  const source = resolveActiveSourceLabel(personal, locale, siteProviderName);
  if (personal && personalModel) return `${source} · ${personalModel}`;
  return `${source} · ${siteModelLabel(settingsModel,availableModels,locale)}`;
}

export function buildHighlightNoteText(highlight: StudyHighlight, sourceLink: string): string {
  const blocks: string[] = [sourceLink];
  if (highlight.quote?.trim()) {
    blocks.push(highlight.quote.trim().split(/\r?\n/).map(line => '> ' + line).join('\n'));
  }
  if (highlight.annotation?.trim()) {
    blocks.push(highlight.annotation.trim());
  }
  return blocks.join('\n\n');
}

export function formatCompactCreditCap(limit: number): string {
  if (!Number.isFinite(limit) || limit <= 0) return '0';
  const rounded = Math.round(limit * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : creditNumber.format(rounded);
}

export function buildHighlightAskPrompt(highlight: StudyHighlight, locale: Locale = 'zh-CN'): string {
  const note = highlight.annotation?.trim();
  if (!note) return '';
  return translate(locale, '结合我的批注「{note}」，请帮我进一步解释这段内容。', { note });
}

function normalizedQuoteKey(value?: string): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

function boxOverlapRatio(a: readonly number[], b: readonly number[]): { iou: number; containment: number } {
  const ax2 = a[0] + a[2], ay2 = a[1] + a[3];
  const bx2 = b[0] + b[2], by2 = b[1] + b[3];
  const iw = Math.max(0, Math.min(ax2, bx2) - Math.max(a[0], b[0]));
  const ih = Math.max(0, Math.min(ay2, by2) - Math.max(a[1], b[1]));
  const inter = iw * ih;
  if (inter <= 0) return { iou: 0, containment: 0 };
  const areaA = Math.max(0, a[2] * a[3]);
  const areaB = Math.max(0, b[2] * b[3]);
  const union = areaA + areaB - inter;
  const minArea = Math.min(areaA, areaB);
  return {
    iou: union > 0 ? inter / union : 0,
    containment: minArea > 0 ? inter / minArea : 0,
  };
}

export function findDuplicateHighlight(
  existing: readonly StudyHighlight[],
  input: HighlightCreateInput,
): StudyHighlight | undefined {
  const targetKind = input.kind ?? 'text';
  const inputQuote = normalizedQuoteKey(input.quote);
  const inputBox = highlightBounds(input.rects);
  if (!inputBox) return undefined;
  return existing.find(item => {
    if (item.page !== input.page || item.kind !== targetKind) return false;
    const itemBox = highlightBounds(item.rects);
    if (!itemBox) return false;
    const { iou, containment } = boxOverlapRatio(itemBox, inputBox);
    if (inputQuote && normalizedQuoteKey(item.quote) === inputQuote) {
      return iou >= 0.45 || containment >= 0.7;
    }
    return iou >= 0.75;
  });
}

export function resolveStudyDoc(
  id: string | undefined,
  docs: readonly StudyDoc[],
  fallbackSample: StudyDoc = sample,
): StudyDoc | undefined {
  if (!id) return undefined;
  if (id === 'sample') return docs.find(isSampleDoc) ?? fallbackSample;
  return docs.find(item => item.id === id);
}

export function buildNoteInsertFromChoice(
  intent: NoteSaveIntent,
  choice: NoteSaveChoice,
  insertId: number,
  resolvedDocId: string,
  originalDocId?: string,
): NotebookInsert {
  const effectiveTitle = choice.refined?.title ?? intent.title;
  const rawBody = choice.refined?.text ?? intent.text;
  let text = rawBody.replace(/([?&])document=sample(?=[&)#])/g, '$1document=' + resolvedDocId);
  if (originalDocId && originalDocId !== 'sample' && originalDocId !== resolvedDocId) {
    const escaped = originalDocId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`([?&])document=${escaped}(?=[&)#])`, 'g'), '$1document=' + resolvedDocId);
  }
  const sources = intent.sources.map(source =>
    source.docId === 'sample' || (originalDocId && source.docId === originalDocId)
      ? { ...source, docId: resolvedDocId }
      : source,
  );
  const content = {
    id: insertId,
    title: effectiveTitle,
    text,
    sources,
    ...(choice.refined?.origin ? { origin: choice.refined.origin } : {}),
    ...(choice.refined?.summary !== undefined ? { summary: choice.refined.summary } : {}),
    ...(choice.refined?.tags !== undefined ? { tags: choice.refined.tags } : {}),
  };
  return choice.mode === 'append'
    ? { ...content, mode: 'append', noteId: choice.noteId, requestId: crypto.randomUUID() }
    : { ...content, noteId: crypto.randomUUID(), mode: 'create' };
}

/** Directly persist a note insert via `/api/study/notes`, decoupled from Notebook view mount/load lifecycle. */
export async function saveNoteInsertDirect(
  insert: NotebookInsert,
  fetcher: typeof fetch = fetch,
): Promise<StudyNote> {
  const req = notebookInsertRequest(insert);
  const res = await fetcher(`/api/study/notes${req.path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req.body),
  });
  const data = await res.json().catch(() => ({ error: '笔记服务暂时无法响应，请重试。' })) as { note?: StudyNote; error?: string };
  if (!res.ok || !data?.note) {
    throw new Error(data?.error || '笔记操作失败，请重试。');
  }
  return data.note;
}

function moveComposerValue<T>(values: Record<string,T>, from: string, to?: string) {
  if (!Object.hasOwn(values, from)) return values;
  const next = {...values};
  if (to) next[to] = next[from];
  delete next[from];
  return next;
}

type ReaderSnapshot = {
  docId:string; threadId:string; tab:'discussions'|'memory'|'note'; panelOpen:boolean;
  location:ReturnType<PageReader['getLocation']>;
};
type SourcePlan = ReturnType<typeof planQuestionSources>;
type AskAttempt = {
 requestId:string; question:string; signature:string; history:Discussion['messages'];
 originalMessages:Discussion['messages'];
 baseIndex:number; citations:CitationItem[];
 threadId?:string; body?:Record<string,unknown>; creation?:Record<string,unknown>;
 optimistic?:boolean; plan?:SourcePlan; expectedVersion?:number;
};
type StoppedAsk = {
 question:string; baseIndex:number; citations:CitationItem[]; signature:string;
 requestId:string; sentPaid:boolean;
};
function isAbortError(error:unknown, signal?:AbortSignal):boolean {
 return Boolean(signal?.aborted) || (error instanceof DOMException && error.name==='AbortError') || (error instanceof Error && error.name==='AbortError');
}
const paths: Record<string,string> = { book:'M3 4h6c2 0 3 1 3 2v15c0-2-1-3-3-3H3z M21 4h-6c-2 0-3 1-3 2v15c0-2 1-3 3-3h6z', plus:'M12 5v14M5 12h14', close:'m6 6 12 12M18 6 6 18', send:'m5 12 7-7 7 7M12 5v15', file:'M14 3H5v18h14V8zM14 3v6h5M8 13h8M8 17h5', trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7', chevron:'m9 5 7 7-7 7', chat:'M4 4h16v13H9l-5 4zM8 9h8M8 13h5', lock:'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3', menu:'M4 6h16M4 12h16M4 18h16', back:'m14 5-7 7 7 7', arrow:'M5 12h14m-6-6 6 6-6 6', upload:'M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6' };
function Icon({name,size=18}:{name:string;size?:number}) { return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]||paths.file}/></svg>; }
class QuoteChangedError extends Error {
  override name = 'QuoteChangedError';
  readonly code = 'quote_changed' as const;
}
class ThreadConflictError extends Error {
  override name = 'ThreadConflictError';
  readonly code = 'thread_conflict' as const;
}
async function request<T>(url:string, init?:RequestInit):Promise<T> {
 const res=await fetch(`/api/study${url}`,init); const data=await res.json().catch(()=>({error:'服务暂时无法响应，请稍后重试。'})) as {error?:string|{message?:string};message?:string;code?:string};
 if(res.status===401)throw new Error('请先登录，以保存讲义和讨论。');
 if(res.status===409&&data.code==='quote_changed')throw new QuoteChangedError('额度估算已更新，请重新发送。');
 if(res.status===409&&(data.code==='thread_conflict'||data.code==='version_conflict'||(!data.code&&url.endsWith('/ask')))) {
   throw new ThreadConflictError(typeof data.error==='string'?data.error:'对话已在其他窗口更新，已同步最新内容。');
 }
 if(!res.ok) throw new Error(typeof data.error==='string'?data.error:data.error?.message||data.message||'操作失败，请重试。'); return data as T;
}
const json=(body:unknown)=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
type WorkspaceProps = {showAdmin?:boolean;accountKey?:string;siteProviderName?:string;defaultSiteModel?:string};
type SiteModelStatus = ReturnType<typeof useTutorSettings>[2]['status'] | 'unconfigured';

export type ActiveFlowSession = {
  plan: AutoPilotFlowPlan;
  currentIndex: number;
  open: boolean;
  returnPending: boolean;
  startedAt: number;
  topicKeys?: string[] | null;
  execution?: FlowExecution;
};

export type FlowOccurrence = {
  occurrenceId: string;
  learningItemKey: string;
  step: AutoPilotFlowStep;
  retry: boolean;
};
export type FlowExecution = {
  queue: FlowOccurrence[];
  phase: 'question' | 'revealed' | 'remediation';
  results: Record<string, FlashcardRating | 'skip' | MemoryFeedbackRequest['action']>;
  sourceChecked: boolean;
  completedAt: number | null;
};
export function flowLearningItemKey(step: AutoPilotFlowStep): string {
  return step.cardId || (step.topicKey ? `${step.course}::${step.topicKey}` : step.id);
}
export function restoreFlowExecution(session: ActiveFlowSession): ActiveFlowSession {
  if (session.execution) return session;
  return {
    ...session,
    execution: {
      queue: session.plan.steps.map((step, index) => ({
        occurrenceId: `initial:${index}:${step.id}`,
        learningItemKey: flowLearningItemKey(step), step, retry: false,
      })),
      phase: 'question', results: {}, sourceChecked: false, completedAt: null,
    },
  };
}
export type FlowAction = 'reveal' | 'continue' | 'source' | FlashcardRating | 'skip' | MemoryFeedbackRequest['action'];
export function updateFlowExecution(session: ActiveFlowSession, action: FlowAction, now = Date.now()): ActiveFlowSession {
  const execution = session.execution!;
  const current = execution.queue[session.currentIndex];
  if (!current) return session;
  if (action === 'reveal') return execution.phase === 'question' ? {...session, execution: {...execution, phase: 'revealed'}} : session;
  if (action === 'source') return {...session, execution: {...execution, sourceChecked: true}};
  if (action === 'continue' && execution.phase !== 'remediation') return session;
  const feedback = action === 'confirm_mastered' || action === 'dismiss_false_positive' || action === 'snooze';
  if (action !== 'continue' && !feedback && action !== 'skip' && execution.results[current.occurrenceId]) return session;
  let queue = [...execution.queue];
  const results = action === 'continue' || execution.results[current.occurrenceId] ? execution.results : {...execution.results, [current.occurrenceId]: action};
  if (action === 'again') {
    if (!queue.some(item => item.retry && item.learningItemKey === current.learningItemKey)) {
      queue.splice(Math.min(session.currentIndex + 3, queue.length), 0, {
        ...current, retry: true, occurrenceId: `retry:${current.occurrenceId}`,
      });
    }
    return {...session, execution: {...execution, queue, results, phase: 'remediation'}};
  }
  if (action !== 'continue' && action !== 'skip') {
    queue = queue.filter((item, index) => index <= session.currentIndex || !item.retry || item.learningItemKey !== current.learningItemKey);
  }
  const currentIndex = session.currentIndex + 1;
  return {...session, currentIndex, execution: {
    ...execution, queue, results, phase: 'question', sourceChecked: false,
    completedAt: currentIndex === queue.length ? now : null,
  }};
}

function PersonalApiTrigger(props: {
  onOpen: () => void;
}) {
  const {t} = useLocale();
  return <button className="source-trigger" type="button" aria-haspopup="dialog"
    aria-label={t('模型来源')} onClick={props.onOpen}><Icon name="sparkles" size={15}/><span>{t('模型来源')}</span></button>;
}

export async function persistFlowStepRating(params: {
  accountKey: string;
  step: AutoPilotFlowStep;
  rating: FlashcardRating;
  now: number;
  fetcher?: typeof fetch;
}): Promise<{
  masteryDelta: TopicMasteryDelta | null;
  schedule: FsrsCardSchedule | null;
  offlineQueued: boolean;
  skippedPositiveColdProbe?: boolean;
}> {
  const { accountKey, step, rating, now, fetcher = fetch } = params;
  // Scientific honesty: self-checked cold probes never inflate BKT K on positive ratings.
  if (step.kind === 'cold_probe' && (rating === 'good' || rating === 'easy')) {
    return { masteryDelta: null, schedule: null, offlineQueued: false, skippedPositiveColdProbe: true };
  }

  const cardId =
    step.cardId?.trim() ||
    (step.kind === 'cold_probe'
      ? `fc:probe:${step.id}`
      : step.topicKey
        ? `fc:weak:${step.course}:${step.topicKey}`
        : `fc:flow:${step.id}`);
  const eventId = `flow-${now}-${crypto.randomUUID().slice(0, 8)}`;
  const localBefore = loadFlashcardStore(accountKey, now);
  const previous = localBefore.schedules[cardId];
  const ratedStore = applyFlashcardRating(localBefore, cardId, rating, now);
  const updatedLocal = ratedStore.schedules[cardId];
  const pendingEvent: PendingReviewEvent = {
    eventId,
    cardId,
    course: step.course,
    ...(step.topicKey ? { topicKey: step.topicKey } : {}),
    ...(step.topic ? { topic: step.topic } : {}),
    ...(step.docId ? { docId: step.docId } : {}),
    ...(step.page ? { page: step.page } : {}),
    front: (step.topic ?? step.reason ?? cardId).slice(0, 8192),
    rating,
    scheduledDays: updatedLocal?.scheduledDays ?? 0,
    forgettingRisk: updatedLocal?.forgettingRisk ?? 0,
    algorithmVersion: FSRS_V5_ALGORITHM_VERSION,
    reviewedAt: now,
  };
  const queuedStore = enqueuePendingReviewEvent(ratedStore, pendingEvent);
  saveFlashcardStore(accountKey, queuedStore);

  try {
    const res = await fetcher('/api/study/review/fsrs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cardId,
        course: step.course,
        ...(step.docId ? { docId: step.docId } : {}),
        ...(step.page ? { page: step.page } : {}),
        ...(step.topicKey ? { topicKey: step.topicKey } : {}),
        ...(step.topic ? { topic: step.topic } : {}),
        front: (step.topic ?? step.reason ?? cardId).slice(0, 8192),
        rating,
        eventId,
        ...(previous?.reps ? { previous } : {}),
        questionSnapshot: {
          stepKind: step.kind,
          ...(step.kind === 'cold_probe' ? { probeSelf: true } : {}),
        },
      }),
    });
    if (!res.ok) {
      return { masteryDelta: null, schedule: null, offlineQueued: true };
    }
    const payload = (await res.json()) as {
      schedule?: FsrsCardSchedule;
      masteryDelta?: TopicMasteryDelta | null;
    };
    const latestStore = loadFlashcardStore(accountKey, now);
    const merged = payload.schedule
      ? mergeRemoteSchedules(latestStore, [payload.schedule])
      : latestStore;
    const synced = dequeuePendingReviewEvents(merged, [eventId]);
    saveFlashcardStore(accountKey, synced);
    return {
      masteryDelta: payload.masteryDelta ?? null,
      schedule: payload.schedule ?? null,
      offlineQueued: false,
    };
  } catch {
    return { masteryDelta: null, schedule: null, offlineQueued: true };
  }
}

const FLOW_SESSION_STORAGE_PREFIX = 'pagewise:v5:flow-session:';

export function buildInsightsUrl(courseScope?: string | null): string {
  const trimmed = courseScope?.trim();
  return trimmed ? `/memory/insights?course=${encodeURIComponent(trimmed)}` : '/memory/insights';
}

export function applyCommandPalettePromptDraft(
  currentDraft: string,
  prompt: string,
): { nextDraft: string; preservedExisting: boolean } {
  if (currentDraft.trim().length > 0) {
    return { nextDraft: currentDraft, preservedExisting: true };
  }
  return { nextDraft: prompt.trim(), preservedExisting: false };
}

export function serializeFlowSession(session: ActiveFlowSession | null): string | null {
  if (!session || !Array.isArray(session.plan?.steps) || session.plan.steps.length === 0) {
    return null;
  }
  try {
    return JSON.stringify(session);
  } catch {
    return null;
  }
}

export function parseFlowSession(raw: string | null): ActiveFlowSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ActiveFlowSession> | null;
    if (!parsed || typeof parsed !== 'object' || !parsed.plan || !Array.isArray(parsed.plan.steps) || parsed.plan.steps.length === 0) {
      return null;
    }
    if ('execution' in parsed) {
      const execution = parsed.execution;
      if (!execution || !Array.isArray(execution.queue) || execution.queue.length === 0
        || !['question', 'revealed', 'remediation'].includes(execution.phase)
        || typeof execution.sourceChecked !== 'boolean'
        || !execution.results || typeof execution.results !== 'object' || Array.isArray(execution.results)
        || !(execution.completedAt === null || (typeof execution.completedAt === 'number' && Number.isFinite(execution.completedAt)))
        || !Number.isInteger(parsed.currentIndex) || parsed.currentIndex! < 0 || parsed.currentIndex! > execution.queue.length
        || typeof parsed.startedAt !== 'number' || !Number.isFinite(parsed.startedAt)) return null;
      const identities = new Set<string>();
      const retries = new Set<string>();
      for (const item of execution.queue) {
        if (!item || typeof item.occurrenceId !== 'string' || !item.occurrenceId || identities.has(item.occurrenceId)
          || typeof item.retry !== 'boolean' || !item.step || typeof item.step.id !== 'string'
          || typeof item.learningItemKey !== 'string' || !item.learningItemKey
          || item.learningItemKey !== flowLearningItemKey(item.step)
          || !parsed.plan.steps.some(step => JSON.stringify(step) === JSON.stringify(item.step))
          || (item.retry && retries.has(item.learningItemKey))) return null;
        identities.add(item.occurrenceId);
        if (item.retry) retries.add(item.learningItemKey);
      }
      if (Object.entries(execution.results).some(([id, rating]) => !identities.has(id)
        || !['again', 'hard', 'good', 'easy', 'skip', 'confirm_mastered', 'dismiss_false_positive', 'snooze'].includes(rating))) return null;
      if ((parsed.currentIndex === execution.queue.length) !== (execution.completedAt !== null)) return null;
      if (execution.phase === 'remediation' && execution.results[execution.queue[parsed.currentIndex!]?.occurrenceId] !== 'again') return null;
      return {...parsed, open: Boolean(parsed.open), returnPending: Boolean(parsed.returnPending)} as ActiveFlowSession;
    }
    const maxIdx = Math.max(0, parsed.plan.steps.length - 1);
    const currentIndex = typeof parsed.currentIndex === 'number' && Number.isFinite(parsed.currentIndex)
      ? Math.min(maxIdx, Math.max(0, Math.floor(parsed.currentIndex)))
      : 0;
    const topicKeys = Array.isArray(parsed.topicKeys)
      ? parsed.topicKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
      : null;
    return {
      plan: parsed.plan,
      currentIndex,
      open: Boolean(parsed.open),
      returnPending: Boolean(parsed.returnPending),
      startedAt: typeof parsed.startedAt === 'number' && Number.isFinite(parsed.startedAt) ? parsed.startedAt : Date.now(),
      ...(topicKeys && topicKeys.length > 0 ? { topicKeys } : {}),
    };
  } catch {
    return null;
  }
}

export function noteSaveMode(status:SiteModelStatus,personal:boolean) {
  if(personal)return 'dialog';
  if(status==='loading')return 'pending';
  return status==='unconfigured'||status==='empty'?'verbatim':'dialog';
}

export default function Workspace(props:WorkspaceProps){
 return <MotionProvider><LayoutGroup id="pagewise-v5"><AccountWorkspace key={props.accountKey} {...props}/></LayoutGroup></MotionProvider>;
}
function AccountWorkspace({showAdmin=false,accountKey='',siteProviderName,defaultSiteModel}:WorkspaceProps){
  const { t, locale, setLocale } = useLocale();
  const panelTabsGroupId = useId();
  const reducedMotion = Boolean(useReducedMotion());
  const { resolvedTheme, setTheme, resolved, setAppearance } = useTheme();
  const toggleThemeQuick = useCallback(() => {
    if(resolved.background!=='paper')setAppearance({background:resolvedTheme==='dark'?'white':'black'});
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setTheme, resolved.background, setAppearance]);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandMounted, setCommandMounted] = useState(false);
  const commandControllerRef = useRef<{toggle: () => void} | null>(null);
  const openCommandPalette = useCallback(() => {
    setCommandMounted(true);
    setCommandOpen(true);
  }, []);
  const closeCommandPalette = useCallback(() => {
    setCommandOpen(false);
    setCommandMounted(false);
  }, []);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const overviewCacheRef = useRef(new Map<string, Awaited<ReturnType<typeof documentOverview>>>());
  const [profileNoteStyle, setProfileNoteStyle] = useState<NoteSynthesisStyle>('structured');
  useEffect(() => {
    let alive = true;
    fetch('/api/study/profile')
      .then((res) => (res.ok ? res.json<{ profile?: LearnerProfileState }>() : null))
      .then((data) => {
        if (alive && data?.profile?.slots?.noteFormattingStyle) {
          setProfileNoteStyle(noteFormatToSynthesisStyle(data.profile.slots.noteFormattingStyle));
        }
      })
      .catch(() => { /* Optional profile default. */ });
    const onProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<LearnerProfileState | undefined>).detail;
      if (detail?.slots?.noteFormattingStyle) {
        setProfileNoteStyle(noteFormatToSynthesisStyle(detail.slots.noteFormattingStyle));
      }
    };
    window.addEventListener('pagewise:profile-updated', onProfileUpdated);
    return () => {
      alive = false;
      window.removeEventListener('pagewise:profile-updated', onProfileUpdated);
    };
  }, [accountKey]);
  const [exportGuideState, setExportGuideState] = useState<{ open: boolean; project: string | null }>({ open: false, project: null });
  const [homeSurfaceReq, setHomeSurfaceReq] = useState<{
    version: number;
    surface: 'library' | 'review';
    reviewMode?: 'flashcards' | 'list';
    project?: string | null;
  }>({ version: 0, surface: 'library' });
 const credits=useStudyCredits();
 const [failedAsks,setFailedAsks]=useState<Record<string,{question:string;signature:string;cap?:number;sent:boolean;hasHistory:boolean;plan:SourcePlan;baseIndex:number;citations:CitationItem[]}>>({});
 const [stoppedAsks,setStoppedAsks]=useState<Record<string,StoppedAsk>>({});
 const [editingMessage,setEditingMessage]=useState<{threadId:string;index:number;text:string}|null>(null);
 const [composerEdit,setComposerEdit]=useState<{threadId:string;replaceFromIndex:number}|null>(null);
 const [copiedMsgKey,setCopiedMsgKey]=useState<string|null>(null);
 const copyTimerRef=useRef<number|null>(null);
 const askControllers=useRef(new Map<string,AbortController>());
 useEffect(()=>()=>{
   for(const controller of askControllers.current.values())controller.abort();
   askControllers.current.clear();
   if(copyTimerRef.current!==null)window.clearTimeout(copyTimerRef.current);
 },[]);
 const sending=useRef(new Set<string>());
 const attempts=useRef(new Map<string,AskAttempt>());
 const [focusOpen,setFocusOpen]=useState(false);
 const [focusActive,setFocusActive]=useState(false);
 const [serverFocusSeconds,setServerFocusSeconds]=useState(0);
 const [localStudySeconds,setLocalStudySeconds]=useState(0);
 const lastRealActivityRef=useRef(0);
 const studyDateRef=useRef('');
 const [immersiveFocus,setImmersiveFocus]=useState(false);
 const [avatarMoreOpen,setAvatarMoreOpen]=useState(false);
 const [digestOpen,setDigestOpen]=useState(false);
 const [drawerState,setDrawerState]=useState<DrawerState>(null);
 const [activeFlowSession,setActiveFlowSession]=useState<ActiveFlowSession|null>(null);
 const [readerHeaderHidden,setReaderHeaderHidden]=useState(false);
 const deskRef=useRef<HTMLDivElement>(null);
 const lastReaderScrollTopRef=useRef(0);
 const openDrawer=useCallback((next:DrawerState)=>{
   setDrawerState(next);
   const drawerCourse=typeof next?.payload?.course==='string'?next.payload.course:'';
   if(next?.kind==='memory'&&drawerCourse)setMemoryProject(drawerCourse);
 },[]);
 const closeDrawer=useCallback(()=>{
   setDrawerState(null);
 },[]);
 const [formula,setFormula]=useState<string|null>(null);
 const [formulaImage,setFormulaImage]=useState('');
 const [ocrRunKey,setOcrRunKey]=useState<number|undefined>(undefined);
 const [toolboxInitialTab,setToolboxInitialTab]=useState<'formula_ocr'|'handout_purify'|'smart_exam'|'verify'|'sync'|undefined>(undefined);
 const [syncNotice,setSyncNotice]=useState('');
 function closeToolPanel(){
   setPanel(null);
   setOcrRunKey(undefined);
   setToolboxInitialTab(undefined);
   setSyncNotice('');
 }
 function extractFormulaFromCrop(image?:string){
   const targetImage=image??acceptedCrop.current?.image??'';
   setFormula(null);
   setFormulaImage(targetImage);
   setToolboxInitialTab('formula_ocr');
   setOcrRunKey(Date.now());
   setPanelCourse(doc.course);
   setPanel('mcp');
 }
 function verifyFormula(text:string){
   const trimmed=text.trim();
   if(!trimmed&&acceptedCrop.current?.image){
     extractFormulaFromCrop(acceptedCrop.current.image);
     return;
   }
   setFormula(trimmed);
   setFormulaImage(trimmed?'':acceptedCrop.current?.image??'');
   setToolboxInitialTab('verify');
   setPanelCourse(doc.course);
   setPanel('mcp');
 }
 const [panel,setPanel]=useState<StudyPanel|null>(null);
 const [homeProject,setHomeProject]=useState<string|null>(null);
 const [panelCourse,setPanelCourse]=useState('');
 const [clockOffset,setClockOffset]=useState(0);
 const panelDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
   const node=panelDialog.current;
   if(panel && node && !node.open)node.showModal();
 },[panel]);
 useEffect(()=>{
   if(typeof window==='undefined')return;
   const params=new URLSearchParams(window.location.search);
   const syncParam=params.get('sync');
   if(!syncParam||!syncParam.startsWith('notion_'))return;
   const noticeMap:Record<string,string>={
     notion_connected:'已成功授权连接 Notion 工作区，请选择目标页面开始同步。',
     notion_cancelled:'已取消 Notion 授权。',
     notion_expired:'Notion 授权会话已过期，请重新点击授权。',
     notion_failed:'Notion 授权未完成，请稍后重试。',
   };
   setSyncNotice(noticeMap[syncParam]??'Notion 授权状态已更新。');
   setToolboxInitialTab('sync');
   setPanel('mcp');
   params.delete('sync');
   const nextSearch=params.toString();
   const nextUrl=window.location.pathname+(nextSearch?`?${nextSearch}`:'')+window.location.hash;
   window.history.replaceState(window.history.state,'',nextUrl);
 },[]);
 const [collapsed,collapse]=useState(true);
 const [home,setHome]=useState(true);
 const [notebookOpen,setNotebookOpen]=useState(false);
 const [notePanelHost,setNotePanelHost]=useState<HTMLDivElement|null>(null);
 const [noteView,setNoteView]=useState<NotebookView>({});
 const notebookReturn=useRef<'home'|'reader'>('home');
 const readerBeforeNotebook=useRef<ReaderSnapshot|null>(null);
 const [shelfOverlay,setShelfOverlay]=useState(false);
 const shelfTrigger=useRef<HTMLButtonElement>(null);
 const discussionTrigger=useRef<HTMLButtonElement>(null);
 const panelClose=useRef<HTMLButtonElement>(null);
 const panelHost=useRef<HTMLElement>(null);
 const readerRef=useRef<ReaderHandle|null>(null);
 const questionInput=useRef<HTMLTextAreaElement>(null);
 const [narrowReader,setNarrowReader]=useState(false);
 const [sourceReturn,setSourceReturn]=useState<'home'|'notebook'|null>(null);
 const [sourceFocus,setSourceFocus]=useState<Pick<Selection,'page'|'rect'>|null>(null);
 const [focusHighlightId,setFocusHighlightId]=useState<string|null>(null);
 const sourceTrigger=useRef<HTMLElement|null>(null);
 const displayedHash=useRef('');
 useEffect(()=>{
   const media=matchMedia('(max-width: 959px)');
   const update=()=>setNarrowReader(media.matches);
   update();
   media.addEventListener('change',update);
   return ()=>media.removeEventListener('change',update);
 },[]);
 useEffect(()=>{
   const media=matchMedia('(max-width: 1169px)');
   const update=()=>{setShelfOverlay(media.matches);setLibrary(false);};
   update();
   media.addEventListener('change',update);
   return ()=>media.removeEventListener('change',update);
 },[]);
 const [account,setAccount]=useState(false);
 const [appearanceOpen,setAppearanceOpen]=useState(false);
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
     const previous=displayedHash.current;
     displayedHash.current=window.location.hash;
     const parsedNb=parseNotebookHash(window.location.hash);
     const notebook=parsedNb.isNotebook;
     const reading=window.location.hash==='#reader';
     const origin=reading?window.history.state?.pagewiseSourceReturn:null;
     const source=origin==='home'||origin==='notebook'?origin:null;
     setNotebookOpen(notebook);
     setHome(!reading&&!notebook);
     setSourceReturn(source);
     if(notebook){
       if(parsedNb.mode){
         setNoteView(prev=>prev.mode===parsedNb.mode?prev:{...prev,mode:parsedNb.mode});
       }else if(previous.startsWith('#notebook?')){
         setNoteView(prev=>prev.mode==='document'||!prev.mode?prev:{...prev,mode:'document'});
       }
     }
     if(source){
       const route=parseWorkspaceRoute(window.location.search);
       if(route.document){
         const resolvedDoc=resolveStudyDoc(route.document,docsRef.current);
         setDocId(resolvedDoc?.id??route.document);
       }
       if(route.discussion){setActive(route.discussion);setTab('discussions');}
       if(route.page){
         const linkedThread=route.discussion?threadsRef.current.find(t=>t.id===route.discussion):undefined;
         requestReaderPage(route.page,false,route.highlight,true);
         setSourceFocus({page:route.page,...(linkedThread?.rect&&linkedThread.page===route.page?{rect:linkedThread.rect}:{})});
       }
       setFocusHighlightId(route.highlight??null);
       setMobilePanel(Boolean(route.discussion));
     }else if(reading&&parseNotebookHash(previous).isNotebook){
       const before=readerBeforeNotebook.current;
       if(before){
         restoreAfterReaderReady.current=before;
         setDocId(before.docId);setActive(before.threadId);setTab(before.tab);setMobilePanel(before.panelOpen);
         requestReaderPage(before.location.page,true);
       }
     }
     if(!reading){
       setSourceFocus(null);
       setFocusHighlightId(null);
       setMobilePanel(false);
       if(!notebook){returnLocation.current=null;setCanReturnToReading(false);}
       const trigger=sourceTrigger.current;
       if(trigger){
         sourceTrigger.current=null;
         if(!trigger.matches('.fc-link-btn, .fc-source-chip')){
           requestAnimationFrame(()=>{
             if(trigger.isConnected)trigger.focus({preventScroll:true});
             else if(notebook)document.querySelector<HTMLElement>('.nl-note-title')?.focus({preventScroll:true});
           });
         }
       }
     }
   };
   update();
   window.addEventListener('hashchange',update);
   window.addEventListener('popstate',update);
   return ()=>{window.removeEventListener('hashchange',update);window.removeEventListener('popstate',update);};
 },[]);
 function navigate(reading:boolean){
   setHome(!reading);
   setNotebookOpen(false);
   const hash=reading?'#reader':'#home';
   if(window.location.hash!==hash)window.location.hash=hash;
   setLibrary(false);
 }
 function openNotebook(project?:string,threadId?:string,noteId?:string,mode?:NotebookSurfaceMode){
   if(!notebookOpen){
     notebookReturn.current=home?'home':'reader';
     readerBeforeNotebook.current=readerSnapshot();
   }
   setNoteView({project,threadId,noteId,mode});
   setHome(false);setNotebookOpen(true);setLibrary(false);
   const targetHash=notebookHashForMode(mode);
   if(window.location.hash!==targetHash)window.location.hash=targetHash;
 }
 function openMarginNotes(noteId?:string,filterThread=true){
   setNoteView({project:doc.course,
     ...(filterThread&&!thread.id.startsWith('draft-')?{threadId:thread.id}:{}),noteId});
   setTab('note');setLibrary(false);setMobilePanel(true);
 }
 const [readerRequest,setReaderRequest]=useState<{resume:boolean;revision:number;spotlight?:boolean}>({resume:true,revision:0,spotlight:false});
 function lastPage(id:string){
   return readProgress(id)?.page??1;
 }
 function requestReaderPage(value:number,resume=false,highlightId?:string,spotlight=false){
   setFocusHighlightId(highlightId??null);
   setSourceFocus(null);
   setReaderRequest(request=>({resume,revision:request.revision+1,spotlight:Boolean(spotlight||highlightId)}));
   setPage(value);
 }
 function openDocument(rawItem:StudyDoc, sourcePage?:number, threadId?:string){
   const item=rawItem.id==='sample'?(docsRef.current.find(isSampleDoc)??rawItem):rawItem;
   if(window.history.state?.pagewiseSourceReturn){
     const state={...window.history.state};
     delete state.pagewiseSourceReturn;
     window.history.replaceState(state,'');
   }
   setSourceReturn(null);setSourceFocus(null);setFocusHighlightId(null);
   returnLocation.current=null;restoreAfterReaderReady.current=null;setCanReturnToReading(false);
   if(docId!==item.id||home){
     setDocId(item.id);
     requestReaderPage(sourcePage??lastPage(item.id),sourcePage===undefined);
     const targetDraft=pickDocumentDraftTarget({
       docId:item.id,
       storedDrafts:draftsForDoc(draftsRef.current,item.id),
       threads,
       omitImage,
       omitPrimary,
       extras,
       questions,
     });
     if(targetDraft.kind==='stored'&&applyDraft(targetDraft.draft,{known:threads})){setTab('discussions');}
     else if(targetDraft.kind==='memory'){setActive(targetDraft.threadId);setTab('discussions');}
     else newQuestion();
   }else if(sourcePage!==undefined){requestReaderPage(sourcePage);}
   if(threadId){setActive(threadId);setTab('discussions');const saved=draftForThread(draftsRef.current,threadId);if(saved)applyDraftContent(saved);}
   setMobilePanel(!!threadId);navigate(true);void organize(item,{visit:true});
 }
 function openImport(project?:string){
   setCourse(project??'');setFile(null);
   setError('');setUpload(true);
 }
 function handleHomeDropFile(file: File, course?: string) {
   setCourse(course ?? '');
   setFile(null);
   setUpload(true);
   dropped(file);
 }
 const [profile,setProfile]=useState<PublicProfile|null>();
 const personal=profile??null;
 const sourcePreference='pagewise:source:'+accountKey;
 const profileRequest=useRef<AbortController|null>(null);
 const chooseProfile=useCallback((profile:PublicProfile|null)=>{
   profileRequest.current?.abort();
   setProfile(profile);
   try{
     if(profile)localStorage.removeItem(sourcePreference);
     else localStorage.setItem(sourcePreference,'site');
   }catch{ /* The explicit choice still applies in this tab. */ }
 },[sourcePreference]);
 useEffect(()=>{
   const controller=new AbortController();
   profileRequest.current=controller;
   if(new URLSearchParams(location.search).get('status')==='connected'&&new URLSearchParams(location.search).get('provider_oauth')==='openrouter')return;
   request<{profile:PublicProfile|null}>('/personal-api',{cache:'no-store',signal:controller.signal})
     .then(({profile})=>{
       if(controller.signal.aborted)return;
       setProfile(profile??null);
       if(!profile)return;
       try{
         if(localStorage.getItem(sourcePreference)==='site'){setProfile(null);return;}
         const model=localStorage.getItem('pagewise:personal-model:'+accountKey+':'+profile.revision);
         if(model&&profile.models?.includes(model))choosePersonal({model,revision:profile.revision});
       }catch{ /* Browser storage may be disabled. */ }
     })
     .catch(()=>{if(!controller.signal.aborted){
       setProfile(null);
       setProviderNotice('个人模型配置暂时无法读取，请打开模型来源重试。');
     }});
   return ()=>controller.abort();
 },[accountKey,sourcePreference]);
 const [personalChoice,choosePersonal]=useState({revision:'',model:''});
 const [providerNotice,setProviderNotice]=useState('');
 const personalModel=personal&&personalChoice.revision===personal.revision&&(personal.models??[personal.model]).includes(personalChoice.model)?personalChoice.model:personal?.model;
 const personalVision=!!(personal&&personalModel&&(personal.visionModels??(personal.vision?[personal.model]:[])).includes(personalModel));
 const fallbackModels=useMemo(()=>siteProviderName ? buildCompatFallbackModels(defaultSiteModel) : undefined,[siteProviderName,defaultSiteModel]);
 const [settings,changeSettings,discovery]=useTutorSettings({defaultModel:defaultSiteModel,fallbackModels});
 const siteModelsStatus:SiteModelStatus=discovery.rawStatus;
 const saveMode=profile===undefined?'pending':noteSaveMode(siteModelsStatus,!!personal);
 const availability=siteModelsStatus==='unconfigured'
   ? {...discovery,status:'empty' as const,ready:false,models:[],message:'站点默认模型未配置，可接入个人 API 或订阅账号。'}
   : discovery;
 const normalizedSiteModels=useMemo(
   ()=>availability.models.map(item=>
     INTERNAL_TEST_TUTOR_RE.test(item.id)||INTERNAL_TEST_TUTOR_RE.test(item.label)
       ? {...item,label:t('站点默认助教')}
       : item,
   ),
   [availability.models,t],
 );
 const displayAvailability=useMemo(
   ()=>({...availability,models:normalizedSiteModels}),
   [availability,normalizedSiteModels],
 );
 const [savedProjects,setSavedProjects]=useState<string[]>([]);
 const [docs,setDocs]=useState<StudyDoc[]>([]),[threads,setThreads]=useState<Discussion[]>([]),[docId,setDocId]=useState('sample'),[active,setActive]=useState('draft-initial'),[page,setPage]=useState(1);
 const threadVersions=useRef(new Map<string,number>());
 const [originPageByThread,setOriginPageByThread]=useState<Record<string,number>>({});
 const docsRef=useRef<StudyDoc[]>([]);
 useEffect(()=>{docsRef.current=docs;},[docs]);
 const threadsRef=useRef<Discussion[]>([]);
 useEffect(()=>{threadsRef.current=threads;},[threads]);
 const [freshUpload,setFreshUpload]=useState<{id:string;file:File}|null>(null);
 const [uploadEntries,setUploadEntries]=useState<Map<string,UploadEntry>>(()=>new Map());
 const uploadPayloads=useRef(new Map<string,{file:File;bytes:ArrayBuffer}>());
 const tempToRealDocId=useRef(new Map<string,string>());
 const uploadRenderKeys=useRef(new Map<string,string>());
 const pendingUploads=useRef(new Map<string,Promise<string>>());
 const uploadDialogRef=useRef<HTMLElement>(null);
 const removeDialogRef=useRef<HTMLElement>(null);
 const prewarmReaderEngine=useCallback((name:string)=>{
   void loadReader();
   if(/\.pptx$/i.test(name))void import('@office-kit/pptx');
   else void import('pdfjs-dist');
 },[]);
 useEffect(()=>{
   if(freshUpload&&(home||freshUpload.id!==docId))setFreshUpload(null);
 },[docId,freshUpload,home]);
 const [questions,setQuestions]=useState<Record<string,string>>({}),[pending,setPending]=useState<Record<string,boolean>>({}),[errors,setErrors]=useState<Record<string,string>>({});
 const [draftBook,setDraftBook]=useState<DraftBook>(emptyDraftBook());
 const draftsRef=useRef<DraftBook>(emptyDraftBook());
 const storedDrafts=useRef<string|null>(null);
 const [draftToDelete,setDraftToDelete]=useState<WorkspaceDraft|null>(null);
 const draftDeleteDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
   if(draftToDelete&&!draftDeleteDialog.current?.open)draftDeleteDialog.current?.showModal();
 },[draftToDelete]);
 const [cropPending,setCropPending]=useState(false);
 const [tab,setTab]=useState<'discussions'|'memory'|'note'>('discussions'),[upload,setUpload]=useState(false),[uploading,setUploading]=useState(false),[course,setCourse]=useState('信号与系统'),[file,setFile]=useState<File|null>(null),[error,setError]=useState(''),[library,setLibrary]=useState(false),[mobilePanel,setMobilePanel]=useState(false);
 const [importDragOver,setImportDragOver]=useState(false);
 const [remove,setRemove]=useState<{kind:'doc'|'thread';id:string;name:string}|null>(null),[deleting,setDeleting]=useState(false);
 useEffect(()=>{
   if(typeof window==='undefined')return;
   const url=new URL(window.location.href);
   const provider=url.searchParams.get('provider_oauth');
   if(provider!=='openrouter')return;
   const status=url.searchParams.get('status');
   const reason=url.searchParams.get('reason');
   const controller=new AbortController();
   let noticeTimer:number|undefined;
   const returnTimer=window.setTimeout(async()=>{
     url.searchParams.delete('provider_oauth');
     url.searchParams.delete('status');
     url.searchParams.delete('reason');
     window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);

     if(status==='connected'){
       try {
         const response=await fetch('/api/study/personal-api',{cache:'no-store',signal:controller.signal});
         const data=response.ok?await response.json() as {profile?:PublicProfile|null}:null;
         if(controller.signal.aborted)return;
         if(!data?.profile)throw new Error();
         chooseProfile(data.profile);
         setProviderNotice('已接入 OpenRouter，当前使用个人线路。');
         noticeTimer=window.setTimeout(()=>setProviderNotice(''),8000);
       } catch {
         if(!controller.signal.aborted){
           setProfile(null);
           setError('OpenRouter 已授权，暂时无法加载配置。请打开模型来源重试。');
         }
       }
       return;
     }
     const exchangeFailed='OpenRouter 授权回调未能换取有效密钥，请重试或改用手动 API Key。';
     const errorByReason=new Map([
       ['unauthenticated','请先登录页边账号后再授权 OpenRouter。'],
       ['invalid_state','OpenRouter 授权状态已失效或过期，请重新发起授权。'],
       ['exchange_failed',exchangeFailed],
       ['invalid_key',exchangeFailed],
       ['vault_full','云端配置库已满（最多 20 个），请先删除不需要的配置后重试。'],
     ]);
     setError(errorByReason.get(reason??'')??'OpenRouter 授权未完成，请稍后重试。');
   },0);
   return ()=>{
     window.clearTimeout(returnTimer);
     if(noticeTimer!==undefined)window.clearTimeout(noticeTimer);
     controller.abort();
   };
 },[chooseProfile]);
 const [quote,setQuote]=useState<{threadId:string;answerIndex:number;page:number;text:string}|null>(null);
 const [threadSearch,setThreadSearch]=useState('');const [citationNotice,setCitationNotice]=useState('');
 const [practiceDrafts,setPracticeDrafts]=useState<Record<string,boolean>>({});
 useEffect(()=>{setQuote(null);setCitationNotice('');},[active]);
 const lookup=useRef<PageReader|null>(null);
 const currentDocumentId=useRef(docId);
 currentDocumentId.current=docId;
 const [readerPages,setReaderPages]=useState({docId:'',count:0});
 const onReaderReady=useCallback(()=>{
   const id=currentDocumentId.current, count=lookup.current?.count??0;
   setReaderPages(previous=>previous.docId===id&&previous.count===count?previous:{docId:id,count});
   if(count>0){
     setPage(prev=>prev>count?count:prev<1?1:prev);
   }
   const target=restoreAfterReaderReady.current;
   if(target?.docId===currentDocumentId.current){
     lookup.current?.restoreLocation(target.location);
     restoreAfterReaderReady.current=null;
   }
 },[]);
 const cropTargets=useRef(new Map<string,{docId:string;activeId:string;question:string}>());
 const acceptedCrop=useRef<{
   captureId: string; docId: string; threadId: string; page: number; image: string; rect: number[]; primary: boolean;
 } | null>(null);
 const returnLocation=useRef<ReaderSnapshot|null>(null);
 const restoreAfterReaderReady=useRef<{docId:string;location:ReturnType<PageReader['getLocation']>}|null>(null);
 const [canReturnToReading,setCanReturnToReading]=useState(false);
 const [memoryProject,setMemoryProject]=useState<string|null>(null);
 const freeQuestion=!!personal;
 const modelSignature=JSON.stringify(personal?{source:'personal',revision:personal.revision,model:personalModel}:settings);
 const currentModel=useRef(modelSignature);
 useLayoutEffect(()=>{
   currentModel.current=modelSignature;
   return ()=>{currentModel.current='';};
 },[modelSignature]);
 const answerLimit=chargeLimit(credits.account,'answerCap');
 const memoryLimit=chargeLimit(credits.account,'memoryCap');
 const insufficientCredits=!freeQuestion&&!!credits.account&&answerLimit===0;
 const creditBlocked=!freeQuestion&&(credits.loading||!credits.account||insufficientCredits);
 const sourceLabel=resolveActiveSourceLabel(personal,locale,siteProviderName);
 const activeModelLabel=resolveActiveModelLabel(personal,personalModel,settings.model,locale,siteProviderName,normalizedSiteModels);
 const pricing=credits.account?.pricing;
 const pricePending=credits.loading?t('正在读取学习额度…'):t(credits.error);
 const newAnswerPrice=!freeQuestion&&!credits.account?pricePending:'';
 const creditSummary=freeQuestion
   ? t('个人 API · 不消耗站点额度')
   : credits.account
     ? t('学习额度 {balance} 分',{balance:formatCompactCreditCap(credits.account.availableBalance)})
     : '';
 const memoryPriceLabel=freeQuestion?t('{source}整理',{source:sourceLabel}):availability.status==='empty'?t(availability.message):pricing
   ? t('按实际用量计入学习额度')
   : pricePending;
 const automaticPriceLabel='';
 const refreshQuote=credits.refresh;
 const personalRevision=personal?.revision;
 const memoryReady=freeQuestion||!!(availability.ready&&!credits.loading&&memoryLimit>0);
 const memory=useProjectMemory({
   personalRevision,
   personalModel,
   settings,
   modelSignature,
   freeQuestion,
   memoryReady,
   memoryLimit,
   refreshQuote,
 });
 const [highlightsByDoc,setHighlightsByDoc]=useState<Record<string,StudyHighlight[]>>({});
 const loadedHighlightsRef=useRef(new Set<string>());
 const highlightLoads=useRef(new Map<string, Promise<void>>());
 const highlightLocalCreates=useRef(new Map<string, Map<string, StudyHighlight>>());
 const highlightLocalDeletes=useRef(new Map<string, Set<string>>());
 const hasLoadedHighlights=useCallback((id:string)=>loadedHighlightsRef.current.has(id),[]);
 const loadDocHighlights=useCallback((id:string):Promise<void>=>{
   if(id==='sample'||loadedHighlightsRef.current.has(id))return Promise.resolve();
   const loads=highlightLoads.current;
   const existing=loads.get(id);
   if(existing)return existing;
   highlightLocalCreates.current.set(id, new Map());
   highlightLocalDeletes.current.set(id, new Set());
   const loading=request<{highlights:StudyHighlight[]}>('/highlights?docId='+encodeURIComponent(id),{cache:'no-store'})
     .then(({highlights})=>{
       if(!Array.isArray(highlights))throw Error('Invalid highlights response');
       if(loads.get(id)!==loading)return;
       loadedHighlightsRef.current.add(id);
       const localCreated=highlightLocalCreates.current.get(id);
       const localDeleted=highlightLocalDeletes.current.get(id);
       setHighlightsByDoc(previous=>{
         const merged=highlights.filter(item=>!localDeleted?.has(item.id));
         if(localCreated&&localCreated.size>0){
           const seen=new Set(merged.map(item=>item.id));
           for(const [hlId,hl] of localCreated){
             if(!localDeleted?.has(hlId)&&!seen.has(hlId))merged.push(hl);
           }
         }
         return {...previous,[id]:merged};
       });
     }).finally(()=>{
       if(loads.get(id)===loading){
         loads.delete(id);
         highlightLocalCreates.current.delete(id);
         highlightLocalDeletes.current.delete(id);
       }
     });
   loads.set(id,loading);
   return loading;
 },[]);
 const [notebookMounted,setNotebookMounted]=useState(false);
 const pendingHighlightThreads=useRef<Record<string,string>>({});
 const pendingHighlightNotes=useRef<Record<number,string>>({});
 const saveHighlightId=useRef<string|null>(null);
 const highlightUpdateQueues=useRef<Map<string,Promise<unknown>>>(new Map());
 const handleUpdateHighlight=useCallback((id:string,patch:HighlightUpdateInput):Promise<StudyHighlight|null>=>{
   const prev=highlightUpdateQueues.current.get(id)??Promise.resolve();
   const next=prev.catch(()=>null).then(async()=>{
     try{
       const res=await fetch(`/api/study/highlights/${encodeURIComponent(id)}`,{
         method:'PATCH',
         headers:{'Content-Type':'application/json'},
         body:JSON.stringify(patch),
       });
       const data=await res.json().catch(()=>null) as {highlight?:StudyHighlight;error?:string}|null;
       if(!res.ok||!data?.highlight){
         setError(data?.error||'高亮批注保存失败，请重试。');
         return null;
       }
       const updated=data.highlight;
       setHighlightsByDoc(current=>({
         ...current,
         [updated.docId]:(current[updated.docId]??[]).map(item=>item.id===updated.id?updated:item),
       }));
       return updated;
     }catch{
       setError('高亮批注保存失败，请重试。');
       return null;
     }
   });
   const cleanup=next.finally(()=>{
     if(highlightUpdateQueues.current.get(id)===cleanup)highlightUpdateQueues.current.delete(id);
   });
   highlightUpdateQueues.current.set(id,cleanup);
   return next;
 },[]);
 const [inserts,setInserts]=useState<NotebookInsert[]>([]);
 const pendingDirectInserts=useRef(new Map<number,NotebookInsert>());
 const noteInsertId=useRef(0);
 const [latestFeedback,setLatestFeedback]=useState<{id:number;result?:NotebookInsertResult}|null>(null);
 const insertWaiters=useRef(new Map<number,(ok:boolean)=>void>());
 const [saveIntent,setSaveIntent]=useState<NoteSaveIntent|null>(null);
 const [saveBusy,setSaveBusy]=useState(false);
 const [saveReceipt,setSaveReceipt]=useState<NoteSaveReceipt|undefined>(undefined);
 const saveInsert=useRef<number|null>(null);
 const [retryInsertId,setRetryInsertId]=useState<number|null>(null);
 const onNoteInsertResult=useCallback((result:NotebookInsertResult)=>{
   setLatestFeedback({id:result.id,result});
   if(result.status==='saved'){
     setInserts(previous=>previous.filter(item=>item.id!==result.id));
     const waiter=insertWaiters.current.get(result.id);
     if(waiter){insertWaiters.current.delete(result.id);waiter(true);}
     if(result.noteId){
       setError('');
       const linkedHighlight=pendingHighlightNotes.current[result.id];
       if(linkedHighlight){
         delete pendingHighlightNotes.current[result.id];
         void handleUpdateHighlight(linkedHighlight,{noteId:result.noteId});
       }
     }
   } else if(result.status==='error'){
     const waiter=insertWaiters.current.get(result.id);
     if(waiter){insertWaiters.current.delete(result.id);waiter(false);}
   }
   if(saveInsert.current!==result.id)return;
   setRetryInsertId(null);
   setSaveReceipt({status:result.status,...(result.noteId?{noteId:result.noteId}:{}),...(result.noteTitle?{noteTitle:result.noteTitle}:{}),...(result.noteNumber?{noteNumber:result.noteNumber}:{}),...(result.error?{error:result.error}:{})});
   if(result.status!=='saving')setSaveBusy(false);
 },[handleUpdateHighlight]);
 const [notes,setNotes]=useState<StudyNote[]>([]);
 const onNotesChange=useCallback((next:StudyNote[])=>{
   setNotes(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);
 },[]);
 const [creatingConversationNote,setCreatingConversationNote]=useState(false);
 const latestInsertId=latestFeedback?.id??null;
 const latestNoteResult=latestFeedback?.result;
 const [dismissedInsertId,setDismissedInsertId]=useState<number|null>(null);
 const showNoteFeedback=Boolean(latestInsertId!==null&&latestInsertId!==dismissedInsertId);
 const noteContextRef=useRef({docId,page,active});
 useEffect(()=>{
   if(latestInsertId===null||latestNoteResult?.status!=='saved'||latestInsertId===dismissedInsertId)return;
   const timer=window.setTimeout(()=>setDismissedInsertId(latestInsertId),5000);
   return ()=>window.clearTimeout(timer);
 },[latestInsertId,latestNoteResult?.status,dismissedInsertId]);
 useEffect(()=>{
   const prev=noteContextRef.current;
   const changed=prev.docId!==docId||prev.page!==page||prev.active!==active;
   noteContextRef.current={docId,page,active};
   if(changed&&latestInsertId!==null&&latestNoteResult?.status!=='saving'){
     setDismissedInsertId(latestInsertId);
   }
 },[docId,page,active,latestInsertId,latestNoteResult?.status]);
 const [extras,setExtras]=useState<Record<string,CitationItem[]>>({});
 const [attachmentReads,setAttachmentReads]=useState<Record<string,number>>({});
 const citations=extras[active]??EMPTY_CITATIONS;
 const [omitPrimary,setOmitPrimary]=useState<Record<string,boolean>>({});
 const [omitImage,setOmitImage]=useState<Record<string,boolean>>({});
 const [missingDraftImages,setMissingDraftImages]=useState<Record<string,boolean>>({});
 const needsDraftImages=!!missingDraftImages[active];
 function discardAttempt(id:string){
   const attempt=attempts.current.get(id);
   if(!attempt)return;
   attempts.current.delete(id);
   setFailedAsks(values=>{const next={...values};delete next[id];return next;});
   setErrors(values=>({...values,[id]:''}));
   if(attempt.optimistic)setThreads(values=>updateThread(values,id,item=>
     item.messages.at(-1)?.role==='user'&&item.messages.at(-1)?.content===attempt.question
       ?{...item,messages:item.messages.slice(0,-1)}:item));
 }
 function addCitation(id:string,selection:DraftCitation,attachmentId=crypto.randomUUID()){
   const current=extras[id]||[];
   const primary=id===active?(primaryImage?1:0)+(primaryTextVisible?1:0):0;
   if(current.length+(attachmentReads[id]??0)+primary>=MAX_MESSAGE_SOURCES){
     if(id===active)setCitationNotice(citationLimitFeedback());
     return false;
   }
   discardAttempt(id);
   setExtras(v=>({...v,[id]:[...(v[id]||[]),{...selection,kind:selection.kind??(selection.image?'attachment':'selection'),attachmentId}]}));
   if(id===active)setCitationNotice('');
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
   else if(supported.length!==images.length)setError('图片必须非空，且每张最多 8 MB。');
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
     memory.invalidate(item.course);
     memory.invalidate(target);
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
 function dropped(f:File,c?:string){if(!/\.(pdf|pptx)$/i.test(f.name)||f.size>50*1024*1024){setFile(null);setError('请选择 50 MB 以内的 PDF 或 PPTX');return}setError('');setFile(f);prewarmReaderEngine(f.name);if(c)setCourse(c);setUpload(true);}
 const samplePromise=useRef<Promise<string>|null>(null), savedDoc=useRef(''), bottom=useRef<HTMLDivElement>(null);
 const followDiscussion=useRef(true);
 const discussionSeen=useRef('');
 const [unseenReply,setUnseenReply]=useState(false);
 const question=questions[active]||''; const setQuestion=(value:string)=>setQuestions(v=>({...v,[active]:value}));
 const doc=docs.find(d=>d.id===docId)||sample; const allItems=documentThreads(threads,doc.id); const items=allItems.filter(t=>t.messages.length>0||notes.some(note=>note.sources.some(source=>source.threadId===t.id))); const existing=allItems.find(t=>t.id===active); const thread:Discussion=existing??{id:active,docId:doc.id,page,messages:[]}; const currentPending=!!pending[active];
 const primaryImage=omitImage[active]?undefined:thread?.image;
 const croppedImageCount=(primaryImage?1:0)+citations.filter(item=>!!item.image).length;
 const primaryTextVisible=!!thread.text&&thread.text!=='按页提问'&&!omitPrimary[active];
 const handPicked=(primaryTextVisible?1:0)+(primaryImage?1:0)+citations.length;
 const canAppendToCurrent=!currentPending&&(thread.messages.length>0||handPicked>0||!!question.trim());
 const failedAsk=failedAsks[active]?.signature===modelSignature?failedAsks[active]:undefined;
 const replayQuestion=!!failedAsk&&failedAsk.question===question.trim();
 const hasRecordedHistory=failedAsks[active]?.hasHistory??(thread.messages.length>0);
 const materialPlan=replayQuestion?failedAsk.plan:planQuestionSources(question,page,handPicked,hasRecordedHistory,thread.text==='按页提问',readerPages.docId===doc.id?readerPages.count:undefined,true);
 const plannedPages=materialPlan.pages.join(locale==='en'?', ':'、');
 const automaticMaterials=materialPlan.error?t(materialPlan.error)
   :!materialPlan.overview&&materialPlan.pages.length>0?(materialPlan.pages.length===1?t('将读取第 {page} 页',{page:materialPlan.pages[0]}):t('将读取第 {pages} 页',{pages:plannedPages}))
   :'';
 const manualItems:CitationItem[]=[
   ...(primaryTextVisible?[{attachmentId:'primary-text',page:thread.page,text:thread.text,rect:thread.image?undefined:thread.rect}]:[]),
   ...(primaryImage?[{attachmentId:'primary-image',page:thread.page,image:primaryImage,rect:thread.rect}]:[]),
   ...citations,
 ];
 const replayLabel='';
 const priceLabel=replayLabel||newAnswerPrice;
 const ready=personal?(!primaryImage||personalVision):availability.ready;
 function removePrimaryImage(){discardAttempt(active);setOmitImage(value=>({...value,[active]:true}));}
 function removeMaterial(id:string){
   setCitationNotice('');
   discardAttempt(active);
   if(id==='primary-image')removePrimaryImage();
   else if(id==='primary-text')setOmitPrimary(values=>({...values,[active]:true}));
   else setExtras(values=>({...values,[active]:(values[active]??[]).filter(item=>item.attachmentId!==id)}));
 }
 function moveComposerInputs(from:string,to?:string){
   setQuestions(values=>moveComposerValue(values,from,to));
   setExtras(values=>moveComposerValue(values,from,to));
   setOmitPrimary(values=>moveComposerValue(values,from,to));
   setOmitImage(values=>moveComposerValue(values,from,to));
   setMissingDraftImages(values=>moveComposerValue(values,from,to));
   setPracticeDrafts(values=>moveComposerValue(values,from,to));
 }
 function clearDraftEditor(id:string){
   moveComposerInputs(id);
   discardAttempt(id);
   delete pendingHighlightThreads.current[id];
   setErrors(values=>moveComposerValue(values,id));
   setQuote(value=>value?.threadId===id?null:value);
   if(active===id)setCitationNotice('');
   if(id.startsWith('draft-')){
     setThreads(values=>values.filter(item=>item.id!==id));
     if(active===id)setActive('draft-'+crypto.randomUUID());
   }
 }
 function syncStoredDrafts(raw:string|null){
   if(raw===storedDrafts.current)return;
   const next=parseDraftBook(raw);
   for(const id of Object.keys(draftsRef.current.drafts)){
     if(!draftForThread(next,id)&&!sending.current.has(id))clearDraftEditor(id);
   }
   storedDrafts.current=raw;
   draftsRef.current=next;
   setDraftBook(next);
 }
 const refreshStoredDrafts=useEffectEvent(()=>{
   try{syncStoredDrafts(localStorage.getItem(draftStorageKey(accountKey)));}
   catch{ /* Storage is optional for session-only drafts. */ }
 });
 useEffect(()=>{
   refreshStoredDrafts();
   const onStorage=(event:StorageEvent)=>{
     if(event.key===null||event.key===draftStorageKey(accountKey))refreshStoredDrafts();
   };
   window.addEventListener('storage',onStorage);
   return ()=>window.removeEventListener('storage',onStorage);
 },[accountKey]);
 function writeDraftBook(update:(book:DraftBook)=>DraftBook,{editing,deleting}:{editing?:string;deleting?:string}={}){
   const key=draftStorageKey(accountKey);
   const before=draftsRef.current;
   try{syncStoredDrafts(localStorage.getItem(key));}catch{ /* Keep editing in memory. */ }
   const current=draftsRef.current;
   if(editing&&draftForThread(before,editing)&&!draftForThread(current,editing))return false;
   const next=update(current);
   if(next===current)return true;
   try{
     const raw=JSON.stringify(next);
     localStorage.setItem(key,raw);
     storedDrafts.current=raw;
   }catch{
     if(deleting&&draftForThread(parseDraftBook(storedDrafts.current),deleting)){
       setError('未能删除本机保存的草稿，请重试。');
       return false;
     }
   }
   draftsRef.current=next;
   setDraftBook(next);
   return true;
 }
 useEffect(()=>{
   if(!libraryLoaded)return;
   const stored=draftForThread(draftsRef.current,active);
   if(stored&&stored.docId!==doc.id&&!(stored.docId==='sample'&&doc.id===savedDoc.current))return;
   // History navigation can select a discussion without going through openDraft.
   if(stored&&questions[active]===undefined&&extras[active]===undefined){
     applyDraft(stored);
     return;
   }
   const draft:WorkspaceDraft={docId:doc.id,threadId:active,text:question,
     selection:{page:thread.page,...(thread.text&&thread.text!=='按页提问'?{text:thread.text}:{}),...(thread.rect?{rect:thread.rect}:{}),...(primaryImage&&active.startsWith('draft-')?{image:primaryImage}:{})},
     citations,
     omitPrimary:!!omitPrimary[active],omitImage:!!omitImage[active],imageLost:needsDraftImages,updatedAt:Date.now()};
   writeDraftBook(book=>saveDraft(book,draft),{editing:active});
 },[libraryLoaded,active,question,citations,doc.id,thread.page,thread.text,thread.rect,thread.image,primaryImage,needsDraftImages,omitPrimary[active],omitImage[active],accountKey]);
 useEffect(()=>{
   if(!libraryLoaded)return;
   const hash=notebookOpen?notebookHashForMode(noteView.mode):home?'#home':'#reader';
   const route={document:docId,...(active&&!active.startsWith('draft-')?{discussion:active}:{}),...(Number.isSafeInteger(page)&&page>0?{page}:{}),...(focusHighlightId?{highlight:focusHighlightId}:{})};
   // A Home or Notebook history entry opens that surface when revisited.
   const rawNext=workspaceRouteUrl({pathname:window.location.pathname,hash},hash==='#reader'?route:{});
   const currentParams=new URLSearchParams(window.location.search);
   let next=rawNext;
   if(currentParams.get('devClock')==='1'&&!rawNext.includes('devClock=')){
     const hashIdx=rawNext.indexOf('#');
     const base=hashIdx>=0?rawNext.slice(0,hashIdx):rawNext;
     const suffix=hashIdx>=0?rawNext.slice(hashIdx):'';
     next=`${base}${base.includes('?')?'&':'?'}devClock=1${suffix}`;
   }
   const state={...window.history.state};
   if(hash==='#reader'&&docId==='sample')state.sampleOwner=accountKey;
   else delete state.sampleOwner;
   if(window.location.pathname+window.location.search+window.location.hash!==next||window.history.state?.sampleOwner!==state.sampleOwner){
     window.history.replaceState(state,'',next);
   }
 },[libraryLoaded,docId,active,page,focusHighlightId,home,notebookOpen,noteView.mode,accountKey]);
 function applyDraftContent(draft:WorkspaceDraft,discussion=threads.find(item=>item.id===draft.threadId&&item.docId===draft.docId)){
   const hasLiveImages=extras[draft.threadId]?.some(item=>!!item.image)
     || (draft.threadId.startsWith('draft-')&&threads.some(item=>item.id===draft.threadId&&!!item.image));
   setQuestions(value=>({...value,[draft.threadId]:draft.text}));
   setExtras(value=>value[draft.threadId]?value:{...value,[draft.threadId]:draft.citations.map(item=>({...restoreAnswerCitation(item,discussion),attachmentId:crypto.randomUUID()}))});
   setOmitPrimary(value=>({...value,[draft.threadId]:draft.omitPrimary}));
   setOmitImage(value=>({...value,[draft.threadId]:draft.omitImage}));
   setMissingDraftImages(value=>({...value,[draft.threadId]:value[draft.threadId]??(draft.imageLost&&!hasLiveImages)}));
 }
 function applyDraft(draft:WorkspaceDraft,{moveReader=false,known}:{moveReader?:boolean;known?:Discussion[]}={}){
   const list=known??threads;
   const discussion=list.find(item=>item.id===draft.threadId&&item.docId===draft.docId);
   if(!draft.threadId.startsWith('draft-')&&!discussion)return false;
   setThreads(current=>current.some(item=>item.id===draft.threadId)?current:[...current,{id:draft.threadId,docId:draft.docId,page:draft.selection?.page??1,messages:[],
     ...(draft.selection?.text?{text:draft.selection.text}:{}),...(draft.selection?.rect?{rect:draft.selection.rect}:{})}]);
   setActive(draft.threadId);
   applyDraftContent(draft,discussion);
   if(moveReader&&draft.selection?.page)requestReaderPage(draft.selection.page);
   return true;
 }
 // Restoring text and citations must not move the reader: the saved reading
 // position (resume) already decided where the student was.
 function restoreDraft(docId:string,known:Discussion[],preferred?:string){
   const direct=preferred?draftForThread(draftsRef.current,preferred):undefined;
   if(direct?.docId===docId)return applyDraft(direct,{known});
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
 function draftBusy(id:string){
   return !!pending[id]||sending.current.has(id)||!!attachmentReads[id]||creatingConversationNote
     ||Array.from(cropTargets.current.values()).some(target=>target.activeId===id);
 }
 function draftLabel(draft:WorkspaceDraft){
   return draft.text.trim()||draft.selection?.text||draft.citations.map(citationText).find(Boolean)
     ||t('第 {0} 页选区',{0:draft.selection?.page??1});
 }
 function deleteUnsentDraft(draft:WorkspaceDraft){
   if(draftBusy(draft.threadId))return;
   if(!writeDraftBook(book=>removeDraft(book,draft.threadId),{deleting:draft.threadId})){
     draftDeleteDialog.current?.close();
     return;
   }
   draftDeleteDialog.current?.close();
   clearDraftEditor(draft.threadId);
   requestAnimationFrame(()=>panelHost.current?.querySelector<HTMLElement>('.unsent-drafts button:enabled, .panel-tabs [aria-pressed="true"]')?.focus({preventScroll:true}));
 }
 function captureCrop(selection:Selection & {captureId?:string}){
   const {captureId,...screenshot}=selection;
   const {image,rect}=screenshot;
   const target=captureId?cropTargets.current.get(captureId):undefined;
   if(!captureId||!image||!rect||!target)return false;
   const currentContext=target.docId===doc.id&&target.activeId===active;
   const existingTarget=threads.find(item=>item.id===target.activeId&&item.docId===target.docId);
   const targetQuestion=currentContext?question:(questions[target.activeId]??target.question);
   const targetCitations=extras[target.activeId]||[];
   const idBelongsToOtherDocument=threads.some(item=>item.id===target.activeId&&item.docId!==target.docId);
   const needsNewDraft=idBelongsToOtherDocument||!!pending[target.activeId]||sending.current.has(target.activeId)
     ||(!targetQuestion.trim()&&!targetCitations.length&&!!existingTarget?.messages.length);
   const id=needsNewDraft?'draft-'+crypto.randomUUID():target.activeId;
   let primary=true;
   if(needsNewDraft||!existingTarget){
     setThreads(value=>value.some(item=>item.id===id&&item.docId===target.docId)
       ?value:[...value,{...screenshot,id,docId:target.docId,messages:[]}]);
     setOmitImage(value=>({...value,[id]:false}));
     if(needsNewDraft&&currentContext){setActive(id);setTab('discussions');}
   }else if(!existingTarget.image&&!existingTarget.text&&!targetCitations.length&&!targetQuestion.trim()){
     setThreads(value=>updateThread(value,id,item=>({...item,page:screenshot.page,image,rect})));
     setOmitImage(value=>({...value,[id]:false}));
   }else{
     const primaryImages=existingTarget.image&&!omitImage[id]?1:0;
     const primaryText=existingTarget.text&&existingTarget.text!=='按页提问'&&!omitPrimary[id]?1:0;
     if(targetCitations.length+(attachmentReads[id]??0)+primaryImages+primaryText>=MAX_MESSAGE_SOURCES)return false;
     const imageNumber=primaryImages+targetCitations.filter(item=>!!item.image).length+1;
     if(!addCitation(id,{...screenshot,text:`截图 ${imageNumber}`},captureId))return false;
     primary=false;
   }
   if(primary)discardAttempt(id);
   acceptedCrop.current={captureId,docId:target.docId,threadId:id,page:screenshot.page,image,rect,primary};
   return true;
 }

 // PPTX image decoding can finish after the user has edited or switched drafts.
 const captureCropRef=useRef(captureCrop);
 useLayoutEffect(()=>{captureCropRef.current=captureCrop;});
 const attachCrop=useCallback((selection:Selection & {captureId?:string})=>captureCropRef.current(selection),[]);
 const beginCrop=useCallback(()=>{
   const id=crypto.randomUUID();
   acceptedCrop.current=null;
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
   loadedHighlightsRef.current.clear();
   highlightLoads.current.clear();
   Promise.all([
     request<{docs:StudyDoc[];threads:(Discussion&{version?:number})[];projects?:string[]}>('/state'),
     request<{notes?:StudyNote[]}>('/notes').catch(()=>({notes:[]})),
   ]).then(([state,notesPayload])=>{
     if(!current)return;
     threadVersions.current.clear();
     for(const item of state.threads){
       if(typeof item.version==='number'&&Number.isSafeInteger(item.version)){
         threadVersions.current.set(item.id,item.version);
       }
     }
     setDocs(state.docs);setThreads(state.threads);setSavedProjects(state.projects??[]);
     if(Array.isArray(notesPayload?.notes))onNotesChange(notesPayload.notes);
     const route=parseWorkspaceRoute(window.location.search);
     const hash=window.location.hash;
     const parsedNb=parseNotebookHash(hash);
     const source=hash==='#home'||parsedNb.isNotebook?undefined:route.document;
     const recent=[...state.docs].sort((a,b)=>(b.visited||0)-(a.visited||0))[0];
     const readerId=source??(hash==='#reader'?recentReader():null);
     if(!shouldAllowSampleRoute(source,readerId,window.history.state?.sampleOwner,accountKey)){
       setHome(true);setLibraryLoaded(true);return;
     }
     const previous=resolveStudyDoc(readerId??undefined,state.docs);
     const target=source?previous:previous??recent;
     if(target){
       setDocId(target.id);
       const savedPage=lastPage(target.id);
       const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
       const start=workspaceReaderStart(route.page,savedPage,navigation?.type);
       requestReaderPage(start.page,route.highlight ? false : start.resume);
       const linked=route.discussion?state.threads.find(t=>t.docId===target.id&&t.id===route.discussion):undefined;
       if(linked){setActive(linked.id);setTab('discussions');setMobilePanel(true);}
       if(route.highlight)setFocusHighlightId(route.highlight);
       if(route.highlight && !linked)newQuestion();
       else if(!restoreDraft(target.id,state.threads,route.discussion)&&!linked)newQuestion();
       if(source)setHome(false);
     }else if(source){
       setHome(true);
       setError('当前账户的资料库中找不到这份讲义。');
     }else if(hash==='#reader'){setHome(true);}
     setLibraryLoaded(true);
   }).catch(e=>{if(current)setLibraryError(e.message)});
   return ()=>{current=false};
 },[loadAttempt,accountKey]);
 useEffect(()=>{
   if(!upload&&!remove)return;
   const previous=document.activeElement as HTMLElement|null;
   const dialog=remove?removeDialogRef.current:uploadDialogRef.current;
   if(!dialog)return;
   const focusable=()=>Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [href], textarea, select')).filter(el=>el.offsetParent!==null);
   focusable()[0]?.focus();
   function handle(e:KeyboardEvent){
     if(e.key==='Escape'&&!uploading&&!deleting){setUpload(false);setRemove(null);setError('');}
     if(e.key==='Tab'){
       const list=focusable();
       const first=list[0],last=list.at(-1);
       if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
       else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
     }
   }
   document.addEventListener('keydown',handle);
   return()=>{document.removeEventListener('keydown',handle);previous?.focus();};
 },[upload,remove,uploading,deleting]);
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
 useEffect(()=>{
   if(!libraryLoaded||!doc.id)return;
   void loadDocHighlights(doc.id).catch(()=>{ /* Export displays loading errors with a retry. */ });
 },[libraryLoaded,doc.id,loadDocHighlights,loadAttempt]);
 function noteSource(sourcePage?:number,highlightId?:string,threadId=thread.id,sourceDocId=doc.id){
   return buildNoteSourceLink({docId:sourceDocId,page:sourcePage,threadId,highlightId});
 }
 const noteHeading=doc.name.replace(/\.(pdf|pptx)$/i,'');
 const hasAnswer=thread.messages.some(message=>message.role==='assistant');
 const excerpts=documentTextExcerpts([...(primaryTextVisible?[thread]:[]),...citations]);
 function beginNoteSave(intent:NoteSaveIntent,highlightId?:string){
   const sources=noteSaveSources(intent.sources);
   saveInsert.current=null;saveHighlightId.current=highlightId??null;setSaveReceipt(undefined);setSaveBusy(false);setSaveIntent({...intent,sources});
 }
 function closeNoteSave(){setSaveIntent(null);setSaveReceipt(undefined);setSaveBusy(false);if(saveInsert.current!==null)pendingDirectInserts.current.delete(saveInsert.current);saveInsert.current=null;saveHighlightId.current=null;}
 async function runDirectNoteInsert(entry:NotebookInsert){
   const mode=notebookInsertMode(entry);
   pendingDirectInserts.current.set(entry.id,entry);
   onNoteInsertResult({id:entry.id,noteId:entry.noteId,mode,status:'saving'});
   try{
     const savedNote=await saveNoteInsertDirect(entry);
     pendingDirectInserts.current.delete(entry.id);
     setNotes(previous=>{
       const rest=previous.filter(item=>item.id!==savedNote.id);
       return [savedNote,...rest].sort((a,b)=>b.updatedAt-a.updatedAt||b.number-a.number);
     });
     window.dispatchEvent(new Event('pagewise:credits-changed'));
     if(notebookMounted&&(notebookOpen||(reading&&tab==='note'))){
       window.dispatchEvent(new Event('focus'));
     }
     onNoteInsertResult({id:entry.id,noteId:savedNote.id,mode,noteTitle:savedNote.title,noteNumber:savedNote.number,status:'saved'});
     return savedNote;
   }catch(err){
     const message=err instanceof Error?err.message:'笔记操作失败，请重试。';
     onNoteInsertResult({id:entry.id,noteId:entry.noteId,mode,status:'error',error:message});
     return null;
   }
 }
 async function confirmNoteSave(choice:NoteSaveChoice){
   if(!saveIntent||saveBusy||saveReceipt?.status==='saved')return;
   setSaveBusy(true);
   if(saveInsert.current!==null){
     const existingInsert=pendingDirectInserts.current.get(saveInsert.current);
     if(existingInsert){
       await runDirectNoteInsert(existingInsert);
       return;
     }
     setRetryInsertId(saveInsert.current);
     setSaveBusy(false);
     return;
   }
   try{
     const originalDocId=doc.id;
     const resolvedId=await ensureCloudDocId(originalDocId);
     const insert=buildNoteInsertFromChoice(saveIntent,choice,++noteInsertId.current,resolvedId,originalDocId);
     if(saveHighlightId.current){
       pendingHighlightNotes.current[insert.id]=saveHighlightId.current;
       saveHighlightId.current=null;
     }
     saveInsert.current=insert.id;
     await runDirectNoteInsert(insert);
   }catch(error){
     setSaveBusy(false);
     setSaveReceipt({status:'error',error:(error as Error).message});
   }
 }
 function noteSourcesForDiscussion():NoteSourceInput[]{
   return [currentNoteSource(doc,thread),...thread.messages.flatMap((message,index)=>
     messageSources(message,doc.id,thread.messages[index-1]?.page)).map(source=>({project:doc.course,docId:doc.id,...(!thread.id.startsWith('draft-')?{threadId:thread.id}:{}),page:source.page}))];
 }
 function saveExcerpts(){
   const blocks=excerpts.map(item=>noteSource(item.page)+'\n\n'+item.text.split(/\r?\n/).map(line=>'> '+line).join('\n'));
   beginNoteSave({kind:'selection',title:noteHeading+' · '+t('文字摘录'),text:blocks.join('\n\n'),
     previewText:excerpts.map(item=>item.text).join('\n\n'),
     sources:excerpts.map(item=>({project:doc.course,docId:doc.id,...(!thread.id.startsWith('draft-')?{threadId:thread.id}:{}),page:item.page}))});
 }
 async function appendNote(blocks:string[],sources?:NoteSourceInput[],title?:string,verbatim?:{highlightId?:string}){
   try{
     const originalDocId=doc.id;
     const resolvedId=await ensureCloudDocId(originalDocId);
     const sourceDoc={...doc,id:resolvedId};
     let text=blocks.join('\n\n').replace(/([?&])document=sample(?=[&)#])/g,'$1document='+sourceDoc.id);
     if(originalDocId!=='sample'&&originalDocId!==sourceDoc.id){
       const escaped=originalDocId.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
       text=text.replace(new RegExp(`([?&])document=${escaped}(?=[&)#])`,'g'),'$1document='+sourceDoc.id);
     }
     const resolvedSources=(sources??[currentNoteSource(sourceDoc,thread)]).map(source =>
       source.docId === 'sample' || source.docId === originalDocId ? { ...source, docId: sourceDoc.id } : source);
     const entry:NotebookInsert={id:++noteInsertId.current,noteId:crypto.randomUUID(),
       title:title??blocks[0]?.replace(/^#{1,6}\s*/,'').trim().slice(0,120)??'未命名笔记',
       text,sources:resolvedSources};
     if(verbatim?.highlightId)pendingHighlightNotes.current[entry.id]=verbatim.highlightId;
     void runDirectNoteInsert(entry);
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
       const linkedHighlightId=pendingHighlightThreads.current[thread.id];
       if(linkedHighlightId){
         delete pendingHighlightThreads.current[thread.id];
         void handleUpdateHighlight(linkedHighlightId,{threadId:result.id});
       }
       sourceThread={...sourceThread,id:result.id,createdAt:Date.now()};
       const saved=sourceThread;
       setThreads(previous=>previous.some(item=>item.id===thread.id)
         ?previous.map(item=>item.id===thread.id?saved:item):[...previous,saved]);
       writeDraftBook(book=>moveDraft(book,thread.id,saved.id,saved.docId));
       moveComposerInputs(thread.id,saved.id);
       setActive(previous=>previous===thread.id?saved.id:previous);
       attempts.current.delete(thread.id);
     }
     const entry=await appendNote([],[currentNoteSource(sourceDoc,sourceThread)],'未命名笔记');
     if(entry){
       setNoteView({project:sourceDoc.course,threadId:sourceThread.id,noteId:entry.noteId});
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
 function selectAnswerQuote(container:HTMLElement,answerIndex:number){
   const selection=window.getSelection();
   const text=selection?.toString().trim().slice(0,MAX_ANSWER_QUOTE_LENGTH);
   setQuote(text&&selection?.rangeCount&&container.contains(selection.getRangeAt(0).commonAncestorContainer)
     ? {threadId:thread.id,answerIndex,page:answerQuotePage(thread,answerIndex),text}
     : null);
 }
 function addAnswerQuote(){
   if(!quote||quote.threadId!==active)return;
   const {page,text,answerIndex}=quote;
   if(!addCitation(active,{kind:'answer',page,text:ANSWER_QUOTE_PREFIX+text,answerIndex}))return;
   setQuote(null);
   questionInput.current?.focus({preventScroll:true});
 }
 function newQuestion(){setActive('draft-'+crypto.randomUUID());setTab('discussions');}
 function select(s:Selection,action:'ask'|'add'|'save'='ask'){
   if(action==='save'){
     if(!s.text?.trim()||s.image)return;
     beginNoteSave({kind:'selection',title:noteHeading+' · '+t('第 {page} 页',{page:s.page}),
       text:s.text.split(/\r?\n/).map(line=>'> '+line).join('\n'),previewText:s.text,
       sources:[{project:doc.course,docId:doc.id,...(!thread.id.startsWith('draft-')?{threadId:thread.id}:{}),page:s.page}]});
     return;
   }
   if(action==='add'){
     if(existing&&currentPending){const id='draft-'+crypto.randomUUID();setActive(id);setThreads(v=>[...v,{...s,id,docId:doc.id,messages:[]}]);}
     else if(existing)addCitation(active,s);
     else{setThreads(v=>[...v,{...s,id:active,docId:doc.id,messages:[]}]);}
   }else{
     const id='draft-'+crypto.randomUUID();setThreads(v=>[...v,{...s,id,docId:doc.id,messages:[]}]);setActive(id);
   }
   setTab('discussions');setMobilePanel(true);
   requestAnimationFrame(()=>questionInput.current?.focus({preventScroll:true}));
 }
 function readerSnapshot():ReaderSnapshot|null{
   if(home||notebookOpen||!lookup.current)return null;
   return {docId:currentDocumentId.current,location:lookup.current.getLocation(),tab,panelOpen:mobilePanel,threadId:active};
 }
 function captureReadingPosition(){
   if(returnLocation.current)return;
   returnLocation.current=readerSnapshot();
   setCanReturnToReading(!!returnLocation.current);
 }
 function locateSource(item:StudyDoc,sourcePage:number,rect?:number[],highlightId?:string){
   captureReadingPosition();
   setDocId(item.id);
   requestReaderPage(sourcePage,false,highlightId,true);
   setSourceFocus({page:sourcePage,rect});
   setMobilePanel(false);
 }
 function locateCitation(source:DraftCitation){
   if(source.kind!=='answer')return locateSource(doc,source.page,source.rect);
   if(source.answerIndex===undefined||thread.messages[source.answerIndex]?.role!=='assistant')return;
   const answer=panelHost.current?.querySelector<HTMLElement>(`[data-answer-index="${source.answerIndex}"]`);
   answer?.scrollIntoView({block:'start'});
   answer?.focus({preventScroll:true});
 }
 function viewSource(rawItem:StudyDoc,sourcePage:number,threadId?:string,highlightId?:string){
   const item=rawItem.id==='sample'?(docsRef.current.find(isSampleDoc)??rawItem):rawItem;
   const targetThread=threadId?threads.find(t=>t.id===threadId&&t.docId===item.id)??threads.find(t=>t.id===threadId):undefined;
   const targetRect=targetThread&&targetThread.page===sourcePage?targetThread.rect:undefined;
   if(home||notebookOpen){
     const origin=home?'home':'notebook';
     const url=workspaceRouteUrl({pathname:window.location.pathname,hash:'#reader'},{document:item.id,page:sourcePage,discussion:threadId,...(highlightId?{highlight:highlightId}:{})});
     window.history.pushState({pagewiseSourceReturn:origin},'',url);
     displayedHash.current='#reader';
     setSourceReturn(origin);
     sourceTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
     requestReaderPage(sourcePage,false,highlightId,true);
     setSourceFocus({page:sourcePage,...(targetRect?{rect:targetRect}:{})});
     setDocId(item.id);
     if(threadId){setActive(threadId);setTab('discussions');}
     else newQuestion();
     navigate(true);
     setMobilePanel(Boolean(threadId));
   }else{
     if(threadId){setActive(threadId);setTab('discussions');}
     locateSource(item,sourcePage,targetRect,highlightId);
   }
 }
 function handleNavigateDeepLink(docId:string,targetPage:number,threadId?:string,highlightId?:string,options?:{fromDigest?:boolean}){
   setPanel(null);
   setDigestOpen(false);
   setLibrary(false);
   const target=resolveStudyDoc(docId,docs);
   if(!target){setError('当前资料库中找不到这份讲义。');return;}
   const linked=threads.find(item=>item.id===threadId&&item.docId===target.id);
   if(options?.fromDigest){
     if(window.history.state?.pagewiseSourceReturn){
       const state={...window.history.state};
       delete state.pagewiseSourceReturn;
       window.history.replaceState(state,'');
     }
     setSourceReturn(null);
     returnLocation.current=null;
     setCanReturnToReading(false);
     setDocId(target.id);
     requestReaderPage(targetPage,false,highlightId,true);
     setSourceFocus({page:targetPage,...(linked?.rect&&linked.page===targetPage?{rect:linked.rect}:{})});
     if(linked){setActive(linked.id);setTab('discussions');}
     else newQuestion();
     navigate(true);
     setMobilePanel(Boolean(linked));
     return;
   }
   if(!linked&&!home&&!notebookOpen)newQuestion();
   viewSource(target,targetPage,linked?.id,highlightId);
 }
 function followNotebookSource(event:React.MouseEvent<HTMLElement>){
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!(event.target instanceof Element))return;
   const link=event.target.closest<HTMLAnchorElement>('.nb a[href], .ng-preview-actions a[href]');
   if(!link)return;
   const url=new URL(link.href);
   const id=url.searchParams.get('document');
   if(url.origin!==window.location.origin||url.pathname!=='/'||url.hash!=='#reader'||!id)return;
   event.preventDefault();
   const target=resolveStudyDoc(id,docs);
   if(!target){setError('当前资料库中找不到这份讲义。');return;}
   link.closest('dialog')?.close();
   const targetPage=Number(url.searchParams.get('page'));
   const sourcePage=Number.isSafeInteger(targetPage)&&targetPage>0?targetPage:lastPage(target.id);
   const route=parseWorkspaceRoute(url.search);
   handleNavigateDeepLink(target.id,sourcePage,route.discussion,route.highlight);
 }
 function openNoteSource(source:NoteSource){
   const sourceDoc=docs.find(item=>item.id===source.docId);
   if(!sourceDoc){setError('来源资料已删除，笔记内容仍保留。');return;}
   viewSource(sourceDoc,source.page??lastPage(sourceDoc.id),source.threadId);
 }
 function openThread(t:Discussion,sourcePage=t.page){
   captureReadingPosition();
   setDocId(t.docId);requestReaderPage(sourcePage);setActive(t.id);setTab('discussions');setMobilePanel(true);
   const saved=draftForThread(draftsRef.current,t.id);
   if(saved)applyDraftContent(saved);
 }
 function returnToReading(){
   setFocusHighlightId(null);
   if(sourceReturn){window.history.back();return;}
   setSourceFocus(null);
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
   setMemoryProject(project);
   openDrawer({kind:'memory',payload:{course:project}});
   void loadMemoryView(project);
 }
 useEffect(()=>{
   if(!active||active.startsWith('draft-'))return;
   const foreign=threads.some(item=>item.id===active&&item.docId!==doc.id);
   if(foreign){
     setActive('draft-'+crypto.randomUUID());
   }
 },[active,doc.id,threads]);
 async function ensureSample(){
   const existing=(savedDoc.current?docsRef.current.find(d=>d.id===savedDoc.current):undefined)??docsRef.current.find(isSampleDoc);
   if(existing){
     savedDoc.current=existing.id;
     uploadRenderKeys.current.set(existing.id,uploadRenderKeys.current.get('sample')??'sample');
     writeDraftBook(book=>migrateDraftsDocId(book,'sample',existing.id));
     setThreads(v=>v.map(t=>t.docId==='sample'?{...t,docId:existing.id}:t));
     setDocId(current=>current==='sample'?existing.id:current);
     return existing.id;
   }
   if(!samplePromise.current){
     samplePromise.current=(async()=>{
       const response=await fetch('/lesson.pdf');
       if(!response.ok)throw new Error('示例讲义未能载入，请上传自己的讲义。');
       const form=new FormData();
       form.append('file',new File([await response.blob()],sample.name,{type:'application/pdf'}));
       form.append('course',sample.course);
       form.append('sample','1');
       const result=await request<{id:string}>('/docs',{method:'POST',body:form});
       savedDoc.current=result.id;
       uploadRenderKeys.current.set(result.id,uploadRenderKeys.current.get('sample')??'sample');
       setDocs(v=>v.some(d=>d.id===result.id)?v:[...v,{...sample,id:result.id}]);
       writeDraftBook(book=>migrateDraftsDocId(book,'sample',result.id));
       setThreads(v=>v.map(t=>t.docId==='sample'?{...t,docId:result.id}:t));
       setDocId(current=>current==='sample'?result.id:current);
       return result.id;
     })().catch(e=>{samplePromise.current=null;throw e;});
   }
   return samplePromise.current;
 }
 function stopAsk(targetId=active){
   const mappedId=attempts.current.get(targetId)?.threadId;
   const controller=askControllers.current.get(targetId)??(mappedId?askControllers.current.get(mappedId):undefined);
   if(controller)controller.abort();
 }
 function copyChatText(msgKey:string, content:string){
   if(typeof navigator==='undefined'||!navigator.clipboard)return;
   void navigator.clipboard.writeText(content).then(()=>{
     setCopiedMsgKey(msgKey);
     if(copyTimerRef.current!==null)window.clearTimeout(copyTimerRef.current);
     copyTimerRef.current=window.setTimeout(()=>setCopiedMsgKey(current=>current===msgKey?null:current),1600);
   }).catch(()=>{});
 }
 function beginEditInComposer(targetId:string, text:string, replaceFromIndex:number, restoreCitations?:CitationItem[]){
   setStoppedAsks(values=>{if(!values[targetId])return values;const next={...values};delete next[targetId];return next;});
   setErrors(values=>({...values,[targetId]:''}));
   setQuestions(values=>({...values,[targetId]:text}));
   if(restoreCitations?.length)setExtras(values=>({...values,[targetId]:restoreCitations}));
   setComposerEdit({threadId:targetId,replaceFromIndex});
   requestAnimationFrame(()=>{
     const input=questionInput.current;
     if(!input)return;
     input.focus({preventScroll:true});
     input.setSelectionRange(input.value.length,input.value.length);
   });
 }
 function startInlineEdit(index:number, content:string){
   setEditingMessage({threadId:active,index,text:content});
 }
 function retryCitationsForTurn(userIndex:number):CitationItem[]{
   const stopped=stoppedAsks[active];
   const failed=failedAsks[active];
   const fallback=stopped?.baseIndex===userIndex
     ? stopped.citations
     : failed?.baseIndex===userIndex
       ? failed.citations
       : undefined;
   const recovered=extractTurnRetryCitations(thread,userIndex,{
     primaryText:omitPrimary[active]?undefined:thread.text,
     hasPrimaryImage:Boolean(primaryImage),
     fallbackCitations:fallback,
   });
   return recovered.map(item=>({
     ...item,
     attachmentId:('attachmentId' in item&&typeof item.attachmentId==='string'&&item.attachmentId)?item.attachmentId:crypto.randomUUID(),
   }));
 }
 function submitInlineEdit(){
   if(!editingMessage||editingMessage.threadId!==active||currentPending)return;
   const trimmed=editingMessage.text.trim();
   if(!trimmed)return;
   const {index}=editingMessage;
   const original=thread.messages[index];
   const retryCitations=retryCitationsForTurn(index);
   setEditingMessage(null);
   void ask(trimmed,{replaceFromIndex:index,keepComposer:true,retryCitations,retrySourcePage:original?.page});
 }
 function regenerateFromUserIndex(userIndex:number){
   const prompt=thread.messages[userIndex];
   if(!prompt||prompt.role!=='user'||currentPending)return;
   const retryCitations=retryCitationsForTurn(userIndex);
   void ask(prompt.content,{replaceFromIndex:userIndex,keepComposer:true,retryCitations,retrySourcePage:prompt.page});
 }
 function regenerateAnswer(answerIndex:number){
   for(let i=answerIndex-1;i>=0;i--){
     if(thread.messages[i]?.role==='user'){
       regenerateFromUserIndex(i);
       return;
     }
   }
 }
 async function ask(value=question, options?:{replaceFromIndex?:number;keepComposer?:boolean;retryCitations?:CitationItem[];retrySourcePage?:number;reuseRequestId?:string}){
 if(!ready||cropPending||needsDraftImages||!value.trim()||pending[thread.id]||attachmentReads[thread.id]||sending.current.has(thread.id))return;
 const snapshot=thread, key=snapshot.id, q=value.trim();
 const explicitReplace=options?.replaceFromIndex!==undefined
   ? options.replaceFromIndex
   : composerEdit?.threadId===key ? composerEdit.replaceFromIndex : undefined;
 const citationSnapshot=options?.retryCitations??(options?.keepComposer?[]:[...citations]);
 const imageSnapshot=primaryImage;
 const signature=modelSignature;
 const previous=attempts.current.get(key);
 const retry=explicitReplace===undefined&&previous?.question===q&&previous.signature===signature;
 if(creditBlocked&&!(retry&&failedAsk?.sent&&failedAsk.question===q))return;
 if(previous&&!retry)discardAttempt(key);
 const baseHistory=explicitReplace!==undefined
   ? snapshot.messages.slice(0,explicitReplace)
   : retry ? previous.history : (previous?.optimistic?previous.history:snapshot.messages);
 const originalMessages=retry?previous.originalMessages:snapshot.messages;
 const baseIndex=explicitReplace!==undefined ? explicitReplace : (retry ? previous.baseIndex : baseHistory.length);
 const expectedVersion=!key.startsWith('draft-')
   ? (threadVersions.current.get(key)??(snapshot as Discussion&{version?:number}).version??1)
   : undefined;
 const requestId=options?.reuseRequestId??(retry?previous.requestId:crypto.randomUUID());
 const operation:AskAttempt=retry
   ? {...previous,requestId}
   : {requestId,question:q,signature,history:baseHistory,originalMessages,baseIndex,citations:citationSnapshot,expectedVersion};
 const controller=new AbortController();
 askControllers.current.set(key,controller);
 attempts.current.set(key,operation);
 sending.current.add(key);
 if(!options?.keepComposer){
   setQuestions(v=>({...v,[key]:''}));
   setExtras(v=>({...v,[key]:[]}));
   writeDraftBook(book=>removeDraft(book,key));
 }
 setComposerEdit(prev=>prev?.threadId===key?null:prev);
 setEditingMessage(prev=>prev?.threadId===key?null:prev);
 setStoppedAsks(v=>{if(!v[key])return v;const next={...v};delete next[key];return next;});
 setPending(v=>({...v,[key]:true}));setErrors(v=>({...v,[key]:''}));let id=operation.threadId??key;

 let sentPaidAsk=false;
 let savedAnswer=false;
 let roundSources:MessageSource[]=[];
 const primaryText=omitPrimary[key]?undefined:snapshot.text;
 const effectivePrimaryText=primaryText&&primaryText!=='按页提问'?primaryText:undefined;
 const hasPrimarySelection=Boolean(effectivePrimaryText||imageSnapshot);
 const effectiveHandPicked=(effectivePrimaryText?1:0)+(imageSnapshot?1:0)+citationSnapshot.length;
 try{
 const reader=lookup.current;
 const initialPlan=!operation.body
   ? planQuestionSources(q,page,effectiveHandPicked,!!operation.history.length,snapshot.text==='按页提问',reader?.count,true)
   : undefined;
 if(initialPlan?.error)throw Error(initialPlan.error);
 let context='',visual:string|undefined;
 let sourcePage=operation.body
   ? (operation.body.sourcePage as number)
   : resolveQuestionSourcePage({
       plannedPages:initialPlan?.pages,
       hasPrimary:hasPrimarySelection,
       primaryPage:snapshot.page,
       citations:citationSnapshot,
       activePage:page,
       fallbackPage:options?.retrySourcePage,
       isFollowUp:operation.history.length>0,
     });
 const optimisticNow=Date.now();
 if(!operation.optimistic){
   operation.optimistic=true;
   setThreads(v=>{
     const list=v.some(t=>t.id===id)?v:[...v,{...snapshot,page:key.startsWith('draft-')&&!operation.history.length?sourcePage:snapshot.page}];
     return updateThread(list,id,t=>({...t,page:key.startsWith('draft-')&&!operation.history.length?sourcePage:t.page,messages:[...operation.history,{role:'user',content:q,createdAt:optimisticNow,page:sourcePage}]}));
   });
 }
 if(!operation.body){
 const plan=initialPlan!;
 const {pages,overview}=plan;
 if((pages.length||overview)&&!reader)throw Error('请等待讲义载入。');
 const extracts:Selection[]=[];for(const n of pages){if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');extracts.push(await reader!.read(n));}
 const overviewCacheKey=`${snapshot.docId}:${reader?.count??0}`;
 let outline:Awaited<ReturnType<typeof documentOverview>>|undefined;
 if(overview){
   const cached=overviewCacheRef.current.get(overviewCacheKey);
   if(cached){
     outline=cached;
   }else{
     const preloaded=new Map(extracts.map(item=>[item.page,item]));
     outline=await documentOverview(reader!,preloaded);
     if(outline.evidencePages.length>0){
       if(overviewCacheRef.current.size>6)overviewCacheRef.current.clear();
       overviewCacheRef.current.set(overviewCacheKey,outline);
     }
   }
 }
 if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
 if(outline){
   const seenImgPages=new Set(extracts.filter(s=>s.image).map(s=>s.page));
   for(const img of outline.images){
     if(!seenImgPages.has(img.page))extracts.push(img);
   }
 }
 const references=[...citationSnapshot,...extracts];
 const focusPagesWithText=new Set(references.filter(s=>s.text?.trim()).map(s=>s.page));
 const focusContext=references.map(s=>'第 '+s.page+' 页 · '+(s.text||'图片')).join('\n');
 const overviewBudget=Math.max(4000,38000-focusContext.length-60);
 const rawOverviewText=outline
   ? (focusPagesWithText.size&&outline.pageExcerpts
       ? [outline.header,...outline.pageExcerpts.filter(item=>!focusPagesWithText.has(item.page)).map(item=>`第 ${item.page} 页：${item.excerpt}`),...(outline.footer?[outline.footer]:[])].join('\n')
       : outline.text)
   : '';
 const overviewText=rawOverviewText
   ? (rawOverviewText.length>overviewBudget?rawOverviewText.slice(0,overviewBudget):rawOverviewText)
   : '';
 context=[focusContext,overviewText?(focusContext?`【全文档上下文】\n${overviewText}`:overviewText):''].filter(Boolean).join('\n\n');
 if(context.length>40000)throw Error('所选材料文字过长，请缩短选段或减少页数。');
 const resolvedPage=resolveQuestionSourcePage({
   plannedPages:pages,
   overviewPages:hasPrimarySelection||pages.length?undefined:outline?.evidencePages,
   hasPrimary:hasPrimarySelection,
   primaryPage:snapshot.page,
   citations:citationSnapshot,
   activePage:page,
   fallbackPage:options?.retrySourcePage,
   isFollowUp:operation.history.length>0,
 });
 if(resolvedPage!==sourcePage){
   sourcePage=resolvedPage;
   setThreads(v=>updateThread(v,id,t=>({
     ...t,
     page:key.startsWith('draft-')&&!operation.history.length?sourcePage:t.page,
     messages:t.messages.map((msg,idx)=>idx===operation.history.length&&msg.role==='user'?{...msg,page:sourcePage}:msg),
   })));
 }
 const pictures=references.flatMap(s=>s.image?[s.image]:[]);
 const attachment=await combineImages([...(imageSnapshot&&(pictures.length)?[imageSnapshot]:[]),...pictures]);
 if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
 const needsVision=citationSnapshot.some(s=>s.image)||(pages.length?extracts.some(s=>pages.includes(s.page)&&!s.text?.trim()):extracts.some(s=>!s.text?.trim()));
 if(personal&&!personalVision&&attachment&&needsVision)throw Error('请选用支持图片输入的模型。');
 visual=personal&&!personalVision?undefined:attachment;
 const sourceDocId=await ensureCloudDocId(snapshot.docId);
 if(controller.signal.aborted)throw new DOMException('Aborted','AbortError');
 const pageLimit=reader?.count??0;
 const manualRoundSources=[
   ...(effectivePrimaryText?[{page:snapshot.page,text:effectivePrimaryText,rect:snapshot.image?undefined:snapshot.rect,kind:'selection' as const}]:[]),
   ...(imageSnapshot?[{page:snapshot.page,rect:snapshot.rect,kind:'attachment' as const}]:[]),
   ...citationSnapshot.map(item=>({page:item.page,text:item.text,rect:item.rect,kind:item.kind??'selection',answerIndex:item.answerIndex})),
 ];
 const dedupedExtracts=overview&&!pages.length?[]:deduplicateRoundExtracts(manualRoundSources,overview?extracts.filter(item=>pages.includes(item.page)):extracts);
 roundSources=selectionSources([
   ...manualRoundSources,
   ...dedupedExtracts.map(item=>({page:item.page,text:item.text,rect:item.rect,kind:'page' as const})),
 ].filter(item=>!pageLimit||item.page<=pageLimit),sourceDocId);
 if(outline?.evidencePages.length)roundSources.push({docId:sourceDocId,kind:'overview',page:outline.evidencePages[0],pages:outline.evidencePages});
 operation.plan=plan;
 operation.body={requestId:operation.requestId,question:q,context,sourcePage,omitPrimaryText:!!omitPrimary[key],omitPrimaryImage:!!omitImage[key],attachment:visual,...(roundSources.length?{sources:roundSources}:{}),...(explicitReplace!==undefined&&!key.startsWith('draft-')?{replaceFromIndex:explicitReplace}:{}),...(operation.expectedVersion!==undefined&&!key.startsWith('draft-')?{version:operation.expectedVersion,expectedVersion:operation.expectedVersion}:{}),...(!freeQuestion&&{maxCredits:answerLimit}),...(personal?{source:'personal',revision:personal.revision,model:personalModel}:settings)};
 }
 roundSources=Array.isArray(operation.body.sources)?operation.body.sources as MessageSource[]:[];
 context=operation.body.context as string;sourcePage=operation.body.sourcePage as number;visual=operation.body.attachment as string|undefined;
 if(key.startsWith('draft-')&&!operation.threadId){
   if(!operation.creation){
     const documentId=await ensureCloudDocId(snapshot.docId);
     operation.creation={requestId:operation.requestId,docId:documentId,page:sourcePage,text:primaryText,unanchored:!primaryText&&!imageSnapshot,image:imageSnapshot,rect:imageSnapshot||(!snapshot.image&&primaryText)?snapshot.rect:undefined};
   }
   const created=await request<{id:string;version?:number}>('/threads',{...json(operation.creation),signal:controller.signal});
   const linkedHighlightId=pendingHighlightThreads.current[key];
   if(linkedHighlightId){
     delete pendingHighlightThreads.current[key];
     void handleUpdateHighlight(linkedHighlightId,{threadId:created.id});
   }
   const creationSnapshot=operation.creation;
   operation.threadId=created.id;id=created.id;
   operation.creation=undefined;
   threadVersions.current.set(id,typeof created.version==='number'?created.version:1);
   askControllers.current.delete(key);
   askControllers.current.set(id,controller);
   attempts.current.delete(key);
   attempts.current.set(id,operation);
   sending.current.add(id);
   writeDraftBook(book=>moveDraft(book,key,id,creationSnapshot.docId as string));
   moveComposerInputs(key,id);
   setThreads(v=>updateThread(v,key,t=>({...t,id,page:sourcePage,text:creationSnapshot.text as string|undefined,image:creationSnapshot.image as string|undefined,rect:creationSnapshot.rect as Discussion['rect'],docId:creationSnapshot.docId as string})));
   setActive(v=>v===key?id:v);setPending(v=>({...v,[key]:false,[id]:true}));
 }
 sentPaidAsk=!freeQuestion;
 const reply=await request<{answer:string;refs:string[];creditsCharged?:number;processing?:TutorProcessing;memorySources?:MemorySourceRef[];sources?:MessageSource[];version?:number}>('/threads/'+id+'/ask',{...json(operation.body),signal:controller.signal});
 if(typeof reply.answer!=='string'||!reply.answer.trim())throw Error('未收到完整回答，请重试原问题。');
 savedAnswer=true;
 threadVersions.current.set(id,typeof reply.version==='number'?reply.version:(threadVersions.current.get(id)??1)+1);
 attempts.current.delete(key);attempts.current.delete(id);
 setFailedAsks(v=>{const next={...v};delete next[key];delete next[id];return next;});
 setStoppedAsks(v=>{const next={...v};delete next[key];delete next[id];return next;});
 setPracticeDrafts(values=>{if(!values[id])return values;const next={...values};delete next[id];return next;});
 setThreads(v=>updateThread(v,id,t=>({...t,messages:[...t.messages,{role:'assistant',content:reply.answer,processing:reply.processing,memorySources:reply.memorySources,...(reply.sources?.length?{sources:reply.sources}:{})}],refs:reply.refs})));
 if(freeQuestion)memory.enqueue(doc.course,id);
 else memory.invalidate(doc.course);
 }catch(e){
   if(isAbortError(e,controller.signal)){
     attempts.current.delete(key);attempts.current.delete(id);
     if(explicitReplace!==undefined&&operation.optimistic){
       setThreads(v=>updateThread(v,id,t=>({...t,messages:operation.originalMessages})));
     }
     setFailedAsks(v=>{const next={...v};delete next[key];delete next[id];return next;});
     setStoppedAsks(v=>({...v,[id]:{question:q,baseIndex:operation.baseIndex,citations:citationSnapshot,signature,requestId:operation.requestId,sentPaid:sentPaidAsk}}));
   }else{
     if(e instanceof ThreadConflictError){
       attempts.current.delete(key);attempts.current.delete(id);
       setFailedAsks(v=>{const next={...v};delete next[key];delete next[id];return next;});
       if(operation.optimistic)setThreads(v=>updateThread(v,id,t=>({...t,messages:operation.originalMessages})));
       setErrors(v=>({...v,[id]:e.message||'对话已在其他窗口更新，已同步最新内容。'}));
       void request<{docs:StudyDoc[];threads:(Discussion&{version?:number})[]}>('/state').then(fresh=>{
         for(const item of fresh.threads){
           if(typeof item.version==='number')threadVersions.current.set(item.id,item.version);
         }
         const latest=fresh.threads.find(item=>item.id===id);
         if(latest)setThreads(v=>updateThread(v,id,()=>latest));
       }).catch(()=>{});
     }else if(e instanceof QuoteChangedError){
       attempts.current.delete(key);attempts.current.delete(id);
       setFailedAsks(v=>{const next={...v};delete next[key];delete next[id];return next;});
       if(operation.optimistic)setThreads(v=>updateThread(v,id,t=>({...t,messages:operation.originalMessages})));
       setErrors(v=>({...v,[id]:e.message}));
     }else{
       if(explicitReplace!==undefined&&operation.optimistic){
         setThreads(v=>updateThread(v,id,t=>({...t,messages:operation.originalMessages})));
         if(!options?.keepComposer){
           setQuestions(v=>v[id]?.trim()?v:{...v,[id]:q});
           setComposerEdit({threadId:id,replaceFromIndex:explicitReplace});
         }
       }
       if(operation.body&&operation.plan){
         const cap=typeof operation.body.maxCredits==='number'?operation.body.maxCredits:undefined;
         const plan=operation.plan;
         setFailedAsks(v=>({...v,[id]:{question:q,signature,cap,sent:sentPaidAsk||!!(retry&&failedAsk?.sent),hasHistory:!!operation.history.length,plan,baseIndex:operation.baseIndex,citations:citationSnapshot}}));
       }
       setErrors(v=>({...v,[id]:e instanceof Error?e.message:'发送失败，请重试。'}));
     }
   }
 }finally{
   askControllers.current.delete(key);askControllers.current.delete(id);
   sending.current.delete(key);sending.current.delete(id);
   setPending(v=>({...v,[key]:false,[id]:false}));
   const updated=await refreshQuote();
   if(savedAnswer&&!freeQuestion&&updated){
     memory.enqueue(doc.course,id,chargeLimit(updated,'memoryCap'));
   }
 }}
 async function ensureCloudDocId(targetId:string):Promise<string>{
   if(targetId==='sample')return ensureSample();
   if(targetId.startsWith('local-')){
     const mapped=tempToRealDocId.current.get(targetId);
     if(mapped)return mapped;
     const inflight=pendingUploads.current.get(targetId);
     if(inflight)return inflight;
     throw Error('讲义尚未完成云端同步，请先点击重试同步。');
   }
   return targetId;
 }
 function uploadDocumentXhr(form:FormData,onProgress:(pct:number)=>void):Promise<{id:string}>{
   return new Promise((resolve,reject)=>{
     const xhr=new XMLHttpRequest();
     xhr.open('POST','/api/study/docs',true);
     xhr.withCredentials=true;
     xhr.upload.onprogress=event=>{
       if(event.lengthComputable&&event.total>0){
         onProgress(Math.min(99,Math.max(5,Math.round((event.loaded/event.total)*96))));
       }
     };
     xhr.onload=()=>{
       let data:{id?:string;error?:string}={};
       try{data=JSON.parse(xhr.responseText||'{}') as {id?:string;error?:string};}catch{data={};}
       if(xhr.status>=200&&xhr.status<300&&data.id){resolve({id:data.id});return;}
       reject(new Error(data.error||`上传失败（${xhr.status}）`));
     };
     xhr.onerror=()=>reject(new Error('网络连接中断，上传未能完成。'));
     xhr.ontimeout=()=>reject(new Error('上传超时，请重试。'));
     xhr.send(form);
   });
 }
 function startCloudUpload(tempId:string,pickedFile:File,trimmedCourse:string,kind:'pdf'|'pptx',bytes:ArrayBuffer){
   const form=new FormData();
   form.append('file',pickedFile);
   form.append('course',trimmedCourse);
   form.append('requestId',tempId);
   const start=performance.now();
   uploadPayloads.current.set(tempId,{file:pickedFile,bytes});
   setUploadEntries(prev=>{
     const next=new Map(prev);
     next.set(tempId,{tempId,name:pickedFile.name,course:trimmedCourse,kind,status:'uploading',progress:6});
     return next;
   });
   const syncPromise=uploadDocumentXhr(form,pct=>{
     setUploadEntries(prev=>{
       const cur=prev.get(tempId);
       if(!cur||cur.status!=='uploading')return prev;
       const next=new Map(prev);
       next.set(tempId,{...cur,progress:pct});
       return next;
     });
   }).then(result=>{
     performance.measure('pagewise:document-upload',{start,detail:{kind,bytes:pickedFile.size}});
     const realId=result.id;
     tempToRealDocId.current.set(tempId,realId);
     uploadRenderKeys.current.set(realId,uploadRenderKeys.current.get(tempId)??tempId);
     setCachedDocumentBytes(`/api/study/docs/${realId}/file`,bytes);
     uploadPayloads.current.delete(tempId);
     const realDoc:StudyDoc={id:realId,name:pickedFile.name,course:trimmedCourse,kind};
     setDocs(values=>values.map(item=>item.id===tempId?{...realDoc,visited:item.visited??Date.now()}:item));
     setThreads(values=>values.map(t=>t.docId===tempId?{...t,docId:realId}:t));
     writeDraftBook(book=>migrateDraftsDocId(book,tempId,realId));
     try{
       const savedPage=localStorage.getItem('pagewise:page:'+tempId);
       if(savedPage){
         localStorage.setItem('pagewise:page:'+realId,savedPage);
         localStorage.removeItem('pagewise:page:'+tempId);
       }
     }catch{ /* Storage is optional. */ }
     setFreshUpload(prev=>prev&&prev.id===tempId?{id:realId,file:prev.file}:prev);
     setDocId(current=>current===tempId?realId:current);
     void organize(realDoc,{visit:true});
     setUploadEntries(prev=>{
       const cur=prev.get(tempId);
       if(!cur)return prev;
       const next=new Map(prev);
       next.set(tempId,{...cur,realId,progress:100,status:'synced',error:undefined});
       return next;
     });
     window.setTimeout(()=>{
       setUploadEntries(prev=>{
         const cur=prev.get(tempId);
         if(!cur||cur.status!=='synced')return prev;
         const next=new Map(prev);
         next.delete(tempId);
         return next;
       });
     },1800);
     return realId;
   }).catch(err=>{
     const msg=err instanceof Error?err.message:'上传失败';
     setUploadEntries(prev=>{
       const cur=prev.get(tempId);
       if(!cur)return prev;
       const next=new Map(prev);
       next.set(tempId,{...cur,status:'error',error:msg});
       return next;
     });
     throw err;
   }).finally(()=>{
     pendingUploads.current.delete(tempId);
   });
   pendingUploads.current.set(tempId,syncPromise);
   return syncPromise;
 }
 async function uploadFile(e:React.FormEvent){
   e.preventDefault();
   if(!file||!course.trim())return;
   setUploading(true);
   setError('');
   try{
     const pickedFile=file;
     const trimmedCourse=course.trim();
     if(pickedFile.name.length>200){
       throw new Error('文件名过长（最多 200 个字符），请缩短文件名后重试。');
     }
     const kind: 'pdf'|'pptx' = pickedFile.name.toLowerCase().endsWith('.pptx')?'pptx':'pdf';
     const bytes=await pickedFile.arrayBuffer();
     if(kind==='pdf'){
       const header=new TextDecoder().decode(bytes.slice(0,5));
       if(header!=='%PDF-')throw new Error('文件不是有效的 PDF，请确认后重试。');
       const tail=new TextDecoder('latin1').decode(bytes.slice(Math.max(0,bytes.byteLength-8192)));
       const hasPdfTrailer=/%%EOF/.test(tail)||(/\/Root\b/.test(tail)&&(/\bxref\b/.test(tail)||/\/Type\s*\/XRef\b/.test(tail)));
       if(bytes.byteLength<64||!hasPdfTrailer){
         throw new Error('PDF 文件内容不完整，请确认文件未损坏后重试。');
       }
     }else{
       const view=new Uint8Array(bytes);
       const hasZipLocal=view.length>=22&&view[0]===0x50&&view[1]===0x4b&&view[2]===0x03&&view[3]===0x04;
       let hasEocd=false;
       const searchStart=Math.max(0,view.length-65557);
       for(let i=view.length-22;i>=searchStart;i-=1){
         if(view[i]===0x50&&view[i+1]===0x4b&&view[i+2]===0x05&&view[i+3]===0x06){hasEocd=true;break;}
       }
       const zipProbe=hasZipLocal&&hasEocd?new TextDecoder('latin1').decode(view):'';
       const hasPptxMarker=zipProbe.includes('[Content_Types].xml')||zipProbe.includes('ppt/');
       if(!hasZipLocal||!hasEocd||!hasPptxMarker)throw new Error('文件不是有效的 PPTX（ZIP）压缩包，请确认后重试。');
     }
     const tempId=`local-${crypto.randomUUID()}`;
     uploadRenderKeys.current.set(tempId,tempId);
     const optimisticDoc:StudyDoc={id:tempId,name:pickedFile.name,course:trimmedCourse,kind,visited:Date.now()};
     setDocs(values=>[optimisticDoc,...values]);
     setFreshUpload({id:tempId,file:pickedFile});
     setDocId(tempId);
     requestReaderPage(1);
     newQuestion();
     navigate(true);
     setMobilePanel(false);
     setUpload(false);
     setLibrary(false);
     setFile(null);
     void startCloudUpload(tempId,pickedFile,trimmedCourse,kind,bytes).catch(()=>{});
   }catch(error){
     setError(error instanceof Error?error.message:'上传失败');
   }finally{
     setUploading(false);
   }
 }
 async function confirmDelete(){if(!remove)return;setDeleting(true);try{if(!remove.id.startsWith('draft-')&&!remove.id.startsWith('local-'))await request(`/${remove.kind==='doc'?'docs':'threads'}/${remove.id}`,{method:'DELETE'});if(remove.kind==='doc'){evictCachedDocument(`/api/study/docs/${remove.id}/file`);loadedHighlightsRef.current.delete(remove.id);highlightLoads.current.delete(remove.id);uploadPayloads.current.delete(remove.id);setUploadEntries(prev=>{let changed=false;const next=new Map(prev);for(const [k,v] of prev){if(k===remove.id||v.realId===remove.id){next.delete(k);changed=true;}}return changed?next:prev;});if(remove.id===savedDoc.current){savedDoc.current='';samplePromise.current=null;}setDocs(v=>v.filter(d=>d.id!==remove.id));setThreads(v=>v.filter(t=>t.docId!==remove.id));setHighlightsByDoc(prev=>{if(!Object.hasOwn(prev,remove.id))return prev;const next={...prev};delete next[remove.id];return next;});if(docId===remove.id){navigate(false);setDocId('sample');setFocusHighlightId(null);newQuestion();setPage(1);}}else{setThreads(v=>v.filter(t=>t.id!==remove.id));setHighlightsByDoc(prev=>{let changed=false;const next:Record<string,StudyHighlight[]>={};for(const [dId,list] of Object.entries(prev)){const updated=list.map(h=>h.threadId===remove.id?(changed=true,{...h,threadId:undefined}):h);next[dId]=updated;}return changed?next:prev;});if(active===remove.id)newQuestion();}setRemove(null);memory.invalidate();}catch(e){setError(e instanceof Error?e.message:'删除失败');}finally{setDeleting(false);}}
 const projects=[...new Set([doc.course,...docs.map(item=>item.course),...savedProjects])];
 const openProject=memoryProject&&projects.includes(memoryProject)?memoryProject:doc.course;
 const projectRun=memory.runFor(openProject);
 const hasOpenMemoryView=!!memory.views[openProject];
 const memoryLoads=useRef(new Map<string,Promise<ProjectMemoryView>>());
 const loadMemory=memory.load;
 const markMemory=memory.mark;
 const memoryViews=memory.views;
 const loadMemoryView=useCallback((course:string)=>{
   const loads=memoryLoads.current;
   const existing=loads.get(course);
   if(existing)return existing;
   const loading=loadMemory(course).finally(()=>{loads.delete(course);});
   loads.set(course,loading);
   return loading;
 },[loadMemory]);
 const markTopicMastered=useCallback(async (course:string,topicKey:string,mastered:boolean)=>{
   // Let any older read settle before the mutation refreshes the shared view.
   const refreshed=await memoryLoads.current.get(course)?.catch(()=>undefined);
   const card=(refreshed??memoryViews[course])?.cards.find(topic=>topic.key===topicKey);
   if(!card)throw Error('Topic unavailable');
   if((card.stage==='mastered')===mastered)return;
   await markMemory(course,card,mastered);
 },[markMemory,memoryViews]);
 useEffect(()=>{
   if(!libraryLoaded||!openProject||hasOpenMemoryView)return;
   void loadMemoryView(openProject).catch(()=>{});
 },[libraryLoaded,openProject,hasOpenMemoryView,loadMemoryView]);
 const docHighlights=highlightsByDoc[doc.id]??[];
 async function handleCreateHighlight(input:HighlightCreateInput):Promise<StudyHighlight|null>{
   try{
     const resolvedDocId=await ensureCloudDocId(input.docId);
     const normalizedInput:HighlightCreateInput={...input,docId:resolvedDocId};
     const existingList=highlightsByDoc[resolvedDocId]??[];
     const duplicate=findDuplicateHighlight(existingList,normalizedInput);
     if(duplicate){
       setFocusHighlightId(duplicate.id);
       if(normalizedInput.color&&normalizedInput.color!==duplicate.color){
         const updated=await handleUpdateHighlight(duplicate.id,{color:normalizedInput.color});
         return updated??duplicate;
       }
       return duplicate;
     }
     const res=await fetch('/api/study/highlights',json(normalizedInput));
     const data=await res.json().catch(()=>({error:'操作失败，请重试。'})) as {highlight?:StudyHighlight;error?:string;code?:string};
     if(!res.ok){
       setError(data.error||'操作失败，请重试。');
       return null;
     }
     if(!data.highlight)return null;
     const saved=data.highlight;
     highlightLocalCreates.current.get(saved.docId)?.set(saved.id,saved);
     setHighlightsByDoc(prev=>{
       const current=prev[saved.docId]??[];
       const next=current.some(item=>item.id===saved.id)?current.map(item=>item.id===saved.id?saved:item):[...current,saved];
       return {...prev,[saved.docId]:next};
     });
     return saved;
   }catch(err){
     setError(err instanceof Error?err.message:'操作失败，请重试。');
     return null;
   }
 }
 async function handleDeleteHighlight(id:string):Promise<void>{
   let removedDocId='';
   let removedItem:StudyHighlight|null=null;
   let removedIndex=-1;
   setHighlightsByDoc(prev=>{
     let changed=false;
     const next:Record<string,StudyHighlight[]>={};
     for(const [dId,list] of Object.entries(prev)){
       const idx=list.findIndex(item=>item.id===id);
       if(idx>=0){
         changed=true;
         removedDocId=dId;
         removedItem=list[idx];
         removedIndex=idx;
         next[dId]=[...list.slice(0,idx),...list.slice(idx+1)];
       }else{
         next[dId]=list;
       }
     }
     return changed?next:prev;
   });
   if(removedDocId){
     highlightLocalDeletes.current.get(removedDocId)?.add(id);
     highlightLocalCreates.current.get(removedDocId)?.delete(id);
   }
   setFocusHighlightId(prev=>prev===id?null:prev);
   const rollback=(message:string)=>{
     if(removedDocId&&removedItem){
       const itemToRestore=removedItem;
       highlightLocalDeletes.current.get(removedDocId)?.delete(id);
       setHighlightsByDoc(prev=>{
         const list=prev[removedDocId]??[];
         if(list.some(item=>item.id===itemToRestore.id))return prev;
         const at=Math.min(Math.max(0,removedIndex),list.length);
         return {...prev,[removedDocId]:[...list.slice(0,at),itemToRestore,...list.slice(at)]};
       });
     }
     setError(message);
   };
   try{
     const res=await fetch(`/api/study/highlights/${encodeURIComponent(id)}`,{method:'DELETE'});
     if(!res.ok){
       const data=await res.json().catch(()=>null) as {error?:string}|null;
       rollback(data?.error||'删除高亮失败，已恢复原高亮，请重试。');
     }
   }catch{
     rollback('删除高亮失败，已恢复原高亮，请重试。');
   }
 }
 function handleAskHighlight(highlight:StudyHighlight){
   const prefill=buildHighlightAskPrompt(highlight,locale);
   if(highlight.threadId){
     const existingThread=threads.find(item=>item.id===highlight.threadId);
     if(existingThread){
       openThread(existingThread,highlight.page);
       if(prefill)setQuestions(v=>v[existingThread.id]?.trim()?v:{...v,[existingThread.id]:prefill});
       requestAnimationFrame(()=>questionInput.current?.focus({preventScroll:true}));
       return;
     }
   }
   const draftId='draft-'+crypto.randomUUID();
   const bounds=highlightBounds(highlight.rects);
   setThreads(v=>[...v,{id:draftId,docId:highlight.docId,page:highlight.page,text:highlight.quote||highlight.annotation||undefined,...(bounds?{rect:bounds}:{}),messages:[]}]);
   pendingHighlightThreads.current[draftId]=highlight.id;
   if(prefill)setQuestions(v=>({...v,[draftId]:prefill}));
   setActive(draftId);setTab('discussions');setMobilePanel(true);
   requestAnimationFrame(()=>questionInput.current?.focus({preventScroll:true}));
 }
 function handleSaveHighlightToNote(highlight:StudyHighlight){
   const text=buildHighlightNoteText(highlight,noteSource(highlight.page,highlight.id));
   beginNoteSave({
     kind:'selection',
     title:noteHeading+' · '+t('第 {page} 页',{page:highlight.page}),
     text,
     previewText:highlight.quote||highlight.annotation||'',
     sources:[{project:doc.course,docId:highlight.docId,...(highlight.threadId?{threadId:highlight.threadId}:{}),page:highlight.page}],
   },highlight.id);
 }
 function handleOpenHighlightThread(threadId:string){
   const target=threads.find(item=>item.id===threadId);
   if(target)openThread(target);
   else setError('这条讨论已删除。');
 }
 function handleOpenHighlightNote(noteId:string){
   openMarginNotes(noteId,false);
 }
 const allTopicCards=useMemo(()=>{
   const map=new Map<string,TopicCard>();
   const primary=memory.views[openProject]?.cards??[];
   for(const card of primary)map.set(card.key,card);
   for(const [courseName,view] of Object.entries(memory.views)){
     if(courseName===openProject)continue;
     for(const card of view.cards){
       if(!map.has(card.key))map.set(card.key,card);
     }
   }
   return [...map.values()];
 },[memory.views,openProject]);
 const [noteAiSettings]=useNoteAiSettings();
 const noteAiSourceKind:NoteAiSourceKind=personal?'personal':'site';
 const noteAiModels=useMemo<NoteAiModelOption[]>(()=>{
   if(personal){
     const seen=new Set<string>();
     const ids=[...(personal.models??[]),personal.model];
     const list:NoteAiModelOption[]=[];
     for(const rawId of ids){
       const id=rawId?.trim();
       if(!id||seen.has(id))continue;
       seen.add(id);
       list.push({id,label:id});
     }
     return list;
   }
   return normalizedSiteModels.map(item=>({id:item.id,label:item.label,deprecated:item.deprecated}));
 },[personal,normalizedSiteModels]);
 const noteAiFallbackModel=personal?personalModel:settings.model;
 const resolveNoteAiRouteFor=useCallback((style:NoteSynthesisStyle,rawLength:number)=>{
   const resolved=resolveNoteAiRoute({
     style,
     rawLength,
     sourceKind:noteAiSourceKind,
     models:noteAiModels,
     fallbackModel:noteAiFallbackModel,
     settings:noteAiSettings,
   });
   const routeKey=buildNoteAiRouteKey({
     sourceKind:noteAiSourceKind,
     settings:noteAiSettings,
     resolvedModel:resolved.model,
     personalRevision:personal?.revision,
   });
   return {...resolved,routeKey};
 },[noteAiSourceKind,noteAiModels,noteAiFallbackModel,noteAiSettings,personal?.revision]);
 const getNoteAiRequestParams=useCallback(async(options?:{style?:NoteSynthesisStyle;rawLength?:number;attempt?:NoteAiAttempt}):Promise<NoteAiRequestParams|null>=>{
   const routed=resolveNoteAiRouteFor(options?.style??'structured',options?.rawLength??0);
   if(personal){
     return {source:'personal',revision:personal.revision,model:routed.model??personalModel};
   }
   let limit=options?.attempt?.maxCredits;
   if(limit===undefined){
     const fresh=await refreshQuote();
     limit=chargeLimit(fresh??credits.account,'memoryCap');
     if(limit<=0){
       throw new Error('当前可用积分不足，请切换模型或关闭 AI 整理后以原文保存。');
     }
     if(options?.attempt){
       options.attempt.maxCredits=limit;
     }
   }
   const siteTutor=resolveSiteNoteTutorSettings(routed.model,settings,availability.models);
   return {
     model:siteTutor.model,
     reasoningEffort:siteTutor.reasoningEffort,
     ...(siteTutor.speed?{speed:siteTutor.speed}:{}),
     maxCredits:limit,
   };
 },[resolveNoteAiRouteFor,personal,personalModel,refreshQuote,credits.account,settings,availability.models]);
 async function runNoteSaveSynthesis(input:NoteSynthesisInput,options:{attempt:NoteAiAttempt}):Promise<SynthesizedNoteDraft>{
   const sourceDocId=input.docId==='sample'?await ensureSample():input.docId;
   const docHl=(sourceDocId?highlightsByDoc[sourceDocId]:undefined)??[];
   const projCards=memory.views[input.project]?.cards??[];
   const weaknesses=input.weaknesses?.length?input.weaknesses:projCards
     .filter(card=>card.stage==='review')
     .slice(0,8)
     .map(card=>({topic:card.topic,detail:card.evidence[0]?.detail??''}));
   const enrichedInput:NoteSynthesisInput={
     ...input,
     ...(sourceDocId?{docId:sourceDocId}:{}),
     ...(docHl.length&&!input.highlights?.length?{
       highlights:docHl.slice(0,24).map(h=>({page:h.page,color:h.color,quote:h.quote,annotation:h.annotation})),
     }:{}),
     ...(weaknesses.length?{weaknesses}:{}),
   };
   const style=enrichedInput.style??'structured';
   const rawLength=(enrichedInput.rawText??'').length;
   const aiParams=await getNoteAiRequestParams({style,rawLength,attempt:options.attempt});
   const res=await request<{draft:SynthesizedNoteDraft}>('/notes/synthesize',json({
     ...enrichedInput,
     requestId:options.attempt.requestId,
     ...(aiParams??{}),
   }));
   if(!freeQuestion)void refreshQuote();
   return res.draft;
 }
 function openMemorySource(source:Pick<Evidence,'threadId'|'page'>){
   const discussion=threads.find(item=>item.id===source.threadId);
   if(discussion)openThread(discussion,source.page);
   else setError('这条对话已移除，请重新打开项目记忆。');
 }
 function openPracticeDraft(item:StudyDoc,threadId:string,round?:{page:number;question:string}){
   if(threadId.startsWith('draft-')){setError('先完成这条讨论的提问，再开始自测。');return;}
   const discussion=threads.find(thread=>thread.id===threadId&&thread.docId===item.id);
   if(!discussion||!discussion.messages.some(message=>message.role==='assistant')){
     setError('这条讨论还没有可自测的回答。');return;
   }
   const sourcePage=round?.page??discussion.page;
   const draftText=round?t('请根据第 {page} 页围绕「{question}」出一道自测题。等我作答后再讲解。',round)
     :practicePrompt(discussionTopic(discussion),discussion.messages.findLast(message=>message.role==='user')?.content);
   captureReadingPosition();
   const draft='draft-'+crypto.randomUUID();
   setDocId(item.id);requestReaderPage(sourcePage);
   setThreads(values=>[...values,{id:draft,docId:item.id,page:sourcePage,messages:[]}]);
   setActive(draft);setTab('discussions');setMobilePanel(true);navigate(true);
   setPracticeDrafts(values=>({...values,[draft]:true}));
   setQuestions(values=>({...values,[draft]:draftText}));
   requestAnimationFrame(()=>questionInput.current?.focus({preventScroll:true}));
 }
 function drillWeakness(card:TopicCard){
   const source=card.evidence.find(item=>item.kind==='gap')??card.evidence[0];
   const discussion=source?threads.find(item=>item.id===source.threadId):undefined;
   const targetDoc=discussion
     ?docs.find(item=>item.id===discussion.docId)
     :(source?.documentId?docs.find(item=>item.id===source.documentId):undefined)
       ??docs.find(item=>item.course===openProject)??doc;
   if(!targetDoc){setError('这条对话已移除，请重新打开项目记忆。');return;}
   const targetPage=source?.page??discussion?.page??lastPage(targetDoc.id);
   captureReadingPosition();
   const draft='draft-'+crypto.randomUUID();
   setDocId(targetDoc.id);requestReaderPage(targetPage);
   setThreads(values=>[...values,{id:draft,docId:targetDoc.id,page:targetPage,messages:[]}]);
   setActive(draft);setTab('discussions');setMobilePanel(true);navigate(true);
   setPracticeDrafts(values=>({...values,[draft]:true}));
   setQuestions(values=>({...values,[draft]:weaknessDrillPrompt(card,locale)}));
   requestAnimationFrame(()=>questionInput.current?.focus({preventScroll:true}));
 }
 function openPendingSignal(signal:PendingSignal){
   const discussion=threads.find(item=>item.id===signal.threadId);
   if(discussion){openThread(discussion,signal.page);navigate(true);return;}
   const targetDoc=docs.find(item=>item.id===signal.docId);
   if(targetDoc)openDocument(targetDoc,signal.page,signal.threadId);
   else setError('这条对话已移除，请重新打开项目记忆。');
 }
 function openExportGuide(targetProject?: string | null) {
   setExportGuideState({ open: true, project: targetProject === undefined ? (reading ? doc.course : null) : targetProject });
 }
 function openReaderCrop() {
   setLibrary(false);
   setMobilePanel(false);
   requestAnimationFrame(()=>{
     readerRef.current?.startAreaSelect();
   });
 }
 async function handleCropPreset(presetId: MultimodalPresetId, selection: { captureId: string }) {
   const captured=acceptedCrop.current;
   if(!captured||captured.captureId!==selection.captureId||captured.docId!==doc.id)return;
   if (presetId === 'save_figure_card') {
     let imageUrl: string | undefined;
     let resolvedDocId = doc.id;
     try {
       resolvedDocId = await ensureCloudDocId(doc.id);
       if (captured.image.startsWith('data:image/')) {
         const uploaded = await request<{ id: string }>('/threads', json({
           docId: resolvedDocId,
           page: captured.page,
           image: captured.image,
           rect: captured.rect,
         }));
         imageUrl = `/api/study/threads/${uploaded.id}/image`;
         setThreads(prev => prev.some(t => t.id === uploaded.id)
           ? prev
           : [...prev, { id: uploaded.id, docId: resolvedDocId, page: captured.page, image: imageUrl, rect: captured.rect, messages: [], createdAt: Date.now() }]);
       } else if (/^\/api\/study\/threads\/[0-9a-f-]{16,64}\/image$/i.test(captured.image)) {
         imageUrl = captured.image;
       }
     } catch (err) {
       setError(err instanceof Error ? err.message : '操作失败，请重试。');
       return;
     }
     const card = buildFigureCardNoteContent({
       docTitle: noteHeading,
       page: captured.page,
       sourceLink: noteSource(captured.page,undefined,captured.threadId,resolvedDocId),
       imageUrl,
       locale,
     });
     beginNoteSave({
       kind: 'selection',
       title: card.title,
       text: card.text,
       previewText: card.text,
       sources: [{ project: doc.course, docId: resolvedDocId, ...(!captured.threadId.startsWith('draft-') ? { threadId: captured.threadId } : {}), page: captured.page }],
     });
     return;
   }
   const imageAttached=captured.threadId===thread.id&&(captured.primary
     ?primaryImage===captured.image&&thread.rect===captured.rect
     :citations.some(item=>item.attachmentId===captured.captureId&&item.image===captured.image));
   if(!imageAttached){
     setError('当前草稿中找不到这张截图，请重新框选。');
     return;
   }
   const prompt = buildMultimodalPresetPrompt(presetId, captured.page, locale);
   if (!prompt) return;
   setTab('discussions');
   setMobilePanel(true);
   if (question.trim()) {
     setQuestion(`${question}\n\n${prompt}`);
   } else {
     setQuestion(prompt);
     if (!creditBlocked && ready && !currentPending && !needsDraftImages && !cropPending && !attachmentReads[thread.id]) {
       void ask(prompt);
       return;
     }
   }
   requestAnimationFrame(() => questionInput.current?.focus({ preventScroll: true }));
 }
 const allDocs=docs.length?docs:[sample];
 const notebookProjects=useMemo(
   ()=>[...new Set([...docs.map(item=>item.course),...savedProjects,...notes.flatMap(n=>n.sources.map(s=>s.project))].filter(Boolean))],
   [docs,savedProjects,notes],
 );
 const reading=!home&&!notebookOpen;
 const activeDoc=reading?doc:undefined;
 const activeProject=home?homeProject:noteView.project;
 const currentCourse=activeDoc?.course??activeProject??'';
 const immersive=reading&&immersiveFocus;
 const toggleFocus=()=>setFocusOpen(v=>!v);
 const toggleImmersiveFocus=()=>setImmersiveFocus(v=>!v);
 const prevFocusActiveRef=useRef(focusActive);
 useEffect(()=>{
   if(prevFocusActiveRef.current&&!focusActive){
     setImmersiveFocus(false);
   }
   prevFocusActiveRef.current=focusActive;
 },[focusActive]);

 const [memoryInsights,setMemoryInsights]=useState<MemoryInsightsResponse|null>(null);
 const [insightsLoading,setInsightsLoading]=useState(true);
 const [insightsOffline,setInsightsOffline]=useState(false);
 const [fsrsSchedules,setFsrsSchedules]=useState<HybridCardSchedule[]>([]);
 const [reviewBudgetLimit,setReviewBudgetLimit]=useState<number|null>(null);
 const insightsSeq=useRef(0);
 const inFlightFeedbackRef=useRef(new Map<string,Promise<void>>());
 const activeInsightsCourse=home?homeProject:(reading?doc.course:null);
 const refreshInsights=useCallback(async(courseScopeOverride?:string|null)=>{
   const seq=++insightsSeq.current;
   const scope=courseScopeOverride!==undefined?courseScopeOverride:activeInsightsCourse;
   try{
     const data=await request<MemoryInsightsResponse>(buildInsightsUrl(scope),{cache:'no-store'});
     if(seq===insightsSeq.current&&data&&typeof data==='object'&&'summary' in data){
       setMemoryInsights(data);
       setInsightsOffline(false);
       setInsightsLoading(false);
     }
   }catch{
     if(seq===insightsSeq.current){
       setInsightsOffline(true);
       setInsightsLoading(false);
     }
   }
 },[activeInsightsCourse]);
 useEffect(()=>{
   if(!libraryLoaded)return;
   void refreshInsights(activeInsightsCourse);
 },[libraryLoaded,accountKey,loadAttempt,memory.revision,clockOffset,activeInsightsCourse,refreshInsights]);
 useEffect(()=>{
   if(!libraryLoaded)return;
   let alive=true;
   const refreshFsrs=()=>{
     fetch('/api/study/review/fsrs',{cache:'no-store'})
       .then(res=>res.ok?res.json() as Promise<{schedules?:HybridCardSchedule[]}>:null)
       .then(data=>{
         if(alive&&Array.isArray(data?.schedules))setFsrsSchedules(data.schedules);
       })
       .catch(()=>{ /* Offline mode uses local flashcard schedules. */ });
   };
   refreshFsrs();
   const onFsrsUpdated=()=>refreshFsrs();
   window.addEventListener('pagewise:fsrs-updated',onFsrsUpdated);
   return ()=>{
     alive=false;
     window.removeEventListener('pagewise:fsrs-updated',onFsrsUpdated);
   };
 },[libraryLoaded,accountKey,loadAttempt,clockOffset]);
 // Hydrate and persist activeFlowSession via sessionStorage (client-only after mount for 0 hydration warnings).
 const flowSessionHydratedRef=useRef(false);
 useEffect(()=>{
   flowSessionHydratedRef.current=false;
   if(typeof window==='undefined')return;
   try{
     const restored=parseFlowSession(window.sessionStorage.getItem(FLOW_SESSION_STORAGE_PREFIX+accountKey));
     setActiveFlowSession(restored ? restoreFlowExecution(restored) : null);
   }catch{ /* Ignore restricted storage. */ }
   flowSessionHydratedRef.current=true;
 },[accountKey]);
 useEffect(()=>{
   if(!flowSessionHydratedRef.current||typeof window==='undefined')return;
   try{
     const key=FLOW_SESSION_STORAGE_PREFIX+accountKey;
     const serialized=serializeFlowSession(activeFlowSession);
     if(serialized)window.sessionStorage.setItem(key,serialized);
     else window.sessionStorage.removeItem(key);
   }catch{ /* Ignore restricted storage. */ }
 },[activeFlowSession,accountKey]);
 // Reading-mode masthead auto-hide on downward scroll >200px (pure compositor transform in CSS).
 useEffect(()=>{
   if(!reading||focusOpen||commandOpen||drawerState!==null||activeFlowSession?.open){
     setReaderHeaderHidden(false);
     lastReaderScrollTopRef.current=0;
     return;
   }
   const deskEl=deskRef.current;
   if(!deskEl)return;
   const onScrollCapture=(event:Event)=>{
     const target=event.target;
     if(!(target instanceof HTMLElement)||!target.classList.contains('reader-scroll'))return;
     const st=target.scrollTop;
     const prev=lastReaderScrollTopRef.current;
     lastReaderScrollTopRef.current=st;
     const programmaticAt=Number(target.dataset.pwProgrammaticScroll||0);
     if(programmaticAt&&Date.now()-programmaticAt<350)return;
     if(st<=80){
       setReaderHeaderHidden(false);
     }else if(st>200&&st-prev>10){
       setReaderHeaderHidden(true);
     }else if(prev-st>12){
       setReaderHeaderHidden(false);
     }
   };
   deskEl.addEventListener('scroll',onScrollCapture,{capture:true,passive:true});
   return ()=>deskEl.removeEventListener('scroll',onScrollCapture,{capture:true});
 },[reading,docId,focusOpen,commandOpen,drawerState,activeFlowSession?.open]);

 const allCourseTopicCards=useMemo<CourseTopicCard[]>(
   ()=>Object.entries(memory.views).flatMap(([courseName,view])=>view.cards.map(card=>({course:courseName,card}))),
   [memory.views],
 );
 const flowFlashcards=useMemo<readonly StudyFlashcard[]>(()=>{
   void clockOffset;
   const now=getClientLogicalNow();
   const review=buildReview({docs,threads,notes,project:null});
   const topicIndex=indexFlashcardTopics(allCourseTopicCards,now);
   const store=mergeRemoteSchedules(loadFlashcardStore(accountKey,now),fsrsSchedules);
   return buildFlashcards({
     reviewDocs:review.documents,
     notes,
     topicIndex,
     store,
     project:null,
     now,
   });
 },[docs,threads,notes,allCourseTopicCards,accountKey,fsrsSchedules,clockOffset]);

 const launchAutoPilotFlow=useCallback((req:FlowLaunchRequest)=>{
   const effectiveInsights=insightsOffline?null:memoryInsights;
   const plan=buildAutoPilotFlowPlan({
     insights:effectiveInsights,
     flashcards:flowFlashcards,
     docs,
     courseScope:req.course??null,
     docIdScope:req.docId??null,
     topicKeys:req.topicKeys??null,
     budgetMinutes:req.budgetMinutes,
     cardLimit:req.cardLimit??null,
   });
   if(plan.steps.length===0){
     showToast({tone:'info',message:t('当前范围暂无待练步骤')});
     return;
   }
   const entryIndex=req.entryStepId?plan.steps.findIndex(step=>step.id===req.entryStepId):-1;
   const scopedTopicKeys=req.topicKeys&&req.topicKeys.length>0?[...req.topicKeys]:null;
   setDrawerState(null);
   setDigestOpen(false);
   setActiveFlowSession(restoreFlowExecution({
     plan,
     currentIndex:entryIndex>=0?entryIndex:0,
     open:true,
     returnPending:false,
     startedAt:Date.now(),
     ...(scopedTopicKeys?{topicKeys:scopedTopicKeys}:{}),
   }));
 },[insightsOffline,memoryInsights,flowFlashcards,docs,t]);

 const handleMemoryFeedback=useCallback(async(req:MemoryFeedbackRequest)=>{
   const dedupeKey=`${req.course}::${req.topicKey}::${req.action}`;
   const existing=inFlightFeedbackRef.current.get(dedupeKey);
   if(existing)return existing;
   // Optimistically update active flow session immediately (0ms UI backfill).
   setActiveFlowSession(prev=>{
     if(!prev)return prev;
     const match=prev.plan.steps.find(step=>step.course===req.course&&step.topicKey===req.topicKey);
     if(!match)return prev;
     const execution=prev.execution!;
     const current=execution.queue[prev.currentIndex];
     if(current?.step.course===req.course&&current.step.topicKey===req.topicKey){
       return updateFlowExecution(prev,req.action);
     }
     const queue=execution.queue.filter((item,index)=>index<=prev.currentIndex
       || item.step.course!==req.course || item.step.topicKey!==req.topicKey);
     return {...prev,execution:{...execution,queue}};
   });
   const task=(async()=>{
     try{
       await request('/memory/feedback',json(req));
       memory.invalidate(req.course);
       await refreshInsights();
     }finally{
       inFlightFeedbackRef.current.delete(dedupeKey);
     }
   })();
   inFlightFeedbackRef.current.set(dedupeKey,task);
   return task;
 },[memory,refreshInsights]);
 const handleStartTodayReview=useCallback((budgetMinutes?:number)=>{
   const normalizedBudget=budgetMinutes===3||budgetMinutes===10||budgetMinutes===25?budgetMinutes:undefined;
   setReviewBudgetLimit(budgetMinutes??null);
   launchAutoPilotFlow({
     ...(normalizedBudget?{budgetMinutes:normalizedBudget}:{}),
     course:homeProject??null,
   });
 },[homeProject,launchAutoPilotFlow]);
 const handleMasteryDelta=useCallback((delta:TopicMasteryDelta)=>{
   setMemoryInsights(prev=>{
     if(!prev)return prev;
     const patchItem=(item:TodayReviewItem)=>
       item.topicKey===delta.topicKey&&(!delta.course||item.course===delta.course)
         ? {...item,masteryPct:delta.masteryPct,retrievabilityPct:delta.retrievabilityPct,band:delta.band}
         : item;
     return {
       ...prev,
       todayQueue:prev.todayQueue.map(patchItem),
       extraRecommended:prev.extraRecommended.map(patchItem),
       pageHighlights:prev.pageHighlights.map(item=>
         item.topicKey===delta.topicKey&&(!delta.course||item.course===delta.course)
           ? {...item,band:delta.band,retrievabilityPct:delta.retrievabilityPct}
           : item,
       ),
     };
   });
   if(delta.course)memory.invalidate(delta.course);
   void refreshInsights();
 },[memory,refreshInsights]);
 const handleRateFlowStep=useCallback(async(step:AutoPilotFlowStep,rating:FlashcardRating):Promise<TopicMasteryDelta|null>=>{
   void clockOffset;
   const now=getClientLogicalNow();
   const result=await persistFlowStepRating({
     accountKey,
     step,
     rating,
     now,
   });
   if(result.schedule){
     const updated=result.schedule;
     setFsrsSchedules(prev=>{
       const filtered=prev.filter(item=>item.cardId!==updated.cardId);
       return [...filtered,updated];
     });
     if(typeof window!=='undefined')window.dispatchEvent(new Event('pagewise:fsrs-updated'));
   }
   if(result.masteryDelta){
     handleMasteryDelta(result.masteryDelta);
     return result.masteryDelta;
   }
   if(!result.skippedPositiveColdProbe){
     if(step.course)memory.invalidate(step.course);
     void refreshInsights();
   }
   return null;
 },[accountKey,clockOffset,handleMasteryDelta,memory,refreshInsights]);
 function handleFlowOpenSource(step:AutoPilotFlowStep){
   if(step.sourceDeepLink){
     try{
       const url=new URL(step.sourceDeepLink,window.location.origin);
       const route=parseWorkspaceRoute(url.search);
       if(route.document){
         const target=resolveStudyDoc(route.document,docsRef.current);
         if(target){
           setActiveFlowSession(prev=>prev?{...prev,open:false,returnPending:true}:prev);
           openDocument(target,route.page??step.page??lastPage(target.id),route.discussion);
           return;
         }
       }
     }catch{ /* Fall through to docId / course lookup. */ }
   }
   const targetDoc=(step.docId?resolveStudyDoc(step.docId,docsRef.current):undefined)
     ??docsRef.current.find(d=>d.course===step.course);
   if(targetDoc){
     setActiveFlowSession(prev=>prev?{...prev,open:false,returnPending:true}:prev);
     openDocument(targetDoc,step.page??lastPage(targetDoc.id));
   }
 }
 const handleFlowChangeBudget=useCallback((nextBudget:AutoPilotBudgetMinutes)=>{
   setActiveFlowSession(prev=>{
     if(!prev?.execution)return prev;
     const execution=prev.execution;
     const completedCount=Math.min(prev.currentIndex,execution.queue.length);
     const completed=execution.queue.slice(0,completedCount);
     const nextPlan=buildAutoPilotFlowPlan({
       insights:insightsOffline?null:memoryInsights,
       flashcards:flowFlashcards,
       docs,
       courseScope:prev.plan.courseScope,
       docIdScope:prev.plan.docIdScope,
       topicKeys:prev.topicKeys??null,
       budgetMinutes:nextBudget,
       sessionExcludedKeys:new Set(completed.map(item=>item.learningItemKey)),
     });
     const pending=execution.queue.slice(completedCount);
     const preservedPending=pending.filter((item,index)=>index===0||item.retry);
     const preservedKeys=new Set(preservedPending.map(item=>item.learningItemKey));
     const replanned=nextPlan.steps
       .filter(step=>!preservedKeys.has(flowLearningItemKey(step)))
       .map((step,index)=>({
         occurrenceId:`replan:${prev.startedAt}:${index}:${step.id}`,
         learningItemKey:flowLearningItemKey(step),
         step,
         retry:false,
       }));
     const nextQueue=[...completed,...preservedPending,...replanned];
     if(nextQueue.length===completed.length)return prev;
     const planSteps=[...completed,...preservedPending,...replanned]
       .map(item=>item.step)
       .filter((step,index,steps)=>steps.findIndex(candidate=>candidate.id===step.id)===index);
     const validOccurrenceIds=new Set(nextQueue.map(item=>item.occurrenceId));
     const results=Object.fromEntries(
       Object.entries(execution.results).filter(([occurrenceId])=>validOccurrenceIds.has(occurrenceId)),
     );
     const activePending=completedCount<execution.queue.length;
     return {
       ...prev,
       plan:{
         ...nextPlan,
         steps:planSteps,
         totalEstimatedSeconds:planSteps.reduce((total,step)=>total+step.estimatedSeconds,0),
       },
       currentIndex:completed.length,
       execution:{
         ...execution,
         queue:nextQueue,
         results,
         phase:activePending?execution.phase:'question',
         sourceChecked:activePending?execution.sourceChecked:false,
         completedAt:null,
       },
       startedAt:prev.startedAt,
     };
   });
 },[insightsOffline,memoryInsights,flowFlashcards,docs]);
 const handleFlowComplete=useCallback(()=>{
   setActiveFlowSession(null);
   showToast({
     tone:'success',
     message:t('今日心流已完成'),
     actions:[{
       id:'flow-digest',
       label:locale === 'en' ? 'View today’s growth' : '查看今日成长',
       slot:'custom',
       onClick:()=>setDigestOpen(true),
     }],
   });
   void refreshInsights();
 },[locale,refreshInsights,t]);
 const currentDocPageHighlights=useMemo<readonly PageHighlightBadge[]>(
   ()=>(memoryInsights?.pageHighlights??[]).filter(item=>item.docId===doc.id),
   [memoryInsights,doc.id],
 );
 const readingLumenState=useMemo(
   ()=>deriveLumenState({
     docsCount:docs.length,
     insights:insightsOffline?null:memoryInsights,
     loading:insightsLoading,
     offline:insightsOffline,
   }),
   [docs.length,insightsOffline,memoryInsights,insightsLoading],
 );
 const readingLumenProgress=useMemo(()=>{
   if(!memoryInsights)return 0;
   const pct=memoryInsights.summary.overallMasteryPct;
   return Number.isFinite(pct)?Math.min(1,Math.max(0,pct/100)):0;
 },[memoryInsights]);
 const drawerCourse=typeof drawerState?.payload?.course==='string'?drawerState.payload.course:null;
 const drawerDocId=typeof drawerState?.payload?.docId==='string'?drawerState.payload.docId:null;
 const drawerPage=typeof drawerState?.payload?.page==='number'?drawerState.payload.page:null;
 const drawerReviewPlan=useMemo(()=>{
   if(drawerState?.kind!=='review-list')return null;
   return buildAutoPilotFlowPlan({
     insights:insightsOffline?null:memoryInsights,
     flashcards:flowFlashcards,
     docs,
     courseScope:drawerCourse,
     budgetMinutes:'all',
   });
 },[drawerState?.kind,drawerCourse,insightsOffline,memoryInsights,flowFlashcards,docs]);
 const handleOpenWeaknessItem=useCallback((item:TodayReviewItem)=>{
   if(item.actions.sourceDeepLink){
     try{
       const url=new URL(item.actions.sourceDeepLink,window.location.origin);
       const route=parseWorkspaceRoute(url.search);
       if(route.document){
         const target=resolveStudyDoc(route.document,docsRef.current);
         if(target){
           const targetPage=route.page??lastPage(target.id);
           captureReadingPosition();
           const draft='draft-'+crypto.randomUUID();
           setDocId(target.id);
           requestReaderPage(targetPage);
           setThreads(values=>[...values,{id:draft,docId:target.id,page:targetPage,messages:[]}]);
           setActive(draft);setTab('discussions');setMobilePanel(true);navigate(true);
           setPracticeDrafts(values=>({...values,[draft]:true}));
           setQuestions(values=>({...values,[draft]:item.actions.drillPrompt}));
           requestAnimationFrame(()=>questionInput.current?.focus({preventScroll:true}));
           return;
         }
       }
     }catch{ /* Fallback to course document or review surface. */ }
   }
   const courseDoc=docsRef.current.find(d=>d.course===item.course);
   if(courseDoc){
     const targetPage=lastPage(courseDoc.id);
     captureReadingPosition();
     const draft='draft-'+crypto.randomUUID();
     setDocId(courseDoc.id);
     requestReaderPage(targetPage);
     setThreads(values=>[...values,{id:draft,docId:courseDoc.id,page:targetPage,messages:[]}]);
     setActive(draft);setTab('discussions');setMobilePanel(true);navigate(true);
     setPracticeDrafts(values=>({...values,[draft]:true}));
     setQuestions(values=>({...values,[draft]:item.actions.drillPrompt}));
     requestAnimationFrame(()=>questionInput.current?.focus({preventScroll:true}));
     return;
   }
   launchAutoPilotFlow({course:item.course,topicKeys:[item.topicKey]});
 },[launchAutoPilotFlow]);
 const handleOpenPageWeakness=useCallback((badge:PageHighlightBadge)=>{
   openDrawer({kind:'memory',payload:{course:badge.course,docId:badge.docId,page:badge.page}});
   void loadMemoryView(badge.course);
 },[openDrawer,loadMemoryView]);
 const handlePracticeCluster=useCallback((topicKeys:string[])=>{
   setReviewBudgetLimit(null);
   launchAutoPilotFlow({
     course:noteView.project??null,
     topicKeys,
     budgetMinutes:'all',
   });
 },[noteView.project,launchAutoPilotFlow]);

 const openStudyPanel=(id:StudyPanel,initialTab?:typeof toolboxInitialTab)=>{
   if(!panel)setPanelCourse(currentCourse||notebookProjects[0]||'');
   if(panel!==id)setFormula(null);
   if(initialTab)setToolboxInitialTab(initialTab);
   setPanel(id);
 };
 const panelButtons=studyPanels.map(({id,label,icon:Icon})=>{
   const active=panel===id;
   return (
     <TactileButton key={id} size="sm" variant="outline"
       className={id==='mcp'?'study-tool-tab':'study-tool-tab is-secondary-tool'}
       aria-label={t(label)} title={t(label)}
       aria-pressed={active} aria-haspopup="dialog" onClick={()=>openStudyPanel(id)}>
       {active&&<SpringPill layoutId="study-tool-modal-pill" className="study-tool-tab-pill"/>}
       <span className="study-tool-tab-content"><Icon aria-hidden="true"/><span>{t(label)}</span></span>
     </TactileButton>
   );
 });

 useEffect(() => {
   const onOpenPalette = openCommandPalette;
   const onOpenSyncToolbox = () => {
     setPanelCourse(currentCourse || notebookProjects[0] || '');
     setFormula(null);
     setToolboxInitialTab('sync');
     setPanel('mcp');
   };
   window.addEventListener('pagewise:open-command-palette', onOpenPalette);
   window.addEventListener('pagewise:open-sync-toolbox', onOpenSyncToolbox);
   return () => {
     window.removeEventListener('pagewise:open-command-palette', onOpenPalette);
     window.removeEventListener('pagewise:open-sync-toolbox', onOpenSyncToolbox);
   };
 }, [currentCourse, notebookProjects]);
 useEffect(() => {
   const onGlobalKey = (event: KeyboardEvent) => {
     if (event.defaultPrevented || event.isComposing) return;
     if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
       if (document.querySelector('dialog[open]') && !commandOpen) return;
       event.preventDefault();
       if (commandOpen) commandControllerRef.current?.toggle();
       else openCommandPalette();
       return;
     }
     if ((event.metaKey || event.ctrlKey) && (event.key === '\\' || event.code === 'Backslash')) {
       if (!reading) return;
       event.preventDefault();
       if (shelfOverlay) setLibrary(prev => !prev);
       else collapse(prev => !prev);
       return;
     }
     if (event.key === 'Escape' && reading && shelfOverlay && library && !hasOpenModalDialog()) {
       event.preventDefault();
       setLibrary(false);
       requestAnimationFrame(() => shelfTrigger.current?.focus());
       return;
     }
     if (event.metaKey || event.ctrlKey || event.altKey) return;
     if (isSingleKeyShortcutsDisabled()) return;
     if (hasOpenModalDialog()) return;
     if (isEditableEventTarget(event.target)) return;
     if (event.key === '?') {
       event.preventDefault();
       setShortcutsOpen(true);
     } else if (event.key === '/' && reading) {
       event.preventDefault();
       setTab('discussions');
       setMobilePanel(true);
       requestAnimationFrame(() => questionInput.current?.focus({ preventScroll: true }));
     }
   };
   window.addEventListener('keydown', onGlobalKey);
   return () => window.removeEventListener('keydown', onGlobalKey);
 }, [commandOpen, reading, shelfOverlay, library, openCommandPalette]);
 useEffect(() => {
   if (!reading || !shelfOverlay || !library) return;
   const frame = requestAnimationFrame(() => {
     const aside = document.getElementById('study-library');
     if (aside && !aside.contains(document.activeElement)) {
       const firstFocusable = aside.querySelector<HTMLElement>('button, a[href], input, [tabindex]:not([tabindex="-1"])');
       (firstFocusable ?? aside).focus({ preventScroll: true });
     }
   });
   return () => cancelAnimationFrame(frame);
 }, [reading, shelfOverlay, library]);
 useEffect(()=>{
   if(!notebookMounted&&(notebookOpen||(reading&&tab==='note')||inserts.length>0)){
     setNotebookMounted(true);
   }
 },[notebookMounted,notebookOpen,reading,tab,inserts.length]);
 const discussionOverlay=reading&&narrowReader&&mobilePanel;
 const showPagePrompts=!thread.messages.length&&!handPicked&&!currentPending&&!errors[active]&&!question.trim();
 const temporarySource=canReturnToReading||sourceReturn!==null;
 const returnLabel=sourceReturn==='notebook'?t('返回笔记'):sourceReturn==='home'?t('返回复习'):t('返回刚才的位置');
 useEffect(()=>{
   if(!discussionOverlay)return;
   const frame=requestAnimationFrame(()=>{
     if(!panelHost.current?.contains(document.activeElement))panelClose.current?.focus({preventScroll:true});
   });
   return ()=>cancelAnimationFrame(frame);
 },[discussionOverlay]);
 const conversationNotes=notes.filter(note=>note.sources.some(source=>source.threadId===thread.id));
 const docDrafts=draftsForDoc(draftBook,doc.id);
 const visibleDocDrafts=docDrafts.filter(draft=>!pending[draft.threadId]);
 function closeShelf(){setLibrary(false);shelfTrigger.current?.focus();}
 function closeDiscussion(){setMobilePanel(false);requestAnimationFrame(()=>discussionTrigger.current?.focus());}
 function openDiscussion(){
   setLibrary(false);setMobilePanel(true);
   requestAnimationFrame(()=>panelClose.current?.focus({preventScroll:true}));
 }
 function discussionKeys(event:React.KeyboardEvent<HTMLElement>){
   if(event.defaultPrevented||event.nativeEvent.isComposing||event.target instanceof Element&&event.target.closest('dialog[open]'))return;
   if(event.key==='Escape'&&currentPending){event.preventDefault();event.stopPropagation();stopAsk(active);return;}
   if(!discussionOverlay)return;
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeDiscussion();return;}
   if(event.key!=='Tab')return;
   const controls=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:enabled, a[href], input:enabled, select:enabled, textarea:enabled, summary, [tabindex="0"]'))
     .filter(el=>el.tabIndex>=0&&el.getClientRects().length>0);
   const end=event.shiftKey?controls[0]:controls.at(-1);
   if(end&&document.activeElement===end){event.preventDefault();(event.shiftKey?controls.at(-1):controls[0])?.focus();}
 }
 function draftPageQuestion(practice:boolean){
   const prompt=practice?'请根据第 {page} 页出一道自测题。先只给题目，等我作答后再讲解。':'请梳理第 {page} 页的核心概念，并解释它们之间的关系。';
   setQuestion(t(prompt,{page}));
   setOriginPageByThread(prev=>({...prev,[active]:page}));
   questionInput.current?.focus();
 }
 const effectiveScopePage=materialPlan.pages.length===1?materialPlan.pages[0]:thread.page;
 const savedOriginPage=originPageByThread[active];
 const canToggleScopePage=reading&&!currentPending&&((effectiveScopePage&&effectiveScopePage!==page)||(savedOriginPage!==undefined&&savedOriginPage!==page));
 function switchDraftReferencePage(targetPage:number, rememberOrigin?:number){
   if(rememberOrigin!==undefined&&rememberOrigin!==targetPage){
     setOriginPageByThread(prev=>({...prev,[active]:rememberOrigin}));
   }
   setThreads(values=>values.some(item=>item.id===active)
     ? updateThread(values,active,item=>({...item,page:targetPage}))
     : values);
   if(question.trim()){
     const fromPage=effectiveScopePage;
     if(fromPage&&fromPage!==targetPage){
       const updated=question
         .replace(new RegExp(`第\\s*${fromPage}\\s*页`,'g'),`第 ${targetPage} 页`)
         .replace(new RegExp(`\\bpage\\s+${fromPage}\\b`,'gi'),`page ${targetPage}`);
       if(updated!==question)setQuestion(updated);
     }
   }
 }
 const activeUploadEntry=useMemo(()=>{
   for(const entry of uploadEntries.values()){
     if(entry.tempId===doc.id||entry.realId===doc.id)return entry;
   }
   return null;
 },[uploadEntries,doc.id]);
 useLayoutEffect(()=>{
   const el=questionInput.current;
   if(!el)return;
   el.style.height='auto';
   const minHeight=56;
   const maxHeight=168;
   const next=Math.max(minHeight,Math.min(maxHeight,el.scrollHeight));
   el.style.height=`${next}px`;
   el.style.overflowY=el.scrollHeight>maxHeight?'auto':'hidden';
 },[question,active,tab,reading,mobilePanel]);
 const closeAvatarMenu = (target: EventTarget & HTMLElement) => {
   const details = target.closest('details');
   if (!details) return;
   details.dataset.closing = 'true';
   window.setTimeout(() => {
     details.open = false;
     delete details.dataset.closing;
   }, 120);
 };
 const handleBeforePersonalApiOpen = useCallback(() => {
   const menu = document.querySelector<HTMLDetailsElement>('details.bar-avatar-menu');
   const summary = menu?.querySelector<HTMLElement>('summary');
   if (menu) menu.open = false;
   summary?.focus();
   return summary ?? null;
 }, []);
 const openProviderDialog = useCallback((tab?: 'default' | 'personal' | 'vault') => {
   window.dispatchEvent(new CustomEvent('pagewise:open-model-source', {
     detail: tab ? { tab } : undefined,
   }));
 }, []);
 const onOpenProviderSettings = openProviderDialog;
 const activeStudySurface = reading || Boolean(activeFlowSession) || notebookOpen;
 useEffect(() => {
   const dateKey = localStudyDateKey(getClientLogicalNow());
   studyDateRef.current = dateKey;
   lastRealActivityRef.current = Date.now();
   setLocalStudySeconds(readStoredStudySeconds(accountKey, dateKey));
 }, [accountKey]);
 useEffect(() => {
   if (!activeStudySurface) return;
   lastRealActivityRef.current = Date.now();
   const markActivity = () => { lastRealActivityRef.current = Date.now(); };
   const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'wheel', 'scroll'];
   for (const ev of events) window.addEventListener(ev, markActivity, { passive: true, capture: true });
   window.addEventListener('pagewise:study-activity', markActivity);
   const timer = window.setInterval(() => {
     const nowMs = Date.now();
     const dateKey = localStudyDateKey(getClientLogicalNow());
     if (studyDateRef.current !== dateKey) {
       studyDateRef.current = dateKey;
       setLocalStudySeconds(0);
     }
     if (!shouldAccrueStudySecond({
       inStudyView: true,
       tabVisible: !document.hidden,
       msSinceActivity: nowMs - lastRealActivityRef.current,
     })) return;
     setLocalStudySeconds(prev => {
       const next = prev + 1;
       if (next % 5 === 0) writeStoredStudySeconds(accountKey, dateKey, next);
       return next;
     });
   }, 1000);
   return () => {
     window.clearInterval(timer);
     for (const ev of events) window.removeEventListener(ev, markActivity, true);
     window.removeEventListener('pagewise:study-activity', markActivity);
   };
 }, [activeStudySurface, accountKey]);
 const todayStudySeconds = mergeTodayStudySeconds(serverFocusSeconds, localStudySeconds);
 const workspaceClasses = [
   'workspace',
   immersive ? 'is-immersive-focus' : '',
   reading ? 'is-reading' : '',
   reading && readerHeaderHidden ? 'is-reader-header-hidden' : '',
 ].filter(Boolean).join(' ');
 const isMacPlatform = useSyncExternalStore(subscribePlatform, getIsMacPlatform, getIsMacPlatformServer);
 const cmdKeyHint = isMacPlatform ? '⌘K' : 'Ctrl+K';
 const shelfKeyHint = isMacPlatform ? '⌘\\' : 'Ctrl+\\';
 return <main className={workspaceClasses} onClickCapture={followNotebookSource}>
 <header
   inert={discussionOverlay||immersive}
   data-auto-hidden={reading && readerHeaderHidden ? 'true' : 'false'}
   className={`masthead workspace-bar ${home?'is-home':''} ${reading?'is-reader':''}`}
 >
   {reading&&<button ref={shelfTrigger} type="button" className="bar-control bar-icon bar-shelf-toggle" aria-label={t('切换资料库')} title={`${t('折叠 / 展开资料库书架')} (${shelfKeyHint})`}
     aria-controls="study-library" aria-expanded={shelfOverlay?library:!collapsed}
     onClick={()=>{if(shelfOverlay)setLibrary(!library);else collapse(!collapsed);}}><Icon name="menu" size={18}/></button>}
   <nav className="bar-nav" aria-label={t('主导航')}>
     <a className="bar-wordmark" href="#home" aria-label={t('页边首页')} title={t('学习首页')} aria-current={home?'page':undefined}>
       <PagewiseLogo size={20} /><span>{t('页边')}</span>
     </a>
     <button type="button" className="bar-control bar-notes-graph" title={t('打开笔记与星图')} aria-label={t('打开笔记与星图')}
       aria-current={notebookOpen?'page':undefined} onMouseEnter={()=>{void loadNotebook();}}
       onClick={()=>openNotebook(reading && doc.id !== 'sample' ? doc.course : undefined,undefined,undefined,'document')}>
       <NotebookPen size={16} aria-hidden="true"/><span>{t('笔记与星图')}</span>
     </button>
   </nav>
   {reading&&<div className="bar-reader-context">
     <span className="bar-reader-title" title={doc.name}>{doc.name.replace(/\.(pdf|pptx)$/i,'')}</span>
     {memoryInsights&&memoryInsights.summary.dueTodayCount>0?(
       <LumenRing
         size={20}
         state={readingLumenState}
         progress={readingLumenProgress}
         quiet
         ariaLabel={t('本课复习状态')}
         onActivate={()=>{
           openDrawer({kind:'memory',payload:{course:doc.course,docId:doc.id,page}});
           void loadMemoryView(doc.course);
         }}
       />
     ):(
       doc.id!=='sample'&&<button
         type="button"
         className="bar-control bar-icon bar-memory-trigger"
         title={t('课程记忆与薄弱点')}
         aria-label={t('课程记忆与薄弱点')}
         onClick={()=>{
           openDrawer({kind:'memory',payload:{course:doc.course,docId:doc.id,page}});
           void loadMemoryView(doc.course);
         }}
       >
         <Brain size={15} aria-hidden="true"/>
       </button>
     )}
     {activeUploadEntry&&(
       <span
         className={`document-sync-pill is-${activeUploadEntry.status==='synced'?'done':activeUploadEntry.status}`}
         role="status"
       >
         {activeUploadEntry.status==='uploading'&&<><span>{t("同步云端 {0}%",{0:activeUploadEntry.progress??0})}</span><i style={{width:`${activeUploadEntry.progress??0}%`}}/></>}
         {activeUploadEntry.status==='synced'&&<span>{t("已同步云端")}</span>}
         {activeUploadEntry.status==='error'&&<>
           <span title={activeUploadEntry.error?t(activeUploadEntry.error):undefined}>{activeUploadEntry.error?t(activeUploadEntry.error):t("云端同步失败")}</span>
           <button type="button" onClick={()=>{const payload=uploadPayloads.current.get(activeUploadEntry.tempId);if(payload)void startCloudUpload(activeUploadEntry.tempId,payload.file,activeUploadEntry.course,activeUploadEntry.kind,payload.bytes).catch(()=>{});}}>{t("重试")}</button>
           <button type="button" onClick={()=>{
             const failedId=activeUploadEntry.tempId;
             uploadPayloads.current.delete(failedId);
             setUploadEntries(prev=>{const next=new Map(prev);next.delete(failedId);return next;});
             setDocs(prev=>prev.filter(d=>d.id!==failedId));
             if(docId===failedId){navigate(false);setDocId('sample');setPage(1);}
           }}>{t("移除失败记录")}</button>
         </>}
       </span>
     )}
   </div>}
   <div className="bar-tools">
     <button type="button" className="bar-control bar-command-trigger" aria-haspopup="dialog"
       aria-label={t('全局命令与搜索面板')} title={`${t('搜索')} ${cmdKeyHint}`} onClick={openCommandPalette}>
       <Search size={16} aria-hidden="true"/><span>{t('搜索')}</span><kbd className="bar-kbd-hint" aria-hidden="true">{cmdKeyHint}</kbd>
     </button>
     <button type="button" className="bar-control bar-focus" aria-label={t('专注模式')} title={t('专注计时')}
       aria-pressed={focusOpen} onClick={toggleFocus}>
       <Timer size={15} aria-hidden="true"/><span>{t('专注')}</span>
     </button>
     <details
       className="bar-avatar-menu"
       onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))closeAvatarMenu(e.currentTarget);}}
       onKeyDown={e=>{if(e.key==='Escape'&&e.currentTarget.open){e.stopPropagation();e.currentTarget.open=false;e.currentTarget.querySelector('summary')?.focus();}}}
     >
       <summary aria-label={t('账户与菜单')} title={t('账户与菜单')} aria-haspopup="menu">
         <CircleUserRound size={19} aria-hidden="true"/>
         {personal&&<span className="bar-avatar-byok-dot" aria-hidden="true"/>}
       </summary>
       <div className="bar-avatar-popover" role="menu">
         <button
           type="button"
           role="menuitem"
           className="bar-menu-item bar-menu-item--theme"
           aria-label={resolvedTheme === 'dark' ? t('切换为浅色模式') : t('切换为深色模式')}
           onClick={e=>{closeAvatarMenu(e.currentTarget);toggleThemeQuick();}}
         >
           {resolvedTheme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
           <span>{resolvedTheme === 'dark' ? t('切换为浅色模式') : t('切换为深色模式')}</span>
         </button>
         <div className="bar-avatar-divider" role="separator"/>
         <button
           type="button"
           role="menuitem"
           className="bar-menu-item"
           aria-haspopup="dialog"
           aria-label={t('我的账户与学习积分')}
           onMouseEnter={()=>{void loadStudyAccount();}}
           onClick={e=>{closeAvatarMenu(e.currentTarget);setAccount(true);}}
         >
           <CircleUserRound size={15} aria-hidden="true"/>
           <span>{t('我的账户与学习积分')}</span>
         </button>
         <PersonalApiTrigger onOpen={openProviderDialog}/>
         <button
           type="button"
           role="menuitem"
           className="bar-menu-item bar-appearance"
           aria-haspopup="dialog"
           aria-label={t('偏好设置')}
           onMouseEnter={()=>{void loadAppearanceDialog();}}
           onClick={e=>{closeAvatarMenu(e.currentTarget);setAppearanceOpen(true);}}
         >
           <SlidersHorizontal size={15} aria-hidden="true"/>
           <span>{t('设置')}</span>
         </button>
         <button
           type="button"
           role="menuitem"
           className="bar-menu-item"
           onClick={e=>{closeAvatarMenu(e.currentTarget);setLocale(locale==='en'?'zh-CN':'en');}}
         >
           <Globe size={15} aria-hidden="true"/>
           <span>{locale==='en'?t('切换界面语言：简体中文'):t('切换界面语言：English')}</span>
         </button>
         <div className="bar-avatar-divider" role="separator"/>
         <button
           type="button"
           className="bar-menu-item bar-menu-more-summary"
           aria-expanded={avatarMoreOpen}
           onClick={()=>setAvatarMoreOpen(v=>!v)}
         >
           <MoreHorizontal size={15} aria-hidden="true"/>
           <span>{t('更多学习工具')}</span>
           <ChevronDown size={14} className={`bar-menu-more-caret ${avatarMoreOpen?'is-open':''}`} aria-hidden="true"/>
         </button>
         <div className="bar-menu-more-list" hidden={!avatarMoreOpen}>
             <button
               type="button"
               role="menuitem"
               className="bar-menu-item"
               aria-label={t('课程辅导')}
               aria-haspopup="dialog"
               onClick={e=>{setAvatarMoreOpen(false);closeAvatarMenu(e.currentTarget);openStudyPanel('skills');}}
             >
               <GraduationCap size={15} aria-hidden="true"/>
               <span>{t('课程辅导')}</span>
             </button>
             <button
               type="button"
               role="menuitem"
               className="bar-menu-item"
               aria-label={t('学习习惯')}
               aria-haspopup="dialog"
               onClick={e=>{setAvatarMoreOpen(false);closeAvatarMenu(e.currentTarget);openStudyPanel('profile');}}
             >
               <Brain size={15} aria-hidden="true"/>
               <span>{t('学习习惯')}</span>
             </button>
             <button
               type="button"
               role="menuitem"
               className="bar-menu-item"
               aria-label={t('工具箱')}
               aria-haspopup="dialog"
               onClick={e=>{setAvatarMoreOpen(false);closeAvatarMenu(e.currentTarget);openStudyPanel('mcp');}}
             >
               <Sigma size={15} aria-hidden="true"/>
               <span>{t('工具箱')}</span>
             </button>
             <button
               type="button"
               role="menuitem"
               className="bar-menu-item"
               aria-label={t('学习日报')}
               aria-haspopup="dialog"
               onClick={e=>{setAvatarMoreOpen(false);closeAvatarMenu(e.currentTarget);setDigestOpen(true);}}
             >
               <Newspaper size={15} aria-hidden="true"/>
               <span>{t('学习日报')}</span>
             </button>
             {reading&&<button
               type="button"
               role="menuitem"
               className="bar-menu-item"
               aria-label={t('导入讲义')}
               onClick={e=>{setAvatarMoreOpen(false);closeAvatarMenu(e.currentTarget);openImport(doc.course);}}
             >
               <Icon name="upload" size={15}/>
               <span>{t('导入讲义')}</span>
             </button>}
             <button
               type="button"
               role="menuitem"
               className="bar-menu-item"
               aria-label={t('导出复习讲义')}
               onClick={e=>{setAvatarMoreOpen(false);closeAvatarMenu(e.currentTarget);openExportGuide(reading ? doc.course : homeProject);}}
             >
               <Download size={15} aria-hidden="true"/>
               <span>{t('导出复习讲义')}</span>
             </button>
         </div>
         <div className="bar-avatar-divider" role="separator"/>
         <form method="post" action="/api/auth/logout" className="bar-menu-form">
           <button type="submit" role="menuitem" className="bar-menu-item" aria-label={t('退出登录')}>
             <LogOut size={15} aria-hidden="true"/>
             <span>{t('退出登录')}</span>
           </button>
         </form>
       </div>
     </details>
   </div>
 </header>
 <PersonalApi
   active={personal}
   onChange={chooseProfile}
   hideTrigger
   onBeforeOpen={handleBeforePersonalApiOpen}
   initialSiteModelStatus={availability.status === 'loading' ? undefined : availability.status}
 />
 {reading&&readerHeaderHidden&&!immersive&&(
   <button
     type="button"
     className="bar-reader-reveal-zone"
     aria-label={t('展开顶部导航栏')}
     onClick={()=>setReaderHeaderHidden(false)}
   >
     <ChevronDown size={13} aria-hidden="true"/>
   </button>
 )}
 <FocusModeCapsule course={currentCourse} docId={activeDoc?.id} page={activeDoc?page:undefined}
   open={focusOpen||immersive} immersiveFocus={immersive} onToggleImmersiveFocus={reading?toggleImmersiveFocus:undefined}
   onActiveChange={setFocusActive} onTodaySecondsChange={setServerFocusSeconds} onOpenDigest={()=>setDigestOpen(true)}/>
 {panel&&<dialog ref={panelDialog} role="dialog" aria-modal="true" className={panel==='mcp'?'study-tool-dialog is-toolbox':'study-tool-dialog'} aria-label={t('学习工具')} onCancel={closeToolPanel}>
   <header className="study-tool-head">
     <SpringLayoutGroup id="study-tool-modal-tabs">
       <div className="study-actions">{panelButtons}</div>
     </SpringLayoutGroup>
     <button type="button" className="study-tool-close" aria-label={t('关闭')} onClick={closeToolPanel}><X size={18}/></button>
   </header>
   <div className="study-tool-body">
   {panel!=='profile'&&notebookProjects.length>0&&<label className="study-tool-course">{t('课程')}
     <select value={panelCourse} onChange={event=>{setFormula(null);setPanelCourse(event.target.value);}}>
       {[...new Set([panelCourse,...notebookProjects])].map(course=><option key={course} value={course}>{course||t('未分类项目')}</option>)}
     </select>
   </label>}
   <Suspense fallback={<div className="study-tool-skeleton" role="status" aria-label={t('加载中…')}><span className="pw-light-rail" aria-hidden="true"/><span className="study-tool-skel-bar is-title"/><span className="study-tool-skel-bar"/><span className="study-tool-skel-bar is-short"/></div>}>
     {panel==='skills'&&(panelCourse
       ? <CourseSkillPanel
           course={panelCourse}
           documentNames={allDocs.filter(d=>d.course===panelCourse).map(d=>d.name)}
           sampleText={threads.filter(item=>allDocs.some(d=>d.id===item.docId&&d.course===panelCourse)).slice(0,5).map(item=>[item.text,item.messages[0]?.content].filter(Boolean).join(' ')).join(' ').slice(0,600)}
         />
       : <p>{t('请先创建课程项目或打开讲义。')}</p>)}
     {panel==='profile'&&<LearnerProfilePanel/>}
     {panel==='mcp'&&formula===''&&<div className="formula-reference">
       {formulaImage&&<div role="img" aria-label={t('选区截图')} style={{backgroundImage:'url('+formulaImage+')'}}/>}
       <p role="status">{t('选区没有可提取的公式文字，请对照原文输入表达式。')}</p>
     </div>}
     {panel==='mcp'&&<AcademicMcpView
       {...(formula?{initialFormula:formula}:{})}
       course={panelCourse}
       docId={activeDoc?.course===panelCourse?activeDoc.id:undefined}
       page={page}
       docs={allDocs.filter(d=>!panelCourse||d.course===panelCourse).map(d=>({id:d.id,name:d.name,kind:d.kind,course:d.course}))}
       hasNotes={notes.length>0}
       noteCount={notes.length}
       initialTab={toolboxInitialTab}
       initialSyncNotice={syncNotice||undefined}
       initialFormulaImage={formulaImage||undefined}
       autoRunOcrKey={ocrRunKey}
       onConsumeAutoOcr={()=>setOcrRunKey(undefined)}
       getToolAiParams={async (cap)=>{
         if(personal)return {source:'personal' as const,revision:personal.revision,model:personalModel};
         const fresh=await refreshQuote();
         const available=fresh?.availableBalance??credits.account?.availableBalance??0;
         const limit=Math.min(cap,Math.max(0,Math.floor(available*1000)/1000));
         if(limit<=0)throw new Error('当前可用积分不足，请在「模型来源」切换个人 API。');
         return {model:settings.model,maxCredits:limit};
       }}
       onCreditsChanged={()=>{if(!freeQuestion)void credits.refresh();}}
       onSaveFormulaToNote={async (noteTitle,md)=>{
         const sameCourseDoc=activeDoc&&activeDoc.id!=='sample'&&(!panelCourse||activeDoc.course===panelCourse)?activeDoc:undefined;
         const targetSources=sameCourseDoc
           ? [{project:panelCourse||sameCourseDoc.course,docId:sameCourseDoc.id,documentName:sameCourseDoc.name,page}]
           : (panelCourse?[{project:panelCourse}]:[]);
         const entry=await appendNote([md],targetSources,noteTitle);
         if(!entry)return false;
         return new Promise<boolean>(resolve=>{
           insertWaiters.current.set(entry.id,resolve);
           window.setTimeout(()=>{
             const pending=insertWaiters.current.get(entry.id);
             if(pending){insertWaiters.current.delete(entry.id);pending(false);}
           },15000);
         });
       }}
     />}
   </Suspense>
   </div>
 </dialog>}
 {digestOpen&&<Suspense fallback={null}><DailyDigestModal open={digestOpen} onClose={()=>setDigestOpen(false)}
   insights={memoryInsights} onLaunchFlow={launchAutoPilotFlow}
   onNavigateDeepLink={(targetDocId,targetPage,targetThreadId,targetHighlightId)=>handleNavigateDeepLink(targetDocId,targetPage,targetThreadId,targetHighlightId,{fromDigest:true})}/></Suspense>}
 {account&&<Suspense fallback={null}><StudyAccount showAdmin={showAdmin} onClose={()=>{setAccount(false);void credits.refresh();}}/></Suspense>}
 {appearanceOpen&&<Suspense fallback={null}><AppearanceDialog
   noteAiModels={noteAiModels}
   noteAiSourceLabel={sourceLabel}
   noteAiFallbackModel={noteAiFallbackModel}
   restoreFocusOnClose={!saveIntent}
   onOpenSync={()=>{
     setAppearanceOpen(false);
     setPanelCourse(currentCourse||notebookProjects[0]||'');
     setFormula(null);
     setToolboxInitialTab('sync');
     setPanel('mcp');
   }}
   onClose={()=>setAppearanceOpen(false)}
 /></Suspense>}
 <div className="home-surface" hidden={!home} onScroll={event=>{event.currentTarget.dataset.scrolled=String(event.currentTarget.scrollTop>8);}}>{libraryLoaded?
 <StudyHomeView onFeedbackError={setError} key={accountKey} accountKey={accountKey} active={home} onProjectChange={setHomeProject} clockOffset={clockOffset} backgroundPaused={digestOpen||!!panel||account||appearanceOpen||upload||!!remove||!!previewImage} docs={docs} savedProjects={savedProjects} onCreateProject={async name=>{
   const created=await request<{name:string}>('/projects',json({name}));
   setSavedProjects(values=>[...new Set([...values,created.name])]);
   return created.name;
 }} onManageProject={async (action,project,target)=>{
   await request('/projects/manage',json({action,project,target}));
   if(target)setDocs(values=>values.map(item=>item.course===project?{...item,course:target}:item));
   setSavedProjects(values=>[...new Set([...values.filter(name=>name!==project),...(target?[target]:[])])]);
   setMemoryProject(current=>current===project?(target??null):current);
   memory.invalidate(project);
   if(target)memory.invalidate(target);
 }} insights={memoryInsights} insightsLoading={insightsLoading} insightsOffline={insightsOffline} onMemoryFeedback={handleMemoryFeedback} onStartTodayReview={handleStartTodayReview} onLaunchFlow={launchAutoPilotFlow} focusActive={focusActive} todayStudySeconds={todayStudySeconds} onOpenDigest={()=>setDigestOpen(true)} onOpenReviewList={course=>openDrawer({kind:'review-list',payload:{course:course??null}})} budgetLimit={reviewBudgetLimit} onMasteryDelta={handleMasteryDelta} onOpenMemory={openProjectMemory} onOpenNotebook={project=>openNotebook(project,undefined,undefined,'document')} onOpenNetwork={project=>openNotebook(project,undefined,undefined,'graph')} onExportGuide={project=>openExportGuide(project)} surfaceRequest={homeSurfaceReq} onDrillWeakness={drillWeakness} onMarkTopicMastered={markTopicMastered} memoryViews={memory.views} onMoveDoc={chooseMove} onPinDoc={item=>void organize(item,{pinned:!item.pinned})} onRemoveDoc={item=>setRemove({kind:'doc',id:item.id,name:item.name})} threads={threads} notes={notes} onOpenNote={id=>openNotebook(undefined,undefined,id,'document')} onPractice={openPracticeDraft} loadMemory={loadMemoryView} onOpenDoc={openDocument} onViewSource={viewSource} onImport={openImport} onDropFile={handleHomeDropFile} onSample={()=>{const existing=docs.find(isSampleDoc);openDocument(existing??sample,undefined);}}/>:<section className="hub-loading" role="status">{libraryError||t("正在读取资料库…")}{libraryError&&<button onClick={()=>reloadLibrary(n=>n+1)}>{t("重试")}</button>}{libraryError.includes('登录')&&<a href="/login">{t("登录")}</a>}</section>}</div>
 {notebookMounted&&<Suspense fallback={notebookOpen?<section className="hub-loading" role="status">{t("正在载入笔记本…")}</section>:null}><NotebookView visible={notebookOpen||reading&&tab==='note'} full={notebookOpen} panelHost={notePanelHost}
   docs={docs} threads={threads} projects={notebookProjects} currentSource={doc.id==='sample'?undefined:currentNoteSource(doc,thread)}
   view={noteView} inserts={inserts} retryInsertId={retryInsertId} onInsertResult={onNoteInsertResult} onNotesChange={onNotesChange}
   onModeChange={mode=>setNoteView(prev=>prev.mode===mode?prev:{...prev,mode})}
   insights={memoryInsights} onPracticeCluster={handlePracticeCluster}
   topicCards={allTopicCards} modelLabel={activeModelLabel}
   getNoteAiRequestParams={getNoteAiRequestParams}
   onExpand={noteId=>openNotebook(undefined,undefined,noteId)} onClose={()=>{window.location.hash=notebookReturn.current==='reader'?'#reader':'#home';}} onOpenSource={openNoteSource} onExportGuide={project=>openExportGuide(project ?? null)}/></Suspense>}
 <div ref={deskRef} className="desk" hidden={home||notebookOpen} data-folded={collapsed||immersive}>
 {library&&shelfOverlay&&<button type="button" className="reader-shelf-backdrop" tabIndex={-1} aria-label={t("关闭资料库")} onClick={closeShelf}/>}
 <aside id="study-library" tabIndex={-1} className={`library ${library?'is-open':''}`} aria-label={t("资料库")} onKeyDown={event=>{if(event.key==='Escape'&&library){event.stopPropagation();closeShelf();}}}><div className="library-heading"><span>{t("我的资料库")}</span><button className="icon-button mobile-only" aria-label={t("关闭资料库")} onClick={closeShelf}><Icon name="close"/></button></div><Shelf docs={allDocs} current={doc.id} organize={organize} move={chooseMove} drop={dropped} remove={d=>setRemove({kind:'doc',id:d.id,name:d.name})} open={openDocument}/><button className="add-document" onClick={()=>openImport(doc.course)}><Icon name="plus" size={16}/>{t("添加课程资料")}</button></aside>
 <DeskDivider side="left"/>
 <section className="reader-column" aria-label={t("讲义阅读区")} inert={discussionOverlay}>
   <div className="document-heading">
     <div className="document-identity">
       <h1 title={doc.name}>{doc.name.replace(/\.(pdf|pptx)$/i,'')}</h1>
       <p className="document-meta">
         <span title={doc.course}>{doc.course}</span>
         <span>{doc.kind.toUpperCase()}</span>
         <AnimatePresence initial={false}>
           {activeUploadEntry&&(
             <m.span
               key={`document-sync-pill-${activeUploadEntry.tempId}`}
               className={`document-sync-pill is-${activeUploadEntry.status==='synced'?'done':activeUploadEntry.status}`}
               role="status"
               initial={reducedMotion ? false : { opacity: 0, x: 4 }}
               animate={{ opacity: 1, x: 0 }}
               exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 4 }}
               transition={resolveMotionTransition(SPRING_SNAPPY, reducedMotion)}
             >
               {activeUploadEntry.status==='uploading'&&<><span>{t("同步云端 {0}%",{0:activeUploadEntry.progress??0})}</span><i style={{width:`${activeUploadEntry.progress??0}%`}}/></>}
               {activeUploadEntry.status==='synced'&&<span>{t("已同步云端")}</span>}
               {activeUploadEntry.status==='error'&&<>
                 <span title={activeUploadEntry.error?t(activeUploadEntry.error):undefined}>{activeUploadEntry.error?t(activeUploadEntry.error):t("云端同步失败")}</span>
                 <button type="button" onClick={()=>{const payload=uploadPayloads.current.get(activeUploadEntry.tempId);if(payload)void startCloudUpload(activeUploadEntry.tempId,payload.file,activeUploadEntry.course,activeUploadEntry.kind,payload.bytes).catch(()=>{});}}>{t("重试")}</button>
                 <button type="button" onClick={()=>{
                   const failedId=activeUploadEntry.tempId;
                   uploadPayloads.current.delete(failedId);
                   setUploadEntries(prev=>{const next=new Map(prev);next.delete(failedId);return next;});
                   setDocs(prev=>prev.filter(d=>d.id!==failedId));
                   if(docId===failedId){navigate(false);setDocId('sample');setPage(1);}
                 }}>{t("移除失败记录")}</button>
               </>}
             </m.span>
           )}
         </AnimatePresence>
       </p>
     </div>
     <button ref={discussionTrigger} type="button" className="discussion-launch" aria-controls="discussion-panel" aria-expanded={mobilePanel} onClick={openDiscussion}>
       <MessageSquareText size={16} aria-hidden="true"/>{t("讨论")}{items.length>0&&<small>{items.length}</small>}
     </button>
   </div>
   {reading&&activeFlowSession?.returnPending&&!activeFlowSession.open&&(
     <div className="flow-return-capsule pw-glass-2" role="region" aria-label={t('继续心流')}>
       <span className="flow-return-capsule__label">
         <span className="flow-return-capsule__dot" aria-hidden="true"/>
         <span>{t('返回心流 · 第 {0}/{1} 步',{0:Math.min(activeFlowSession.currentIndex+1,activeFlowSession.execution!.queue.length),1:activeFlowSession.execution!.queue.length})}</span>
       </span>
       <span className="flow-return-capsule__actions">
         <button
           type="button"
           className="flow-return-capsule__resume"
           onClick={()=>setActiveFlowSession(prev=>prev?{...updateFlowExecution(prev,'source'),open:true,returnPending:false}:prev)}
         >
           {t('继续心流')}
         </button>
         <button
           type="button"
           className="flow-return-capsule__dismiss"
           aria-label={t('退出心流')}
           onClick={()=>setActiveFlowSession(null)}
         >
           <X size={14} aria-hidden="true"/>
         </button>
       </span>
     </div>
   )}
   <div className={`reader-hint ${temporarySource||croppedImageCount>0||cropPending?'has-active-banner':''}`}>{temporarySource&&<button type="button" className="reader-return-inline" onClick={returnToReading}>{returnLabel}</button>}{(croppedImageCount>0||cropPending)&&<button className="reader-draft-entry" type="button" aria-label={t(croppedImageCount===1?"问题草稿，1 张截图":"问题草稿，{0} 张截图", { 0: croppedImageCount })} onClick={()=>{setTab('discussions');openDiscussion();}}>{t(croppedImageCount===1?"问题草稿 · 1 张截图{1}":"问题草稿 · {0} 张截图{1}", { 0: croppedImageCount, 1: cropPending?t(' · 正在处理'):'' })}</button>}</div>
   <div className="reader-stage">{reading&&libraryLoaded&&<Suspense fallback={<div className="reader-loading" role="status">{t("正在打开讲义…")}</div>}><ReaderView ref={readerRef} lookup={lookup} key={uploadRenderKeys.current.get(doc.id)??doc.id} documentId={doc.id} localFile={freshUpload?.id===doc.id?freshUpload.file:undefined} navigation={{...readerRequest,temporary:temporarySource}} url={(doc.id==='sample'||uploadRenderKeys.current.get(doc.id)==='sample')?'/lesson.pdf':`/api/study/docs/${doc.id}/file`} kind={doc.kind} page={page} canAppendToCurrent={canAppendToCurrent} onPage={next=>{
     if(next!==page){
       setFocusHighlightId(null);
       setSourceFocus(null);
     }
     setPage(next);if(temporarySource)return;try{localStorage.setItem('pagewise:page:'+doc.id,String(next))}catch{}}} onVerifyFormula={verifyFormula} onExtractFormula={()=>{extractFormulaFromCrop();}} onSelect={select} onCrop={attachCrop} onCropPreset={handleCropPreset} onCropStart={beginCrop} onCropState={updateCropPending} onDismiss={()=>{setThreads(v=>dismissSelection(v,active,currentPending,question));newQuestion();setMobilePanel(false);}} onReady={onReaderReady} focusPage={sourceFocus?.page??thread?.page} focusRect={sourceFocus?sourceFocus.rect:thread?.docId===doc.id&&!omitImage[active]?thread.rect:undefined} annotations={items.filter(item=>item.messages.length>0).map(item=>({id:item.id,page:item.page,label:discussionTitle(item),rect:item.rect}))} onOpenAnnotation={(id,sourcePage)=>{const annotation=items.find(item=>item.id===id);if(annotation)openThread(annotation,sourcePage)}} highlights={docHighlights} focusHighlightId={focusHighlightId} onCreateHighlight={handleCreateHighlight} onUpdateHighlight={handleUpdateHighlight} onDeleteHighlight={handleDeleteHighlight} onAskHighlight={handleAskHighlight} onSaveHighlightToNote={handleSaveHighlightToNote} onOpenHighlightThread={handleOpenHighlightThread} onOpenHighlightNote={handleOpenHighlightNote} pageHighlights={currentDocPageHighlights} onOpenPageWeakness={handleOpenPageWeakness}/></Suspense>}</div>
 </section>
 <DeskDivider/>
 <MarginPanel
   discussionOverlay={discussionOverlay}
   mobilePanel={mobilePanel}
   showPagePrompts={showPagePrompts}
   tab={tab}
   panelTabsGroupId={panelTabsGroupId}
   reducedMotion={reducedMotion}
   panelHost={panelHost}
   panelClose={panelClose}
   setNotePanelHost={setNotePanelHost}
   page={page}
   doc={doc}
   onSetTab={setTab}
   onOpenMemoryTab={()=>{setMemoryProject(doc.course);setTab('memory');}}
   onPreloadNotebook={()=>{void loadNotebook();}}
   onOpenMarginNotes={openMarginNotes}
   onCloseDiscussion={closeDiscussion}
   onDiscussionKeyDown={discussionKeys}
   memoryProps={{
     course:openProject,
     courses:projects,
     changeCourse:setMemoryProject,
     automatic:memory.automatic,
     toggleAutomatic:memory.toggleAutomatic,
     canAnalyze:memoryReady,
     site:!freeQuestion,
     priceLabel:memoryPriceLabel,
     automaticPriceLabel:t(automaticPriceLabel),
     canEnableAutomatic:memoryReady,
     retryQuote:!freeQuestion&&credits.error?refreshQuote:undefined,
     run:projectRun,
     revision:memory.revision,
     load:memory.load,
     initialView:memory.views[openProject]??null,
     analyze:memory.analyze,
     mark:memory.mark,
     onFeedback:handleMemoryFeedback,
     insights:memoryInsights,
     openSource:openMemorySource,
     startReview:drillWeakness,
     onOpenPendingSignal:openPendingSignal,
   }}
   items={items}
   threads={threads}
   thread={thread}
   existing={existing}
   active={active}
   pending={pending}
   currentPending={currentPending}
   threadSearch={threadSearch}
   onThreadSearchChange={setThreadSearch}
   onNewQuestion={newQuestion}
   onOpenThread={openThread}
   onRequestRemoveThread={setRemove}
   hasAnswer={hasAnswer}
   conversationNotes={conversationNotes}
   creatingConversationNote={creatingConversationNote}
   cropPending={cropPending}
   onSaveDiscussion={saveDiscussion}
   onCreateConversationNote={()=>{void createConversationNote();}}
   onOpenNotebook={()=>openNotebook()}
   visibleDocDrafts={visibleDocDrafts}
   needsDraftImages={needsDraftImages}
   croppedImageCount={croppedImageCount}
   draftLabel={draftLabel}
   draftBusy={draftBusy}
   onOpenDraft={openDraft}
   onRequestDeleteDraft={setDraftToDelete}
   onDismissMissingDraftImages={()=>setMissingDraftImages(value=>({...value,[active]:false}))}
   isPracticeDraft={Boolean(practiceDrafts[active])}
   canReturnToReading={canReturnToReading}
   onReturnToReading={returnToReading}
   onExitToHome={()=>navigate(false)}
   onConversationScroll={atBottom=>{followDiscussion.current=atBottom;if(atBottom)setUnseenReply(false);}}
   bottom={bottom}
   unseenReply={unseenReply}
   onJumpToLatestReply={()=>{followDiscussion.current=true;setUnseenReply(false);bottom.current?.scrollIntoView({block:'nearest'});}}
   primaryImage={primaryImage}
   primaryTextVisible={Boolean(primaryTextVisible)}
   citations={citations}
   onLocateSource={locateSource}
   onRemovePrimaryImage={removePrimaryImage}
   ready={ready}
   creditBlocked={creditBlocked}
   onAsk={ask}
   editingMessage={editingMessage}
   onEditingMessageChange={setEditingMessage}
   onStartInlineEdit={startInlineEdit}
   onSubmitInlineEdit={submitInlineEdit}
   copiedMsgKey={copiedMsgKey}
   onCopyChatText={copyChatText}
   onSelectAnswerQuote={selectAnswerQuote}
   onLocateCitation={locateCitation}
   onSaveAnswerToNote={i=>{
     const msg=thread.messages[i];
     if(!msg)return;
     const prompt=thread.messages.slice(0,i).findLast(item=>item.role==='user');
     const roundSources=messageSources(msg,doc.id,prompt?.page);
     beginNoteSave({kind:'answer',title:[noteHeading,prompt?.page?t('第 {page} 页',{page:prompt.page}):''].filter(Boolean).join(' · '),
       text:[...(prompt?['### '+t('问题')+'\n\n'+prompt.content]:[]),'### '+t('回答')+'\n\n'+msg.content,
         ...roundSourceLines(msg,doc.id,prompt?.page,noteSource)].join('\n\n'),
       sources:roundSources.length?roundSources.map(source=>({...currentNoteSource(doc,thread),page:source.page})):[currentNoteSource(doc,thread)]});
   }}
   onRegenerateAnswer={regenerateAnswer}
   onRegenerateFromUserIndex={regenerateFromUserIndex}
   onOpenMemorySource={openMemorySource}
   activeModelLabel={activeModelLabel}
   onStopAsk={stopAsk}
   stoppedAsk={stoppedAsks[active]}
   threadError={errors[active]}
   failedAsk={failedAsk}
   replayQuestion={replayQuestion}
   materialPlanError={materialPlan.error}
   onBeginEditInComposer={beginEditInComposer}
   showNoteFeedback={showNoteFeedback}
   latestInsertId={latestInsertId}
   latestNoteResult={latestNoteResult}
   onDismissNoteFeedback={setDismissedInsertId}
   onDraftPageQuestion={draftPageQuestion}
   composerEdit={composerEdit}
   onCancelComposerEdit={()=>{setComposerEdit(null);setQuestion('');}}
   handPicked={handPicked}
   automaticMaterials={automaticMaterials}
   canToggleScopePage={canToggleScopePage}
   effectiveScopePage={effectiveScopePage}
   savedOriginPage={savedOriginPage}
   onSwitchDraftReferencePage={switchDraftReferencePage}
   onAddImageAttachments={addImageAttachments}
   manualItems={manualItems}
   citationNotice={citationNotice}
   onRemoveMaterial={removeMaterial}
   onPreviewImage={setPreviewImage}
   quote={quote}
   onAddAnswerQuote={addAnswerQuote}
   hasExcerpts={excerpts.length>0}
   onSaveExcerpts={saveExcerpts}
   personal={personal}
   personalModel={personalModel}
   sourceLabel={sourceLabel}
   creditSummary={creditSummary}
   priceLabel={priceLabel}
   freeQuestion={freeQuestion}
   creditsError={credits.error}
   creditsLoading={credits.loading}
   onRefreshCredits={()=>{void credits.refresh();}}
   insufficientCredits={insufficientCredits}
   onOpenModelSource={onOpenProviderSettings}
   questionInput={questionInput}
   question={question}
   onQuestionChange={setQuestion}
   onChoosePersonalModel={model=>{
     if(!personal)return;
     choosePersonal({model,revision:personal.revision});
     try{localStorage.setItem('pagewise:personal-model:'+accountKey+':'+personal.revision,model);}catch{ /* Optional preference. */ }
   }}
   settings={settings}
   onChangeSettings={changeSettings}
   displayAvailability={displayAvailability}
   hasAttachmentReads={Boolean(attachmentReads[active])}
 /></div>
 <dialog className="move-document-dialog" role="dialog" aria-modal="true" ref={moveDialog} aria-labelledby="move-document-title"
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
 <AnimatePresence initial={false}>
   {providerNotice&&!error&&!upload&&(
     <div className="global-error global-notice" key="global-notice" role="status" aria-live="polite">
       <m.div
         className="global-error-inner global-notice-inner"
         initial={reducedMotion ? false : { opacity: 0, y: 8, scale: 0.98 }}
         animate={{ opacity: 1, y: 0, scale: 1 }}
         exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
         transition={resolveMotionTransition(SPRING_SNAPPY, reducedMotion)}
       >
         <span>{t(providerNotice)}</span>
         <button type="button" className="icon-button" aria-label={t("关闭提示")} onClick={()=>setProviderNotice('')}><Icon name="close" size={15}/></button>
       </m.div>
     </div>
   )}
   {error&&!upload&&(
     <div className="global-error" key="global-error" role="alert" aria-live="polite">
       <m.div
         className="global-error-inner"
         initial={reducedMotion ? false : { opacity: 0, y: 8, scale: 0.98 }}
         animate={{ opacity: 1, y: 0, scale: 1 }}
         exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
         transition={resolveMotionTransition(SPRING_SNAPPY, reducedMotion)}
       >
         <span>{t(error)}</span>
         {error.includes('登录')&&<a href="/login">{t("登录")}</a>}
         {error.includes('找不到这份讲义')&&<>
           <button type="button" className="text-button" onClick={()=>{setError('');const existing=docs.find(isSampleDoc);openDocument(existing??sample,existing?undefined:1);}}>{t("打开示例讲义")}</button>
           <button type="button" className="text-button" onClick={()=>{setError('');openImport();}}>{t("导入资料")}</button>
         </>}
         <button type="button" className="icon-button" aria-label={t("关闭提示")} onClick={()=>setError('')}><Icon name="close" size={15}/></button>
       </m.div>
     </div>
   )}
 </AnimatePresence>
 {upload&&<div className="modal-backdrop is-import-backdrop"><section ref={uploadDialogRef} className="dialog" role="dialog" aria-modal="true" aria-labelledby="upload-title">
   <button className="dialog-close icon-button" aria-label={t("关闭导入")} disabled={uploading} onClick={()=>setUpload(false)}><Icon name="close"/></button>
   <span className="dialog-kicker">{t("我的资料库")}</span><h2 id="upload-title">{t("把讲义放到页边")}</h2><p>{t("PDF 或 PowerPoint，按课程收好。")}</p>
   <form onSubmit={uploadFile}>
     <label htmlFor="course">{t("归入项目")}</label><input list="import-projects" id="course" autoFocus maxLength={100} required value={course} onChange={e=>setCourse(e.target.value)} placeholder={t("选择已有项目或输入新项目名")}/>
     <datalist id="import-projects">{[...new Set([...docs.map(d=>d.course),...savedProjects])].map(name=><option key={name} value={name}/>)}</datalist>
     <div className="import-project-pills" style={{display:'flex',gap:8,overflowX:'auto',flexWrap:'nowrap'}} role="group" aria-label={t("归入项目")}>
       {[...new Set([...docs].sort((first,second)=>(second.visited??0)-(first.visited??0)).map(item=>item.course).concat([...savedProjects].reverse()))].filter(Boolean).slice(0,6).map(name=>
         <button type="button" key={name} aria-pressed={course===name} style={{flexShrink:0}} onClick={()=>setCourse(name)}>{name}</button>)}
     </div>
     <label className={`file-drop${importDragOver?' is-drag-over':''}`} htmlFor="file-upload"
       onDragOver={e=>e.preventDefault()} onDragEnter={e=>{e.preventDefault();setImportDragOver(true);}}
       onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setImportDragOver(false);}}
       onDrop={e=>{e.preventDefault();setImportDragOver(false);if(e.dataTransfer.files[0])dropped(e.dataTransfer.files[0]);}}>
       <Icon name="upload" size={26}/><strong>{file?file.name:t("选择一份讲义")}</strong><span>{t("支持 .pdf、.pptx · 最多 50 MB")}</span>
       <input className="sr-only" id="file-upload" type="file" accept=".pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation"
         onChange={e=>{const selected=e.target.files?.[0];if(selected)dropped(selected);else setFile(null);}}/>
     </label>
     {error&&<p className="form-error" role="alert">{t(error)}{error.includes('登录')&&<a href="/login">{t(" 登录")}</a>}</p>}
     <button className="primary-button" disabled={!file||!course.trim()||uploading}>{uploading?t("正在导入…"):t("导入并开始阅读")}</button>
     <small className="upload-privacy"><Icon name="lock" size={12}/>{t("资料与讨论保存在你的账户下")}</small>
   </form>
 </section></div>}
 {saveIntent&&<Suspense fallback={null}><NoteSaveDialog
   intent={saveIntent}
   notes={notes}
   busy={saveBusy}
   receipt={saveReceipt}
   suspended={appearanceOpen}
   noteAiSettings={saveMode==='verbatim'||saveReceipt?.status==='saved'?{...noteAiSettings,enabled:false}:noteAiSettings}
   noteAiRouteForStyle={resolveNoteAiRouteFor}
   onOpenNoteAiSettings={()=>{void loadAppearanceDialog();setAppearanceOpen(true);}}
   onConfirm={choice=>void confirmNoteSave(choice)}
   onClose={closeNoteSave}
   onAiSynthesize={saveMode==='dialog'?runNoteSaveSynthesis:undefined}
   modelLabel={activeModelLabel}
   defaultRefineStyle={profileNoteStyle}
 /></Suspense>}
 <dialog ref={draftDeleteDialog} className="dialog draft-delete-dialog" role="alertdialog" aria-modal="true"
   aria-labelledby="draft-delete-title" aria-describedby="draft-delete-name draft-delete-detail" onClose={()=>setDraftToDelete(null)}>
   {draftToDelete&&<>
     <h2 id="draft-delete-title">{t('删除这份未发送草稿？')}</h2>
     <p id="draft-delete-name" className="delete-name">{draftLabel(draftToDelete)}</p>
     <p id="draft-delete-detail">{t('只删除这份草稿中的问题和待发送材料。此操作无法撤销。')}</p>
     <div className="dialog-actions">
       <button type="button" autoFocus onClick={()=>draftDeleteDialog.current?.close()}>{t('保留')}</button>
       <button type="button" className="danger-button" disabled={draftBusy(draftToDelete.threadId)} onClick={()=>deleteUnsentDraft(draftToDelete)}>{t('确认删除')}</button>
     </div>
   </>}
 </dialog>
 <dialog ref={previewDialog} role="dialog" aria-modal="true" className="screenshot-preview-dialog" aria-label={t("截图预览")} onClose={()=>setPreviewImage(null)}><header><span>{t("第 {0} 页截图", { 0: previewImage?.page })}</span><button type="button" className="icon-button" aria-label={t("关闭截图预览")} onClick={()=>setPreviewImage(null)}>×</button></header>{previewImage&&<img src={previewImage.src} alt={t("第 {0} 页截图", { 0: previewImage.page })} />}</dialog>
 {remove&&<div className="modal-backdrop"><section ref={removeDialogRef} className="dialog delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title"><h2 id="delete-title">{t("删除这{0}？", { 0: remove.kind==='doc'?t('份讲义'):t('条讨论') })}</h2><p className="delete-name">{remove.name}</p><p>{t("{0}此操作无法撤销。", { 0: remove.kind==='doc'?t('这份讲义及其全部讨论和课程记忆将被删除。'):t('这条讨论及其课程记忆将被删除。') })}</p><div className="dialog-actions"><button disabled={deleting} onClick={()=>setRemove(null)}>{t("保留")}</button><button className="danger-button" disabled={deleting} onClick={()=>void confirmDelete()}>{deleting?t("正在删除…"):t("确认删除")}</button></div></section></div>}
 {commandMounted&&<CommandPalette
   open={commandOpen}
   onClose={closeCommandPalette}
   controllerRef={commandControllerRef}
   docs={docs}
   sampleDoc={sample}
   threads={threads}
   notes={notes}
   insights={memoryInsights}
   flashcards={flowFlashcards}
   activeProject={reading ? doc.course : homeProject}
   reading={reading}
   currentPage={page}
   pageCount={readerPages.docId === doc.id ? readerPages.count : 0}
   resolvedTheme={resolvedTheme}
   onToggleTheme={toggleThemeQuick}
   onSetTheme={setTheme}
   onSetBackground={bg => setAppearance({ background: bg })}
   onToggleCrop={reading && readerPages.docId === doc.id && readerPages.count > 0 ? openReaderCrop : undefined}
   onJumpPage={target => requestReaderPage(target)}
   onOpenDoc={openDocument}
   onOpenSample={() => { const existing = docs.find(isSampleDoc); openDocument(existing ?? sample, existing ? undefined : 1); }}
   onOpenWeakness={handleOpenWeaknessItem}
   onLaunchFlow={launchAutoPilotFlow}
   onAskInCurrentDoc={prompt => {
     const { nextDraft, preservedExisting } = applyCommandPalettePromptDraft(question, prompt);
     setTab('discussions');
     setMobilePanel(true);
     if (preservedExisting) {
       showToast({
         tone: 'info',
         message: t('已保留刚才未发出的问题'),
         actions: [{
           label: t('新开提问'),
           slot: 'custom',
           onClick: () => {
             const draft = 'draft-' + crypto.randomUUID();
             setThreads(values => [...values, { id: draft, docId: doc.id, page, messages: [] }]);
             setActive(draft);
             setTab('discussions');
             setMobilePanel(true);
             setQuestions(values => ({ ...values, [draft]: prompt.trim() }));
             requestAnimationFrame(() => questionInput.current?.focus({ preventScroll: true }));
           },
         }],
       });
     } else {
       setQuestion(nextDraft);
     }
     requestAnimationFrame(() => questionInput.current?.focus({ preventScroll: true }));
   }}
   onOpenNote={id => openNotebook(undefined, undefined, id, 'document')}
   onOpenNotebook={() => openNotebook(reading && doc.id !== 'sample' ? doc.course : undefined, undefined, undefined, 'document')}
   onOpenNetwork={() => openNotebook(reading && doc.id !== 'sample' ? doc.course : undefined, undefined, undefined, 'graph')}
   onOpenReview={() => launchAutoPilotFlow({ course: reading ? doc.course : homeProject })}
   onOpenImport={() => openImport(reading ? doc.course : undefined)}
   onOpenExport={() => openExportGuide(reading ? doc.course : null)}
   onOpenShortcuts={() => setShortcutsOpen(true)}
   onOpenFocus={toggleFocus}
   onOpenToolbox={() => openStudyPanel('mcp')}
   onOpenToolTab={(toolTab: AcademicToolTab) => openStudyPanel('mcp', toolTab)}
   onOpenDigest={() => setDigestOpen(true)}
   onOpenModelSource={onOpenProviderSettings}
   onOpenProject={proj => {
     setHomeSurfaceReq(prev => ({ version: prev.version + 1, surface: 'library', project: proj }));
     navigate(false);
   }}
 />}
 <ContextDrawer
   open={drawerState !== null}
   kind={drawerState?.kind ?? null}
   onClose={closeDrawer}
   title={
     drawerState?.kind === 'review-list'
       ? t('全部待复习清单')
       : drawerState?.kind === 'memory'
         ? (drawerCourse || openProject || t('课程记忆与薄弱点'))
         : t('学习工具')
   }
   subtitle={
     drawerState?.kind === 'memory' && drawerPage
       ? t('第 {page} 页', { page: drawerPage })
       : drawerState?.kind === 'review-list' && drawerCourse
         ? drawerCourse
         : undefined
   }
 >
   {drawerState?.kind === 'memory' && (
     <Suspense fallback={<p role="status">{t('加载中…')}</p>}>
       <ProjectMemoryPanel
         course={drawerCourse || openProject}
         courses={projects}
         changeCourse={next => {
           setMemoryProject(next);
           setDrawerState(prev => (prev?.kind === 'memory' ? { ...prev, payload: { ...prev.payload, course: next } } : prev));
           void loadMemoryView(next);
         }}
         automatic={memory.automatic}
         toggleAutomatic={memory.toggleAutomatic}
         canAnalyze={memoryReady}
         site={!freeQuestion}
         priceLabel={memoryPriceLabel}
         automaticPriceLabel={t(automaticPriceLabel)}
         canEnableAutomatic={memoryReady}
         retryQuote={!freeQuestion && credits.error ? refreshQuote : undefined}
         run={projectRun}
         revision={memory.revision}
         load={memory.load}
         initialView={memory.views[drawerCourse || openProject] ?? null}
         analyze={memory.analyze}
         mark={memory.mark}
         onFeedback={handleMemoryFeedback}
         insights={memoryInsights}
         focusDocId={drawerDocId}
         focusPage={drawerPage}
         compactDrawer
         openSource={source => { closeDrawer(); openMemorySource(source); }}
         startReview={card => { closeDrawer(); drillWeakness(card); }}
         onOpenPendingSignal={signal => { closeDrawer(); openPendingSignal(signal); }}
       />
     </Suspense>
   )}
   {drawerState?.kind === 'review-list' && (
     <div className="review-list-drawer">
       {insightsOffline && <p className="review-list-drawer__summary">{t('离线模式 · 本地闪卡可用')}</p>}
       {drawerReviewPlan && drawerReviewPlan.steps.length > 0 ? (
         <>
           <ul className="review-list-drawer__items">
             {drawerReviewPlan.steps.map(step => (
               <li key={step.id} className="review-list-drawer__item">
                 <div className="review-list-drawer__copy">
                   <strong>{step.topic ?? step.course}</strong>
                   <small>{step.course} · {step.reason}</small>
                 </div>
                 <button
                   type="button"
                   className="review-list-drawer__go"
                   onClick={() => launchAutoPilotFlow({
                     course: step.course,
                     docId: step.docId ?? null,
                     ...(step.topicKey ? { topicKeys: [step.topicKey] } : {}),
                     entryStepId: step.id,
                   })}
                 >
                   {t('开始')}
                 </button>
               </li>
             ))}
           </ul>
           <div className="review-list-drawer__footer">
             <button
               type="button"
               className="review-list-drawer__sprint"
               onClick={() => launchAutoPilotFlow({
                 course: drawerCourse,
                 budgetMinutes: 'all',
               })}
             >
               {t('冲刺刷完全部（{0} 项）', { 0: drawerReviewPlan.steps.length })}
             </button>
             <button
               type="button"
               className="review-list-drawer__free"
               onClick={() => {
                 setDrawerState(null);
                 setHomeSurfaceReq(prev => ({
                   version: prev.version + 1,
                   surface: 'review',
                   reviewMode: 'flashcards',
                   project: drawerCourse,
                 }));
                 navigate(false);
               }}
             >
               {locale === 'en' ? 'Free flashcards' : '自由刷卡'}
             </button>
           </div>
         </>
       ) : (
         <p className="review-list-drawer__summary">{t('当前范围暂无待练步骤')}</p>
       )}
     </div>
   )}
 </ContextDrawer>
 {activeFlowSession && (
   <FlowStage
     open={activeFlowSession.open}
     plan={activeFlowSession.plan}
     currentIndex={activeFlowSession.currentIndex}
     onRateStep={handleRateFlowStep}
     execution={activeFlowSession.execution!}
     startedAt={activeFlowSession.startedAt}
     flashcards={flowFlashcards}
     onAction={action=>setActiveFlowSession(prev=>prev?updateFlowExecution(prev,action):prev)}
     insights={memoryInsights}
     docs={docs}
     notes={notes}
     focusActive={focusActive}
     onAdvance={() => setActiveFlowSession(prev => prev ? updateFlowExecution(prev,'skip') : prev)}
     onChangeBudget={handleFlowChangeBudget}
     onOpenSource={handleFlowOpenSource}
     onFeedback={handleMemoryFeedback}
     onMasteryDelta={handleMasteryDelta}
     onComplete={handleFlowComplete}
     onOpenDigest={() => { setActiveFlowSession(null); setDigestOpen(true); }}
     onClose={() => setActiveFlowSession(null)}
   />
 )}
 <GentleToast />
 {shortcutsOpen&&<ShortcutHelpDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />}
 <ExportGuideDialog
   open={exportGuideState.open}
   onClose={() => setExportGuideState(prev => ({ ...prev, open: false }))}
   projects={reading ? projects : notebookProjects}
   initialProject={exportGuideState.project}
   docs={docs}
   threads={threads}
   notes={notes}
   memoryViews={memory.views}
   highlightsByDoc={highlightsByDoc}
   hasLoadedHighlights={hasLoadedHighlights}
   loadHighlights={loadDocHighlights}
   loadMemory={loadMemoryView}
 />
 <DevTimeTravelBar onClockChanged={state=>setClockOffset(state.offsetMs)}/>
 </main>;
}
