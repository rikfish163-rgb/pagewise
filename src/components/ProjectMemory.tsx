'use client';

import 'katex/dist/katex.min.css';
import { useLocale } from './LocaleProvider';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  CircleCheck,
  Clock,
  FileText,
  Flag,
  GitBranch,
  HelpCircle,
  MoreHorizontal,
  PencilLine,
  RefreshCw,
  RotateCcw,
  Target,
  Zap,
} from 'lucide-react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import './project-memory.css';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  bandLabels,
  computeProjectDiagnostics,
  computeTopicDiagnostics,
  errorTypeLabels,
  evidencePageLabel,
  type Evidence,
  type MasteryBand,
  type MemoryKind,
  type PendingSignal,
  type ProjectMemoryView,
  type TopicCard,
  type TopicDiagnostics,
} from '../lib/learning-memory';
import { renderMarkdown } from '../lib/markdown';
import { resolveMotionTransition } from '../lib/motion-tokens';
import type { Locale } from '../lib/i18n';
import type {
  MemoryFeedbackAction,
  MemoryFeedbackRequest,
  TodayReviewItem,
} from '../lib/v4-memory-contract';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import type { MemoryRun } from './useProjectMemory';

export type { MemoryRun };

const BANDS: MasteryBand[] = ['weak', 'shaky', 'developing', 'mastered'];
const EMPTY_CARDS: TopicCard[] = [];

export type ProjectMemoryProps = {
  course: string;
  courses: string[];
  changeCourse: (course: string) => void;
  automatic: boolean;
  site: boolean;
  priceLabel: string;
  automaticPriceLabel: string;
  canEnableAutomatic: boolean;
  retryQuote?: () => void;
  toggleAutomatic: () => void;
  canAnalyze: boolean;
  run?: MemoryRun;
  revision: number;
  load: (course: string) => Promise<ProjectMemoryView>;
  analyze: (course: string) => void;
  mark: (course: string, card: TopicCard, mastered: boolean) => Promise<void>;
  onFeedback?: (req: MemoryFeedbackRequest) => Promise<void>;
  insights?: import('@/lib/v4-memory-contract').MemoryInsightsResponse | null;
  focusDocId?: string | null;
  focusPage?: number | null;
  compactDrawer?: boolean;
  openSource: (source: Evidence) => void;
  startReview: (card: TopicCard) => void;
  onOpenPendingSignal?: (signal: PendingSignal) => void;
  initialView?: ProjectMemoryView | null;
};

const bandIcons = {
  weak: AlertTriangle,
  shaky: RotateCcw,
  developing: PencilLine,
  mastered: CircleCheck,
} as const;

const kindLabels: Record<MemoryKind, string> = {
  gap: '卡点',
  progress: '突破',
  practice: '练习',
};

function formatEvidenceDate(timestamp: number, locale: string): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(timestamp);
  } catch {
    return '';
  }
}

function diagnosticsFor(card: TopicCard): TopicDiagnostics {
  return card.diagnostics ?? computeTopicDiagnostics(card.evidence, card.stage === 'mastered');
}

function focusEvidence(card: TopicCard): Evidence {
  return card.evidence.find(source => source.kind === 'gap') ?? card.evidence[0];
}

function renderInlineRichHtml(content: string): string {
  const html = renderMarkdown(content).trim();
  if (html.startsWith('<p>') && html.endsWith('</p>') && html.indexOf('</p>') === html.length - 4) {
    return html.slice(3, -4);
  }
  return html;
}

function bandTone(band: MasteryBand): 'warm' | 'aurora' | 'cool' {
  if (band === 'weak' || band === 'shaky') return 'warm';
  if (band === 'mastered') return 'aurora';
  return 'cool';
}

