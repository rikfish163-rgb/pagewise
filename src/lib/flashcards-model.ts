import { STEP_ESTIMATED_SECONDS } from './auto-pilot-flow.ts';
import type { FlashcardSessionV4Props } from './v4-memory-contract.ts';
import { getClientLogicalNow } from './dev-clock.ts';
import {
  atReviewTime,
  bandBoost as BAND_BOOST,
  duePriority,
  EBBINGHAUS_MILESTONE_DAYS,
  FSRS_V5_ALGORITHM_VERSION,
  milestoneBadge,
  reviewCard,
  reviewCardFsrsV5,
  type FsrsCardSchedule,
} from './fsrs-ebbinghaus.ts';
import type { HybridCardSchedule, HybridFlashcardRating } from './v3-contract.ts';
import { translate, type Locale } from './i18n.ts';
import type { MasteryBand, TopicCard } from './learning-memory.ts';
import { computeTopicDiagnostics } from './learning-memory.ts';
import { noteExcerpt, noteNumber, type StudyNote } from './notebook-model.ts';
import { resolveNoteSourceForProject, type ReviewDocument } from './review-model.ts';
import { docTitle } from './study-search.ts';
import { extractCleanTopic, isQuickAskTemplate, lowInformationQuestion, truncateMarkdownSafe } from './workspace-model.ts';

export type FlashcardSourceKind = 'qa' | 'note' | 'weakness';
export type FlashcardRating = HybridFlashcardRating;
export type FlashcardFilter = 'all' | 'due' | 'weak' | 'qa' | 'note';
export type FlashcardRatingMode = '4-tier' | '2-tier';

export type FlashcardSchedule = FsrsCardSchedule & {
  /** v1 serialized interval for older clients. Use scheduledDays for scheduling and previews. */
  intervalDays: number;
  goodStreak: number;
  milestoneBadge: string;
};

export type PendingReviewEvent = {
  eventId: string;
  cardId: string;
  course: string;
  topicKey?: string;
  topic?: string;
  docId?: string;
  threadId?: string;
  turnId?: string;
  noteId?: string;
  page?: number;
  front?: string;
  rating: FlashcardRating;
  scheduledDays: number;
  forgettingRisk: number;
  algorithmVersion?: string;
  reviewedAt: number;
};

export type StudyFlashcard = {
  id: string;
  source: FlashcardSourceKind;
  project: string;
  front: string;
  back: string;
  hint?: string;
  badge: string;
  band?: MasteryBand;
  docId?: string;
  docTitle?: string;
  threadId?: string;
  turn?: number;
  turnId?: string;
  noteId?: string;
  page?: number;
  image?: string;
  anchorExcerpt?: string;
  rect?: number[];
  topic?: string;
  topicKey?: string;
  topicCard?: TopicCard;
  /** True only when this card's topic attribution is unambiguous (prevents cross-turn false mastery). */
  topicBindingUnique?: boolean;
  /** Historical lapse evidence separated from current weak/solid classification. */
  hasLapseHistory?: boolean;
  misconception?: string;
  diagnosticSummary?: string;
  priority: number;
  schedule: FlashcardSchedule;
  due: boolean;
  milestoneBadge: string;
  forgettingRisk: number;
};

export type CourseTopicCard = { course: string; card: TopicCard };

export type DailyReviewRecord = {
  dateKey: string;
  reviewedIds: string[];
  goodCount: number;
  easyCount: number;
  hardCount: number;
  againCount: number;
  goal: number;
};

export type FlashcardStoreState = {
  schedules: Record<string, FlashcardSchedule>;
  daily: DailyReviewRecord;
  pendingEvents?: PendingReviewEvent[];
};

export type DailyReviewStats = {
  reviewedToday: number;
  goal: number;
  progressPct: number;
  dueCount: number;
  weakCount: number;
  masteredCount: number;
  totalCards: number;
  goodCount: number;
  easyCount: number;
  hardCount: number;
  againCount: number;
};

const DEFAULT_DAILY_GOAL = 12;

