import { translate, type Locale } from './i18n.ts';
import type { MasteryBand, TopicCard } from './learning-memory.ts';
import { computeTopicDiagnostics } from './learning-memory.ts';
import { noteExcerpt, noteNumber, type StudyNote } from './notebook-model.ts';
import type { ReviewDocument } from './review-model.ts';
import { docTitle } from './study-search.ts';

export type FlashcardSourceKind = 'qa' | 'note' | 'weakness';
export type FlashcardRating = 'again' | 'hard' | 'good';
export type FlashcardFilter = 'all' | 'due' | 'weak' | 'qa' | 'note';

export type FlashcardSchedule = {
  cardId: string;
  intervalDays: number;
  ease: number;
  streak: number;
  goodStreak: number;
  lapses: number;
  reps: number;
  lastRating?: FlashcardRating;
  lastReviewedAt?: number;
  nextReviewAt: number;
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
  noteId?: string;
  page?: number;
  topicKey?: string;
  topicCard?: TopicCard;
  priority: number;
  schedule: FlashcardSchedule;
  due: boolean;
};

export type CourseTopicCard = { course: string; card: TopicCard };

export type DailyReviewRecord = {
  dateKey: string;
  reviewedIds: string[];
  goodCount: number;
  hardCount: number;
  againCount: number;
  goal: number;
};

export type FlashcardStoreState = {
  schedules: Record<string, FlashcardSchedule>;
  daily: DailyReviewRecord;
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
  hardCount: number;
  againCount: number;
};

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAILY_GOAL = 12;

