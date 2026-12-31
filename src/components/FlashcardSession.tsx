'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { m, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Eye,
  Flame,
  Lightbulb,
  MessageSquareText,
  MoreHorizontal,
  NotebookPen,
  RotateCcw,
  Sparkles,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import {
  buildFlashcards,
  buildNoteLegacyIdMap,
  computeDailyReviewStats,
  dequeuePendingReviewEvents,
  emptyFlashcardStore,
  buildFlashcardSessionQueue,
  flashcardSessionLimit,
  flashcardMasteryTarget,
  flashcardStorageKey,
  indexFlashcardTopics,
  loadFlashcardStore,
  mergeRemoteSchedules,
  migrateLegacyFlashcardSchedules,
  persistFlashcardRating,
  previewNextIntervalLabel,
  saveFlashcardStore,
  selectChallengeCards,
  shouldIgnoreFlashcardSpaceKey,
  type CourseTopicCard,
  type FlashcardFilter,
  type FlashcardRating,
  type FlashcardRatingMode,
  type FlashcardStoreState,
  type PendingReviewEvent,
  type StudyFlashcard,
} from '../lib/flashcards-model';
import { getClientLogicalNow, subscribeClientClock } from '../lib/dev-clock';
import { FSRS_V5_ALGORITHM_VERSION, type FsrsCardSchedule } from '../lib/fsrs-ebbinghaus';
import type { HybridCardSchedule } from '../lib/v3-contract';
import type { FlashcardSessionV4Props, TopicMasteryDelta } from '../lib/v4-memory-contract';
import { bandLabels } from '../lib/learning-memory';
import type { StudyNote } from '../lib/notebook-model';
import type { ReviewDocument } from '../lib/review-model';
import { hasOpenModalDialog, isEditableEventTarget, isSingleKeyShortcutsDisabled, subscribeSingleKeyShortcuts } from '../lib/shortcuts-model';
import { SPRING_GENTLE, resolveMotionTransition } from '../lib/motion-tokens';
import { extractCleanTopic, isQuickAskTemplate, type StudyDoc } from '../lib/workspace-model';
import { stripPracticeWrapper } from '../lib/practice-draft';
import { parseWorkspaceRoute } from '../lib/workspace-route';
import { useLocale } from './LocaleProvider';
import MarkdownAnswer from './MarkdownAnswer';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import './flashcards.css';

export type FlashcardSessionProps = {
  accountKey?: string;
  disableSingleKeyShortcuts?: boolean;
  docs: readonly StudyDoc[];
  reviewDocs: readonly ReviewDocument[];
  notes: readonly StudyNote[];
  topicCards?: readonly CourseTopicCard[];
  topicCatalogLoaded?: boolean;
  active?: boolean;
  project?: string | null;
  onViewSource?: (doc: StudyDoc, page: number, threadId?: string, highlightId?: string) => void;
  onFeedbackError?: (message: string) => void;
  onOpenNote?: (noteId: string) => void;
  onPractice?: (doc: StudyDoc, threadId: string, round?: { page: number; question: string }) => void;
  onMarkTopicMastered?: (course: string, topicKey: string, mastered: boolean) => Promise<void>;
} & FlashcardSessionV4Props;

const endpoint = '/api/study/review/fsrs';
const RATING_MODE_STORAGE_KEY = 'pagewise:flashcards:rating-mode';
const fourTierGrades = [
  ['again', '忘记', 'Again'],
  ['hard', '吃力', 'Hard'],
  ['good', '良好', 'Good'],
  ['easy', '轻松', 'Easy'],
] as const;
const twoTierGrades = [
  ['again', '没记住', 'Forgot'],
  ['good', '记住了', 'Remembered'],
] as const;

type ReviewPostResponse = {
  now: number;
  schedule: FsrsCardSchedule;
  eventId?: string;
  deduplicated?: boolean;
  masteryDelta?: TopicMasteryDelta | null;
};

type SyncPostResponse = {
  now: number;
  processed: number;
  eventsProcessed?: number;
  eventsDeduplicated?: number;
  schedules?: FsrsCardSchedule[];
  masteryDeltas?: TopicMasteryDelta[];
};