function normalizeFingerprintText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[*_`~#>\[\]()（）【】「」『』《》""''.,，。:：;；!?！？\-—–\s]+/g, '')
    .trim();
}

function fnv1aFingerprint(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(36).padStart(7, '0') + (h2 >>> 0).toString(36).padStart(7, '0');
}

export function computeNoteCardFingerprint(front: string, back?: string): string {
  const normFront = normalizeFingerprintText(front);
  const basis = normFront.length >= 2 ? normFront : normalizeFingerprintText(`${front}::${back ?? ''}`);
  return fnv1aFingerprint(basis || front.trim());
}

function todayDateKey(now: number = getClientLogicalNow()): string {
  const date = new Date(now);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function emptyFlashcardStore(now: number = getClientLogicalNow(), goal = DEFAULT_DAILY_GOAL): FlashcardStoreState {
  return {
    schedules: {},
    daily: {
      dateKey: todayDateKey(now),
      reviewedIds: [],
      goodCount: 0,
      easyCount: 0,
      hardCount: 0,
      againCount: 0,
      goal,
    },
  };
}

export function flashcardStorageKey(accountKey = ''): string {
  return `pagewise:flashcards:v1:${accountKey || 'local'}`;
}

function parsePendingEvents(raw: unknown): PendingReviewEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: PendingReviewEvent[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const ev = item as Partial<PendingReviewEvent>;
    if (typeof ev.eventId !== 'string' || !ev.eventId.trim() || seen.has(ev.eventId)) continue;
    if (typeof ev.cardId !== 'string' || !ev.cardId.trim()) continue;
    if (ev.rating !== 'again' && ev.rating !== 'hard' && ev.rating !== 'good' && ev.rating !== 'easy') continue;
    if (typeof ev.reviewedAt !== 'number' || !Number.isFinite(ev.reviewedAt)) continue;
    seen.add(ev.eventId);
    out.push({
      eventId: ev.eventId,
      cardId: ev.cardId,
      course: typeof ev.course === 'string' ? ev.course : '',
      ...(typeof ev.topicKey === 'string' && ev.topicKey ? { topicKey: ev.topicKey } : {}),
      ...(typeof ev.topic === 'string' && ev.topic ? { topic: ev.topic } : {}),
      ...(typeof ev.docId === 'string' && ev.docId ? { docId: ev.docId } : {}),
      ...(typeof ev.threadId === 'string' && ev.threadId ? { threadId: ev.threadId } : {}),
      ...(typeof ev.turnId === 'string' && ev.turnId ? { turnId: ev.turnId } : {}),
      ...(typeof ev.noteId === 'string' && ev.noteId ? { noteId: ev.noteId } : {}),
      ...(typeof ev.page === 'number' && Number.isInteger(ev.page) && ev.page > 0 ? { page: ev.page } : {}),
      ...(typeof ev.front === 'string' && ev.front ? { front: ev.front.slice(0, 8192) } : {}),
      rating: ev.rating,
      scheduledDays: typeof ev.scheduledDays === 'number' && Number.isFinite(ev.scheduledDays) ? Math.max(0, ev.scheduledDays) : 0,
      forgettingRisk: typeof ev.forgettingRisk === 'number' && Number.isFinite(ev.forgettingRisk) ? Math.max(0, Math.min(1, ev.forgettingRisk)) : 0,
      ...(typeof ev.algorithmVersion === 'string' && ev.algorithmVersion ? { algorithmVersion: ev.algorithmVersion } : {}),
      reviewedAt: Math.floor(ev.reviewedAt),
    });
    if (out.length >= 200) break;
  }
  return out;
}

export function parseFlashcardStore(raw: string | null | undefined, now: number = getClientLogicalNow()): FlashcardStoreState {
  const fallback = emptyFlashcardStore(now);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<FlashcardStoreState>;
    const schedules: Record<string, FlashcardSchedule> = {};
    if (parsed.schedules && typeof parsed.schedules === 'object') {
      for (const [id, entry] of Object.entries(parsed.schedules)) {
        if (!entry || typeof entry !== 'object') continue;
        if (typeof entry.nextReviewAt !== 'number' || !Number.isFinite(entry.nextReviewAt)) continue;
        const interval = Number.isFinite(entry.intervalDays) ? Math.max(0, entry.intervalDays) : 0;
        const step = Number.isInteger(entry.ebbinghausStep)
          ? Math.max(0, Math.min(6, entry.ebbinghausStep))
          : EBBINGHAUS_MILESTONE_DAYS.filter(day => day <= interval).length;
        schedules[id] = {
          ...(typeof entry.docId === 'string' ? { docId: entry.docId } : {}),
          ...(typeof entry.noteId === 'string' ? { noteId: entry.noteId } : {}),
          ...(typeof entry.threadId === 'string' ? { threadId: entry.threadId } : {}),
          ...(typeof entry.front === 'string' ? { front: entry.front } : {}),
          ...(typeof entry.topicKey === 'string' && entry.topicKey ? { topicKey: entry.topicKey } : {}),
          ...(entry.algorithmVersion === 'hybrid-v3' || entry.algorithmVersion === FSRS_V5_ALGORITHM_VERSION
            ? { algorithmVersion: entry.algorithmVersion }
            : {}),
          ...(typeof entry.fsrsStateJson === 'string' && entry.fsrsStateJson ? { fsrsStateJson: entry.fsrsStateJson } : {}),
          ...(typeof entry.revision === 'number' && Number.isInteger(entry.revision) && entry.revision >= 0
            ? { revision: entry.revision }
            : {}),
          ...(entry.page && entry.page > 0 ? { page: entry.page } : {}),
          course: typeof entry.course === 'string' ? entry.course : '',
          stability: Number.isFinite(entry.stability) && entry.stability > 0 ? entry.stability : Math.max(1, interval),
          difficulty: Number.isFinite(entry.difficulty) ? Math.max(1, Math.min(10, entry.difficulty)) : 5,
          scheduledDays: Number.isFinite(entry.scheduledDays) ? Math.max(0, entry.scheduledDays) : interval,
          elapsedDays: Number.isFinite(entry.elapsedDays) ? Math.max(0, entry.elapsedDays) : 0,
          forgettingRisk: Number.isFinite(entry.forgettingRisk) ? Math.max(0, Math.min(1, entry.forgettingRisk)) : 0,
          ebbinghausStep: step, milestoneBadge: milestoneBadge(step),
          updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : Number.isFinite(entry.lastReviewedAt) ? entry.lastReviewedAt! : 0,
          cardId: id,
          intervalDays: interval,
          ease: Number.isFinite(entry.ease) ? Math.max(1.3, Math.min(3.0, entry.ease)) : 2.3,
          streak: Number.isFinite(entry.streak) ? Math.max(0, Math.floor(entry.streak)) : 0,
          goodStreak: Number.isFinite(entry.goodStreak)
            ? Math.max(0, Math.floor(entry.goodStreak))
            : Number(entry.lastRating === 'good'),
          lapses: Number.isFinite(entry.lapses) ? Math.max(0, Math.floor(entry.lapses)) : 0,
          reps: Number.isFinite(entry.reps) ? Math.max(0, Math.floor(entry.reps)) : 0,
          ...(entry.lastRating === 'again' || entry.lastRating === 'hard' || entry.lastRating === 'good' || entry.lastRating === 'easy'
            ? { lastRating: entry.lastRating }
            : {}),
          ...(typeof entry.lastReviewedAt === 'number' && Number.isFinite(entry.lastReviewedAt)
            ? { lastReviewedAt: entry.lastReviewedAt }
            : {}),
          nextReviewAt: entry.nextReviewAt,
        };
      }
    }
    const today = todayDateKey(now);
    const daily = parsed.daily && parsed.daily.dateKey === today
      ? {
          dateKey: today,
          reviewedIds: Array.isArray(parsed.daily.reviewedIds)
            ? [...new Set(parsed.daily.reviewedIds.filter((item): item is string => typeof item === 'string'))]
            : [],
          goodCount: Number.isFinite(parsed.daily.goodCount) ? Math.max(0, Math.floor(parsed.daily.goodCount)) : 0,
          easyCount: Number.isFinite(parsed.daily.easyCount) ? Math.max(0, Math.floor(parsed.daily.easyCount)) : 0,
          hardCount: Number.isFinite(parsed.daily.hardCount) ? Math.max(0, Math.floor(parsed.daily.hardCount)) : 0,
          againCount: Number.isFinite(parsed.daily.againCount) ? Math.max(0, Math.floor(parsed.daily.againCount)) : 0,
          goal: Number.isFinite(parsed.daily.goal) && parsed.daily.goal > 0
            ? Math.min(100, Math.floor(parsed.daily.goal))
            : DEFAULT_DAILY_GOAL,
        }
      : fallback.daily;
    const pendingEvents = parsePendingEvents(parsed.pendingEvents);
    return pendingEvents.length ? { schedules, daily, pendingEvents } : { schedules, daily };
  } catch {
    return fallback;
  }
}

export function loadFlashcardStore(accountKey = '', now: number = getClientLogicalNow()): FlashcardStoreState {
  try {
    if (typeof localStorage !== 'undefined') {
      return parseFlashcardStore(localStorage.getItem(flashcardStorageKey(accountKey)), now);
    }
  } catch {
    // Browsers can deny access to the storage getter itself.
  }
  return emptyFlashcardStore(now);
}

export function enqueuePendingReviewEvent(
  store: FlashcardStoreState,
  event: PendingReviewEvent,
): FlashcardStoreState {
  const existing = store.pendingEvents ?? [];
  if (existing.some(item => item.eventId === event.eventId)) return store;
  return { ...store, pendingEvents: [...existing, event].slice(-200) };
}

export function dequeuePendingReviewEvents(
  store: FlashcardStoreState,
  syncedEventIds: ReadonlySet<string> | readonly string[],
): FlashcardStoreState {
  const existing = store.pendingEvents ?? [];
  if (!existing.length) return store;
  const set = syncedEventIds instanceof Set ? syncedEventIds : new Set(syncedEventIds);
  const remaining = existing.filter(item => !set.has(item.eventId));
  if (remaining.length === existing.length) return store;
  if (!remaining.length) {
    const next = { ...store };
    delete next.pendingEvents;
    return next;
  }
  return { ...store, pendingEvents: remaining };
}

export function saveFlashcardStore(accountKey: string, store: FlashcardStoreState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(flashcardStorageKey(accountKey), JSON.stringify(store));
    }
  } catch {
    // Keep session usable if storage is unavailable or full.
  }
}

export function mergeRemoteSchedules(store: FlashcardStoreState, remote: Array<HybridCardSchedule | FsrsCardSchedule>) {
  const schedules = { ...store.schedules };
  for (const card of remote) {
    const previous = schedules[card.cardId];
    if (previous && (previous.reps > card.reps || (previous.reps === card.reps && previous.updatedAt >= card.updatedAt))) continue;
    schedules[card.cardId] = fromHybridSchedule(card, previous);
  }
  return { ...store, schedules };
}

export async function persistFlashcardRating(
  accountKey: string,
  fallback: FlashcardStoreState,
  cardId: string,
  rating: FlashcardRating,
  now: number,
  legacyIds: ReadonlyMap<string, string>,
  source?: Pick<StudyFlashcard, 'project' | 'front' | 'docId' | 'threadId' | 'noteId' | 'page' | 'topicKey'>,
  pendingEvent?: PendingReviewEvent,
): Promise<FlashcardStoreState> {
  const key = flashcardStorageKey(accountKey);
  const apply = (state: FlashcardStoreState) => {
    let next = applyFlashcardRating(migrateLegacyFlashcardSchedules(state, legacyIds), cardId, rating, now);
    if (source) {
      const { project, front, docId, threadId, noteId, page, topicKey } = source;
      Object.assign(next.schedules[cardId], {
        course: project,
        front: front.slice(0, 8192),
        docId,
        threadId,
        noteId,
        page,
        ...(topicKey ? { topicKey } : {}),
      });
    }
    if (pendingEvent) {
      next = enqueuePendingReviewEvent(next, {
        ...pendingEvent,
        scheduledDays: next.schedules[cardId].scheduledDays,
        forgettingRisk: state.schedules[cardId]?.forgettingRisk ?? pendingEvent.forgettingRisk,
      });
    }
    return next;
  };
  const commit = () => {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        let base = raw === null ? fallback : mergeRemoteSchedules(parseFlashcardStore(raw, now), Object.values(fallback.schedules));
        if (raw !== null && fallback.pendingEvents?.length) {
          for (const ev of fallback.pendingEvents) base = enqueuePendingReviewEvent(base, ev);
        }
        const next = apply(base);
        localStorage.setItem(key, JSON.stringify(next));
        return next;
      }
    } catch {
      // Keep the session usable even when storage access or writes fail.
    }
    return apply(fallback);
  };

  try {
    if (typeof navigator !== 'undefined' && navigator.locks) {
      return await navigator.locks.request(key, commit);
    }
  } catch {
    // Some browser contexts deny Web Locks. The write still reads the latest snapshot.
  }
  return commit();
}

export function fromHybridSchedule(card: HybridCardSchedule | FsrsCardSchedule, previous?: FlashcardSchedule): FlashcardSchedule {
  const same = previous?.reps === card.reps && previous.lastRating === card.lastRating;
  return {
    ...card, milestoneBadge: milestoneBadge(card.ebbinghausStep),
    goodStreak: same ? previous.goodStreak : Number(card.lastRating === 'good'),
    intervalDays: same ? previous.intervalDays : card.lastRating === 'again' ? 0 : card.scheduledDays,
  };
}

function scheduleAt(store: FlashcardStoreState, cardId: string, now: number, legacyId?: string) {
  const current = store.schedules[cardId] ?? (legacyId ? store.schedules[legacyId] : undefined);
  return fromHybridSchedule(atReviewTime(current ? { ...current, cardId } : { cardId }, now), current);
}

export function scheduleFlashcardReview(
  current: FlashcardSchedule | undefined,
  cardId: string,
  rating: FlashcardRating,
  now: number = getClientLogicalNow(),
): FlashcardSchedule {
  const base = current ?? fromHybridSchedule(atReviewTime({ cardId }, now));
  const next = fromHybridSchedule(
    current?.algorithmVersion === FSRS_V5_ALGORITHM_VERSION
      ? reviewCardFsrsV5(base, rating, now, { anchorMilestones: true })
      : reviewCard(base, rating, now),
  );
  // Preserve the v1 SM-2 projection until v1 storage readers are retired.
  if (rating === 'hard') {
    next.intervalDays = Math.max(1, Math.min(30, Math.round(base.intervalDays * 13.5) / 10));
  } else if (rating === 'good') {
    next.goodStreak = base.goodStreak + 1;
    next.intervalDays = !base.intervalDays ? 1 : next.streak === 2 ? 3 : next.streak === 3 ? 7
      : Math.min(90, Math.max(Math.ceil(base.intervalDays * base.ease), base.intervalDays + 2));
  }
  return next;
}

export function flashcardMasteryTarget(
  card: StudyFlashcard,
  schedule: FlashcardSchedule | undefined,
): { course: string; topicKey: string } | null {
  if (
    schedule?.lastRating !== 'good' || schedule.goodStreak < 2
    || !card.project || !card.topicKey || !card.topicCard || card.topicCard.stage === 'mastered'
    || card.topicBindingUnique === false
    || (card.source === 'qa' && !card.topicBindingUnique)
  ) return null;
  return { course: card.project, topicKey: card.topicKey };
}

export function previewNextIntervalLabel(
  current: FlashcardSchedule | undefined,
  cardId: string,
  rating: FlashcardRating,
  locale: Locale = 'zh-CN',
  now: number = getClientLogicalNow(),
): string {
  const base = current ?? fromHybridSchedule(atReviewTime({ cardId }, now));
  const next = reviewCardFsrsV5(base, rating, now, { anchorMilestones: true });
  if (rating === 'again') return translate(locale, '10 分钟后');
  if (next.scheduledDays === .5) return locale === 'en' ? 'in 12 hours' : '12 小时后';
  const days = next.scheduledDays;
  return translate(locale, '{0} 天后', { 0: days });
}

export function applyFlashcardRating(
  state: FlashcardStoreState,
  cardId: string,
  rating: FlashcardRating,
  now: number = getClientLogicalNow(),
): FlashcardStoreState {
  const today = todayDateKey(now);
  const daily = state.daily.dateKey === today
    ? state.daily
    : { dateKey: today, reviewedIds: [], goodCount: 0, easyCount: 0, hardCount: 0, againCount: 0, goal: state.daily.goal };
  const nextSchedule = scheduleFlashcardReview(state.schedules[cardId], cardId, rating, now);
  const reviewedIds = rating === 'again'
    ? daily.reviewedIds
    : daily.reviewedIds.includes(cardId)
      ? daily.reviewedIds
      : [...daily.reviewedIds, cardId];
  return {
    ...(state.pendingEvents?.length ? { pendingEvents: state.pendingEvents } : {}),
    schedules: { ...state.schedules, [cardId]: nextSchedule },
    daily: {
      ...daily,
      reviewedIds,
      goodCount: daily.goodCount + Number(rating === 'good'),
      easyCount: (daily.easyCount ?? 0) + Number(rating === 'easy'),
      hardCount: daily.hardCount + (rating === 'hard' ? 1 : 0),
      againCount: daily.againCount + (rating === 'again' ? 1 : 0),
    },
  };
}

export type ExtractedNoteFlashcardPair = {
  front: string;
  back: string;
  suffix: string;
  legacySuffix?: string;
};

function assignUniqueFingerprints(
  rows: Array<{ front: string; back: string; prefix: 'inline-fp' | 'card-fp' | 'qa-fp'; legacySuffix?: string }>,
): ExtractedNoteFlashcardPair[] {
  const frontNormCount = new Map<string, number>();
  for (const row of rows) {
    const key = normalizeFingerprintText(row.front);
    frontNormCount.set(key, (frontNormCount.get(key) ?? 0) + 1);
  }
  const seenSuffix = new Map<string, number>();
  return rows.map((row) => {
    const normFront = normalizeFingerprintText(row.front);
    const duplicateFront = (frontNormCount.get(normFront) ?? 0) > 1;
    const fp = duplicateFront
      ? computeNoteCardFingerprint(`${row.front}::${row.back}`, row.back)
      : computeNoteCardFingerprint(row.front, row.back);
    const baseSuffix = `${row.prefix}-${fp}`;
    const occ = seenSuffix.get(baseSuffix) ?? 0;
    seenSuffix.set(baseSuffix, occ + 1);
    const suffix = occ === 0 ? baseSuffix : `${baseSuffix}-${occ + 1}`;
    return {
      front: row.front,
      back: row.back,
      suffix,
      ...(row.legacySuffix ? { legacySuffix: row.legacySuffix } : {}),
    };
  });
}

/**
 * Extracts explicit Q&A pairs from a StudyNote:
 * 1) `note-synthesis.ts` structured `### 卡片 N` / `### Card N` blocks (正面/背面 or Front/Back)
 * 2) Explicit `### Q1: ...` / `### 问题` headings
 * 3) Explicit `Q: ...` / `A: ...` paired lines
 * 4) RemNote-style `Term :: Definition` inline lines (using stable normalized content fingerprints)
 * 5) Concept recall fallback
 */
