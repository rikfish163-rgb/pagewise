'use client';

import { useLocale } from './LocaleProvider';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, ArrowRight, BookOpen, ChevronDown, ChevronRight, CircleCheck, Clock, Download, FileText, Flag, FolderOpen, GitBranch, History, Layers, MessageSquareText, MoreHorizontal, Network, NotebookPen, PencilLine, Pin, Plus, Sparkles, Target, X } from 'lucide-react';
import type { Discussion, StudyDoc } from '../lib/workspace-model';
import type { StudyNote } from '../lib/notebook-model';
import { noteExcerpt, noteNumber } from '../lib/notebook-model';
import { buildReview, type ReviewDocument, type ReviewEntry } from '../lib/review-model';
import { docTitle } from '../lib/study-search';
import { bandLabels, computeTopicDiagnostics, errorTypeLabels, evidencePageLabel, type MasteryBand, type ProjectMemoryView, type TopicCard, type TopicDiagnostics } from '../lib/learning-memory';
import type {
  AutoPilotBudgetMinutes,
  FlowLaunchRequest,
  LumenState,
  MemoryFeedbackAction,
  MemoryFeedbackRequest,
  MemoryInsightsResponse,
  StudyHomeV4Props,
  TodayReviewItem,
} from '../lib/v4-memory-contract';
import { deriveLumenState } from '../lib/lumen-state';
import { buildAutoPilotFlowPlan } from '../lib/auto-pilot-flow';
import LumenRing from './LumenRing';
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
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import MarkdownAnswer from './MarkdownAnswer';
import FlashcardSession from './FlashcardSession';
import MotionProvider from './MotionProvider';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import { SPRING_GENTLE, SPRING_SNAPPY, resolveMotionTransition } from '../lib/motion-tokens';
import { buildFlashcards, indexFlashcardTopics, loadFlashcardStore, mergeRemoteSchedules, migrateLegacyFlashcardSchedules, type CourseTopicCard } from '../lib/flashcards-model';
import { getClientLogicalNow } from '../lib/dev-clock';
import type { HybridCardSchedule } from '../lib/v3-contract';

export const OPEN_COMMAND_PALETTE_EVENT = 'pagewise:open-command-palette';