async function postReview(data: unknown, suffix = '') {
  const response = await fetch(endpoint + suffix, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Review sync failed');
  return response;
}

function makeEventId(now: number): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt-${now}-${Math.random().toString(36).slice(2, 10)}`;
}

const EMPTY_TOPICS: readonly CourseTopicCard[] = [];
const NO_LEGACY_IDS = new Map<string, string>();
type MasteryTarget = NonNullable<ReturnType<typeof flashcardMasteryTarget>>;
type MasteryDeltaNotice = {
  delta: TopicMasteryDelta;
  scheduleNote: string;
};

function cardConceptLabel(card: StudyFlashcard): string {
  const rawTopic = card.topic?.trim();
  if (rawTopic && !isQuickAskTemplate(rawTopic)) return rawTopic;
  const unwrapped = stripPracticeWrapper(card.front);
  if (unwrapped && !isQuickAskTemplate(unwrapped)) return unwrapped;
  return extractCleanTopic(card.front, card.anchorExcerpt, card.back, card.page);
}

function formatMilestoneBadge(card: StudyFlashcard, locale: string): string {
  const storedRound = card.milestoneBadge.match(/(?:day|第)\s*(\d+)/i)?.[1];
  const round = storedRound ?? String(Math.max(1, card.schedule.ebbinghausStep || 1));
  return locale === 'en' ? `Day ${round}` : `第 ${round} 轮`;
}

export default function FlashcardSession(props: FlashcardSessionProps) {
  const { accountKey, project, cardLimit, budgetLimit, budgetMinutes, topicKeys } = props;
  const scope = JSON.stringify([accountKey, project, cardLimit, budgetLimit, budgetMinutes, topicKeys]);
  return <Session key={scope} {...props} />;
}

function Session({
  accountKey = '',
  docs,
  reviewDocs,
  notes,
  topicCards = EMPTY_TOPICS,
  topicCatalogLoaded = false,
  active = true,
  project = null,
  budgetLimit = null,
  budgetMinutes,
  cardLimit,
  topicKeys,
  onSessionComplete,
  disableSingleKeyShortcuts,
  onMasteryDelta,
  onViewSource,
  onOpenNote,
  onPractice,
  onMarkTopicMastered,
}: FlashcardSessionProps) {
  const { t, locale } = useLocale();
  const reduced = Boolean(useReducedMotion());
  const filterGroupId = useId();
  const cardTransition = resolveMotionTransition(SPRING_GENTLE, reduced);
  const [store, setStore] = useState<FlashcardStoreState>(() => emptyFlashcardStore());
  const [hydrated, setHydrated] = useState(false);
  const [filter, setFilter] = useState<FlashcardFilter>('due');
  const [ratingMode, setRatingMode] = useState<FlashcardRatingMode>('2-tier');
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const [hintId, setHintId] = useState<string | null>(null);
  const [sessionDoneIds, setSessionDoneIds] = useState<string[]>([]);
  const [requeueIds, setRequeueIds] = useState<string[]>([]);
  const [challengeIds, setChallengeIds] = useState<string[]>([]);
  const [frozenStepIds, setFrozenStepIds] = useState<readonly string[] | null>(null);
  const completed = useRef(false);
  const advanceRef = useRef<HTMLButtonElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const storedDisabled = useSyncExternalStore(subscribeSingleKeyShortcuts, isSingleKeyShortcutsDisabled, () => false);
  const shortcutsDisabled = disableSingleKeyShortcuts || storedDisabled;
  const [budgetExpanded, setBudgetExpanded] = useState(false);

  // In-place correction queue (accumulates all again/hard cards in this session — fixes UX P1-05)
  const [pendingCorrections, setPendingCorrections] = useState<StudyFlashcard[]>([]);
  const [activeCorrectionId, setActiveCorrectionId] = useState<string | null>(null);
  const [recordedCorrectionIds, setRecordedCorrectionIds] = useState<string[]>([]);
  const [recording, setRecording] = useState(false);
  const [correctionError, setCorrectionError] = useState<{ cardId: string; message: string } | null>(null);
  const [keyboardRatingPulse, setKeyboardRatingPulse] = useState<FlashcardRating | null>(null);
  const keyboardRatingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [latestDelta, setLatestDelta] = useState<MasteryDeltaNotice | null>(null);
  const [sessionStats, setSessionStats] = useState({ good: 0, hard: 0, again: 0, easy: 0 });
  const [clock, setClock] = useState(() => getClientLogicalNow());

  const [offline, setOffline] = useState(false);
  const [ratingPending, setRatingPending] = useState(false);
  const ratingInFlight = useRef(false);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const pendingWrites = useRef(Promise.resolve());
  const accountScope = useRef<AbortSignal | null>(null);
  const masteryInFlight = useRef(new Set<string>());
  const revealBtnRef = useRef<HTMLButtonElement>(null);
  const firstRateBtnRef = useRef<HTMLButtonElement>(null);
  const summaryActionRef = useRef<HTMLButtonElement>(null);
  const filterGroupRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<'rate' | 'next' | null>(null);
  const onMasteryDeltaRef = useRef(onMasteryDelta);
  useEffect(() => {
    onMasteryDeltaRef.current = onMasteryDelta;
  }, [onMasteryDelta]);
  const [masteryFailures, setMasteryFailures] = useState<ReadonlyMap<string, MasteryTarget>>(() => new Map());

  const triggerKeyboardRatingPulse = useCallback((rating: FlashcardRating) => {
    setKeyboardRatingPulse(rating);
    if (keyboardRatingTimerRef.current) clearTimeout(keyboardRatingTimerRef.current);
    keyboardRatingTimerRef.current = setTimeout(() => {
      setKeyboardRatingPulse(null);
      keyboardRatingTimerRef.current = null;
    }, 120);
  }, []);

  useEffect(() => () => {
    if (keyboardRatingTimerRef.current) clearTimeout(keyboardRatingTimerRef.current);
  }, []);

  const emitMasteryDelta = useCallback((
    delta: TopicMasteryDelta | null | undefined,
    scheduleNote: string,
  ) => {
    if (!delta) return;
    setLatestDelta({ delta, scheduleNote });
    onMasteryDeltaRef.current?.(delta);
  }, []);

  useEffect(() => {
    try {
      const savedMode = typeof localStorage !== 'undefined' ? localStorage.getItem(RATING_MODE_STORAGE_KEY) : null;
      if (savedMode === '2-tier' || savedMode === '4-tier') {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate client-only rating mode preference after mount.
        setRatingMode(savedMode);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleRatingMode = useCallback((nextMode: FlashcardRatingMode) => {
    setRatingMode(nextMode);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(RATING_MODE_STORAGE_KEY, nextMode);
      }
    } catch {
      // Ignore storage write errors
    }
  }, []);

  useEffect(() => {
    const key = flashcardStorageKey(accountKey);
    function refresh(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return;
      const now = getClientLogicalNow();
      setStore(loadFlashcardStore(accountKey, now));
      setClock(now);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate client-only localStorage review schedules after mount.
    setStore(loadFlashcardStore(accountKey));
    setHydrated(true);
    setClock(getClientLogicalNow());
    const controller = new AbortController();
    accountScope.current = controller.signal;

    async function hydrate() {
      try {
        const local = loadFlashcardStore(accountKey);
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Review sync failed');
        const { schedules }: { schedules: HybridCardSchedule[] } = await response.json();
        if (controller.signal.aborted) return;
        const remote = new Map(schedules.map(s => [s.cardId, s]));
        setStore(current => mergeRemoteSchedules(current, schedules));

        const pendingSchedules = Object.values(local.schedules).filter(s => {
          const server = remote.get(s.cardId);
          return !server || server.reps < s.reps;
        });
        const pendingEvents = local.pendingEvents ?? [];

        if (pendingSchedules.length || pendingEvents.length) {
          const syncedEventIds: string[] = [];
          const mergedServerSchedules: FsrsCardSchedule[] = [];
          const chunkCount = Math.max(
            Math.ceil(pendingSchedules.length / 100),
            Math.ceil(pendingEvents.length / 100),
          );
          for (let i = 0; i < chunkCount && !controller.signal.aborted; i += 1) {
            const schedChunk = pendingSchedules.slice(i * 100, (i + 1) * 100);
            const eventChunk = pendingEvents.slice(i * 100, (i + 1) * 100);
            const syncRes = await postReview({ schedules: schedChunk, events: eventChunk }, '/sync');
            const payload = await syncRes.json() as SyncPostResponse;
            if (controller.signal.aborted) return;
            for (const ev of eventChunk) syncedEventIds.push(ev.eventId);
            if (payload.schedules?.length) mergedServerSchedules.push(...payload.schedules);
            if (payload.masteryDeltas?.length) {
              for (const delta of payload.masteryDeltas) {
                emitMasteryDelta(
                  delta,
                  locale === 'en' ? 'The next review schedule was updated.' : '下次复习安排已更新。',
                );
              }
            }
          }
          if (!controller.signal.aborted && (syncedEventIds.length || mergedServerSchedules.length)) {
            setStore(current => {
              let next = dequeuePendingReviewEvents(current, syncedEventIds);
              if (mergedServerSchedules.length) next = mergeRemoteSchedules(next, mergedServerSchedules);
              saveFlashcardStore(accountKey, next);
              return next;
            });
          }
        }
        if (!controller.signal.aborted) setOffline(false);
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      }
    }
    void hydrate();
    window.addEventListener('online', hydrate);
    window.addEventListener('storage', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('online', hydrate);
      window.removeEventListener('storage', refresh);
    };
  }, [accountKey, emitMasteryDelta, locale]);

  const topicIndex = useMemo(() => indexFlashcardTopics(topicCards, clock), [topicCards, clock]);
  const noteLegacyIds = useMemo(() => buildNoteLegacyIdMap(notes, store.schedules), [notes, store.schedules]);
  const legacyIds = useMemo(() => {
    const combined = new Map<string, string>(topicCatalogLoaded ? topicIndex.legacyIds : NO_LEGACY_IDS);
    for (const [legacyId, targetId] of noteLegacyIds) combined.set(legacyId, targetId);
    return combined;
  }, [topicCatalogLoaded, topicIndex.legacyIds, noteLegacyIds]);

  const sessionStore = useMemo(() => migrateLegacyFlashcardSchedules(store, legacyIds), [store, legacyIds]);
  const allCards = useMemo(
    () => buildFlashcards({ reviewDocs, notes, topicIndex, topicKeys, store: sessionStore, project, locale, now: clock }),
    [reviewDocs, notes, topicIndex, topicKeys, sessionStore, project, locale, clock],
  );

  const dailyStats = useMemo(
    () => computeDailyReviewStats(allCards, sessionStore, clock),
    [allCards, sessionStore, clock],
  );

  const activeBudget = filter === 'due' && !budgetExpanded && !challengeIds.length
    ? flashcardSessionLimit({ cardLimit, budgetLimit, budgetMinutes })
    : null;
  const session = useMemo(() => buildFlashcardSessionQueue(
    allCards, filter, activeBudget, challengeIds.length ? challengeIds : frozenStepIds, sessionDoneIds, requeueIds,
  ), [allCards, filter, activeBudget, challengeIds, frozenStepIds, sessionDoneIds, requeueIds]);
  const { queue, budgetOverflowCount } = session;
  // Wait for local schedule hydration and the first available cards (catalog may load later).
  if (active && hydrated && activeBudget !== null && !frozenStepIds && session.frozenStepIds?.length) {
    setFrozenStepIds(session.frozenStepIds);
  }

  const activeCorrection = pendingCorrections.find(item => item.id === activeCorrectionId);
  const currentCard = activeCorrection ?? queue[0] ?? null;
  const revealed = !activeCorrection && currentCard?.id === revealedId;
  const disabled = !hydrated || ratingPending;
  useEffect(() => {
    if (!active || disabled || currentCard || !sessionDoneIds.length || completed.current) return;
    completed.current = true;
    onSessionComplete?.();
  }, [active, disabled, currentCard, sessionDoneIds, onSessionComplete]);

  const activeGrades = ratingMode === '2-tier' ? twoTierGrades : fourTierGrades;

  const syncMastery = useCallback(async ({ course, topicKey }: MasteryTarget) => {
    const key = `${course}::${topicKey}`;
    if (!onMarkTopicMastered || masteryInFlight.current.has(key)) return;
    masteryInFlight.current.add(key);
    setMasteryFailures(previous => {
      if (!previous.has(key)) return previous;
      const next = new Map(previous);
      next.delete(key);
      return next;
    });
    try {
      await onMarkTopicMastered(course, topicKey, true);
    } catch {
      setMasteryFailures(previous => new Map(previous).set(key, { course, topicKey }));
    } finally {
      masteryInFlight.current.delete(key);
    }
  }, [onMarkTopicMastered]);

  const revealCurrentCard = useCallback(() => {
    if (!currentCard || disabled) return;
    pendingFocusRef.current = 'rate';
    window.dispatchEvent(new CustomEvent('pagewise:study-activity', {
      detail: { activity: 'flashcard_flip', docId: currentCard.docId, page: currentCard.page },
    }));
    setRevealedId(currentCard.id);
  }, [currentCard, disabled]);

  const rateCard = useCallback(async (rating: FlashcardRating) => {
    if (!active || disabled || !currentCard || ratingInFlight.current) return;
    const { id } = currentCard;
    const now = getClientLogicalNow();
    const eventId = makeEventId(now);
    ratingInFlight.current = true;
    setRatingPending(true);
    try {
      const scope = accountScope.current;
      const pendingEvent: PendingReviewEvent = {
        eventId,
        cardId: id,
        course: currentCard.project,
        ...(currentCard.topicKey ? { topicKey: currentCard.topicKey } : {}),
        ...(currentCard.topic ? { topic: currentCard.topic } : {}),
        ...(currentCard.docId ? { docId: currentCard.docId } : {}),
        ...(currentCard.threadId ? { threadId: currentCard.threadId } : {}),
        ...(currentCard.turnId ? { turnId: currentCard.turnId } : {}),
        ...(currentCard.noteId ? { noteId: currentCard.noteId } : {}),
        ...(currentCard.page ? { page: currentCard.page } : {}),
        front: currentCard.front.slice(0, 8192),
        rating,
        scheduledDays: currentCard.schedule.scheduledDays,
        forgettingRisk: currentCard.forgettingRisk,
        algorithmVersion: FSRS_V5_ALGORITHM_VERSION,
        reviewedAt: now,
      };
      const nextStore = await persistFlashcardRating(
        accountKey,
        store,
        id,
        rating,
        now,
        legacyIds,
        currentCard,
        pendingEvent,
      );
      if (scope?.aborted) return;

      const { course, docId, page, threadId, noteId, front } = nextStore.schedules[id];
      const previous = currentCard.schedule;
      const ratedCardSnapshot = currentCard;
      const localScheduleSnapshot = nextStore.schedules[id];
      const nextReviewLabel = previewNextIntervalLabel(currentCard.schedule, id, rating, locale, now);
      const scheduleNote = locale === 'en'
        ? `Next review ${nextReviewLabel}`
        : `下次复习：${nextReviewLabel}`;

      pendingWrites.current = pendingWrites.current.then(async () => {
        if (scope?.aborted) return;
        const response = await postReview({
          cardId: id,
          course,
          docId,
          page,
          threadId,
          noteId,
          front,
          rating,
          eventId,
          ...(ratedCardSnapshot.topicKey ? { topicKey: ratedCardSnapshot.topicKey } : {}),
          ...(ratedCardSnapshot.topic ? { topic: ratedCardSnapshot.topic } : {}),
          ...(ratedCardSnapshot.turnId ? { turnId: ratedCardSnapshot.turnId } : {}),
          previous: previous.reps ? previous : undefined,
        });
        const payload = await response.json() as ReviewPostResponse;
        if (scope?.aborted) return;
        setStore(current => {
          const merged = dequeuePendingReviewEvents(mergeRemoteSchedules(current, [payload.schedule]), [eventId]);
          saveFlashcardStore(accountKey, merged);
          return merged;
        });
        setOffline(false);
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('pagewise:fsrs-updated'));
        emitMasteryDelta(payload.masteryDelta, scheduleNote);

        // UX P0-01: Only auto-sync mastery AFTER remote review save succeeds AND topic binding is unique.
        const target = flashcardMasteryTarget(ratedCardSnapshot, localScheduleSnapshot);
        if (target) void syncMastery(target);
      }).catch(() => {
        if (!scope?.aborted) setOffline(true);
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('pagewise:fsrs-updated'));
      });

      pendingFocusRef.current = 'next';
      if (rating === 'again' || rating === 'hard') {
        setActiveCorrectionId(id);
        setPendingCorrections(prev => [currentCard, ...prev.filter(item => item.id !== currentCard.id)]);
      }
      setCorrectionError(null);
      setStore(nextStore);
      setClock(now);
      setSessionStats(prev => ({ ...prev, [rating]: prev[rating] + 1 }));
      setRevealedId(null);
      setHintId(null);
      setSessionDoneIds(prev => prev.includes(id) ? prev : [...prev, id]);
      setRequeueIds(prev => rating === 'again' && !sessionDoneIds.includes(id)
        ? [...prev.filter(queued => queued !== id), id]
        : prev.filter(queued => queued !== id));
    } finally {
      ratingInFlight.current = false;
      setRatingPending(false);
    }
  }, [accountKey, active, currentCard, disabled, emitMasteryDelta, legacyIds, locale, store, syncMastery, sessionDoneIds]);

  const resetSession = useCallback((nextFilter?: FlashcardFilter) => {
    pendingFocusRef.current = null;
    if (nextFilter) setFilter(nextFilter);
    completed.current = false;
    setFrozenStepIds(null);
    setChallengeIds([]);
    setBudgetExpanded(false);
    setSessionDoneIds([]);
    setRequeueIds([]);
    setActiveCorrectionId(null);
    setCorrectionError(null);
    setSessionStats({ good: 0, hard: 0, again: 0, easy: 0 });
    setRevealedId(null);
    setHintId(null);
    setClock(getClientLogicalNow());
  }, []);

  const startBonusChallenge = useCallback(() => {
    const picks = selectChallengeCards(allCards, 3);
    if (!picks.length) return;
    pendingFocusRef.current = 'next';
    completed.current = false;
    setChallengeIds(picks.map(c => c.id));
    setSessionDoneIds([]);
    setRequeueIds([]);
    setRevealedId(null);
    setHintId(null);
    setClock(getClientLogicalNow());
  }, [allCards]);

  useEffect(() => subscribeClientClock(() => resetSession('due')), [resetSession]);

  useEffect(() => {
    if (!active || frozenStepIds || challengeIds.length) return;
    const nextDue = Math.min(...allCards.filter(card => !card.due).map(card => card.schedule.nextReviewAt));
    if (!Number.isFinite(nextDue)) return;
    const timer = setTimeout(() => {
      const now = getClientLogicalNow();
      setClock(now);
      const due = new Set(allCards.filter(card => !card.due && card.schedule.nextReviewAt <= now).map(card => card.id));
      setSessionDoneIds(ids => ids.filter(id => !due.has(id)));
    }, Math.min(86400000, Math.max(0, nextDue - getClientLogicalNow())));
    return () => clearTimeout(timer);
  }, [active, allCards, frozenStepIds, challengeIds]);

  useEffect(() => {
    if (!active) {
      pendingFocusRef.current = null;
      return;
    }
    if (disabled) return;
    const target = pendingFocusRef.current;
    if (!target) return;
    if (activeCorrection) {
      advanceRef.current?.focus();
    } else if (target === 'rate' && revealed) {
      pendingFocusRef.current = null;
      firstRateBtnRef.current?.focus();
    } else if (target === 'next' && !revealed) {
      pendingFocusRef.current = null;
      if (currentCard) revealBtnRef.current?.focus();
      else summaryActionRef.current?.focus();
    }
  }, [active, disabled, revealed, currentCard, activeCorrection]);

  useEffect(() => {
    const activeBtn = filterGroupRef.current?.querySelector<HTMLButtonElement>('.fc-filter-btn[aria-pressed="true"]');
    activeBtn?.scrollIntoView?.({ inline: 'nearest', block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [filter, reduced]);

  const wasActiveRef = useRef(active);
  useEffect(() => {
    const justActivated = active && !wasActiveRef.current;
    wasActiveRef.current = active;
    if (!active) return;
    if (justActivated && !disabled) {
      const targetBtn = activeCorrection
        ? advanceRef.current
        : revealed
          ? firstRateBtnRef.current
          : revealBtnRef.current ?? summaryActionRef.current;
      targetBtn?.focus({ preventScroll: true });
    }
  }, [active, disabled, revealed, activeCorrection]);

  // Match the global shortcut legend even when only two grades are visible.
  useEffect(() => {
    if (!active || disabled || !currentCard || shortcutsDisabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (hasOpenModalDialog() || isEditableEventTarget(event.target)) return;
      if (activeCorrection || !revealed) {
        if (event.code !== 'Space' && !(activeCorrection && event.key === 'Enter')) return;
        if (shouldIgnoreFlashcardSpaceKey(event.target)) return;
        event.preventDefault();
        if (activeCorrection) setActiveCorrectionId(null);
        else revealCurrentCard();
        return;
      }
      const grade = fourTierGrades[Number(event.key) - 1];
      if (grade) {
        event.preventDefault();
        triggerKeyboardRatingPulse(grade[0]);
        void rateCard(grade[0]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, disabled, currentCard, revealed, activeCorrection, shortcutsDisabled, revealCurrentCard, rateCard, triggerKeyboardRatingPulse]);

  const retryCount = queue.filter(card => requeueIds.includes(card.id) && !card.due).length;
  const activeCorrectionDoc = activeCorrection?.docId
    ? docs.find(doc => doc.id === activeCorrection.docId)
    : undefined;
  const pendingEventCount = store.pendingEvents?.length ?? 0;

  function visit(card: StudyFlashcard, doc: StudyDoc) {
    if (!card.page || !onViewSource) return;
    const note = card.noteId ? notes.find(n => n.id === card.noteId) : undefined;
    const link = note?.body.match(/\?[^\s)]+#reader/g)?.map(parseWorkspaceRoute)
      .find(route => route.document === doc.id && route.page === card.page && route.highlight);
    onViewSource(doc, card.page, card.threadId, link?.highlight);
  }

  async function recordMistake(card: StudyFlashcard, doc?: StudyDoc) {
    if (recording) return;
    const targetCourse = card.project || doc?.course || '';
    if (!targetCourse) {
      const msg = '请先为这门课选择辅导方式。';
      setCorrectionError({ cardId: card.id, message: msg });
      return;
    }
    setRecording(true);
    setCorrectionError(null);
    try {
      const pattern = cardConceptLabel(card).slice(0, 80);
      const response = await fetch('/api/study/skills/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ course: targetCourse, signal: 'mistake_recorded', pattern }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        const message = response.status === 404 ? '请先为这门课选择辅导方式。' : '记录易错点失败，请重试。';
        setCorrectionError({ cardId: card.id, message });
        return;
      }
      setRecordedCorrectionIds(prev => prev.includes(card.id) ? prev : [...prev, card.id]);
    } catch {
      setCorrectionError({ cardId: card.id, message: '记录易错点失败，请重试。' });
    } finally {
      setRecording(false);
    }
  }

  function dismissCorrection(cardId: string) {
    setPendingCorrections(prev => {
      const next = prev.filter(item => item.id !== cardId);
      setActiveCorrectionId(current => (current === cardId ? (next[0]?.id ?? null) : current));
      return next;
    });
    setCorrectionError(null);
  }

  const currentDoc = currentCard?.docId ? docs.find(d => d.id === currentCard.docId) : undefined;
  const masteryImproved = latestDelta
    ? latestDelta.delta.masteryPct > latestDelta.delta.prevMasteryPct
    : false;

  if (!allCards.length && !masteryFailures.size) {
    return (
      <div className="fc-summary" role="region" aria-label={t('主动回忆闪卡')}>
        <span className="fc-summary-icon" aria-hidden="true"><BookOpen size={22} /></span>
        <h3>{t('还没有可自测的闪卡')}</h3>
        <p>{t('在讲义页边提问、保存笔记（支持 :: 速记问答卡）或完成一次薄弱点诊断后，系统会自动生成间隔复习闪卡队列。')}</p>
      </div>
    );
  }

  const isDueZeroComplete = filter === 'due' && challengeIds.length === 0 && dailyStats.dueCount === 0 && !currentCard;
  const isBudgetComplete = filter === 'due' && challengeIds.length === 0 && activeBudget !== null && budgetOverflowCount > 0 && !currentCard;

  return (
    <section className="fc-shell" aria-label={t('主动回忆闪卡自测')}>
      {(offline || pendingEventCount > 0) && (
        <small className="fc-offline-note" role="status">
          {offline ? t('离线模式 · 进度已暂存本地，联网后自动同步') : t('云端暂不可用，已切换到本地复习。')}
          {pendingEventCount > 0 && ` · ${t('待同步 {0} 条', { 0: pendingEventCount })}`}
        </small>
      )}
      {latestDelta && (
        <div
          className="fc-mastery-delta"
          data-trend={masteryImproved ? 'up' : 'neutral'}
          role="status"
          aria-live="polite"
        >
          {masteryImproved
            ? <TrendingUp size={14} aria-hidden="true" />
            : <RotateCcw size={14} aria-hidden="true" />}
          <span>
            <strong>
              {masteryImproved
                ? t('掌握度跃迁')
                : (locale === 'en' ? 'Mastery updated' : '掌握度已更新')}
            </strong>
            {' · '}
            {latestDelta.delta.prevMasteryPct}% → {latestDelta.delta.masteryPct}%
            <small>{latestDelta.scheduleNote}</small>
          </span>
          <button
            type="button"
            className="fc-delta-dismiss"
            aria-label={t('关闭')}
            onClick={() => setLatestDelta(null)}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}
      {[...masteryFailures].map(([key, target]) => (
        <div className="fc-sync-error" role="alert" key={key}>
          <span>{t('掌握状态同步失败，请重试')} · {target.course}</span>
          <button type="button" className="fc-link-btn" onClick={() => void syncMastery(target)}>{t('重试')}</button>
        </div>
      ))}
      <div className="fc-progress-card">
        <div className="fc-progress-info">
          <div className="fc-progress-head">
            <strong>{t('今日复习进度')}</strong>
            <span>{t('{0} / {1} 张卡片 ({2}%)', { 0: dailyStats.reviewedToday, 1: dailyStats.goal, 2: dailyStats.progressPct })}</span>
          </div>
          <div className="fc-progress-track" role="progressbar" aria-valuenow={dailyStats.progressPct} aria-valuemin={0} aria-valuemax={100}>
            <div className="fc-progress-fill" style={{ width: `${dailyStats.progressPct}%` }} />
          </div>
        </div>
        <div className="fc-progress-metrics">
          <span className="fc-metric-pill is-due">
            <Flame size={12} aria-hidden="true" />
            {t('待复习 {0}', { 0: dailyStats.dueCount })}
            {retryCount > 0 && t(' · 立即重试 {0}', { 0: retryCount })}
          </span>
          <span className="fc-meta-sep" aria-hidden="true">·</span>
          <span className="fc-metric-pill">
            {t('薄弱优先 {0}', { 0: dailyStats.weakCount })}
          </span>
          <span className="fc-meta-sep" aria-hidden="true">·</span>
          <span className="fc-metric-pill is-mastered">
            <CheckCircle2 size={12} aria-hidden="true" />
            {t('已稳固 {0}', { 0: dailyStats.masteredCount })}
          </span>
        </div>
      </div>

      <div className="fc-filter-bar">
        <SpringLayoutGroup id={filterGroupId}>
          <div ref={filterGroupRef} className="fc-filter-group" role="group" aria-label={t('闪卡队列筛选')}>
            <button type="button" className="fc-filter-btn" aria-pressed={filter === 'due' && challengeIds.length === 0} disabled={ratingPending} onClick={() => resetSession('due')}>
              {filter === 'due' && challengeIds.length === 0 && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('今日到期')} ({dailyStats.dueCount}){retryCount > 0 && t(' · 立即重试 {0}', { 0: retryCount })}</span>
            </button>
            <button type="button" className="fc-filter-btn" aria-pressed={filter === 'weak' && challengeIds.length === 0} disabled={ratingPending} onClick={() => resetSession('weak')}>
              {filter === 'weak' && challengeIds.length === 0 && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('薄弱突破')} ({dailyStats.weakCount})</span>
            </button>
            <button type="button" className="fc-filter-btn" aria-pressed={filter === 'qa' && challengeIds.length === 0} disabled={ratingPending} onClick={() => resetSession('qa')}>
              {filter === 'qa' && challengeIds.length === 0 && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('课堂问答')} ({allCards.filter(c => c.source === 'qa').length})</span>
            </button>
            <button type="button" className="fc-filter-btn" aria-pressed={filter === 'note' && challengeIds.length === 0} disabled={ratingPending} onClick={() => resetSession('note')}>
              {filter === 'note' && challengeIds.length === 0 && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('笔记卡片')} ({allCards.filter(c => c.source === 'note').length})</span>
            </button>
            <button type="button" className="fc-filter-btn" aria-pressed={filter === 'all' && challengeIds.length === 0} disabled={ratingPending} onClick={() => resetSession('all')}>
              {filter === 'all' && challengeIds.length === 0 && <SpringPill layoutId={`${filterGroupId}-pill`} className="fc-filter-pill" />}
              <span className="fc-filter-label">{t('全部卡片')} ({allCards.length})</span>
            </button>
          </div>
        </SpringLayoutGroup>
        <div className="fc-toolbar-right">
          <details className="fc-mode-menu" onKeyDown={event => {
            if (event.key === 'Escape') {
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}>
            <summary aria-label={t('评分模式切换')}>
              <MoreHorizontal size={16} aria-hidden="true" />
            </summary>
            <div className="fc-mode-toggle" onClick={event => {
              const menu = event.currentTarget.closest('details')!;
              menu.open = false;
              const focusTarget = revealed ? firstRateBtnRef.current : revealBtnRef.current;
              if (focusTarget) focusTarget.focus({ preventScroll: true });
              else (document.activeElement as HTMLElement | null)?.blur?.();
            }} role="group" aria-label={t('评分模式切换')}>
              <button
                type="button"
                className="fc-mode-btn"
                aria-pressed={ratingMode === '4-tier'}
                onClick={() => toggleRatingMode('4-tier')}
              >
                {t('四档评分')}
              </button>
              <button
                type="button"
                className="fc-mode-btn"
                aria-pressed={ratingMode === '2-tier'}
                onClick={() => toggleRatingMode('2-tier')}
              >
                <Zap size={12} aria-hidden="true" />
                {t('两档极速')}
              </button>
            </div>
          </details>
          {challengeIds.length > 0 ? (
            <span className="fc-queue-counter fc-challenge-pill">
              {t('额外挑战 · 剩余 {0} 题', { 0: queue.length })}
              <button type="button" className="fc-inline-clear" onClick={() => resetSession('due')}>
                {t('退出额外挑战')}
              </button>
            </span>
          ) : queue.length > 0 && (
            <span className="fc-queue-counter">
              {activeBudget !== null && budgetOverflowCount > 0
                ? t('本轮预算 {0} 题 · 队列另余 {1} 题', { 0: activeBudget, 1: budgetOverflowCount })
                : t('本轮剩余 {0} 张', { 0: queue.length })}
            </span>
          )}
        </div>
      </div>

      {!currentCard ? (
        <div className="fc-summary" role="status">
          <span className="fc-summary-icon" aria-hidden="true"><CheckCircle2 size={24} /></span>
          <h3>
            {isBudgetComplete
              ? t('今日推荐预算已完成（{0} 题）', { 0: activeBudget })
              : isDueZeroComplete
                ? t('今天的复习已完成')
                : t('本轮主动回忆已完成')}
          </h3>
          <p>
            {Object.values(sessionStats).some(Boolean)
              ? fourTierGrades.map(([grade, zh, en]) => (locale === 'en' ? en : zh) + ' ' + sessionStats[grade]).join(' · ')
              : isDueZeroComplete
                ? t('今日待复习已全部完成。')
                : t('当前筛选下暂无待复习卡片，可以切换「全部卡片」自由巩固。')}
          </p>
          <div className="fc-summary-actions">
            {isBudgetComplete && (
              <button
                ref={summaryActionRef}
                type="button"
                className="fc-link-btn is-primary"
                disabled={ratingPending}
                onClick={() => { setFrozenStepIds(null); setBudgetExpanded(true); completed.current = false; }}
              >
                <Sparkles size={14} aria-hidden="true" />
                {t('继续剩余 {0} 题', { 0: budgetOverflowCount })}
              </button>
            )}
            {allCards.length > 0 && (
              <button
                ref={!isBudgetComplete ? summaryActionRef : undefined}
                type="button"
                className="fc-link-btn is-primary"
                disabled={ratingPending}
                onClick={startBonusChallenge}
              >
                <Sparkles size={14} aria-hidden="true" />
                {t('再挑战 3 题')}
              </button>
            )}
            {dailyStats.weakCount > 0 && (
              <button type="button" className="fc-link-btn" disabled={ratingPending} onClick={() => resetSession('weak')}>
                <Flame size={14} aria-hidden="true" />
                {t('专攻薄弱卡片')}
              </button>
            )}
            <button type="button" className="fc-link-btn" disabled={ratingPending} onClick={() => resetSession('all')}>
              <RotateCcw size={14} aria-hidden="true" />
              {t('复习全部卡片')}
            </button>
          </div>
        </div>
      ) : (
        <m.article
          key={currentCard.id}
          className="fc-card"
          aria-live="polite"
          initial={reduced || !hydrated ? false : { opacity: 0, y: 10, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={cardTransition}
        >
          <div className="fc-card-head">
            <div className="fc-card-badges">
              <span className="fc-badge" data-source={currentCard.source}>{currentCard.badge}</span>
              {currentCard.schedule.reps === 0 ? (
                <span className="fc-badge fc-anchor">{t('首次学习')}</span>
              ) : (
                <>
                  <span className="fc-badge fc-anchor">
                    {formatMilestoneBadge(currentCard, locale)}
                  </span>
                  {Math.round(currentCard.forgettingRisk * 100) > 0 && (
                    <span className="fc-badge fc-risk">{t('遗忘风险')} {Math.round(currentCard.forgettingRisk * 100)}%</span>
                  )}
                </>
              )}
              {currentCard.hasLapseHistory && (
                <span className="fc-badge fc-lapse-evidence">{t('曾遗忘 {0} 次', { 0: currentCard.schedule.lapses })}</span>
              )}
              {currentCard.band && (
                <span className="fc-badge">{t(bandLabels[currentCard.band])}</span>
              )}
              {currentCard.project && <span className="fc-badge fc-badge-project">{currentCard.project}</span>}
            </div>
            {currentDoc && currentCard.page && onViewSource && (
              <button
                type="button"
                className="fc-source-chip"
                onClick={() => visit(currentCard, currentDoc)}
              >
                <BookOpen size={12} aria-hidden="true" />
                {currentCard.docTitle ? `${currentCard.docTitle} · ` : ''}{t('第 {0} 页', { 0: currentCard.page })}
              </button>
            )}
          </div>

          <div className="fc-perspective"
            onPointerDown={event => {
              if (disabled || activeCorrection || !event.isPrimary || event.button !== 0 || (event.target as Element).closest('button, a')) return;
              swipe.current = { x: event.clientX, y: event.clientY };
              setSwipeOffset(0);
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
              if (!swipe.current || !event.isPrimary) return;
              const dx = event.clientX - swipe.current.x;
              event.currentTarget.classList.toggle('is-dragging', Math.abs(dx) > 8);
              setSwipeOffset(Math.max(-84, Math.min(84, dx * 0.35)));
            }}
            onLostPointerCapture={event => {
              swipe.current = null;
              setSwipeOffset(0);
              event.currentTarget.classList.remove('is-dragging');
            }}
            onPointerUp={event => {
              if (!swipe.current || !event.isPrimary) return;
              const dx = event.clientX - swipe.current.x;
              const threshold = Math.max(64, Math.abs(event.clientY - swipe.current.y) * 2);
              swipe.current = null;
              setSwipeOffset(0);
              event.currentTarget.classList.remove('is-dragging');
              if (Math.abs(dx) < threshold) return;
              if (!revealed) revealCurrentCard();
              else void rateCard(dx > 0 ? 'good' : 'again');
            }}
          >
            <div
              className="fc-flip"
              data-revealed={revealed}
              style={{ '--fc-swipe-x': `${swipeOffset}px` } as CSSProperties}
            >
              <div className="fc-face-front" inert={revealed} aria-hidden={revealed}>
                <span className="fc-prompt-label">{t('先在脑中回想答案')}</span>
                {currentCard.image && (
                  <figure className="fc-front-figure">
                    <img
                      className="fc-front-image"
                      src={currentCard.image}
                      alt={cardConceptLabel(currentCard)}
                      loading="lazy"
                    />
                  </figure>
                )}
                {/\$|\\\(|\\\[|\*\*/.test(currentCard.front) ? (
                  <div className="fc-question fc-question-md">
                    <MarkdownAnswer content={currentCard.front} />
                  </div>
                ) : (
                  <h3 className="fc-question">{currentCard.front}</h3>
                )}
                {currentCard.anchorExcerpt && (
                  <blockquote className="fc-front-excerpt">
                    <MarkdownAnswer content={currentCard.anchorExcerpt} />
                  </blockquote>
                )}
                {currentCard.hint && !revealed && !activeCorrection && (
                  currentCard.id === hintId
                    ? <div className="fc-hint-box">{currentCard.hint}</div>
                    : (
                      <button type="button" className="fc-hint-toggle" onClick={() => setHintId(currentCard.id)}>
                        <Lightbulb size={13} aria-hidden="true" />
                        {t('显示提示')}
                      </button>
                    )
                )}
                {!activeCorrection && (
                  <div className="fc-reveal-bar">
                    <button ref={revealBtnRef} type="button" className="fc-reveal-btn" disabled={disabled} onClick={revealCurrentCard}>
                      <Eye size={16} aria-hidden="true" />
                      {t('翻面查看答案')}
                      {!shortcutsDisabled && <kbd className="fc-kbd">Space</kbd>}
                    </button>
                  </div>
                )}
              </div>
              <div className="fc-face-back" inert={!revealed} aria-hidden={!revealed}>
                <span className="fc-prompt-label">{t('参考讲解与笔记')}</span>
                <div className="fc-answer-body">
                  <MarkdownAnswer content={currentCard.back} />
                </div>

                <div className="fc-back-links">
                  {currentCard.noteId && onOpenNote && (
                    <button type="button" className="fc-link-btn" onClick={() => onOpenNote(currentCard.noteId!)}>
                      <NotebookPen size={13} aria-hidden="true" />
                      {t('打开笔记')}
                    </button>
                  )}
                  {currentDoc && currentCard.threadId && onPractice && (
                    <button
                      type="button"
                      className="fc-link-btn"
                      onClick={() => onPractice(currentDoc, currentCard.threadId!, {
                        page: currentCard.page ?? 1,
                        question: cardConceptLabel(currentCard),
                      })}
                    >
                      <MessageSquareText size={13} aria-hidden="true" />
                      {t('追问 AI 深化')}
                    </button>
                  )}
                </div>

                <div
                  className={`fc-rate-bar${ratingMode === '2-tier' ? ' is-two-tier' : ''}`}
                  role="group"
                  aria-label={t('自评掌握程度')}
                >
                  {activeGrades.map(([grade, zh, en], index) => (
                    <button
                      key={grade}
                      ref={index === 0 ? firstRateBtnRef : undefined}
                      type="button"
                      className={`fc-rate-btn${
                        keyboardRatingPulse === grade
                        || (keyboardRatingPulse === 'hard' && grade === 'again')
                        || (keyboardRatingPulse === 'easy' && grade === 'good')
                          ? ' is-keyboard-pressed'
                          : ''
                      }`}
                      aria-keyshortcuts={shortcutsDisabled ? undefined : String(fourTierGrades.findIndex(([key]) => key === grade) + 1)}
                      data-rating={grade}
                      disabled={disabled}
                      onClick={() => void rateCard(grade)}
                    >
                      <strong>{ratingMode === '4-tier' && !shortcutsDisabled && <kbd className="fc-kbd">{index + 1}</kbd>}{locale === 'en' ? en : zh}</strong>
                      <small>{previewNextIntervalLabel(currentCard.schedule, currentCard.id, grade, locale, clock)}</small>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </m.article>
      )}
      {pendingCorrections.length > 0 && (
        <div className="fc-remediation" role="region" aria-label={t('原地轻量订正')}>
          <div className="fc-correction-head">
            <span className="fc-correction-count">
              <AlertCircle size={14} aria-hidden="true" />
              <strong>{t('本轮待订正 {0} 题', { 0: pendingCorrections.length })}</strong>
            </span>
            <div className="fc-correction-chips">
              {pendingCorrections.map(item => {
                const isOpen = activeCorrectionId === item.id;
                const isRecorded = recordedCorrectionIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`fc-correction-chip${isOpen ? ' is-active' : ''}${isRecorded ? ' is-recorded' : ''}`}
                    aria-expanded={isOpen}
                    onClick={() => {
                      setCorrectionError(null);
                      setActiveCorrectionId(current => (current === item.id ? null : item.id));
                    }}
                  >
                    <span>{cardConceptLabel(item)}</span>
                    {isRecorded && <CheckCircle2 size={12} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="fc-link-btn"
              onClick={() => {
                setCorrectionError(null);
                setActiveCorrectionId(current => (current ? null : pendingCorrections[0]?.id ?? null));
              }}
            >
              {activeCorrection ? t('收起订正抽屉') : t('原地订正')}
            </button>
          </div>

          {activeCorrection && (
            <div className="fc-correction-drawer" role="status">
              <div className="fc-drawer-header">
                <div>
                  <span className="fc-prompt-label">{t('原地轻量订正')}</span>
                  <h4>{cardConceptLabel(activeCorrection)}</h4>
                </div>
                <button
                  type="button"
                  className="fc-drawer-close"
                  aria-label={t('收起订正抽屉')}
                  onClick={() => setActiveCorrectionId(null)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>

              <div className="fc-drawer-grid">
                <div className="fc-drawer-block">
                  <span className="fc-drawer-label">{t('正确结论')}</span>
                  <div className="fc-drawer-body">
                    <MarkdownAnswer content={activeCorrection.back} />
                  </div>
                </div>
                <div className="fc-drawer-block is-reason">
                  <span className="fc-drawer-label">{t('易混原因与核对点')}</span>
                  <p>
                    {activeCorrection.misconception
                      || activeCorrection.diagnosticSummary
                      || activeCorrection.anchorExcerpt
                      || t('建议对照讲义核对定义、适用前提与边界条件。')}
                  </p>
                </div>
              </div>

              {correctionError && correctionError.cardId === activeCorrection.id && (
                <small className="fc-drawer-error" role="alert">{t(correctionError.message)}</small>
              )}

              <div className="fc-drawer-actions">
                <button type="button" ref={advanceRef} className="fc-link-btn is-primary" onClick={() => setActiveCorrectionId(null)}>
                  {t('继续')}
                </button>
                {activeCorrectionDoc && activeCorrection.page && onViewSource && (
                  <button
                    type="button"
                    className="fc-link-btn"
                    onClick={() => visit(activeCorrection, activeCorrectionDoc)}
                  >
                    <BookOpen size={14} aria-hidden="true" />
                    {t('查看原页（第 {0} 页）', { 0: activeCorrection.page })}
                  </button>
                )}
                <button
                  type="button"
                  className="fc-link-btn"
                  disabled={recording || recordedCorrectionIds.includes(activeCorrection.id)}
                  onClick={() => void recordMistake(activeCorrection, activeCorrectionDoc)}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {recordedCorrectionIds.includes(activeCorrection.id) ? t('已记入易错点') : t('记下易错点')}
                </button>
                {activeCorrectionDoc && activeCorrection.threadId && onPractice && (
                  <button
                    type="button"
                    className="fc-link-btn"
                    onClick={() => onPractice(activeCorrectionDoc, activeCorrection.threadId!, {
                      page: activeCorrection.page ?? 1,
                      question: cardConceptLabel(activeCorrection),
                    })}
                  >
                    <MessageSquareText size={14} aria-hidden="true" />
                    {t('换个角度追问 AI')}
                  </button>
                )}
                <button
                  type="button"
                  className="fc-link-btn"
                  onClick={() => dismissCorrection(activeCorrection.id)}
                >
                  {t('移出待订正')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

    </section>
  );
}