export function extractNoteFlashcardPairs(note: StudyNote): ExtractedNoteFlashcardPair[] {
  const body = note.body.trim();
  if (!body) return [];

  // Pattern 1A: Structured synthesized flashcard blocks ("### 卡片 1" / "### Card 1" + 正面/背面)
  const cardHeadingMatches = [...body.matchAll(/^###\s*(?:卡片|Card)\s*\d+[^\n]*$/gim)];
  if (cardHeadingMatches.length) {
    const structuredRows: Array<{ front: string; back: string; prefix: 'card-fp' }> = [];
    for (let i = 0; i < cardHeadingMatches.length; i += 1) {
      const match = cardHeadingMatches[i];
      const start = (match.index ?? 0) + match[0].length;
      const end = i + 1 < cardHeadingMatches.length ? (cardHeadingMatches[i + 1].index ?? body.length) : body.length;
      const section = body.slice(start, end).split(/\n##\s+/)[0].trim();
      const frontMatch = section.match(/^\s*[-*+]?\s*(?:\*\*)?(?:正面(?:[（(][^）)]*[）)])?|Front(?:\s*\([^)]*\))?|问题|Q\d*)(?:\*\*)?\s*[:：]\s*(.+)$/im);
      const backMatch = section.match(/^\s*[-*+]?\s*(?:\*\*)?(?:背面(?:[（(][^）)]*[）)])?|Back(?:\s*\([^)]*\))?|答案|要点|A\d*)(?:\*\*)?\s*[:：]\s*([\s\S]+)$/im);
      if (frontMatch && backMatch) {
        const front = frontMatch[1].trim();
        const back = backMatch[1]
          .split(/\n###\s+/)[0]
          .trim()
          .slice(0, 1400);
        if (front.length >= 2 && back.length >= 2) {
          structuredRows.push({ front, back, prefix: 'card-fp' });
        }
      }
      if (structuredRows.length >= 8) break;
    }
    if (structuredRows.length) return assignUniqueFingerprints(structuredRows);
  }

  // Pattern 1B: Explicit Q&A headings (e.g. "### Q1: ..." or "### Q1（第 3 页）：..." or "### 问题")
  const qaMatches = [...body.matchAll(/^###\s*(?:Q\d+(?:\s*[（(][^）)]*[）)])?[\s:：.-]*|问题[\s:：.-]*)(.+)$/gm)];
  if (qaMatches.length) {
    const qaRows: Array<{ front: string; back: string; prefix: 'qa-fp'; legacySuffix: string }> = [];
    for (let i = 0; i < qaMatches.length; i += 1) {
      const match = qaMatches[i];
      const start = (match.index ?? 0) + match[0].length;
      const end = i + 1 < qaMatches.length ? (qaMatches[i + 1].index ?? body.length) : body.length;
      const section = body.slice(start, end).split(/\n##\s+/)[0].trim();
      const cleanedAnswer = section.replace(/^###\s*回答[\s:：]*\n?/m, '').trim();
      const question = match[1].trim();
      if (question.length >= 4 && cleanedAnswer.length >= 4) {
        qaRows.push({ front: question, back: cleanedAnswer.slice(0, 1400), prefix: 'qa-fp', legacySuffix: `qa-${i}` });
      }
      if (qaRows.length >= 8) break;
    }
    if (qaRows.length) return assignUniqueFingerprints(qaRows);
  }

  // Pattern 1C: Standalone "Q: ... / A: ..." or "正面：... / 背面：..." paired blocks
  const qaPairRegex = /^\s*[-*+]?\s*(?:\*\*)?(?:Q\d*|问|正面(?:[（(][^）)]*[）)])?|Front)(?:\*\*)?\s*[:：]\s*(.+)\r?\n\s*[-*+]?\s*(?:\*\*)?(?:A\d*|答|背面(?:[（(][^）)]*[）)])?|Back)(?:\*\*)?\s*[:：]\s*(.+)$/gim;
  const directQaMatches = [...body.matchAll(qaPairRegex)];
  if (directQaMatches.length) {
    const directRows: Array<{ front: string; back: string; prefix: 'card-fp' }> = [];
    for (const match of directQaMatches) {
      const front = match[1].trim();
      const back = match[2].trim().slice(0, 1400);
      if (front.length >= 2 && back.length >= 2) {
        directRows.push({ front, back, prefix: 'card-fp' });
      }
      if (directRows.length >= 8) break;
    }
    if (directRows.length) return assignUniqueFingerprints(directRows);
  }

  // Pattern 2: Inline RemNote-style "Term :: Definition" lines with stable normalized fingerprints
  const lines = body.split(/\r?\n/);
  const inlineRows: Array<{ front: string; back: string; legacySuffix: string }> = [];
  const supportingLines: string[] = [];
  let inAnchorSection = false;
  let inlineIdx = 0;
  for (let idx = 0; idx < lines.length; idx += 1) {
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();
    if (/^#{1,6}\s*(?:来源锚点|参考来源|本轮引用)/i.test(trimmed)) {
      inAnchorSection = true;
      continue;
    }
    if (/^#{1,6}\s+/.test(trimmed)) {
      inAnchorSection = false;
      continue;
    }
    if (inAnchorSection || !trimmed) continue;
    if (/^[-*+]?\s*\[[^\]]*\]\(\/\?document=[^)]+\)$/.test(trimmed)) continue;

    const line = rawLine.replace(/^\s*[-*+]\s+/, '').trim();
    const sep = line.indexOf('::');
    if (sep > 2 && sep < line.length - 3 && !line.startsWith('http') && !line.includes('://')) {
      const front = line.slice(0, sep).trim();
      const back = line.slice(sep + 2).trim();
      if (front.length >= 2 && back.length >= 4 && inlineRows.length < 8) {
        inlineRows.push({ front, back, legacySuffix: `inline-${inlineIdx++}` });
      }
    } else if (trimmed.length >= 3) {
      supportingLines.push(trimmed);
    }
  }
  if (inlineRows.length) {
    const contextBlock = supportingLines.length
      ? truncateMarkdownSafe(supportingLines.join('\n'), 420)
      : '';
    return assignUniqueFingerprints(inlineRows.map(row => ({
      front: row.front,
      back: contextBlock && !row.back.includes(contextBlock)
        ? `${row.back}\n\n${contextBlock}`.slice(0, 1400)
        : row.back,
      prefix: 'inline-fp' as const,
      legacySuffix: row.legacySuffix,
    })));
  }

  // Pattern 3: Concept recall card from note title + summary/body
  const title = (note.title || '').trim();
  const summary = note.summary?.trim() || noteExcerpt(body);
  if (title && (body.length >= 16 || summary.length >= 12)) {
    return [{
      front: title,
      back: body.slice(0, 1400),
      suffix: 'concept',
    }];
  }

  return [];
}