function StoryOverflowMenu({
  focus,
  locale,
  changing,
  openSource,
  onConfirmMastered,
  onDismissFalsePositive,
}: {
  focus: Evidence | undefined;
  locale: Locale;
  changing: string | null;
  openSource: ProjectMemoryProps['openSource'];
  onConfirmMastered: () => void;
  onDismissFalsePositive: () => void;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const reducedMotion = Boolean(useReducedMotion());
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && event.target instanceof Node && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  // Open-only window capture-phase Escape listener so 1st Esc closes only this overflow menu
  // (before ContextDrawer's document capture listener) and restores focus to trigger.
  useEffect(() => {
    if (!open) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [open]);

  return (
    <div ref={containerRef} className="pm-story-overflow" data-open={open ? 'true' : 'false'}>
      <button
        ref={triggerRef}
        type="button"
        className="pm-story-overflow-trigger"
        aria-label={t('更多操作')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(prev => !prev)}
      >
        <MoreHorizontal size={15} aria-hidden="true" />
      </button>
      <AnimatePresence>
        {open && (
          <m.div
            id={menuId}
            role="menu"
            className="pm-story-overflow-menu pw-glass-2"
            initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
            transition={resolveMotionTransition({ duration: 0.14, ease: [0.22, 1, 0.36, 1] as const }, reducedMotion)}
          >
            {focus && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  openSource(focus);
                }}
              >
                <BookOpen size={13} aria-hidden="true" />
                <span>{t('回看原文')} · {evidencePageLabel(focus, locale)}</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              disabled={changing !== null}
              onClick={() => {
                setOpen(false);
                onConfirmMastered();
              }}
            >
              <CircleCheck size={13} aria-hidden="true" />
              <span>{t('我已经会了')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={changing !== null}
              onClick={() => {
                setOpen(false);
                onDismissFalsePositive();
              }}
            >
              <Flag size={13} aria-hidden="true" />
              <span>{t('判断有误')}</span>
            </button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function StoryWhyDisclosure({
  basis,
  evidence,
  openSource,
}: {
  basis: string;
  evidence: Evidence[];
  openSource: ProjectMemoryProps['openSource'];
}) {
  const { t } = useLocale();
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();

  return (
    <div className="pm-story-why" data-open={expanded ? 'true' : 'false'}>
      <button
        type="button"
        className="pm-story-why-trigger"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded(prev => !prev)}
      >
        <span>{t('为什么这样判断？')}</span>
        <ChevronDown size={14} className="pm-disclosure-chevron" aria-hidden="true" />
      </button>
      <div
        id={panelId}
        className="pm-disclosure-grid"
        data-open={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
      >
        <div className="pm-disclosure-inner" inert={!expanded ? true : undefined}>
          <div className="pm-story-why-content">
            <p className="memory-diagnostic-basis">
              <strong>{t('诊断依据')}：</strong>
              <span
                className="pm-rich-inline"
                dangerouslySetInnerHTML={{ __html: renderInlineRichHtml(basis) }}
              />
            </p>
            <SourceList evidence={evidence} openSource={openSource} />
          </div>
        </div>
      </div>
    </div>
  );
}

function StoryPillDisclosure({
  topic,
  dotTone,
  statLabel,
  children,
}: {
  topic: string;
  dotTone: 'warm' | 'aurora' | 'cool';
  statLabel: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [settled, setSettled] = useState(false);
  const reducedMotion = Boolean(useReducedMotion());
  const panelId = useId();

  useEffect(() => {
    if (!expanded || reducedMotion) return;
    const timer = window.setTimeout(() => setSettled(true), 240);
    return () => window.clearTimeout(timer);
  }, [expanded, reducedMotion]);

  const isSettled = expanded && (reducedMotion || settled);

  return (
    <div className="pm-story-pill" data-open={expanded ? 'true' : 'false'}>
      <button
        type="button"
        className="pm-story-pill-trigger"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => {
          setSettled(false);
          setExpanded(prev => !prev);
        }}
      >
        <span className="pm-story-dot" data-tone={dotTone} aria-hidden="true" />
        <span className="pm-story-pill-title">{topic}</span>
        <span className="pm-story-stat">{statLabel}</span>
        <ChevronDown size={14} className="pm-disclosure-chevron" aria-hidden="true" />
      </button>
      <div
        id={panelId}
        className="pm-disclosure-grid"
        data-open={expanded ? 'true' : 'false'}
        aria-hidden={!expanded}
        onTransitionEnd={event => {
          if (expanded && event.propertyName === 'grid-template-rows') {
            setSettled(true);
          }
        }}
      >
        <div
          className="pm-disclosure-inner"
          data-settled={isSettled ? 'true' : 'false'}
          inert={!expanded ? true : undefined}
        >
          <div className="pm-story-pill-body">{children}</div>
        </div>
      </div>
    </div>
  );
}

export function formatGapSummaryLabel(gapCount: number, t: (key: string, values?: Record<string, string | number>) => string): string {
  if (gapCount >= 2) return t('累计 {0} 次卡点', { 0: gapCount });
  if (gapCount === 1) return t('累计 1 次卡点');
  return t('待巩固验证');
}

export function buildDiagnosticBasis(
  card: TopicCard,
  diag: TopicDiagnostics,
  t: (key: string, values?: Record<string, string | number>) => string,
  locale: Locale,
): string {
  if (diag.diagnosticSummary) return diag.diagnosticSummary;
  const parts: string[] = [];
  if (diag.gapCount > 0) {
    parts.push(t('累计 {0} 次卡点', { 0: diag.gapCount }));
  }
  if (diag.progressCount > 0) {
    parts.push(t('{0} 次突破记录', { 0: diag.progressCount }));
  }
  if (diag.latestErrorType) {
    parts.push(t('主要失分：{0}', { 0: t(errorTypeLabels[diag.latestErrorType]) }));
  }
  const focus = focusEvidence(card);
  if (focus) {
    parts.push(`${focus.file} · ${evidencePageLabel(focus, locale)}`);
  }
  return parts.join(' · ');
}

function SourceList({ evidence, openSource }: { evidence: Evidence[]; openSource: ProjectMemoryProps['openSource'] }) {
  const { t } = useLocale();
  const files = new Map<string, { name: string; pages: Map<number, Evidence> }>();
  for (const source of evidence) {
    const id = source.documentId ?? source.threadId;
    const file = files.get(id) ?? { name: source.file, pages: new Map<number, Evidence>() };
    for (const page of source.pages?.length ? source.pages : [source.page]) {
      if (!file.pages.has(page)) file.pages.set(page, source);
    }
    files.set(id, file);
  }
  return (
    <div className="memory-sources">
      <p className="sources-label"><BookOpen size={14} aria-hidden="true" />{t('来源讲义')}</p>
      <ul>
        {Array.from(files, ([id, file]) => (
          <li key={id}>
            <FileText size={15} aria-hidden="true" />
            <div>
              <span className="source-name">{file.name}</span>
              <div className="source-pages">
                {Array.from(file.pages.keys()).sort((a, b) => a - b).map(page => (
                  <button
                    type="button"
                    key={page}
                    aria-label={t('查看 {0} 第 {1} 页', { 0: file.name, 1: page })}
                    onClick={() => openSource({ ...file.pages.get(page)!, page })}
                  >
                    {t('第 {0} 页', { 0: page })}
                  </button>
                ))}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ProjectMemory(props: ProjectMemoryProps) {
  const { t, locale } = useLocale();
  const {
    course,
    load,
    analyze,
    automatic,
    canAnalyze,
    run,
    initialView = null,
    insights = null,
    focusDocId = null,
    focusPage = null,
    compactDrawer = false,
  } = props;

  const [loadedView, setLoadedView] = useState<ProjectMemoryView | null>(null);
  const view = initialView ?? loadedView;
  const [loadError, setLoadError] = useState('');
  const [drawerScope, setDrawerScope] = useState<'page' | 'course'>(() => (focusDocId ? 'page' : 'course'));
  const [expandedFull, setExpandedFull] = useState(false);
  const [filter, setFilter] = useState<MasteryBand | 'all'>('all');
  const [sortBy, setSortBy] = useState<'weakness' | 'recent'>('weakness');
  const [search, setSearch] = useState('');
  const [changing, setChanging] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [feedbackNotice, setFeedbackNotice] = useState<{ course: string; message: string } | null>(null);
  const [dismissedKeys, setDismissedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [reloading, setReloading] = useState(false);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const scopeGroupId = useId();
  const hasInitialView = Boolean(initialView);
  const activeFeedbackNotice = feedbackNotice?.course === course ? feedbackNotice.message : '';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // MEM D8 fix: depend only on boolean `hasInitialView` (never the `initialView` object reference),
  // so parent `views` updates after a manual reload never re-trigger an infinite fetch loop.
  useEffect(() => {
    if (hasInitialView) return;
    const seq = ++loadSeqRef.current;
    let current = true;
    load(course)
      .then(value => {
        if (current && mountedRef.current && loadSeqRef.current === seq) {
          setLoadedView(value);
          setLoadError('');
        }
      })
      .catch(error => {
        if (current && mountedRef.current && loadSeqRef.current === seq) {
          setLoadError(error instanceof Error ? error.message : '记忆暂时无法读取。');
        }
      });
    return () => { current = false; };
  }, [course, load, hasInitialView]);

  const handleReload = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setReloading(true);
    try {
      const value = await load(course);
      if (mountedRef.current && loadSeqRef.current === seq) {
        setLoadedView(value);
        setLoadError('');
      }
    } catch (error) {
      if (mountedRef.current && loadSeqRef.current === seq) {
        setLoadError(error instanceof Error ? error.message : '记忆暂时无法读取。');
      }
    } finally {
      if (mountedRef.current && loadSeqRef.current === seq) {
        setReloading(false);
      }
    }
  }, [course, load]);

  async function mark(card: TopicCard) {
    setChanging(card.key);
    setActionError('');
    setFeedbackNotice(null);
    try {
      await props.mark(course, card, card.stage !== 'mastered');
    } catch (error) {
      setActionError((error as Error).message);
    } finally {
      setChanging(null);
    }
  }

  async function submitCardFeedback(card: TopicCard, action: MemoryFeedbackAction) {
    setChanging(card.key);
    setActionError('');
    setFeedbackNotice(null);
    const req: MemoryFeedbackRequest = { course, topicKey: card.key, action };
    try {
      if (props.onFeedback) {
        await props.onFeedback(req);
      } else if (action === 'confirm_mastered') {
        await props.mark(course, card, true);
      } else {
        const res = await fetch('/api/study/memory/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(req),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({})) as { error?: string };
          throw new Error(data.error || '纠偏反馈提交失败，请重试。');
        }
      }
      if (action === 'dismiss_false_positive') {
        setDismissedKeys(previous => new Set([...previous, `${course}::${card.key}`]));
        setFeedbackNotice({ course, message: t('已收到，之后不再重点推荐「{0}」。', { 0: card.topic }) });
      } else if (action === 'confirm_mastered') {
        setFeedbackNotice({ course, message: t('已将「{0}」标记为已掌握。', { 0: card.topic }) });
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '纠偏反馈提交失败，请重试。');
    } finally {
      setChanging(null);
    }
  }

  function drillCard(card: TopicCard) {
    props.startReview(card);
  }

  function openPendingSignal(signal: PendingSignal) {
    if (props.onOpenPendingSignal) {
      props.onOpenPendingSignal(signal);
      return;
    }
    props.openSource({
      documentId: signal.docId,
      threadId: signal.threadId,
      file: signal.file,
      page: signal.page,
      question: signal.excerpt,
      askedAt: 0,
      detail: signal.excerpt,
      kind: 'gap',
    });
  }

  function toggleBandFilter(band: MasteryBand) {
    setFilter(current => (current === band ? 'all' : band));
  }

  const retryCap = run?.retryCap;
  const cards = view?.cards ?? EMPTY_CARDS;
  const diagnostics = useMemo(
    () => view?.diagnostics ?? computeProjectDiagnostics(cards, []),
    [view?.diagnostics, cards],
  );
  const pendingSignals = diagnostics.pendingSignals;

  const bandCounts: Record<MasteryBand, number> = {
    weak: diagnostics.weakCount,
    shaky: diagnostics.shakyCount,
    developing: diagnostics.developingCount,
    mastered: diagnostics.masteredCount,
  };
  const masteryPct = cards.length > 0 ? Math.round((bandCounts.mastered / cards.length) * 100) : 0;
  const ringCircumference = 100.53;
  const ringFilled = Math.round((masteryPct / 100) * ringCircumference * 100) / 100;

  const priorityCard = useMemo(() => {
    const top = diagnostics.topWeaknesses.find(item => !dismissedKeys.has(`${course}::${item.topicKey}`));
    if (!top) return null;
    return cards.find(card => card.key === top.topicKey) ?? null;
  }, [diagnostics.topWeaknesses, cards, dismissedKeys, course]);

  const phrase = search.trim().toLowerCase();
  const visible = useMemo(() => {
    const filtered = cards.filter(card => {
      const diag = diagnosticsFor(card);
      if (filter !== 'all' && diag.band !== filter) return false;
      if (!phrase) return true;
      return [
        card.topic,
        diag.latestMisconception ?? '',
        diag.latestErrorType ? errorTypeLabels[diag.latestErrorType] : '',
        ...card.evidence.flatMap(source => [source.detail, source.file, source.question, source.misconception ?? '']),
      ].some(text => text.toLowerCase().includes(phrase));
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'recent') {
        return (b.evidence[0]?.askedAt ?? 0) - (a.evidence[0]?.askedAt ?? 0);
      }
      const da = diagnosticsFor(a);
      const db = diagnosticsFor(b);
      const bandRank: Record<MasteryBand, number> = { weak: 0, shaky: 1, developing: 2, mastered: 3 };
      return (bandRank[da.band] - bandRank[db.band])
        || (db.weaknessScore - da.weaknessScore)
        || (db.gapCount - da.gapCount)
        || ((b.evidence[0]?.askedAt ?? 0) - (a.evidence[0]?.askedAt ?? 0));
    });
  }, [cards, filter, phrase, sortBy]);

  // Show Priority Weakness Callout under default weakness sort with no active search query,
  // and skip rendering that exact same card a second time immediately underneath it.
  const showPriorityCallout = !!priorityCard
    && !phrase
    && sortBy === 'weakness'
    && (filter === 'all' || filter === diagnosticsFor(priorityCard).band);
  const listCards = useMemo(
    () => (showPriorityCallout && priorityCard ? visible.filter(card => card.key !== priorityCard.key) : visible),
    [showPriorityCallout, priorityCard, visible],
  );

  const autoToggleLabel = t('自动追踪学习薄弱点');

  const syncTone = loadError || run?.error
    ? 'error'
    : run?.loading
      ? 'syncing'
      : run?.busy || run?.pausedHidden
        ? 'pending'
        : automatic
          ? (view?.remaining ? 'syncing' : 'active')
          : (view?.remaining ? 'pending' : 'idle');

  const syncLabel = run?.loading
    ? t('正在整理问答…')
    : run?.busy
      ? t('这个项目正在整理中…')
      : run?.error
        ? t('自动整理暂停')
        : run?.pausedHidden
          ? t('后台已暂停')
          : automatic
            ? (view?.remaining
              ? t('自动整理 · {0} 轮待同步', { 0: view.remaining })
              : view
                ? t('自动记忆 · 已同步 {0} 轮', { 0: view.indexed })
                : t('自动整理'))
            : (view?.remaining
              ? t('{0} 轮待整理', { 0: view.remaining })
              : t('手动整理'));

  const insightByTopic = useMemo(() => {
    const map = new Map<string, TodayReviewItem>();
    if (!insights) return map;
    for (const item of [...(insights.todayQueue ?? []), ...(insights.extraRecommended ?? [])]) {
      if (item.course === course && !map.has(item.topicKey)) {
        map.set(item.topicKey, item);
      }
    }
    return map;
  }, [insights, course]);

  const drawerScopeState = useMemo(() => {
    const activeCards = cards.filter(card => !dismissedKeys.has(`${course}::${card.key}`));
    if (!compactDrawer || drawerScope !== 'page' || !focusDocId) {
      return { cards: activeCards, isPageFallback: false };
    }
    const pageMatches = activeCards.filter(card =>
      card.evidence.some(
        ev => ev.documentId === focusDocId && (!focusPage || ev.page === focusPage || ev.pages?.includes(focusPage)),
      ),
    );
    if (pageMatches.length > 0) {
      return { cards: pageMatches, isPageFallback: false };
    }
    return { cards: activeCards, isPageFallback: activeCards.length > 0 };
  }, [cards, dismissedKeys, course, compactDrawer, drawerScope, focusDocId, focusPage]);

  if (compactDrawer && !expandedFull) {
    const sortedStoryCards = [...drawerScopeState.cards].sort((a, b) => {
      const da = diagnosticsFor(a);
      const db = diagnosticsFor(b);
      const rank: Record<MasteryBand, number> = { weak: 0, shaky: 1, developing: 2, mastered: 3 };
      return (rank[da.band] - rank[db.band]) || (db.weaknessScore - da.weaknessScore);
    });
    const focusStory = sortedStoryCards[0] ?? null;
    const restStories = sortedStoryCards.slice(1);
    const activeGapCount = sortedStoryCards.filter(c => {
      const band = diagnosticsFor(c).band;
      return band === 'weak' || band === 'shaky';
    }).length;
    const statusDotTone = activeGapCount > 0 ? 'warm' : sortedStoryCards.length > 0 ? 'aurora' : 'moon';

    const renderStoryBody = (card: TopicCard, expanded: boolean, nested = false) => {
      const diag = diagnosticsFor(card);
      const focus = focusEvidence(card);
      const basis = buildDiagnosticBasis(card, diag, t, locale);
      const matchedInsight = insightByTopic.get(card.key);
      const warmthPct = Math.max(
        6,
        Math.min(100, Math.round(matchedInsight?.retrievabilityPct ?? diag.retrievability ?? diag.masteryScore)),
      );
      const warmthTone = bandTone(diag.band);
      const summaryCopy = matchedInsight?.humanSummary || diag.latestMisconception || focus?.detail || '';

      return (
        <article
          className={`pm-story-card${expanded ? ' is-focus' : ''}${nested ? ' is-nested' : ''}`}
          data-band={diag.band}
          key={card.key}
        >
          {!nested && (
            <div className="pm-story-head">
              <span className="pm-story-dot" data-tone={warmthTone} aria-hidden="true" />
              <h3 className="pm-story-topic">{card.topic}</h3>
              <span className="pm-story-stat">{formatGapSummaryLabel(diag.gapCount, t)}</span>
            </div>
          )}

          {matchedInsight?.rootCause && (
            <div className="pm-root-chain" aria-label={t('先修根因')}>
              <svg className="pm-root-svg" width="16" height="44" viewBox="0 0 16 44" aria-hidden="true">
                <circle className="pm-root-node is-origin" cx="8" cy="7" r="4" />
                <line className="pm-root-line" x1="8" y1="12" x2="8" y2="32" pathLength={1} />
                <circle className="pm-root-node is-target" cx="8" cy="37" r="4" />
              </svg>
              <div className="pm-root-copy">
                <div className="pm-root-origin">
                  <GitBranch size={12} aria-hidden="true" />
                  <strong>{t('先修根因')}：</strong>
                  <span>{matchedInsight.rootCause.topic}</span>
                </div>
                <p
                  className="pm-root-reason pm-rich-text"
                  dangerouslySetInnerHTML={{ __html: renderInlineRichHtml(matchedInsight.rootCause.reason) }}
                />
              </div>
            </div>
          )}

          {summaryCopy && (
            <p
              className="pm-story-summary pm-rich-text"
              dangerouslySetInnerHTML={{ __html: renderInlineRichHtml(summaryCopy) }}
            />
          )}

          <div className="pm-warmth">
            <div className="pm-warmth-meta">
              <span className="pm-warmth-label">{t('记忆保鲜度 {0}%', { 0: warmthPct })}</span>
            </div>
            <div
              className="pm-warmth-bar"
              role="meter"
              aria-label={t('记忆保鲜度 {0}%', { 0: warmthPct })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={warmthPct}
            >
              <span
                className="pm-warmth-fill"
                data-tone={warmthTone}
                style={{ transform: `scaleX(${(warmthPct / 100).toFixed(3)})` }}
              />
            </div>
          </div>

          <div className="pm-story-actions">
            <button type="button" className="memory-drill-primary" onClick={() => drillCard(card)}>
              <Zap size={14} aria-hidden="true" />
              {t('针对性巩固')}
            </button>
            <StoryOverflowMenu
              focus={focus}
              locale={locale}
              changing={changing}
              openSource={props.openSource}
              onConfirmMastered={() => { void submitCardFeedback(card, 'confirm_mastered'); }}
              onDismissFalsePositive={() => { void submitCardFeedback(card, 'dismiss_false_positive'); }}
            />
          </div>

          {basis && (
            <StoryWhyDisclosure
              basis={basis}
              evidence={card.evidence}
              openSource={props.openSource}
            />
          )}
        </article>
      );
    };

    return (
      <div className="memory-list project-memory pm-drawer-story" data-compact-drawer="true">
        <header className="pm-drawer-strip">
          <div className="pm-drawer-identity">
            <span className="pm-story-dot" data-tone={statusDotTone} aria-hidden="true" />
            <span className="pm-drawer-status">
              {activeGapCount > 0
                ? t('{0} 项待复习', { 0: activeGapCount })
                : sortedStoryCards.length > 0
                  ? t('{0} / {1} 已掌握', { 0: bandCounts.mastered, 1: cards.length })
                  : t('项目记忆')}
            </span>
          </div>
          {focusDocId && (
            <SpringLayoutGroup id={scopeGroupId}>
              <div className="pm-drawer-scope has-spring-pill" role="group" aria-label={t('记忆范围')}>
                <button
                  type="button"
                  aria-pressed={drawerScope === 'page'}
                  onClick={() => setDrawerScope('page')}
                >
                  {drawerScope === 'page' && (
                    <SpringPill layoutId={`${scopeGroupId}-pill`} className="pm-drawer-scope-pill" />
                  )}
                  <span className="pm-drawer-scope-label">{t('本页关联')}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={drawerScope === 'course'}
                  onClick={() => setDrawerScope('course')}
                >
                  {drawerScope === 'course' && (
                    <SpringPill layoutId={`${scopeGroupId}-pill`} className="pm-drawer-scope-pill" />
                  )}
                  <span className="pm-drawer-scope-label">{t('本课薄弱总览')}</span>
                </button>
              </div>
            </SpringLayoutGroup>
          )}
        </header>

        {drawerScopeState.isPageFallback && (
          <p className="pm-drawer-fallback-note" role="status">
            {locale === 'en'
              ? 'No linked topics on this page yet — showing course overview.'
              : '本页暂无关联主题，已展示本课薄弱总览。'}
          </p>
        )}

        {run?.loading && <div className="pw-light-rail" role="progressbar" aria-label={t('正在整理问答…')} />}

        {(loadError || run?.error || activeFeedbackNotice || actionError) && (
          <div className="memory-feedback" aria-live="polite">
            {loadError && (
              <>
                <span role="alert">{t(loadError)}</span>
                <button type="button" className="text-button" disabled={reloading} onClick={() => void handleReload()}>
                  {t('重新加载')}
                </button>
              </>
            )}
            {!loadError && run?.error && <span role="alert">{t(run.error)}</span>}
            {activeFeedbackNotice && <span className="memory-feedback-ok" role="status">{activeFeedbackNotice}</span>}
            {actionError && <span role="alert">{t(actionError)}</span>}
          </div>
        )}

        {focusStory ? (
          <>
            {renderStoryBody(focusStory, true)}
            {restStories.length > 0 && (
              <div className="pm-story-rest">
                {restStories.map(card => {
                  const diag = diagnosticsFor(card);
                  const dotTone = bandTone(diag.band);
                  return (
                    <StoryPillDisclosure
                      key={card.key}
                      topic={card.topic}
                      dotTone={dotTone}
                      statLabel={formatGapSummaryLabel(diag.gapCount, t)}
                    >
                      {renderStoryBody(card, false, true)}
                    </StoryPillDisclosure>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <p className="empty-memory">{t('完成一轮课件问答后，学习线索会整理到这里。')}</p>
        )}

        {view && view.remaining > 0 && !automatic && canAnalyze && (
          <footer className="pm-drawer-consent">
            <span>
              {locale === 'en' && view.remaining === 1
                ? '1 new round ready for deep synthesis'
                : t('{0} 轮新问答可深度归纳', { 0: view.remaining })}
            </span>
            <button
              type="button"
              className="text-button"
              disabled={!!run?.loading}
              onClick={() => analyze(course)}
            >
              {t('手动整理')}
            </button>
          </footer>
        )}

        <footer className="pm-drawer-consent">
          <button
            type="button"
            className="text-button"
            onClick={() => setExpandedFull(true)}
          >
            {t('查看完整项目记忆')}
          </button>
        </footer>
      </div>
    );
  }

  return (
    <div className="memory-list project-memory">
      {compactDrawer && (
        <div className="memory-feedback">
          <button type="button" className="text-button" onClick={() => setExpandedFull(false)}>
            {t('返回精简视图')}
          </button>
        </div>
      )}
      <header className="memory-header" data-loading={run?.loading ? 'true' : undefined}>
        <div className="memory-control">
          <label className="memory-project-select">
            <span>{t('项目 ')}</span>
            <select value={course} onChange={e => props.changeCourse(e.target.value)}>
              {props.courses.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>

          <details className="memory-sync-pill" data-tone={syncTone}>
            <summary aria-label={t('自动记忆同步设置')}>
              <span className="memory-sync-dot" aria-hidden="true" />
              <span className="memory-sync-text">{syncLabel}</span>
              <ChevronDown size={13} aria-hidden="true" />
            </summary>
            <div className="memory-sync-popover">
              <div className="memory-popover-lead">
                <strong>
                  {view && view.remaining > 0
                    ? t('{0} 轮新问答待诊断', { 0: view.remaining })
                    : view
                      ? t('已诊断 {0} 轮问答', { 0: view.indexed })
                      : t('自动追踪学习薄弱点')}
                </strong>
                <span>{t('提取易错点与卡点，并生成针对性自测')}</span>
              </div>

              <label className="memory-auto-toggle">
                <input
                  type="checkbox"
                  checked={automatic}
                  disabled={!automatic && !props.canEnableAutomatic}
                  aria-describedby="memory-pricing"
                  onChange={props.toggleAutomatic}
                />
                <span>{autoToggleLabel}</span>
              </label>

              {props.retryQuote && (
                <button type="button" className="text-button memory-retry-quote" onClick={props.retryQuote}>
                  {t('刷新状态')}
                </button>
              )}

              <div className="memory-popover-actions">
                <button
                  type="button"
                  className="memory-action-chip"
                  disabled={!canAnalyze || !!run?.loading || !view?.remaining}
                  onClick={() => analyze(course)}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  {t('立即整理')}
                </button>
                <button
                  type="button"
                  className="memory-action-chip"
                  disabled={reloading}
                  onClick={() => void handleReload()}
                >
                  {reloading ? t('正在重新加载…') : t('重新加载')}
                </button>
              </div>

              <details className="memory-pricing-details" id="memory-pricing">
                <summary>
                  <HelpCircle size={12} aria-hidden="true" />
                  <span>{t('额度与模型说明')}</span>
                </summary>
                <div className="memory-pricing-note">
                  <span>{t(props.priceLabel)} {props.site && t(props.automaticPriceLabel)}</span>
                </div>
              </details>
            </div>
          </details>
        </div>
        {run?.loading && <div className="memory-progress-bar" role="progressbar" aria-label={t('正在整理问答…')} />}
      </header>

      <div className="memory-feedback" aria-live="polite">
        {loadError ? (
          <>
            <span role="alert">{t(loadError)}</span>
            <button type="button" className="text-button" disabled={reloading} onClick={() => void handleReload()}>{t('重新加载')}</button>
          </>
        ) : run?.error ? (
          <>
            <span role="alert">
              {t(run.error)}
            </span>
            <button
              type="button"
              className="text-button"
              disabled={!canAnalyze && retryCap === undefined}
              onClick={() => analyze(course)}
            >
              {t('重试')}
            </button>
          </>
        ) : !view ? (
          <span>{t('正在读取记忆…')}</span>
        ) : view.remaining > 0 && !automatic ? (
          <>
            <span>{t('{0} 轮新问答待诊断', { 0: view.remaining })}</span>
            <button type="button" disabled={!canAnalyze || !!run?.loading} className="memory-inline-cta" onClick={() => analyze(course)}>
              {t('立即整理')}
            </button>
          </>
        ) : cards.length > 0 ? (
          <span>{t('{0} 个主题 · 来自 {1} 轮已整理问答', { 0: cards.length, 1: view.indexed })}</span>
        ) : null}
        {activeFeedbackNotice && <span className="memory-feedback-ok" role="status">{activeFeedbackNotice}</span>}
        {actionError && <span role="alert">{t(actionError)}</span>}
      </div>

      {cards.length > 0 && (
        <section className="memory-mastery-strip" aria-label={t('掌握度概览')}>
          <div className="memory-mastery-head">
            <div className="memory-mastery-identity">
              <div className="memory-mastery-ring" aria-hidden="true">
                <svg viewBox="0 0 40 40" width="38" height="38">
                  <circle className="memory-ring-track" cx="20" cy="20" r="16" />
                  <circle
                    className="memory-ring-fill"
                    cx="20"
                    cy="20"
                    r="16"
                    strokeDasharray={`${ringFilled} ${ringCircumference}`}
                  />
                </svg>
                <span>{masteryPct}%</span>
              </div>
              <div className="memory-mastery-copy">
                <span className="memory-mastery-title">{t('掌握度概览')}</span>
                <span className="memory-mastery-ratio">
                  {t('{0} / {1} 已掌握', { 0: bandCounts.mastered, 1: cards.length })}
                </span>
              </div>
            </div>
            <div className="memory-mastery-meta">
              {diagnostics.dueCount > 0 && (
                <span className="memory-due-pill">
                  <Clock size={12} aria-hidden="true" />
                  {t('{0} 项待复习', { 0: diagnostics.dueCount })}
                </span>
              )}
            </div>
          </div>

          <div className="memory-band-bar" role="group" aria-label={t('按掌握程度筛选')}>
            {BANDS.map(band => {
              const count = bandCounts[band];
              if (count <= 0) return null;
              const pct = (count / cards.length) * 100;
              return (
                <button
                  key={band}
                  type="button"
                  className="memory-band-segment"
                  data-band={band}
                  aria-pressed={filter === band}
                  style={{ width: `${pct}%` }}
                  title={`${t(bandLabels[band])} ${count}`}
                  aria-label={t('筛选{0}：{1} 个主题', { 0: t(bandLabels[band]), 1: count })}
                  onClick={() => toggleBandFilter(band)}
                />
              );
            })}
          </div>

          <div className="memory-band-legend" role="group" aria-label={t('学习阶段')}>
            <button
              type="button"
              className="memory-legend-item"
              data-band="all"
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              <span>{t('全部')}</span>
              <small>{cards.length}</small>
            </button>
            {BANDS.map(band => (
              <button
                key={band}
                type="button"
                className="memory-legend-item"
                data-band={band}
                aria-pressed={filter === band}
                onClick={() => toggleBandFilter(band)}
              >
                <span className="memory-legend-dot" aria-hidden="true" />
                <span>{t(bandLabels[band])}</span>
                <small>{bandCounts[band]}</small>
              </button>
            ))}
          </div>
        </section>
      )}

      {showPriorityCallout && priorityCard && (() => {
        const diag = diagnosticsFor(priorityCard);
        const focus = focusEvidence(priorityCard);
        const basis = buildDiagnosticBasis(priorityCard, diag, t, locale);
        return (
          <section className="memory-priority-callout" data-band={diag.band} aria-label={t('建议优先攻克')}>
            <div className="memory-priority-eyebrow">
              <span className="memory-priority-tag">
                <Target size={13} aria-hidden="true" />
                {t('建议优先攻克')}
              </span>
              <span className="memory-priority-stat">{formatGapSummaryLabel(diag.gapCount, t)}</span>
              {diag.latestErrorType && (
                <span className="memory-error-badge">{t(errorTypeLabels[diag.latestErrorType])}</span>
              )}
              <span className="memory-priority-evidence">
                {t('{0} 条实证', { 0: priorityCard.count })}
              </span>
            </div>
            <h3 className="memory-priority-topic">{priorityCard.topic}</h3>
            <div className="memory-priority-detail">
              <span className="memory-diagnosis-kicker">
                {diag.latestMisconception ? t('核心误区') : t('核心卡点')}
              </span>
              <p>{diag.latestMisconception ?? focus.detail}</p>
              {basis && (
                <p className="memory-diagnostic-basis">
                  <strong>{t('诊断依据')}：</strong>{basis}
                </p>
              )}
            </div>
            <div className="memory-priority-actions">
              <button type="button" className="memory-drill-primary" onClick={() => drillCard(priorityCard)}>
                <Zap size={14} aria-hidden="true" />
                {t('针对性巩固')}
              </button>
              <button type="button" className="memory-action-chip" onClick={() => props.openSource(focus)}>
                <BookOpen size={14} aria-hidden="true" />
                {t('回看原文')} · {evidencePageLabel(focus, locale)}
              </button>
              <button
                type="button"
                className="memory-action-chip"
                disabled={changing !== null}
                onClick={() => void submitCardFeedback(priorityCard, 'confirm_mastered')}
              >
                <CircleCheck size={14} aria-hidden="true" />
                {t('我已经会了')}
              </button>
              <button
                type="button"
                className="memory-action-chip"
                disabled={changing !== null}
                onClick={() => void submitCardFeedback(priorityCard, 'dismiss_false_positive')}
              >
                <Flag size={13} aria-hidden="true" />
                {t('判断有误')}
              </button>
            </div>
          </section>
        );
      })()}

      {pendingSignals.length > 0 && (
        <section className="memory-pending-signals" aria-label={t('实时发现的学习卡点')}>
          <div className="memory-pending-head">
            <span className="memory-pending-title">
              <AlertTriangle size={14} aria-hidden="true" />
              {t('实时发现的学习卡点')}
              <small>{pendingSignals.length}</small>
            </span>
            {!run?.loading && canAnalyze && (
              <button type="button" className="text-button" onClick={() => analyze(course)}>
                {t('立即整理')}
              </button>
            )}
          </div>
          <ul className="memory-pending-list">
            {pendingSignals.map(signal => (
              <li key={signal.threadId} className="memory-pending-item">
                <div className="memory-pending-meta">
                  <span className="memory-signal-badge" data-reason={signal.reason}>
                    {signal.reason === 'difficulty_cue' ? t('表达困惑') : t('反复追问')}
                  </span>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => openPendingSignal(signal)}
                  >
                    {signal.file} · {t('第 {0} 页', { 0: signal.page })}
                  </button>
                </div>
                <p className="memory-pending-excerpt">{signal.excerpt}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {cards.length > 0 && (
        <div className="memory-toolbar">
          <input
            className="memory-search"
            type="search"
            placeholder={t('搜索主题、问题或讲义')}
            aria-label={t('搜索项目记忆')}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <div className="memory-sort" role="group" aria-label={t('排序方式')}>
            <button type="button" aria-pressed={sortBy === 'weakness'} onClick={() => setSortBy('weakness')}>
              {t('薄弱优先')}
            </button>
            <button type="button" aria-pressed={sortBy === 'recent'} onClick={() => setSortBy('recent')}>
              {t('最近更新')}
            </button>
          </div>
        </div>
      )}

      {view && cards.length === 0 && !view.remaining && pendingSignals.length === 0 && (
        <p className="empty-memory">{t('完成一轮课件问答后，学习线索会整理到这里。')}</p>
      )}
      {cards.length > 0 && visible.length === 0 && (
        <p className="empty-memory">{t('没有匹配的主题。')}</p>
      )}

      {listCards.length > 0 && (
        <section className="memory-stage" aria-label={t('知识诊断卡片')}>
          {listCards.map(card => {
            const diag = diagnosticsFor(card);
            const focus = focusEvidence(card);
            const basis = buildDiagnosticBasis(card, diag, t, locale);
            const isDismissed = dismissedKeys.has(`${course}::${card.key}`);
            const BandIcon = bandIcons[diag.band];
            const showMisconception = !!diag.latestMisconception;
            const detailDistinct = !showMisconception || diag.latestMisconception !== focus.detail;

            return (
              <article
                className="learning-card"
                data-stage={card.stage}
                data-band={diag.band}
                key={card.key}
              >
                <div className="learning-card-meta">
                  <span className="memory-stage-label" data-band={diag.band}>
                    <BandIcon size={13} aria-hidden="true" />
                    {t(bandLabels[diag.band])}
                  </span>
                  {diag.latestErrorType && (
                    <span className="memory-error-badge">{t(errorTypeLabels[diag.latestErrorType])}</span>
                  )}
                  <span className={`memory-evidence-pill${diag.gapCount >= 2 ? ' is-recurring' : ''}`}>
                    {diag.gapCount > 0
                      ? t('累计 {0} 次卡点 · {1} 条实证', { 0: diag.gapCount, 1: card.count })
                      : t('{0} 条实证', { 0: card.count })}
                  </span>
                  {diag.dueForReview && diag.band !== 'mastered' && (
                    <span className="memory-due-tag">
                      <Clock size={11} aria-hidden="true" />
                      {t('建议复习')}
                    </span>
                  )}
                </div>

                <h3>{card.topic}</h3>

                <div className="memory-diagnosis" data-kind={focus.kind}>
                  {showMisconception && (
                    <div className="memory-diagnosis-row">
                      <span className="memory-diagnosis-kicker">{t('核心误区')}</span>
                      <p>{diag.latestMisconception}</p>
                    </div>
                  )}
                  {detailDistinct && (
                    <div className="memory-diagnosis-row">
                      <span className="memory-diagnosis-kicker">
                        {focus.kind === 'gap' ? t('核心卡点') : focus.kind === 'progress' ? t('当前进展') : t('学习线索')}
                      </span>
                      <p>{focus.detail}</p>
                    </div>
                  )}
                  {basis && (
                    <div className="memory-diagnosis-row">
                      <span className="memory-diagnosis-kicker">{t('诊断依据')}</span>
                      <p className="memory-diagnostic-basis">{basis}</p>
                    </div>
                  )}
                </div>

                <SourceList evidence={card.evidence} openSource={props.openSource} />

                <details className="learning-evidence">
                  <summary>{t('提问记录{0}', { 0: card.count > 1 ? ' · ' + card.count : '' })}</summary>
                  <div className="learning-evidence-list memory-timeline">
                    {card.evidence.map((source, i) => {
                      const dateStr = formatEvidenceDate(source.askedAt, locale);
                      return (
                        <div className="learning-evidence-item memory-timeline-item" data-kind={source.kind} key={`${source.threadId}-${i}`}>
                          <div className="memory-timeline-head">
                            <span className="memory-kind-badge" data-kind={source.kind}>
                              {t(kindLabels[source.kind])}
                            </span>
                            {source.errorType && (
                              <span className="memory-timeline-error">{t(errorTypeLabels[source.errorType])}</span>
                            )}
                            {dateStr && <time className="memory-timeline-date">{dateStr}</time>}
                          </div>
                          <p className="memory-timeline-question">{source.question}</p>
                          {source.detail && <p className="memory-timeline-detail">{source.detail}</p>}
                          <button type="button" className="text-button" onClick={() => props.openSource(source)}>
                            {source.file} · {evidencePageLabel(source, locale)}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </details>

                <div className="learning-actions">
                  {card.stage !== 'mastered' && (
                    <>
                      <button type="button" className="memory-drill-btn" onClick={() => drillCard(card)}>
                        <Zap size={13} aria-hidden="true" />
                        {t('针对性巩固')}
                      </button>
                      <button type="button" className="text-button" onClick={() => props.openSource(focus)}>
                        {t('回看原文')}
                      </button>
                      {!isDismissed && (
                        <button
                          type="button"
                          className="text-button memory-dismiss-btn"
                          disabled={changing !== null}
                          onClick={() => void submitCardFeedback(card, 'dismiss_false_positive')}
                        >
                          {t('判断有误')}
                        </button>
                      )}
                    </>
                  )}
                  <button
                    className="memory-status"
                    type="button"
                    aria-pressed={card.stage === 'mastered'}
                    disabled={changing !== null}
                    onClick={() => void mark(card)}
                  >
                    {card.stage === 'mastered' ? t('撤销已掌握') : t('我已经会了')}
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