export type StudyHomeProps = StudyHomeV4Props & {
  budgetLimit?: number | null;
  onMasteryDelta?: (delta: import('@/lib/v4-memory-contract').TopicMasteryDelta) => void;
  accountKey?: string;
  onFeedbackError?: (message:string) => void;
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
  onDropFile?: (file: File, course?: string) => void;
  onSample?: () => void;
  onOpenMemory?: (project:string) => void;
  onOpenNotebook?: (project?:string) => void;
  onOpenNetwork?: (project?:string) => void;
  onExportGuide?: (project?: string | null) => void;
  insightsLoading?: boolean;
  insightsOffline?: boolean;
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

export type ReviewBudget = '3m' | '10m' | 'all';

export type TodayActionPlan = {
  items: TodayReviewItem[];
  allItems: TodayReviewItem[];
  remainingCount: number;
  totalEstimatedMinutes: number;
  dueFlashcardsCount: number;
  overallMasteryPct: number;
  allCaughtUp: boolean;
  hasAnyStudyData: boolean;
};

export type ProjectDeleteImpact = {
  docCount: number;
  threadCount: number;
  noteCount: number;
  topicCount: number;
};

export function budgetToMinutes(budget: ReviewBudget): number | undefined {
  if (budget === '3m') return 3;
  if (budget === '10m') return 10;
  return undefined;
}

function sanitizeHumanSummary(text: string): string {
  return text
    .replace(/\b(?:BKT|FSRS)\b[\s:：·-]*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sliceByBudget(items: readonly TodayReviewItem[], budget: ReviewBudget): TodayReviewItem[] {
  if (budget === 'all') return [...items];
  const maxMinutes = budget === '3m' ? 3 : 10;
  const maxItems = budget === '3m' ? 2 : 3;
  const picked: TodayReviewItem[] = [];
  let spent = 0;
  for (const item of items) {
    if (picked.length >= maxItems) break;
    const mins = Math.max(1, Math.round(item.estimatedMinutes || 2));
    if (picked.length === 0 || spent + mins <= maxMinutes) {
      picked.push(item);
      spent += mins;
    } else {
      break;
    }
  }
  return picked;
}

function isDismissedItem(item: Pick<TodayReviewItem, 'course' | 'topicKey'>, dismissedKeys?: ReadonlySet<string>): boolean {
  if (!dismissedKeys || dismissedKeys.size === 0) return false;
  return dismissedKeys.has(`${item.course}::${item.topicKey}`) || dismissedKeys.has(item.topicKey);
}

export function buildTodayActionPlan(params: {
  insights?: MemoryInsightsResponse | null;
  topicCatalog: readonly CourseTopicCard[];
  activeProject: string | null;
  dueCount?: number;
  budget: ReviewBudget;
  dismissedKeys?: ReadonlySet<string>;
  hasReviewHistory?: boolean;
  locale?: Locale;
}): TodayActionPlan {
  const {
    insights,
    topicCatalog,
    activeProject,
    dueCount,
    budget,
    dismissedKeys,
    hasReviewHistory = false,
    locale = 'zh-CN',
  } = params;

  if (insights) {
    const scopeFilter = (item: TodayReviewItem) =>
      (activeProject === null || item.course === activeProject) && !isDismissedItem(item, dismissedKeys);
    const primaryQueue = insights.todayQueue.filter(scopeFilter);
    const extraQueue = insights.extraRecommended.filter(scopeFilter);
    const allItems = budget === 'all' ? [...primaryQueue, ...extraQueue] : primaryQueue;
    const items = sliceByBudget(allItems, budget);
    const totalPoolCount = primaryQueue.length + (budget === 'all' ? extraQueue.length : 0);
    const remainingCount = Math.max(0, totalPoolCount - items.length) + (budget !== 'all' ? extraQueue.length : 0);
    const totalEstimatedMinutes = items.reduce((sum, item) => sum + Math.max(1, Math.round(item.estimatedMinutes || 2)), 0);
    const allCaughtUp =
      insights.summary.hasStudyHistory !== false
      && primaryQueue.length === 0
      && (insights.summary.allCaughtUp || insights.summary.dueTodayCount === 0);
    const hasAnyStudyData =
      primaryQueue.length > 0
      || extraQueue.length > 0
      || allCaughtUp
      || insights.summary.dueFlashcardsCount > 0
      || insights.summary.overallMasteryPct > 0;
    return {
      items,
      allItems: primaryQueue,
      remainingCount,
      totalEstimatedMinutes,
      dueFlashcardsCount: insights.summary.dueFlashcardsCount,
      overallMasteryPct: Math.round(insights.summary.overallMasteryPct),
      allCaughtUp,
      hasAnyStudyData,
    };
  }

  const scopedTopics = activeProject === null
    ? topicCatalog
    : topicCatalog.filter(({ course }) => course === activeProject);

  const byKey = new Map<string, { course: string; card: TopicCard; diag: TopicDiagnostics }>();
  for (const { course, card } of scopedTopics) {
    const diag = card.diagnostics ?? computeTopicDiagnostics(card.evidence, card.stage === 'mastered');
    byKey.set(`${course}::${card.key}`, { course, card, diag });
  }
  const allEntries = [...byKey.values()];
  const masteredCount = allEntries.filter(({ card, diag }) => card.stage === 'mastered' || diag.band === 'mastered').length;
  const overallMasteryPct = allEntries.length > 0 ? Math.round((masteredCount / allEntries.length) * 100) : 0;

  const activeEntries = allEntries
    .filter(({ course, card, diag }) => {
      if (card.stage === 'mastered' || diag.band === 'mastered') return false;
      if (isDismissedItem({ course, topicKey: card.key }, dismissedKeys)) return false;
      return diag.band === 'weak' || diag.band === 'shaky' || diag.dueForReview;
    })
    .sort((a, b) => {
      const rankDiff = BAND_PRIORITY[a.diag.band] - BAND_PRIORITY[b.diag.band];
      if (rankDiff !== 0) return rankDiff;
      return (b.diag.weaknessScore - a.diag.weaknessScore) || (b.diag.gapCount - a.diag.gapCount);
    });

  const synthesized: TodayReviewItem[] = activeEntries.map(({ course, card, diag }) => {
    const focus = card.evidence.find(source => source.kind === 'gap') ?? card.evidence[0];
    const rawReason = diag.latestMisconception
      ?? diag.diagnosticSummary
      ?? focus?.detail
      ?? translate(locale, '近期提问仍有卡点，建议做一次简短复测');
    const humanSummary = sanitizeHumanSummary(rawReason) || translate(locale, '近期提问仍有卡点，建议做一次简短复测');
    const evidenceBadges: string[] = [];
    if (focus) {
      evidenceBadges.push(`${focus.file} · ${evidencePageLabel(focus, locale)}`);
    }
    if (diag.gapCount > 0) {
      evidenceBadges.push(translate(locale, '累计 {0} 次卡点', { 0: diag.gapCount }));
    } else if (card.count > 0) {
      evidenceBadges.push(translate(locale, '{0} 条学习记录', { 0: card.count }));
    }
    if (diag.latestErrorType) {
      evidenceBadges.push(translate(locale, errorTypeLabels[diag.latestErrorType]));
    }
    const sourceDeepLink = focus?.documentId
      ? `/?document=${encodeURIComponent(focus.documentId)}&page=${focus.page}${focus.threadId ? `&thread=${encodeURIComponent(focus.threadId)}` : ''}#reader`
      : undefined;
    return {
      topicKey: card.key,
      topic: card.topic,
      course,
      taskKind: diag.band === 'weak' ? 'repair' : diag.dueForReview ? 'retain' : 'probe',
      urgencyScore: diag.weaknessScore,
      masteryPct: diag.masteryScore,
      retrievabilityPct: diag.retrievability ?? (diag.dueForReview ? 55 : 80),
      confidence: Math.min(1, 0.35 + card.count * 0.2),
      band: diag.band === 'developing' ? 'shaky' : diag.band,
      latestMisconception: diag.latestMisconception,
      humanSummary,
      estimatedMinutes: diag.band === 'weak' ? 3 : 2,
      recommendedAction: diag.recommendedAction === 'revisit_source' ? 'source' : 'drill',
      evidenceBadges,
      actions: {
        drillPrompt: focus?.question || card.topic,
        sourceDeepLink,
      },
    };
  });

  const items = sliceByBudget(synthesized, budget);
  const remainingCount = Math.max(0, synthesized.length - items.length);
  const totalEstimatedMinutes = items.reduce((sum, item) => sum + Math.max(1, Math.round(item.estimatedMinutes || 2)), 0);
  const resolvedDue = dueCount ?? 0;
  const allCaughtUp = synthesized.length === 0 && resolvedDue === 0 && (allEntries.length > 0 || (dueCount === 0 && hasReviewHistory));
  const hasAnyStudyData = synthesized.length > 0 || resolvedDue > 0 || allCaughtUp;

  return {
    items,
    allItems: synthesized,
    remainingCount,
    totalEstimatedMinutes,
    dueFlashcardsCount: resolvedDue,
    overallMasteryPct,
    allCaughtUp,
    hasAnyStudyData,
  };
}

export function computeProjectDeleteImpact(
  projectName: string,
  data: {
    docs: readonly StudyDoc[];
    threads: readonly Discussion[];
    notes: readonly StudyNote[];
    memoryViews?: Record<string, ProjectMemoryView>;
  },
): ProjectDeleteImpact {
  const projectDocs = data.docs.filter(doc => doc.course === projectName);
  const docIds = new Set(projectDocs.map(doc => doc.id));
  const threadCount = data.threads.filter(thread => docIds.has(thread.docId)).length;
  const noteCount = data.notes.filter(note => {
    const sources = note.sources ?? [];
    return sources.some(src => src.project === projectName || (src.docId ? docIds.has(src.docId) : false));
  }).length;
  const topicCount = data.memoryViews?.[projectName]?.cards.length ?? 0;
  return {
    docCount: projectDocs.length,
    threadCount,
    noteCount,
    topicCount,
  };
}

function parseDeepLinkTarget(deepLink?: string): { docId?: string; page?: number; threadId?: string } | null {
  if (!deepLink) return null;
  try {
    const url = new URL(deepLink, 'https://pagewise.local');
    const docId = url.searchParams.get('document') || undefined;
    const pageRaw = url.searchParams.get('page');
    const page = pageRaw && Number.isFinite(Number(pageRaw)) && Number(pageRaw) > 0 ? Math.floor(Number(pageRaw)) : undefined;
    const threadId = url.searchParams.get('thread') || url.searchParams.get('discussion') || undefined;
    return { docId, page, threadId };
  } catch {
    return null;
  }
}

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

function StudyIntakeSpot() {
  return (
    <svg
      className="sh-intake-spot"
      width="136"
      height="98"
      viewBox="0 0 136 98"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path className="sh-spot-guide" d="M12 28v-7h7m98 52h7v-7M14 81h108" />
      <path className="sh-spot-back" d="M44 23h58v50H44z" />
      <path className="sh-spot-front" d="M30 12h45l12 12v50H30z" />
      <path className="sh-spot-fold" d="M75 12v12h12" />
      <path className="sh-spot-type" d="M40 30h22m-22 8h33m-33 7h27" />
      <path className="sh-spot-margin" d="M40 58h16m10 0h9m-9 6h9M60 54v14" />
    </svg>
  );
}

export function StudyResumeCard({ doc, page, showCourse, onWarm, onOpen }: StudyResumeCardProps) {
  const { t } = useLocale();
  const resumeMeta = [
    showCourse && doc.course,
    page ? t('上次读到第 {0} 页', { 0: page }) : null,
  ].filter(Boolean).join(' · ');
  return (
    <section className="sh-resume" aria-labelledby="sh-resume-title">
      <span className="spotlight-layer" aria-hidden="true"></span>
      <div className="sh-resume-body">
        <div className="sh-resume-label">
          <History size={13} aria-hidden="true" />
          {t('继续学习')}
        </div>
        <h2 id="sh-resume-title">{title(doc)}</h2>
        {resumeMeta && <p className="sh-resume-date">{resumeMeta}</p>}
      </div>
      <button
        type="button"
        className="sh-resume-button"
        onMouseEnter={onWarm}
        onFocus={onWarm}
        onClick={onOpen}
      >
        <span>{t('继续阅读')}</span>
        <ArrowRight size={14} className="sh-resume-arrow" aria-hidden="true" />
      </button>
    </section>
  );
}

function StudyHomeContent({ accountKey = '', onFeedbackError, onProjectChange, clockOffset, docs, savedProjects = [], onCreateProject, onManageProject, onMoveDoc, onPinDoc, onRemoveDoc, active, backgroundPaused, threads = [], notes = [], onOpenDoc, onViewSource = onOpenDoc, onOpenNote, onPractice, onDrillWeakness, onMarkTopicMastered, loadMemory, memoryViews, onImport, onDropFile, onSample, onOpenMemory, onOpenNotebook, onOpenNetwork, onExportGuide, surfaceRequest, loading = false, error, insights, insightsLoading = false, insightsOffline = false, onMemoryFeedback, onStartTodayReview, onLaunchFlow, focusActive = false, onOpenDigest, onOpenReviewList, budgetLimit, onMasteryDelta }: StudyHomeProps) {
  const { t, locale } = useLocale();
  const localize = (zh: string, en: string) => locale === 'en' ? en : zh;
  const dueFlashcardsLabel = (count: number) => locale === 'en' && count === 1
    ? '1 card due'
    : t('{0} 张到期闪卡', { 0: count });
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
  const rootRef = useRef<HTMLElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!active) return;
    function handleOutsidePointerDown(event: PointerEvent) {
      const root = rootRef.current;
      if (!root) return;
      const target = event.target as Node | null;
      const openMenus = root.querySelectorAll<HTMLDetailsElement>(
        'details.sh-item-overflow[open], details.sh-project-menu[open]',
      );
      for (const menu of openMenus) {
        if (!target || !menu.contains(target)) {
          menu.removeAttribute('open');
        }
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [active]);

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDetailsElement>) {
    if (event.key !== 'Escape') return;
    const details = event.currentTarget;
    if (!details.open) return;
    event.preventDefault();
    event.stopPropagation();
    details.removeAttribute('open');
    details.querySelector<HTMLElement>('summary')?.focus();
  }
  const [project, setProject] = useState<string | null>(() => surfaceRequest?.project ?? null);
  const [surface, setSurface] = useState<'library' | 'review'>(() => surfaceRequest?.surface ?? 'library');
  const [reviewMode, setReviewMode] = useState<'flashcards' | 'list'>(() => surfaceRequest?.reviewMode ?? 'flashcards');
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
  const [flowBudget, setFlowBudget] = useState<AutoPilotBudgetMinutes>(10);
  const [reviewBudget, setReviewBudget] = useState<ReviewBudget>('10m');
  const [dragActive, setDragActive] = useState(false);
  const [dismissedTodayKeys, setDismissedTodayKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [expandedEvidenceKeys, setExpandedEvidenceKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [hubFeedbackNotice, setHubFeedbackNotice] = useState('');
  const [hubFeedbackBusy, setHubFeedbackBusy] = useState<string | null>(null);
  const viewsGroupId = useId();
  const reviewModeGroupId = useId();
  const docSortGroupId = useId();
  const reviewSortGroupId = useId();
  const navGroupId = useId();

  function selectFlowBudget(minutes: AutoPilotBudgetMinutes) {
    setFlowBudget(minutes);
    setReviewBudget(minutes === 3 ? '3m' : minutes === 10 ? '10m' : 'all');
  }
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
  const deleteImpact = useMemo(
    () => (manage?.action === 'delete'
      ? computeProjectDeleteImpact(manage.project, { docs, threads, notes, memoryViews })
      : null),
    [manage, docs, threads, notes, memoryViews],
  );
  const fileCount = deleteImpact?.docCount ?? (manage ? docs.filter(doc => doc.course === manage.project).length : 0);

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
      manageDialog.current?.close();
      closeProjects();
    }catch(error){
      setCreateError(error instanceof Error?error.message:'项目更新失败，请重试。');
    }finally{
      setCreating(false);
    }
  }

  const activeProject = project !== null && projects.includes(project) ? project : null;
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

  const topicCardMap = useMemo(() => {
    const map = new Map<string, TopicCard>();
    for (const { course, card } of topicCatalog) {
      map.set(`${course}::${card.key}`, card);
    }
    return map;
  }, [topicCatalog]);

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
  const localDueFlashcards = useMemo(() => {
    if (!queue) return [];
    const { now, schedules } = queue;
    const topicIndex = indexFlashcardTopics(topicCatalog, now);
    const merged = mergeRemoteSchedules(loadFlashcardStore(accountKey, now), schedules);
    const store = topicCatalogLoaded ? migrateLegacyFlashcardSchedules(merged, topicIndex.legacyIds) : merged;
    return buildFlashcards({ reviewDocs, notes, topicIndex, store, project: activeProject, now }).filter(card => card.due);
  }, [queue, topicCatalog, topicCatalogLoaded, accountKey, reviewDocs, notes, activeProject]);
  const due = queue ? localDueFlashcards.length : undefined;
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

  const insightsForPlan = insightsOffline ? null : insights;
  const todayPlan = useMemo(
    () => buildTodayActionPlan({
      insights: insightsForPlan,
      topicCatalog,
      activeProject,
      dueCount: due,
      budget: reviewBudget,
      dismissedKeys: dismissedTodayKeys,
      hasReviewHistory: threads.length > 0 || notes.length > 0,
      locale,
    }),
    [insightsForPlan, topicCatalog, activeProject, due, reviewBudget, dismissedTodayKeys, threads.length, notes.length, locale],
  );

  function openDeepLink(deepLink?: string, fallbackCourse?: string) {
    const parsed = parseDeepLinkTarget(deepLink);
    if (parsed?.docId) {
      const targetDoc = ordered.find(item => item.id === parsed.docId);
      if (targetDoc) {
        onViewSource(targetDoc, parsed.page ?? 1, parsed.threadId);
        return true;
      }
      if (parsed.docId === 'sample' && onSample) {
        onSample();
        return true;
      }
    }
    if (fallbackCourse && onOpenMemory) {
      onOpenMemory(fallbackCourse);
      return true;
    }
    return false;
  }

  const autoFlowPlan = useMemo(
    () => buildAutoPilotFlowPlan({
      insights: queue?.offline || insightsOffline ? null : insights,
      flashcards: localDueFlashcards,
      docs: ordered,
      courseScope: activeProject,
      budgetMinutes: flowBudget,
      sessionExcludedKeys: dismissedTodayKeys,
    }),
    [queue?.offline, insights, insightsOffline, localDueFlashcards, ordered, activeProject, flowBudget, dismissedTodayKeys],
  );
  const fullAutoFlowPlan = useMemo(
    () => buildAutoPilotFlowPlan({
      insights: queue?.offline || insightsOffline ? null : insights,
      flashcards: localDueFlashcards,
      docs: ordered,
      courseScope: activeProject,
      budgetMinutes: 'all',
      sessionExcludedKeys: dismissedTodayKeys,
    }),
    [queue?.offline, insights, insightsOffline, localDueFlashcards, ordered, activeProject, dismissedTodayKeys],
  );

  const lumenState: LumenState = useMemo(() => {
    if (visible.length === 0) return 'empty_onboarding';
    if (insightsLoading && insights === null) return 'loading';
    if (insightsOffline || queue?.offline || insightsForPlan === null) return 'offline';
    const hasExecutableReview =
      localDueFlashcards.length > 0
      || todayPlan.dueFlashcardsCount > 0
      || todayPlan.items.length > 0;
    if (hasExecutableReview) {
      const hasRepair = todayPlan.items.some(item => item.taskKind === 'repair' || item.band === 'weak');
      return hasRepair ? 'needs_repair' : 'due_retain';
    }
    if (insightsForPlan === undefined) {
      if (todayPlan.items.length > 0) return 'needs_repair';
      if (todayPlan.dueFlashcardsCount > 0) return 'due_retain';
      if (todayPlan.allCaughtUp) return 'all_caught_up';
      return 'loading';
    }
    if (todayPlan.items.length === 0 && todayPlan.allCaughtUp && insightsForPlan.summary.hasStudyHistory !== false) {
      return 'all_caught_up';
    }
    return deriveLumenState({
      docsCount: visible.length,
      insights: insightsForPlan,
      loading: false,
      offline: false,
    });
  }, [visible.length, insightsLoading, insights, insightsOffline, queue?.offline, insightsForPlan, localDueFlashcards.length, todayPlan]);

  const docGapSet = useMemo(() => {
    const ids = new Set<string>();
    for (const badge of insights?.pageHighlights ?? []) {
      if (badge.band === 'weak' || badge.band === 'shaky') {
        ids.add(badge.docId);
      }
    }
    for (const item of todayPlan.allItems) {
      const parsed = parseDeepLinkTarget(item.actions.sourceDeepLink);
      if (parsed?.docId) ids.add(parsed.docId);
    }
    return ids;
  }, [insights?.pageHighlights, todayPlan.allItems]);

  function launchFlow(override?: Partial<FlowLaunchRequest>) {
    const resolvedBudget = override?.budgetMinutes ?? flowBudget;
    const req: FlowLaunchRequest = {
      course: override?.course !== undefined ? override.course : activeProject,
      ...(override?.docId ? { docId: override.docId } : {}),
      ...(override?.topicKeys?.length ? { topicKeys: override.topicKeys } : {}),
      budgetMinutes: resolvedBudget,
      ...(override?.entryStepId
        ? { entryStepId: override.entryStepId }
        : autoFlowPlan.steps[0]?.id
          ? { entryStepId: autoFlowPlan.steps[0].id }
          : {}),
    };
    if (onLaunchFlow) {
      onLaunchFlow(req);
      return;
    }
    const mins = typeof resolvedBudget === 'number' ? resolvedBudget : undefined;
    startTodayReviewFlow(mins);
  }

  function drillTodayItem(item: TodayReviewItem) {
    if (onLaunchFlow) {
      const matchedStep = autoFlowPlan.steps.find(
        step => step.course === item.course && step.topicKey === item.topicKey,
      );
      launchFlow({
        course: item.course,
        topicKeys: [item.topicKey],
        ...(matchedStep ? { entryStepId: matchedStep.id } : {}),
      });
      return;
    }
    const matchedCard = topicCardMap.get(`${item.course}::${item.topicKey}`);
    if (matchedCard) {
      triggerWeaknessDrill(matchedCard);
      return;
    }
    if (openDeepLink(item.actions.sourceDeepLink, item.course)) return;
    selectSurface('review');
    selectReviewMode('flashcards');
  }

  function startTodayReviewFlow(explicitMinutes?: number) {
    const minutes = explicitMinutes ?? budgetToMinutes(reviewBudget);
    if (onLaunchFlow) {
      const budgetOpt: AutoPilotBudgetMinutes = minutes === 3 ? 3 : minutes === 25 ? 25 : 10;
      launchFlow({ budgetMinutes: budgetOpt });
      return;
    }
    if (onStartTodayReview) {
      onStartTodayReview(minutes);
    }
    selectSurface('review');
    selectReviewMode('flashcards');
  }

  function handleRingActivate() {
    if (lumenState === 'all_caught_up') {
      if (onOpenDigest) {
        onOpenDigest();
      } else {
        launchFlow({ budgetMinutes: 3 });
      }
      return;
    }
    if (autoFlowPlan.steps.length === 0 && readingDoc) {
      onOpenDoc(readingDoc, checkpoints.get(readingDoc.id));
      return;
    }
    launchFlow();
  }

  async function submitTodayFeedback(item: TodayReviewItem, action: MemoryFeedbackAction) {
    const key = `${item.course}::${item.topicKey}`;
    if (hubFeedbackBusy) return;
    setHubFeedbackBusy(key);
    setHubFeedbackNotice('');
    setMasteryError(false);
    const req: MemoryFeedbackRequest = { course: item.course, topicKey: item.topicKey, action };
    try {
      if (onMemoryFeedback) {
        await onMemoryFeedback(req);
      } else if (action === 'confirm_mastered' && onMarkTopicMastered) {
        await onMarkTopicMastered(item.course, item.topicKey, true);
        if (!memoryViews) setMemoryTick(value => value + 1);
      } else {
        const res = await fetch('/api/study/memory/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(req),
        });
        if (!res.ok) throw new Error('Feedback failed');
      }
      setDismissedTodayKeys(previous => new Set([...previous, key]));
      setHubFeedbackNotice(
        action === 'confirm_mastered'
          ? t('已将「{0}」标记为已掌握。', { 0: item.topic })
          : t('已收到，之后不再重点推荐「{0}」。', { 0: item.topic }),
      );
    } catch {
      setMasteryError(true);
      onFeedbackError?.(t('反馈提交失败，请重试。'));
    } finally {
      setHubFeedbackBusy(null);
    }
  }

  function toggleEvidencePanel(key: string) {
    setExpandedEvidenceKeys(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const hasColdStartReadingOnly = lumenState === 'cold_start_probe' && autoFlowPlan.steps.length === 0;
  const ringDisplayMinutes = autoFlowPlan.steps.length > 0
    ? Math.max(1, Math.ceil(autoFlowPlan.totalEstimatedSeconds / 60))
    : lumenState === 'cold_start_probe'
      ? flowBudget
      : 1;
  const ringProgress = lumenState === 'all_caught_up'
    ? 1
    : lumenState === 'cold_start_probe'
      ? 1
      : todayPlan.overallMasteryPct > 0
        ? Math.max(0.18, Math.min(0.95, todayPlan.overallMasteryPct / 100))
        : 0.35;
  const ringLabel = lumenState === 'all_caught_up'
    ? '✓'
    : hasColdStartReadingOnly
      ? localize('阅读', 'Read')
      : lumenState === 'cold_start_probe'
        ? `${flowBudget}m`
        : `${ringDisplayMinutes}m`;
  const ringSublabel = lumenState === 'all_caught_up'
    ? localize('学习记录', 'Study record')
    : hasColdStartReadingOnly
      ? localize('新课讲义', 'New lecture')
      : lumenState === 'cold_start_probe'
        ? t('新课摸底')
        : localize('今日复习', 'Today’s review');
  const fullReviewCount = fullAutoFlowPlan.steps.length;
  const showBudgetSelector =
    fullAutoFlowPlan.totalEstimatedSeconds > 60
    || (insights === undefined && !insightsLoading && !insightsOffline);
  const compactHero = todayPlan.items.length === 0;
  const readingDoc = recent ?? visible[0];
  const resumeCardShowsReadingDoc = surface === 'library' && Boolean(recent && readingDoc && recent.id === readingDoc.id);

  const weaknessBanner = visible.length > 0 && (
    <section
      className="sh-weakness-banner"
      data-hub="today"
      data-lumen-state={lumenState}
      data-compact={compactHero ? 'true' : undefined}
      data-caught-up={lumenState === 'all_caught_up' ? 'true' : undefined}
      aria-label={t('薄弱点诊断')}
    >
      <div className="sh-atelier-hero-grid">
        <div className="sh-ring-dock">
          <LumenRing
            size={compactHero ? 88 : 108}
            state={lumenState}
            progress={ringProgress}
            label={ringLabel}
            sublabel={ringSublabel}
            quiet={focusActive}
            layoutId="lumen-ring-hero"
            ariaLabel={
              lumenState === 'all_caught_up'
                ? t('点击查看今日成长星图')
                : hasColdStartReadingOnly
                  ? localize('打开讲义开始阅读', 'Open lecture to start reading')
                  : t('开始今天的复习')
            }
            onActivate={handleRingActivate}
          />
          {showBudgetSelector && (
            <SpringLayoutGroup id={viewsGroupId}>
              <div className="sh-views" role="group" aria-label={t('复习时间预算')}>
                {([
                  [3, localize('3 分钟', '3 min'), localize('最多 3 分钟', 'Up to 3 minutes')],
                  [10, localize('10 分钟', '10 min'), localize('最多 10 分钟', 'Up to 10 minutes')],
                  [25, localize('25 分钟', '25 min'), localize('最多 25 分钟', 'Up to 25 minutes')],
                ] as const).map(([mins, shortLabel, fullLabel]) => (
                  <button
                    key={mins}
                    type="button"
                    aria-label={fullLabel}
                    aria-pressed={flowBudget === mins}
                    onClick={() => selectFlowBudget(mins)}
                  >
                    {flowBudget === mins && <SpringPill layoutId={`${viewsGroupId}-pill`} className="sh-view-pill" />}
                    <span className="sh-view-label">{shortLabel}</span>
                  </button>
                ))}
              </div>
            </SpringLayoutGroup>
          )}
          <div className="sh-ring-links">
            {activeProject === null && (
              <span className="sh-scope-tag">{t('全部课程')}</span>
            )}
            {fullReviewCount > 0 && (
              <button
                type="button"
                className="sh-ring-link"
                onClick={() => {
                  if (onOpenReviewList) {
                    onOpenReviewList(activeProject);
                  } else {
                    selectSurface('review');
                    selectReviewMode('list');
                  }
                }}
              >
                <span>{t('全部清单 ({0})', { 0: fullReviewCount })}</span>
                <ChevronRight size={13} aria-hidden="true" />
              </button>
            )}
            {onOpenDigest && lumenState !== 'all_caught_up' && (
              <button type="button" className="sh-ring-link" onClick={onOpenDigest}>
                <span>{t('今日成长')}</span>
              </button>
            )}
          </div>
          {lumenState === 'loading' && (
            <p className="sh-offline-note">{localize('正在准备今日练习…', 'Preparing today’s practice…')}</p>
          )}
          {lumenState === 'offline' && (
            <p className="sh-offline-note">
              {localDueFlashcards.length > 0
                ? t('离线模式 · 本地闪卡可用')
                : t('离线模式 · 可继续阅读已缓存讲义')}
            </p>
          )}
        </div>

        <div className="sh-today-hub">
          {lumenState === 'loading' ? (
            <div className="sh-today-caught-up" role="status">
              <div className="sh-caught-up-copy">
                <div className="sh-weakness-kicker is-cool">
                  <Clock size={14} aria-hidden="true" />
                  <span>{localize('正在准备今日练习…', 'Preparing today’s practice…')}</span>
                </div>
              </div>
            </div>
          ) : todayPlan.items.length > 0 ? (
            <>
              <div className="sh-today-head">
                <div className="sh-today-title-group">
                  <div className="sh-weakness-kicker">
                    <Target size={14} aria-hidden="true" />
                    <span>{t('今天先补这 {0} 个点', { 0: todayPlan.items.length })}</span>
                    <small className="sh-today-mins">
                      <Clock size={12} aria-hidden="true" />
                      {t('约 {0} 分钟', { 0: todayPlan.totalEstimatedMinutes })}
                    </small>
                    {todayPlan.dueFlashcardsCount > 0 && (
                      <small>{dueFlashcardsLabel(todayPlan.dueFlashcardsCount)}</small>
                    )}
                    {queue?.offline && <small>{t('离线')}</small>}
                  </div>
                  <p className="sh-today-sub">
                    {t('按当前卡点与遗忘风险自动排序，已掌握 {0}%', { 0: todayPlan.overallMasteryPct })}
                  </p>
                </div>
              </div>

              <ol className="sh-today-list">
                <AnimatePresence initial={false} mode="popLayout">
                {todayPlan.items.slice(0, 3).map(item => {
                  const itemKey = `${item.course}::${item.topicKey}`;
                  const evidenceOpen = expandedEvidenceKeys.has(itemKey);
                  const busy = hubFeedbackBusy === itemKey;
                  const dotTone = item.taskKind === 'repair'
                    ? 'warm'
                    : item.taskKind === 'probe'
                      ? 'cool-dashed'
                      : 'cool';
                  return (
                    <m.li
                      key={itemKey}
                      layout="position"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{
                        opacity: 0,
                        transition: reduced ? { duration: 0 } : { duration: 0.12, ease: [0.4, 0, 1, 1] as const },
                      }}
                      transition={resolveMotionTransition(SPRING_SNAPPY, reduced)}
                      className="sh-today-item"
                      data-band={item.band}
                      data-kind={item.taskKind}
                    >
                      <span className="sh-item-dot" data-tone={dotTone} aria-hidden="true" />
                      <div className="sh-today-item-body">
                        <div className="sh-today-item-top">
                          <strong>{item.topic}</strong>
                          {activeProject === null && item.course && (
                            <span className="sh-today-course">{item.course}</span>
                          )}
                          <span className="sh-today-item-min">
                            {t('约 {0} 分钟', { 0: Math.max(1, Math.round(item.estimatedMinutes || 2)) })}
                          </span>
                        </div>
                        <p className="sh-today-reason">{sanitizeHumanSummary(item.humanSummary || item.latestMisconception || '')}</p>
                        {item.rootCause && (
                          <div className="sh-today-root-cause">
                            <GitBranch size={13} aria-hidden="true" />
                            <span>
                              <strong>{t('先修根因')}：</strong>
                              {item.rootCause.topic} · {item.rootCause.reason}
                            </span>
                            {item.rootCause.sourceDeepLink && (
                              <button
                                type="button"
                                className="sh-today-inline-link"
                                onClick={() => openDeepLink(item.rootCause?.sourceDeepLink, item.course)}
                              >
                                {t('查看先修原页')}
                              </button>
                            )}
                          </div>
                        )}
                        <div className="sh-today-item-actions">
                          <button
                            type="button"
                            className="sh-weakness-drill"
                            onClick={() => drillTodayItem(item)}
                          >
                            <Target size={14} aria-hidden="true" />
                            {t('针对性巩固')}
                          </button>
                          <details className="sh-item-overflow" name="sh-today-overflow" onKeyDown={handleMenuKeyDown}>
                            <summary aria-label={t('更多操作')}>
                              <MoreHorizontal size={15} aria-hidden="true" />
                            </summary>
                            <div className="sh-item-overflow-menu pw-glass-2">
                              <button
                                type="button"
                                aria-expanded={evidenceOpen}
                                onClick={event => {
                                  event.currentTarget.closest('details')?.removeAttribute('open');
                                  toggleEvidencePanel(itemKey);
                                }}
                              >
                                <ChevronDown size={13} aria-hidden="true" />
                                {t('查看依据')}
                              </button>
                              <button
                                type="button"
                                disabled={busy || hubFeedbackBusy !== null}
                                onClick={event => {
                                  event.currentTarget.closest('details')?.removeAttribute('open');
                                  void submitTodayFeedback(item, 'confirm_mastered');
                                }}
                              >
                                <CircleCheck size={13} aria-hidden="true" />
                                {t('我已经会了')}
                              </button>
                              <button
                                type="button"
                                disabled={busy || hubFeedbackBusy !== null}
                                onClick={event => {
                                  event.currentTarget.closest('details')?.removeAttribute('open');
                                  void submitTodayFeedback(item, 'dismiss_false_positive');
                                }}
                              >
                                <Flag size={13} aria-hidden="true" />
                                {t('判断有误')}
                              </button>
                            </div>
                          </details>
                        </div>
                        {evidenceOpen && (
                          <div className="sh-today-evidence" role="region" aria-label={t('诊断依据')}>
                            {item.evidenceBadges.length > 0 ? (
                              <ul>
                                {item.evidenceBadges.map((badge, badgeIndex) => (
                                  <li key={badgeIndex}>{sanitizeHumanSummary(badge)}</li>
                                ))}
                              </ul>
                            ) : (
                              <p>{t('来自近期讲义问答与复习记录。')}</p>
                            )}
                            {item.actions.sourceDeepLink && (
                              <button
                                type="button"
                                className="sh-today-inline-link"
                                onClick={() => openDeepLink(item.actions.sourceDeepLink, item.course)}
                              >
                                {t('打开对应讲义原页')}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </m.li>
                  );
                })}
                </AnimatePresence>
              </ol>

              <div className="sh-today-footer">
                <button
                  type="button"
                  className="sh-primary sh-today-start"
                  onClick={() => launchFlow()}
                >
                  <Layers size={15} aria-hidden="true" />
                  {t('开始今天的复习')}
                </button>
                {todayPlan.remainingCount > 0 && (
                  <span className="sh-today-remaining">
                    {t('另有 {0} 项稍后复习', { 0: todayPlan.remainingCount })}
                  </span>
                )}
              </div>
              {hubFeedbackNotice && (
                <p className="sh-today-notice" role="status" aria-live="polite">{hubFeedbackNotice}</p>
              )}
            </>
          ) : lumenState === 'all_caught_up' ? (
            <div className="sh-today-caught-up">
              <div className="sh-caught-up-copy">
                <div className="sh-caught-up-badge">
                  <CircleCheck size={16} aria-hidden="true" />
                  <strong>{t('今天的复习已完成')}</strong>
                </div>
                <p>{t('当前没有到期闪卡或急需补强的薄弱点，可以轻松继续阅读新讲义。')}</p>
              </div>
              <div className="sh-weakness-actions">
                {onOpenDigest && (
                  <button
                    type="button"
                    className="sh-memory-link"
                    onClick={onOpenDigest}
                  >
                    {t('今日成长')}
                  </button>
                )}
                <button
                  type="button"
                  className="sh-memory-link"
                  onClick={() => launchFlow({ budgetMinutes: 3 })}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  {t('再自测 3 分钟')}
                </button>
              </div>
              {hubFeedbackNotice && (
                <p className="sh-today-notice" role="status" aria-live="polite">{hubFeedbackNotice}</p>
              )}
            </div>
          ) : todayPlan.dueFlashcardsCount > 0 || localDueFlashcards.length > 0 ? (
            <div className="sh-today-caught-up">
              <div className="sh-caught-up-copy">
                <div className="sh-weakness-kicker is-cool">
                  <Layers size={14} aria-hidden="true" />
                  <span>{t('今日待复习')}</span>
                  <small>{dueFlashcardsLabel(todayPlan.dueFlashcardsCount || localDueFlashcards.length)}</small>
                  {queue?.offline && <small>{t('离线')}</small>}
                </div>
                <p>{t('已为你准备好今日到期闪卡，随时开始简短主动回忆。')}</p>
              </div>
              <div className="sh-weakness-actions">
                <button
                  type="button"
                  className="sh-primary sh-today-start"
                  onClick={() => launchFlow()}
                >
                  <Layers size={15} aria-hidden="true" />
                  {t('开始今天的复习')}
                </button>
              </div>
            </div>
          ) : (
            <div className="sh-today-caught-up">
              <div className="sh-caught-up-copy">
                <div className="sh-weakness-kicker is-cool">
                  <Sparkles size={14} aria-hidden="true" />
                  <span>{localize('从阅读开始', 'Start with reading')}</span>
                </div>
                <p>
                  {resumeCardShowsReadingDoc
                    ? localize('在讲义旁提问或划选重点后，系统会自动为你生成复习队列。', 'Ask questions or highlight passages in the lecture to build your review queue.')
                    : localize('打开讲义，先从当前资料开始。', 'Open a lecture and start with the material in scope.')}
                </p>
              </div>
              {!resumeCardShowsReadingDoc && readingDoc && (
                <div className="sh-weakness-actions">
                  <button
                    type="button"
                    className="sh-primary sh-today-start"
                    onClick={() => onOpenDoc(readingDoc, checkpoints.get(readingDoc.id))}
                  >
                    <BookOpen size={15} aria-hidden="true" />
                    {recent ? t('继续阅读') : localize('打开讲义开始阅读', 'Open lecture to start reading')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );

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
      <div className="sh-empty-hero">
        <div className="sh-empty-brief">
          <h2>{t("还没有可复习的内容")}</h2>
          <p>{t("导入你的课件或打开示例讲义，在原文旁提问或存下笔记后，系统会自动整理今日待补薄弱点与主动回忆闪卡。")}</p>
        </div>
        <StudyIntakeSpot />
      </div>
      <ol className="sh-review-guide-steps">
        <li><span>1</span>{t("导入 PDF / PPTX 讲义，或先打开内置示例讲义")}</li>
        <li><span>2</span>{t("在页边对难点提问，或划选重点存入笔记")}</li>
        <li><span>3</span>{t("回到这里按薄弱优先级直接开启闪卡自测")}</li>
      </ol>
      <div className="sh-review-empty-actions">
        <button type="button" className="sh-primary" onClick={()=>onImport(activeProject??undefined)}>
          <Plus size={16} aria-hidden="true"/>{t("导入我的资料")}
        </button>
        {onSample && (
          <button type="button" className="sh-review-sample-btn" onClick={onSample}>
            <BookOpen size={15} aria-hidden="true"/>{t("打开示例讲义")}
          </button>
        )}
        <button type="button" onClick={()=>selectSurface('library')}>{t("项目资料")}</button>
        {activeProject && onOpenMemory && <button type="button" onClick={()=>onOpenMemory(activeProject)}>{t("复习主题")}</button>}
      </div>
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
          budgetLimit={budgetLimit}
          onMasteryDelta={onMasteryDelta}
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
          :reviewCards.length>0?<p className="sh-review-hint">{t("本课已梳理 {0} 个知识点。", { 0: reviewCards.length })}</p>
          :<p className="sh-review-hint">{t("完成一轮讲义问答后，本课知识点会自动汇总在这里。")}</p>}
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
        <div className="sh-project-heading">
          <span>{t("我的项目")}</span>
          <button type="button" className="sh-create" onClick={()=>{setName('');setCreateError('');createDialog.current?.showModal();}}><Plus size={15} aria-hidden="true"/>{t("新建项目")}</button>
        </div>
        <nav aria-label={t("选择学习项目")}>
          {projects.map((projectName,index)=><div className="sh-project-row" key={projectName}>
            <button
              type="button"
              className="sh-nav-item"
              title={projectName||t("未分类项目")}
              aria-current={activeProject===projectName?'page':undefined}
              onClick={()=>{setProject(projectName);closeProjects();}}
            >
              {activeProject===projectName && <SpringPill layoutId={pillLayoutId} className="sh-nav-pill" />}
              <span className="sh-project-dot" data-tone={index%4}/>
              <span className="sh-project-name">{projectName||t("未分类项目")}</span>
              <small className="sh-project-count">{docs.filter(doc=>doc.course===projectName).length}</small>
            </button>
            {projectName&&<details className="sh-project-menu" name="study-project-actions" onKeyDown={handleMenuKeyDown}>
              <summary aria-label={t("管理项目 {0}", { 0: projectName })}><MoreHorizontal size={17} aria-hidden="true"/></summary>
              <div className="sh-project-actions">
                <button type="button" onClick={event=>openManage('rename',projectName,event)}>{t("重命名")}</button>
                <button type="button" onClick={event=>openManage('delete',projectName,event)}>{t("删除")}</button>
              </div>
            </details>}
          </div>)}
        </nav>
        {!onLaunchFlow && !onOpenReviewList && (onOpenNotebook || onOpenNetwork) && (
          <div className="sh-sidebar-utilities">
            {onOpenNotebook && <button type="button" className="sh-nav-item is-subtle" onClick={()=>{closeProjects();onOpenNotebook();}}><NotebookPen size={16}/><span>{t("笔记本")}</span></button>}
            {onOpenNetwork && <button type="button" className="sh-nav-item is-subtle" onClick={()=>{closeProjects();onOpenNetwork(activeProject??undefined);}}><Network size={16} aria-hidden="true"/><span>{t("知识网络")}</span></button>}
          </div>
        )}
      </SpringLayoutGroup>
    );
  }

  const showSampleCard = Boolean(onSample && !sampleHidden);

  const intake = visible.length > 0 ? null : (
    <section
      className={`sh-intake is-empty sh-onboarding-dropzone${dragActive ? ' is-drag-over' : ''}`}
      aria-label={t("添加课程资料")}
      onDragEnter={event => { event.preventDefault(); setDragActive(true); }}
      onDragOver={event => { event.preventDefault(); setDragActive(true); }}
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragActive(false);
        }
      }}
      onDrop={event => {
        event.preventDefault();
        setDragActive(false);
        const droppedFile = event.dataTransfer?.files?.[0];
        if (droppedFile && onDropFile) {
          onDropFile(droppedFile, activeProject || undefined);
        } else {
          onImport(activeProject || undefined);
        }
      }}
    >
      <div className="sh-import-grid">
        <div className="sh-import">
          <h2>{activeProject === null ? t("添加课程资料") : t("这个项目还没有资料")}</h2>
          <p className="sh-onboarding-lead">{t("拖入 PDF 或 PPTX 到此处即可开始阅读")}</p>
          <button type="button" ref={importButton} className="sh-primary" onClick={()=>onImport(activeProject??undefined)}>
            <Plus size={17} aria-hidden="true"/>{docs.length === 0 ? t("导入我的资料") : t("导入资料")}
          </button>
          <small>{t("支持 .pdf、.pptx · 最多 50 MB")}</small>
        </div>
        <StudyIntakeSpot />
      </div>
      {showSampleCard && <div className="sh-example-card">
        <button type="button" className="sh-example" onClick={onSample}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Pre-sized preview of the actual lecture. */}
          <img src="/lesson-cover.webp" width={756} height={519} alt="" loading="eager"/>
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
      {docs.length === 0 && (
        <ol className="sh-review-guide-steps">
          <li><span>1</span>{t("导入 PDF / PPTX 讲义，或先打开内置示例讲义")}</li>
          <li><span>2</span>{t("在页边对难点提问，或划选重点存入笔记")}</li>
          <li><span>3</span>{t("回到这里按薄弱优先级直接开启闪卡自测")}</li>
        </ol>
      )}
    </section>
  );

  return <section ref={rootRef} className="study-home" aria-label={t("学习项目首页")} aria-busy={loading}>
    {active && <div className="sh-lumen-haze" aria-hidden="true" />}
    <PaperLeaves active={active&&activeProject===null&&surface==='library'&&docs.length>0} paused={backgroundPaused||mobileProjects||resolved.motion==='off'||focusActive}/>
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
        <input
          id={nameId}
          value={name}
          onChange={event=>setName(event.target.value)}
          placeholder={t("例如：信号与系统 · 2026秋")}
          aria-label={t("项目名称")}
          autoFocus
          maxLength={100}
          required
          disabled={creating}
        />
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
          <input
            id={manageId}
            maxLength={100}
            required
            autoFocus
            value={destination}
            placeholder={t("输入新的项目名称")}
            aria-label={t("项目名称")}
            disabled={creating}
            onChange={event=>setDestination(event.target.value)}
          />
        </>:<>
          <p>{t("确认删除「{0}」？", { 0: manage.project })}</p>
          {deleteImpact && (
            <div className="sh-delete-impact" role="note" aria-label={t("删除影响范围")}>
              <strong><AlertTriangle size={14} aria-hidden="true"/>{t("关联数据影响确认")}</strong>
              <ul>
                <li>{t("{0} 份讲义资料", { 0: deleteImpact.docCount })}</li>
                <li>{t("{0} 段页边讨论", { 0: deleteImpact.threadCount })}</li>
                <li>{t("{0} 条关联笔记", { 0: deleteImpact.noteCount })}</li>
                <li>{t("{0} 个项目记忆主题", { 0: deleteImpact.topicCount })}</li>
              </ul>
              <p className="sh-delete-impact-note">
                {fileCount > 0
                  ? t("选择目标项目后，资料与讨论将完整移入目标项目保留，原项目名称将被移除。")
                  : t("此操作不可撤销；独立笔记会继续保留在笔记本中，该项目的记忆索引将被移除。")}
              </p>
            </div>
          )}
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
        {visible.length > 0 && (
          <button type="button" ref={importButton} className="sh-ghost-import" onClick={()=>onImport(activeProject??undefined)}>
            <Plus size={16} aria-hidden="true"/>{t("导入资料")}
          </button>
        )}
      </div></header>
      {surface === 'review' && docs.length > 0 && (
        <div className="sh-viewbar">
          <button type="button" className="sh-memory-link" onClick={() => selectSurface('library')}>
            <ChevronRight size={14} aria-hidden="true" className="sh-back-icon" />
            {t("返回学习首页")}
          </button>
          {!reviewEmpty && (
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
      )}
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
        {(weaknessBanner || resumeCard) && <div className="sh-bento-hero">
          {weaknessBanner}
          {resumeCard}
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
          <div className="sh-material-list sh-material-grid">
          {(activeProject === null ? recentDocs : sortedVisible).map((doc, docIndex) => {
            const isSampleCover = doc.name.includes('采样与混叠');
            const docPage = checkpoints.get(doc.id);
            const hasGap = docGapSet.has(doc.id);
            return <div className="sh-material-row" key={doc.id} data-stagger={docIndex < 6 ? docIndex : undefined}>
            {hasGap && (
              <button
                type="button"
                className="sh-doc-gap-dot"
                title={t("启动该讲义专项心流")}
                aria-label={t("启动该讲义专项心流")}
                onClick={() => launchFlow({ course: doc.course, docId: doc.id })}
              />
            )}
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
                  {Boolean(doc.pinned) && (
                    <span className="sh-meta-chip is-pinned">
                      <Pin size={11} aria-hidden="true" />
                      {localize('已置顶', 'Pinned')}
                    </span>
                  )}
                  {doc.course && <span className="sh-meta-chip">{doc.course}</span>}
                  {docPage && <span className="sh-meta-chip is-page">{t("第 {0} 页", { 0: docPage })}</span>}
                  {((doc.visited && Number.isFinite(doc.visited)) || !docPage) && (
                    <time>{dateLabel(doc.visited, locale)}</time>
                  )}
                </span>
              </span>
            </button>
            <details className="sh-project-menu" name="study-material-actions" onKeyDown={handleMenuKeyDown}>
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
  </section>;
}

export default function StudyHome(props: StudyHomeProps) {
  return (
    <MotionProvider>
      <StudyHomeContent {...props} />
    </MotionProvider>
  );
}