/**
 * Builds an unambiguous migration map from legacy positional note card IDs (`inline-N`, `qa-N`)
 * to stable normalized-fingerprint IDs (`inline-fp-...`, `qa-fp-...`).
 * Never migrates when correspondence cannot be uniquely confirmed (prevents UX P0-02 history transfer).
 */
export function buildNoteLegacyIdMap(
  notes: readonly StudyNote[],
  schedules: Readonly<Record<string, FlashcardSchedule>>,
): Map<string, string> {
  const migrations = new Map<string, string>();
  const scheduleEntries = Object.entries(schedules);
  if (!scheduleEntries.length) return migrations;

  for (const note of notes) {
    const pairs = extractNoteFlashcardPairs(note);
    if (!pairs.length) continue;

    for (const kind of ['inline', 'qa'] as const) {
      const kindPairs = pairs.filter(p => p.legacySuffix?.startsWith(`${kind}-`));
      if (!kindPairs.length) continue;

      const legacyPrefix = `fc:note:${note.id}:${kind}-`;
      const legacyRecords = scheduleEntries.filter(([id]) => {
        if (!id.startsWith(legacyPrefix)) return false;
        const tail = id.slice(legacyPrefix.length);
        return /^\d+$/.test(tail);
      });
      if (!legacyRecords.length) continue;

      const pairByNormFront = new Map<string, ExtractedNoteFlashcardPair[]>();
      for (const pair of kindPairs) {
        const norm = normalizeFingerprintText(pair.front);
        const list = pairByNormFront.get(norm) ?? [];
        list.push(pair);
        pairByNormFront.set(norm, list);
      }

      const claimedTargets = new Set<string>();
      for (const [legacyId, entry] of legacyRecords) {
        if (entry.front?.trim()) {
          const normLegacyFront = normalizeFingerprintText(entry.front);
          const matchingPairs = pairByNormFront.get(normLegacyFront) ?? [];
          if (matchingPairs.length === 1) {
            const targetId = `fc:note:${note.id}:${matchingPairs[0].suffix}`;
            if (!schedules[targetId] && !claimedTargets.has(targetId)) {
              migrations.set(legacyId, targetId);
              claimedTargets.add(targetId);
            }
          }
          continue;
        }
        // Without a stored front snapshot, only migrate when the note has a single card of this kind
        // and a single legacy positional record (`inline-0` or `qa-0`), guaranteeing unique ownership.
        if (kindPairs.length === 1 && legacyRecords.length === 1 && legacyId === `${legacyPrefix}0`) {
          const targetId = `fc:note:${note.id}:${kindPairs[0].suffix}`;
          if (!schedules[targetId] && !claimedTargets.has(targetId)) {
            migrations.set(legacyId, targetId);
            claimedTargets.add(targetId);
          }
        }
      }
    }
  }
  return migrations;
}