export function todayDateKey(now: number = Date.now()): string {
  const date = new Date(now);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function emptyFlashcardStore(now: number = Date.now(), goal = DEFAULT_DAILY_GOAL): FlashcardStoreState {
  return {
    schedules: {},
    daily: {
      dateKey: todayDateKey(now),
      reviewedIds: [],
      goodCount: 0,
      hardCount: 0,
      againCount: 0,
      goal,
    },
  };
}

export function flashcardStorageKey(accountKey = ''): string {
  return `pagewise:flashcards:v1:${accountKey || 'local'}`;
}

export function parseFlashcardStore(raw: string | null | undefined, now: number = Date.now()): FlashcardStoreState {
  const fallback = emptyFlashcardStore(now);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<FlashcardStoreState>;
    const schedules: Record<string, FlashcardSchedule> = {};
    if (parsed.schedules && typeof parsed.schedules === 'object') {
      for (const [id, entry] of Object.entries(parsed.schedules)) {
        if (!entry || typeof entry !== 'object') continue;
        if (typeof entry.nextReviewAt !== 'number' || !Number.isFinite(entry.nextReviewAt)) continue;
        schedules[id] = {
          cardId: id,
          intervalDays: Number.isFinite(entry.intervalDays) ? Math.max(0, entry.intervalDays) : 0,
          ease: Number.isFinite(entry.ease) ? Math.max(1.3, Math.min(3.0, entry.ease)) : 2.3,
          streak: Number.isFinite(entry.streak) ? Math.max(0, Math.floor(entry.streak)) : 0,
          goodStreak: Number.isFinite(entry.goodStreak)
            ? Math.max(0, Math.floor(entry.goodStreak))
            : Number(entry.lastRating === 'good'),
          lapses: Number.isFinite(entry.lapses) ? Math.max(0, Math.floor(entry.lapses)) : 0,
          reps: Number.isFinite(entry.reps) ? Math.max(0, Math.floor(entry.reps)) : 0,
          ...(entry.lastRating === 'again' || entry.lastRating === 'hard' || entry.lastRating === 'good'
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
          hardCount: Number.isFinite(parsed.daily.hardCount) ? Math.max(0, Math.floor(parsed.daily.hardCount)) : 0,
          againCount: Number.isFinite(parsed.daily.againCount) ? Math.max(0, Math.floor(parsed.daily.againCount)) : 0,
          goal: Number.isFinite(parsed.daily.goal) && parsed.daily.goal > 0
            ? Math.min(100, Math.floor(parsed.daily.goal))
            : DEFAULT_DAILY_GOAL,
        }
      : fallback.daily;
    return { schedules, daily };
  } catch {
    return fallback;
  }
}

export function loadFlashcardStore(accountKey = '', now: number = Date.now()): FlashcardStoreState {
  try {
    if (typeof localStorage !== 'undefined') {
      return parseFlashcardStore(localStorage.getItem(flashcardStorageKey(accountKey)), now);
    }
  } catch {
    // Browsers can deny access to the storage getter itself.
  }
  return emptyFlashcardStore(now);
}

export async function persistFlashcardRating(
  accountKey: string,
  fallback: FlashcardStoreState,
  cardId: string,
  rating: FlashcardRating,
  now: number,
  legacyIds: ReadonlyMap<string, string>,
): Promise<FlashcardStoreState> {
  const key = flashcardStorageKey(accountKey);
  const apply = (state: FlashcardStoreState) =>
    applyFlashcardRating(migrateLegacyFlashcardSchedules(state, legacyIds), cardId, rating, now);
  const commit = () => {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        const next = apply(raw === null ? fallback : parseFlashcardStore(raw, now));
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

export function defaultScheduleForCard(cardId: string, now: number = Date.now()): FlashcardSchedule {
  return {
    cardId,
    intervalDays: 0,
    ease: 2.3,
    streak: 0,
    goodStreak: 0,
    lapses: 0,
    reps: 0,
    nextReviewAt: now,
  };
}

/**
 * Deterministic 3-tier spaced repetition scheduler (SM-2 / FSRS inspired):
 * - again (遗忘): resets streak, schedules 10 minutes later & flags immediate in-session retry
 * - hard  (模糊): gentle interval expansion (1d -> 2d -> 4d...), slightly trims ease
 * - good  (掌握): exponential growth (1d -> 3d -> 7d -> ...), rewards ease & streak
 */
export function scheduleFlashcardReview(
  current: FlashcardSchedule | undefined,
  cardId: string,
  rating: FlashcardRating,
  now: number = Date.now(),
): FlashcardSchedule {
  const base = current ?? defaultScheduleForCard(cardId, now);
  if (rating === 'again') {
    return {
      cardId,
      intervalDays: 0,
      ease: Math.max(1.3, Math.round((base.ease - 0.2) * 100) / 100),
      streak: 0,
      goodStreak: 0,
      lapses: base.lapses + 1,
      reps: base.reps + 1,
      lastRating: 'again',
      lastReviewedAt: now,
      nextReviewAt: now + 10 * MINUTE_MS,
    };
  }
  if (rating === 'hard') {
    const nextInterval = base.intervalDays <= 0
      ? 1
      : Math.max(1, Math.min(30, Math.round(base.intervalDays * 1.35 * 10) / 10));
    return {
      cardId,
      intervalDays: nextInterval,
      ease: Math.max(1.3, Math.round((base.ease - 0.08) * 100) / 100),
      streak: Math.max(1, base.streak),
      goodStreak: 0,
      lapses: base.lapses,
      reps: base.reps + 1,
      lastRating: 'hard',
      lastReviewedAt: now,
      nextReviewAt: now + Math.round(nextInterval * DAY_MS),
    };
  }
  const nextStreak = base.streak + 1;
  let nextInterval: number;
  if (base.reps === 0 || base.intervalDays <= 0) nextInterval = 1;
  else if (nextStreak === 2) nextInterval = 3;
  else if (nextStreak === 3) nextInterval = 7;
  else nextInterval = Math.min(90, Math.max(Math.ceil(base.intervalDays * base.ease), base.intervalDays + 2));
  const nextEase = Math.min(2.9, Math.round((base.ease + 0.08) * 100) / 100);
  return {
    cardId,
    intervalDays: nextInterval,
    ease: nextEase,
    streak: nextStreak,
    goodStreak: (base.goodStreak ?? Number(base.lastRating === 'good')) + 1,
    lapses: base.lapses,
    reps: base.reps + 1,
    lastRating: 'good',
    lastReviewedAt: now,
    nextReviewAt: now + Math.round(nextInterval * DAY_MS),
  };
}

export function flashcardMasteryTarget(
  card: StudyFlashcard,
  schedule: FlashcardSchedule | undefined,
): { course: string; topicKey: string } | null {
  if (
    schedule?.lastRating !== 'good' || schedule.goodStreak < 2
    || !card.project || !card.topicKey || !card.topicCard || card.topicCard.stage === 'mastered'
  ) return null;
  return { course: card.project, topicKey: card.topicKey };
}

export function previewNextIntervalLabel(
  current: FlashcardSchedule | undefined,
  cardId: string,
  rating: FlashcardRating,
  locale: Locale = 'zh-CN',
  now: number = Date.now(),
): string {
  const next = scheduleFlashcardReview(current, cardId, rating, now);
  if (rating === 'again') return translate(locale, '10 分钟后');
  const days = Math.max(1, Math.round(next.intervalDays));
  return translate(locale, '{0} 天后', { 0: days });
}

export function applyFlashcardRating(
  state: FlashcardStoreState,
  cardId: string,
  rating: FlashcardRating,
  now: number = Date.now(),
): FlashcardStoreState {
  const today = todayDateKey(now);
  const daily = state.daily.dateKey === today
    ? state.daily
    : { dateKey: today, reviewedIds: [], goodCount: 0, hardCount: 0, againCount: 0, goal: state.daily.goal };
  const nextSchedule = scheduleFlashcardReview(state.schedules[cardId], cardId, rating, now);
  const reviewedIds = daily.reviewedIds.includes(cardId)
    ? daily.reviewedIds
    : [...daily.reviewedIds, cardId];
  return {
    schedules: { ...state.schedules, [cardId]: nextSchedule },
    daily: {
      ...daily,
      reviewedIds,
      goodCount: daily.goodCount + (rating === 'good' ? 1 : 0),
      hardCount: daily.hardCount + (rating === 'hard' ? 1 : 0),
      againCount: daily.againCount + (rating === 'again' ? 1 : 0),
    },
  };
}

/**
 * Extracts explicit Q&A pairs from a StudyNote (supports `### Q1: ...` / `## 速记问答卡`
 * and RemNote-style `Front :: Back` inline lines), or falls back to a concept recall card.
 */
export function extractNoteFlashcardPairs(note: StudyNote): Array<{ front: string; back: string; suffix: string }> {
  const body = note.body.trim();
  if (!body) return [];

  const pairs: Array<{ front: string; back: string; suffix: string }> = [];

  // Pattern 1: Explicit Q&A headings (e.g. "### Q1: ..." or "### 问题")
  const qaMatches = [...body.matchAll(/^###\s*(?:Q\d+[\s:：.-]*|问题[\s:：.-]*)(.+)$/gm)];
  for (let i = 0; i < qaMatches.length; i += 1) {
    const match = qaMatches[i];
    const start = (match.index ?? 0) + match[0].length;
    const end = i + 1 < qaMatches.length ? (qaMatches[i + 1].index ?? body.length) : body.length;
    const section = body.slice(start, end).split(/\n##\s+/)[0].trim();
    const cleanedAnswer = section.replace(/^###\s*回答[\s:：]*\n?/m, '').trim();
    const question = match[1].trim();
    if (question.length >= 4 && cleanedAnswer.length >= 4) {
      pairs.push({ front: question, back: cleanedAnswer.slice(0, 1400), suffix: `qa-${i}` });
    }
    if (pairs.length >= 3) break;
  }

  // Pattern 2: Inline RemNote-style "Term :: Definition" lines
  if (!pairs.length) {
    const lines = body.split(/\r?\n/);
    let inlineIdx = 0;
    for (const rawLine of lines) {
      const line = rawLine.replace(/^\s*[-*+]\s+/, '').trim();
      const sep = line.indexOf('::');
      if (sep > 2 && sep < line.length - 3 && !line.startsWith('http') && !line.includes('://')) {
        const front = line.slice(0, sep).trim();
        const back = line.slice(sep + 2).trim();
        if (front.length >= 2 && back.length >= 4) {
          pairs.push({ front, back, suffix: `inline-${inlineIdx++}` });
          if (pairs.length >= 4) break;
        }
      }
    }
  }

  // Pattern 3: Concept recall card from note title + summary/body
  if (!pairs.length) {
    const title = (note.title || '').trim();
    const summary = note.summary?.trim() || noteExcerpt(body);
    if (title && (body.length >= 16 || summary.length >= 12)) {
      pairs.push({
        front: title,
        back: body.slice(0, 1400),
        suffix: 'concept',
      });
    }
  }

  return pairs;
}

const BAND_BOOST: Record<MasteryBand, number> = {
  weak: 45,
  shaky: 30,
  developing: 12,
  mastered: -25,
};

type IndexedTopic = CourseTopicCard & { diagnostics: ReturnType<typeof computeTopicDiagnostics> };

export function indexFlashcardTopics(topicCards: readonly CourseTopicCard[], now = Date.now()) {
  const topics = new Map<string, IndexedTopic>();
  const byCourse = new Map<string, Map<string, IndexedTopic>>();
  const legacyOwners = new Map<string, string | null>();
  for (const { course, card } of topicCards) {
    const id = `fc:weak:${course}::${card.key}`;
    if (topics.has(id)) continue;
    const topic = {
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
    for (const { threadId } of card.evidence) {
      const best = matches.get(threadId);
      if (!best || score > BAND_BOOST[best.diagnostics.band] + best.diagnostics.weaknessScore) {
        matches.set(threadId, topic);
      }
    }
  }

  const legacyIds = new Map<string, string>();
  for (const [legacyId, id] of legacyOwners) {
    if (id && !topics.has(legacyId)) legacyIds.set(legacyId, id);
  }
  return { topics, byCourse, legacyIds };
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
  return { schedules, daily: { ...store.daily, reviewedIds } };
}

function computeCardPriority(
  schedule: FlashcardSchedule,
  band: MasteryBand | undefined,
  source: FlashcardSourceKind,
  now: number,
): number {
  const overdueDays = Math.max(0, (now - schedule.nextReviewAt) / DAY_MS);
  const dueBoost = now >= schedule.nextReviewAt ? 40 + Math.min(30, overdueDays * 8) : -35;
  const bandScore = band ? BAND_BOOST[band] : 10;
  const lapseBoost = Math.min(25, schedule.lapses * 10);
  const sourceBoost = source === 'weakness' ? 14 : source === 'qa' ? 8 : 4;
  return Math.round(dueBoost + bandScore + lapseBoost + sourceBoost);
}

export function buildFlashcards({
  reviewDocs,
  notes,
  topicIndex = indexFlashcardTopics([]),
  store,
  project = null,
  locale = 'zh-CN',
  now = Date.now(),
}: {
  reviewDocs: readonly ReviewDocument[];
  notes: readonly StudyNote[];
  topicIndex?: ReturnType<typeof indexFlashcardTopics>;
  store: FlashcardStoreState;
  project?: string | null;
  locale?: Locale;
  now?: number;
}): StudyFlashcard[] {
  const cards: StudyFlashcard[] = [];
  const seenIds = new Set<string>();

  // 1. Weakness topic cards (highest exam value)
  for (const [id, { course, card: topicCard, diagnostics: diag }] of topicIndex.topics) {
    if (project !== null && course !== project) continue;
    if (diag.band === 'mastered' && topicCard.stage === 'mastered') continue;
    const focusEv = topicCard.evidence.find(ev => ev.kind === 'gap') ?? topicCard.evidence[0];
    if (!focusEv) continue;

    const schedule = store.schedules[id] ?? defaultScheduleForCard(id, now);
    const due = now >= schedule.nextReviewAt;
    const front = diag.latestMisconception
      ? translate(locale, '关于「{topic}」：如何避免以下误区？\n{detail}', {
          topic: topicCard.topic,
          detail: diag.latestMisconception,
        })
      : translate(locale, '请用自己的话复述核心主题「{topic}」的关键结论与易错点。', {
          topic: topicCard.topic,
        });
    const backLines = [
      `**${topicCard.topic}**`,
      ...(diag.latestMisconception ? [`- ${translate(locale, '常见误区')}：${diag.latestMisconception}`] : []),
      ...topicCard.evidence.slice(0, 3).map(ev => `- ${ev.file} · ${translate(locale, '第 {0} 页', { 0: ev.page })}：${ev.detail}`),
    ];
    cards.push({
      id,
      source: 'weakness',
      project: course,
      front,
      back: backLines.join('\n\n'),
      hint: focusEv.question ? focusEv.question.slice(0, 90) : undefined,
      badge: translate(locale, '薄弱主题'),
      band: diag.band,
      docId: focusEv.documentId,
      docTitle: focusEv.file.replace(/\.(pdf|pptx)$/i, ''),
      threadId: focusEv.threadId,
      page: focusEv.page,
      topicKey: topicCard.key,
      topicCard,
      priority: computeCardPriority(schedule, diag.band, 'weakness', now),
      schedule,
      due,
    });
  }

  // 2. Real Q&A entries with answers
  for (const { doc, entries } of reviewDocs) {
    if (project !== null && doc.course !== project) continue;
    const matches = topicIndex.byCourse.get(doc.course);
    for (const entry of entries) {
      if (!entry.answer?.trim()) continue;
      const id = `fc:qa:${entry.key}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const matched = matches?.get(entry.threadId);
      const band = matched?.diagnostics.band;
      const schedule = store.schedules[id] ?? defaultScheduleForCard(id, now);
      const due = now >= schedule.nextReviewAt;
      cards.push({
        id,
        source: 'qa',
        project: doc.course,
        front: entry.question.trim(),
        back: entry.answer.trim(),
        hint: matched?.card.topic,
        badge: translate(locale, '课堂问答'),
        band,
        docId: doc.id,
        docTitle: docTitle(doc),
        threadId: entry.threadId,
        page: entry.page,
        topicKey: matched?.card.key,
        topicCard: matched?.card,
        priority: computeCardPriority(schedule, band, 'qa', now),
        schedule,
        due,
      });
    }
  }

  // 3. Saved notes (explicit Q&A pairs, RemNote `::` pairs, or concept cards)
  for (const note of notes) {
    const noteProjects = note.sources.map(s => s.project).filter(Boolean);
    if (project !== null && !noteProjects.includes(project)) continue;
    const primarySource = note.sources.find(s => s.docId) ?? note.sources[0];
    const pairs = extractNoteFlashcardPairs(note);
    for (const pair of pairs) {
      const id = `fc:note:${note.id}:${pair.suffix}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const schedule = store.schedules[id] ?? defaultScheduleForCard(id, now);
      const due = now >= schedule.nextReviewAt;
      cards.push({
        id,
        source: 'note',
        project: primarySource?.project ?? '',
        front: pair.suffix === 'concept'
          ? translate(locale, '复述笔记 {num}「{title}」的核心要点与推导', {
              num: noteNumber(note.number),
              title: pair.front,
            })
          : pair.front,
        back: pair.back,
        hint: note.tags?.length ? note.tags.slice(0, 4).join(' · ') : note.summary?.slice(0, 80),
        badge: `${translate(locale, '学习笔记')} ${noteNumber(note.number)}`,
        docId: primarySource?.docId,
        docTitle: primarySource?.documentName?.replace(/\.(pdf|pptx)$/i, ''),
        threadId: primarySource?.threadId,
        noteId: note.id,
        page: primarySource?.page,
        priority: computeCardPriority(schedule, undefined, 'note', now),
        schedule,
        due,
      });
    }
  }

  cards.sort((a, b) =>
    (Number(b.due) - Number(a.due))
    || (b.priority - a.priority)
    || (a.schedule.nextReviewAt - b.schedule.nextReviewAt)
    || a.id.localeCompare(b.id));

  return cards;
}

export function filterFlashcardQueue(
  cards: readonly StudyFlashcard[],
  filter: FlashcardFilter,
): StudyFlashcard[] {
  if (filter === 'all') return [...cards];
  if (filter === 'due') return cards.filter(card => card.due);
  if (filter === 'weak') {
    return cards.filter(card => card.source === 'weakness' || card.band === 'weak' || card.band === 'shaky' || card.schedule.lapses > 0);
  }
  if (filter === 'qa') return cards.filter(card => card.source === 'qa');
  return cards.filter(card => card.source === 'note');
}

export function computeDailyReviewStats(
  cards: readonly StudyFlashcard[],
  store: FlashcardStoreState,
  now: number = Date.now(),
): DailyReviewStats {
  const today = todayDateKey(now);
  const daily = store.daily.dateKey === today
    ? store.daily
    : { dateKey: today, reviewedIds: [], goodCount: 0, hardCount: 0, againCount: 0, goal: store.daily.goal };
  const reviewedToday = daily.reviewedIds.length;
  const goal = Math.max(1, daily.goal);
  const progressPct = Math.min(100, Math.round((reviewedToday / goal) * 100));
  const dueCount = cards.filter(c => c.due).length;
  const weakCount = cards.filter(c => c.source === 'weakness' || c.band === 'weak' || c.band === 'shaky').length;
  const masteredCount = cards.filter(c => c.schedule.goodStreak >= 2 && c.schedule.intervalDays >= 3).length;
  return {
    reviewedToday,
    goal,
    progressPct,
    dueCount,
    weakCount,
    masteredCount,
    totalCards: cards.length,
    goodCount: daily.goodCount,
    hardCount: daily.hardCount,
    againCount: daily.againCount,
  };
}