type IndexedTopic = CourseTopicCard & { diagnostics: ReturnType<typeof computeTopicDiagnostics> };
type EvidenceWithTurn = TopicCard['evidence'][number] & { turn?: number; turnId?: string };

function addTopicToBucket(map: Map<string, Set<IndexedTopic>>, key: string, topic: IndexedTopic) {
  let set = map.get(key);
  if (!set) {
    set = new Set<IndexedTopic>();
    map.set(key, set);
  }
  set.add(topic);
}

export function indexFlashcardTopics(topicCards: readonly CourseTopicCard[], now = getClientLogicalNow()) {
  const topics = new Map<string, IndexedTopic>();
  const byCourse = new Map<string, Map<string, IndexedTopic>>();
  const byTurnId = new Map<string, Set<IndexedTopic>>();
  const byTurn = new Map<string, Set<IndexedTopic>>();
  const byQuestion = new Map<string, Set<IndexedTopic>>();
  const byThreadAll = new Map<string, Set<IndexedTopic>>();
  const legacyOwners = new Map<string, string | null>();

  for (const { course, card } of topicCards) {
    const id = `fc:weak:${course}::${card.key}`;
    if (topics.has(id)) continue;
    const topic: IndexedTopic = {
      course,
      card,
      diagnostics: card.diagnostics ?? computeTopicDiagnostics(card.evidence, card.stage === 'mastered', now),
    };
    topics.set(id, topic);

    const legacyId = `fc:weak:${card.key}`;
    legacyOwners.set(legacyId, legacyOwners.has(legacyId) ? null : id);

    const matches = byCourse.get(course) ?? new Map<string, IndexedTopic>();
    byCourse.set(course, matches);
    const score = BAND_BOOST[topic.diagnostics.band] + topic.diagnostics.weaknessScore;
    for (const rawEv of card.evidence) {
      const ev = rawEv as EvidenceWithTurn;
      const best = matches.get(ev.threadId);
      if (!best || score > BAND_BOOST[best.diagnostics.band] + best.diagnostics.weaknessScore) {
        matches.set(ev.threadId, topic);
      }
      addTopicToBucket(byThreadAll, `${course}\0${ev.threadId}`, topic);
      if (typeof ev.turnId === 'string' && ev.turnId.trim()) {
        addTopicToBucket(byTurnId, `${course}\0${ev.threadId}\0${ev.turnId.trim()}`, topic);
      }
      if (typeof ev.turn === 'number' && Number.isInteger(ev.turn)) {
        addTopicToBucket(byTurn, `${course}\0${ev.threadId}\0${ev.turn}`, topic);
      }
      if (typeof ev.question === 'string' && ev.question.trim()) {
        const normQ = normalizeFingerprintText(ev.question);
        if (normQ) addTopicToBucket(byQuestion, `${course}\0${ev.threadId}\0${normQ}`, topic);
      }
    }
  }

  const legacyIds = new Map<string, string>();
  for (const [legacyId, id] of legacyOwners) {
    if (id && !topics.has(legacyId)) legacyIds.set(legacyId, id);
  }
  return { topics, byCourse, byTurnId, byTurn, byQuestion, byThreadAll, legacyIds };
}

export function migrateLegacyFlashcardSchedules(
  store: FlashcardStoreState,
  legacyIds: ReadonlyMap<string, string>,
): FlashcardStoreState {
  if (!legacyIds.size) return store;
  const migrations = new Map<string, string>();
  for (const legacyId of Object.keys(store.schedules)) {
    const id = legacyIds.get(legacyId);
    if (id) migrations.set(legacyId, id);
  }
  if (!migrations.size) return store;
  const schedules = { ...store.schedules };
  for (const [legacyId, id] of migrations) {
    schedules[id] ??= { ...schedules[legacyId], cardId: id };
    delete schedules[legacyId];
  }
  const reviewedIds = [...new Set(store.daily.reviewedIds.map(id => migrations.get(id) ?? id))];
  const pendingEvents = store.pendingEvents?.map(ev => {
    const mapped = migrations.get(ev.cardId);
    return mapped ? { ...ev, cardId: mapped } : ev;
  });
  return {
    schedules,
    daily: { ...store.daily, reviewedIds },
    ...(pendingEvents?.length ? { pendingEvents } : {}),
  };
}

function computeCardPriority(
  schedule: FlashcardSchedule,
  band: MasteryBand | undefined,
  source: FlashcardSourceKind,
  now: number,
): number {
  const sourceBoost = source === 'weakness' ? 14 : source === 'qa' ? 8 : 4;
  return duePriority(schedule, now, band) + sourceBoost;
}

function buildGroundedQaFront(question: string, topic: string, locale: Locale): string {
  if (/推导|derive/i.test(question)) {
    return locale === 'en' ? `Derive or explain: ${topic}` : `请推导或解释：${topic}`;
  }
  if (/图表|示意图|chart|diagram/i.test(question)) {
    return locale === 'en' ? `Explain diagram: ${topic}` : `请解读图表：${topic}`;
  }
  if (/对比|辨析|compare/i.test(question)) {
    return locale === 'en' ? `Compare concepts: ${topic}` : `请对比辨析：${topic}`;
  }
  if (/翻译|translate/i.test(question)) {
    return locale === 'en' ? `Explain & translate: ${topic}` : `请解释并翻译：${topic}`;
  }
  return locale === 'en' ? `Explain concept: ${topic}` : `请解释概念：${topic}`;
}

/**
 * Current "solid / mastered" classification, strictly mutually exclusive with `isWeakFlashcard`.
 * Historical lapses are tracked separately via `hasLapseHistory` rather than permanently trapping
 * recovered cards in the weak queue (fixes UX P1-02).
 */
export function isSolidFlashcard(card: StudyFlashcard): boolean {
  if (card.schedule.lastRating === 'again' || card.schedule.lastRating === 'hard') return false;
  if (card.band === 'weak' || card.band === 'shaky') return false;
  if (card.source === 'weakness' && card.topicCard?.stage !== 'mastered') return false;
  return (card.schedule.goodStreak >= 2 || (card.schedule.lastRating === 'easy' && card.schedule.streak >= 2))
    && card.schedule.scheduledDays >= 2;
}

export function isWeakFlashcard(card: StudyFlashcard): boolean {
  if (isSolidFlashcard(card)) return false;
  if (card.source === 'weakness' || card.band === 'weak' || card.band === 'shaky') return true;
  if (card.schedule.lastRating === 'again' || card.schedule.lastRating === 'hard') return true;
  if (card.schedule.lapses > 0 && (card.schedule.streak < 2 || card.schedule.scheduledDays < 2)) return true;
  return false;
}

/**
 * Selects up to `count` cards for an explicit bonus challenge round without silently switching
 * the active filter to `all`. Prefers highest priority & forgetting risk among non-due cards.
 */
export function selectChallengeCards(cards: readonly StudyFlashcard[], count = 3): StudyFlashcard[] {
  if (count <= 0 || !cards.length) return [];
  const pool = [...cards].sort((a, b) =>
    (Number(isWeakFlashcard(b)) - Number(isWeakFlashcard(a)))
    || (b.forgettingRisk - a.forgettingRisk)
    || (b.priority - a.priority)
    || a.id.localeCompare(b.id));
  return pool.slice(0, count);
}

/**
 * Prevents global `Space` card-flip handler from hijacking native Space activation on focused
 * buttons, links, switches, or tabs (fixes UX P2-02).
 */
export function shouldIgnoreFlashcardSpaceKey(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; closest?: (selector: string) => unknown };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return true;
  if (typeof el.closest === 'function') {
    return Boolean(el.closest('button, a[href], summary, [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"]'));
  }
  return false;
}

function resolveQaTopicBinding(
  topicIndex: ReturnType<typeof indexFlashcardTopics>,
  course: string,
  entry: ReviewDocument['entries'][number],
  entriesInThread: number,
): { matched?: IndexedTopic; unique: boolean } {
  // 1. Exact (course, threadId, turnId) match
  if (entry.turnId?.trim()) {
    const bucket = topicIndex.byTurnId.get(`${course}\0${entry.threadId}\0${entry.turnId.trim()}`);
    if (bucket && bucket.size > 0) {
      if (bucket.size === 1) return { matched: [...bucket][0], unique: true };
      return { matched: undefined, unique: false };
    }
  }
  // 2. Exact (course, threadId, turn) match
  if (typeof entry.turn === 'number' && Number.isInteger(entry.turn)) {
    const bucket = topicIndex.byTurn.get(`${course}\0${entry.threadId}\0${entry.turn}`);
    if (bucket && bucket.size > 0) {
      if (bucket.size === 1) return { matched: [...bucket][0], unique: true };
      return { matched: undefined, unique: false };
    }
  }
  // 3. Exact (course, threadId, normalized question) match
  const normQ = normalizeFingerprintText(entry.question);
  if (normQ) {
    const bucket = topicIndex.byQuestion.get(`${course}\0${entry.threadId}\0${normQ}`);
    if (bucket && bucket.size > 0) {
      if (bucket.size === 1) return { matched: [...bucket][0], unique: true };
      return { matched: undefined, unique: false };
    }
  }
  // 4. Thread-level fallback ONLY when both thread entries and thread topics are strictly unique (1:1).
  const threadTopics = topicIndex.byThreadAll.get(`${course}\0${entry.threadId}`);
  if (threadTopics && threadTopics.size === 1 && entriesInThread === 1) {
    return { matched: [...threadTopics][0], unique: true };
  }
  return { matched: undefined, unique: false };
}

export function buildFlashcards({
  reviewDocs,
  notes,
  topicIndex = indexFlashcardTopics([]),
  topicKeys,
  store,
  project = null,
  locale = 'zh-CN',
  now = getClientLogicalNow(),
}: {
  reviewDocs: readonly ReviewDocument[];
  notes: readonly StudyNote[];
  topicIndex?: ReturnType<typeof indexFlashcardTopics>;
  topicKeys?: readonly string[];
  store: FlashcardStoreState;
  project?: string | null;
  locale?: Locale;
  now?: number;
}): StudyFlashcard[] {
  const cards: StudyFlashcard[] = [];
  const seenIds = new Set<string>();
  const qaCardsByThread = new Map<string, StudyFlashcard[]>();
  const noteLegacyMigrations = buildNoteLegacyIdMap(notes, store.schedules);
  const reverseNoteLegacy = new Map<string, string>();
  for (const [legacyId, targetId] of noteLegacyMigrations) {
    if (!reverseNoteLegacy.has(targetId)) reverseNoteLegacy.set(targetId, legacyId);
  }

  // 1. Weakness topic cards (highest exam value)
  for (const [id, { course, card: topicCard, diagnostics: diag }] of topicIndex.topics) {
    if (project !== null && course !== project) continue;
    if (diag.band === 'mastered' && topicCard.stage === 'mastered') continue;
    const focusEv = topicCard.evidence.find(ev => ev.kind === 'gap') ?? topicCard.evidence[0];
    if (!focusEv) continue;

    const schedule = scheduleAt(store, id, now);
    const due = now >= schedule.nextReviewAt;
    const front = diag.latestMisconception
      ? translate(locale, '关于「{topic}」：如何避免以下误区？\n{detail}', {
          topic: topicCard.topic,
          detail: diag.latestMisconception,
        })
      : translate(locale, '请用自己的话复述核心主题「{topic}」的关键结论与易错点。', {
          topic: topicCard.topic,
        });
    const progressEv = topicCard.evidence.find(ev => ev.kind === 'progress');
    const takeaway = progressEv?.detail
      || (diag.latestMisconception
        ? translate(locale, '核对「{topic}」的成立前提与反例，避免：{detail}', {
            topic: topicCard.topic,
            detail: diag.latestMisconception,
          })
        : translate(locale, '回顾「{topic}」的定义、核心推导与边界条件。', {
            topic: topicCard.topic,
          }));
    const backLines = [
      `**${topicCard.topic}**`,
      `- ${translate(locale, '正确结论与核对要点')}：${takeaway}`,
      ...(diag.latestMisconception ? [`- ${translate(locale, '常见误区')}：${diag.latestMisconception}`] : []),
      ...topicCard.evidence.slice(0, 3).map(ev => `- ${ev.file} · ${translate(locale, '第 {0} 页', { 0: ev.page })}：${ev.detail}`),
    ];
    cards.push({
      id,
      source: 'weakness',
      project: course,
      front,
      back: backLines.join('\n\n'),
      hint: focusEv.question && !isQuickAskTemplate(focusEv.question) ? focusEv.question.slice(0, 90) : undefined,
      badge: translate(locale, '薄弱主题'),
      band: diag.band,
      docId: focusEv.documentId,
      docTitle: focusEv.file.replace(/\.(pdf|pptx)$/i, ''),
      threadId: focusEv.threadId,
      page: focusEv.page,
      topic: topicCard.topic,
      topicKey: topicCard.key,
      topicCard,
      topicBindingUnique: true,
      hasLapseHistory: schedule.lapses > 0,
      ...(diag.latestMisconception ? { misconception: diag.latestMisconception } : {}),
      ...(diag.diagnosticSummary ? { diagnosticSummary: diag.diagnosticSummary } : {}),
      priority: computeCardPriority(schedule, diag.band, 'weakness', now),
      milestoneBadge: schedule.milestoneBadge, forgettingRisk: schedule.forgettingRisk, schedule,
      due,
    });
  }

  // 2. Real Q&A entries with answers (strict per-turn topic binding — fixes UX P0-01)
  const answeredCountByThread = new Map<string, number>();
  for (const { doc, entries } of reviewDocs) {
    if (project !== null && doc.course !== project) continue;
    for (const entry of entries) {
      if (!entry.answer?.trim()) continue;
      const key = `${doc.course}\0${entry.threadId}`;
      answeredCountByThread.set(key, (answeredCountByThread.get(key) ?? 0) + 1);
    }
  }

  for (const { doc, entries } of reviewDocs) {
    if (project !== null && doc.course !== project) continue;
    for (const entry of entries) {
      if (!entry.answer?.trim()) continue;
      const legacyQaId = `fc:qa:${entry.key}`;
      const id = entry.turnId?.trim() ? `fc:qa:${entry.threadId}:${entry.turnId.trim()}` : legacyQaId;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const entriesInThread = answeredCountByThread.get(`${doc.course}\0${entry.threadId}`) ?? 1;
      const { matched, unique } = resolveQaTopicBinding(topicIndex, doc.course, entry, entriesInThread);
      const band = matched?.diagnostics.band;
      const schedule = scheduleAt(store, id, now, id !== legacyQaId ? legacyQaId : undefined);
      const due = now >= schedule.nextReviewAt;
      const rawQuestion = entry.question.trim();
      const templateLike = isQuickAskTemplate(rawQuestion) || lowInformationQuestion(rawQuestion);
      const cleanTopic = (entry.topic && !isQuickAskTemplate(entry.topic) ? entry.topic.trim() : '')
        || matched?.card.topic
        || extractCleanTopic(rawQuestion, entry.selectionText, entry.answer, entry.page);
      const front = templateLike
        ? buildGroundedQaFront(rawQuestion, cleanTopic, locale)
        : rawQuestion;
      const rawSelection = entry.selectionText?.trim();
      const anchorExcerpt = rawSelection && rawSelection !== '按页提问' && rawSelection !== '自由提问'
        && !front.includes(rawSelection)
        ? truncateMarkdownSafe(rawSelection, 240)
        : undefined;

      const qaCard: StudyFlashcard = {
        id,
        source: 'qa',
        project: doc.course,
        front,
        back: entry.answer.trim(),
        hint: matched?.card.topic,
        badge: translate(locale, '课堂问答'),
        band,
        docId: doc.id,
        docTitle: docTitle(doc),
        threadId: entry.threadId,
        ...(entry.turn !== undefined ? { turn: entry.turn } : {}),
        ...(entry.turnId ? { turnId: entry.turnId } : {}),
        noteId: entry.noteIds?.[0],
        page: entry.page,
        ...(entry.image ? { image: entry.image } : {}),
        ...(anchorExcerpt ? { anchorExcerpt } : {}),
        ...(entry.rect?.length ? { rect: entry.rect } : {}),
        topic: cleanTopic,
        topicKey: unique ? matched?.card.key : undefined,
        topicCard: unique ? matched?.card : undefined,
        topicBindingUnique: unique,
        hasLapseHistory: schedule.lapses > 0,
        ...(matched?.diagnostics.latestMisconception ? { misconception: matched.diagnostics.latestMisconception } : {}),
        ...(matched?.diagnostics.diagnosticSummary ? { diagnosticSummary: matched.diagnostics.diagnosticSummary } : {}),
        priority: computeCardPriority(schedule, band, 'qa', now),
        milestoneBadge: schedule.milestoneBadge, forgettingRisk: schedule.forgettingRisk, schedule,
        due,
      };
      cards.push(qaCard);
      const list = qaCardsByThread.get(entry.threadId) ?? [];
      list.push(qaCard);
      qaCardsByThread.set(entry.threadId, list);
    }
  }

  // 3. Saved notes (synthesized `### 卡片 N`, explicit Q&A pairs, RemNote `::` pairs, or concept cards)
  for (const note of notes) {
    const resolved = resolveNoteSourceForProject(note, project);
    if (!resolved.matched) continue;
    const primarySource = resolved.source;
    const pairs = extractNoteFlashcardPairs(note);
    if (!pairs.length) continue;

    // Deduplicate one-click saved Q&A notes against existing QA flashcards sharing the same threadId,
    // while preserving explicit `::` inline cards and synthesized `### 卡片 N` flashcard notes.
    const hasExplicitCards = pairs.some(pair => pair.suffix.startsWith('inline-') || pair.suffix.startsWith('card-'));
    const linkedThreadIds = resolved.sources.map(s => s.threadId).filter((v): v is string => !!v);
    const matchingQaCards = linkedThreadIds.flatMap(tid => qaCardsByThread.get(tid) ?? []);
    if (matchingQaCards.length > 0 && !hasExplicitCards) {
      const noteHint = note.tags?.length ? note.tags.slice(0, 4).join(' · ') : note.summary?.slice(0, 80);
      for (const qaCard of matchingQaCards) {
        if (!qaCard.noteId) qaCard.noteId = note.id;
        if (!qaCard.hint && noteHint) qaCard.hint = noteHint;
      }
      continue;
    }

    for (const pair of pairs) {
      const id = `fc:note:${note.id}:${pair.suffix}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const schedule = scheduleAt(store, id, now, reverseNoteLegacy.get(id));
      const due = now >= schedule.nextReviewAt;
      const rawFront = pair.front.trim();
      const cleanedFront = isQuickAskTemplate(rawFront)
        ? buildGroundedQaFront(rawFront, extractCleanTopic(rawFront, note.title, pair.back, primarySource?.page), locale)
        : rawFront;
      const cardTopic = pair.suffix === 'concept'
        ? (note.title?.trim() || cleanedFront)
        : (isQuickAskTemplate(rawFront) ? extractCleanTopic(rawFront, note.title, pair.back, primarySource?.page) : rawFront);
      cards.push({
        id,
        source: 'note',
        project: primarySource?.project ?? '',
        front: pair.suffix === 'concept'
          ? translate(locale, '复述笔记 {num}「{title}」的核心要点与推导', {
              num: noteNumber(note.number),
              title: cleanedFront,
            })
          : cleanedFront,
        back: pair.back,
        hint: note.tags?.length ? note.tags.slice(0, 4).join(' · ') : note.summary?.slice(0, 80),
        badge: `${translate(locale, '学习笔记')} ${noteNumber(note.number)}`,
        docId: primarySource?.docId,
        docTitle: primarySource?.documentName?.replace(/\.(pdf|pptx)$/i, ''),
        threadId: primarySource?.threadId,
        noteId: note.id,
        page: primarySource?.page,
        topic: cardTopic,
        topicBindingUnique: false,
        hasLapseHistory: schedule.lapses > 0,
        priority: computeCardPriority(schedule, undefined, 'note', now),
        milestoneBadge: schedule.milestoneBadge, forgettingRisk: schedule.forgettingRisk, schedule,
        due,
      });
    }
  }

  // An explicitly empty cluster is empty. Unbound note and ambiguous QA cards
  // cannot be attributed to a cluster by their display text.
  const keys = topicKeys && new Set(topicKeys.map(key => key.trim()).filter(Boolean));
  const scoped = keys ? cards.filter(card => card.topicKey && keys.has(card.topicKey)) : cards;
  scoped.sort((a, b) =>
    (Number(b.due) - Number(a.due))
    || (b.priority - a.priority)
    || (a.schedule.nextReviewAt - b.schedule.nextReviewAt)
    || a.id.localeCompare(b.id));

  return scoped;
}

export function flashcardSessionLimit({
  budgetMinutes, cardLimit, budgetLimit,
}: Pick<FlashcardSessionV4Props, 'budgetMinutes' | 'cardLimit' | 'budgetLimit'>): number | null {
  // The published v4 budgetLimit counts cards. Only budgetMinutes denotes time.
  const cap = cardLimit ?? (budgetLimit && budgetLimit > 0 ? budgetLimit : null);
  const minutes = budgetMinutes === 'all' ? undefined : budgetMinutes;
  if (minutes === undefined && cap === null) return null;
  return Math.max(0, Math.floor(Math.min(
    cap ?? Infinity,
    minutes === undefined ? Infinity : minutes * 60 / STEP_ESTIMATED_SECONDS.retain_card,
  )));
}

export function buildFlashcardSessionQueue(
  cards: readonly StudyFlashcard[],
  filter: FlashcardFilter,
  limit: number | null,
  frozenStepIds: readonly string[] | null,
  doneIds: readonly string[],
  retryIds: readonly string[],
) {
  const base = filterFlashcardQueue(cards, filter);
  const members = frozenStepIds ?? (limit === null ? null : base.slice(0, limit).map(card => card.id));
  const done = new Set(doneIds);
  const byId = new Map(cards.map(card => [card.id, card]));
  const allowed = members && new Set(members);
  // Resolve the original order against live schedules, never against the shrinking due list.
  const remaining = members ?? base.map(card => card.id);
  const ids = remaining.filter(id => !done.has(id));
  for (const id of retryIds) {
    if (done.has(id) && (!allowed || allowed.has(id))) ids.push(id);
  }
  return {
    frozenStepIds: members,
    queue: ids.flatMap(id => byId.get(id) ?? []),
    budgetOverflowCount: allowed ? base.filter(card => !allowed.has(card.id) && !done.has(card.id)).length : 0,
  };
}

export function filterFlashcardQueue(
  cards: readonly StudyFlashcard[],
  filter: FlashcardFilter,
): StudyFlashcard[] {
  if (filter === 'all') return [...cards];
  if (filter === 'due') return cards.filter(card => card.due);
  if (filter === 'weak') return cards.filter(isWeakFlashcard);
  if (filter === 'qa') return cards.filter(card => card.source === 'qa');
  return cards.filter(card => card.source === 'note');
}

export function computeDailyReviewStats(
  cards: readonly StudyFlashcard[],
  store: FlashcardStoreState,
  now: number = getClientLogicalNow(),
): DailyReviewStats {
  const today = todayDateKey(now);
  const daily = store.daily.dateKey === today
    ? store.daily
    : { dateKey: today, reviewedIds: [], goodCount: 0, easyCount: 0, hardCount: 0, againCount: 0, goal: store.daily.goal };
  const reviewedToday = daily.reviewedIds.length;
  const reviewedSet = new Set(daily.reviewedIds);
  const dueCount = cards.filter(c => c.due).length;
  const remainingToday = cards.filter(c =>
    !reviewedSet.has(c.id) && (
      c.due || (
        c.schedule.lastRating === 'again'
        && c.schedule.lastReviewedAt !== undefined
        && todayDateKey(c.schedule.lastReviewedAt) === today
      )
    ),
  ).length;
  const totalAvailableForToday = reviewedToday + remainingToday;
  const rawGoal = Math.max(1, daily.goal);
  const goal = cards.length === 0
    ? rawGoal
    : totalAvailableForToday > 0
      ? Math.min(rawGoal, totalAvailableForToday)
      : Math.min(rawGoal, cards.length);
  const progressPct = Math.min(100, Math.round((reviewedToday / goal) * 100));
  const weakCount = cards.filter(isWeakFlashcard).length;
  const masteredCount = cards.filter(isSolidFlashcard).length;
  return {
    reviewedToday,
    goal,
    progressPct,
    dueCount,
    weakCount,
    masteredCount,
    totalCards: cards.length,
    goodCount: daily.goodCount,
    easyCount: daily.easyCount,
    hardCount: daily.hardCount,
    againCount: daily.againCount,
  };
}
