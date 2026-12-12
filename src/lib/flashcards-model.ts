import { getClientLogicalNow } from './dev-clock.ts';
import { atReviewTime, bandBoost as BAND_BOOST, duePriority, milestoneBadge, reviewCard, EBBINGHAUS_MILESTONE_DAYS } from './fsrs-ebbinghaus.ts';
import type { HybridCardSchedule, HybridFlashcardRating } from './v3-contract.ts';
import { translate, type Locale } from './i18n.ts';
import type { MasteryBand, TopicCard } from './learning-memory.ts';
import { computeTopicDiagnostics } from './learning-memory.ts';
import { noteExcerpt, noteNumber, type StudyNote } from './notebook-model.ts';
import type { ReviewDocument } from './review-model.ts';
import { docTitle } from './study-search.ts';
import { extractCleanTopic, isQuickAskTemplate, lowInformationQuestion, truncateMarkdownSafe } from './workspace-model.ts';

export type FlashcardSourceKind = 'qa' | 'note' | 'weakness';
export type FlashcardRating = HybridFlashcardRating;
export type FlashcardFilter = 'all' | 'due' | 'weak' | 'qa' | 'note';

export type FlashcardSchedule = HybridCardSchedule & {
  /** v1 serialized interval for older clients. Use scheduledDays for scheduling and previews. */
  intervalDays: number;
  goodStreak: number;
  milestoneBadge: string;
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
  image?: string;
  anchorExcerpt?: string;
  rect?: number[];
  topic?: string;
  topicKey?: string;
  topicCard?: TopicCard;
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
          ...(typeof entry.docId === 'string' ? { docId:entry.docId } : {}),
          ...(typeof entry.noteId === 'string' ? { noteId:entry.noteId } : {}),
          ...(typeof entry.threadId === 'string' ? { threadId:entry.threadId } : {}),
          ...(typeof entry.front === 'string' ? { front:entry.front } : {}),
          ...(entry.page && entry.page > 0 ? { page:entry.page } : {}),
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
    return { schedules, daily };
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

export function mergeRemoteSchedules(store: FlashcardStoreState, remote: HybridCardSchedule[]) {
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
  source?: Pick<StudyFlashcard, 'project'|'front'|'docId'|'threadId'|'noteId'|'page'>,
): Promise<FlashcardStoreState> {
  const key = flashcardStorageKey(accountKey);
  const apply = (state: FlashcardStoreState) => {
    const next = applyFlashcardRating(migrateLegacyFlashcardSchedules(state, legacyIds), cardId, rating, now);
    if (source) {
      const { project, front, docId, threadId, noteId, page } = source;
      Object.assign(next.schedules[cardId], { course:project, front:front.slice(0,8192), docId, threadId, noteId, page });
    }
    return next;
  };
  const commit = () => {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        const next = apply(raw === null ? fallback : mergeRemoteSchedules(parseFlashcardStore(raw, now), Object.values(fallback.schedules)));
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

export function fromHybridSchedule(card: HybridCardSchedule, previous?: FlashcardSchedule): FlashcardSchedule {
  const same = previous?.reps === card.reps && previous.lastRating === card.lastRating;
  return {
    ...card, milestoneBadge: milestoneBadge(card.ebbinghausStep),
    goodStreak: same ? previous.goodStreak : Number(card.lastRating === 'good'),
    intervalDays: same ? previous.intervalDays : card.lastRating === 'again' ? 0 : card.scheduledDays,
  };
}

function scheduleAt(store: FlashcardStoreState, cardId: string, now: number) {
  const current = store.schedules[cardId];
  return fromHybridSchedule(atReviewTime(current ?? { cardId }, now), current);
}

export function scheduleFlashcardReview(
  current: FlashcardSchedule | undefined,
  cardId: string,
  rating: FlashcardRating,
  now: number = getClientLogicalNow(),
): FlashcardSchedule {
  const base = current ?? fromHybridSchedule(atReviewTime({ cardId }, now));
  const next = fromHybridSchedule(reviewCard(base, rating, now));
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
  const next = scheduleFlashcardReview(current, cardId, rating, now);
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
    const inlineRows: Array<{ front: string; back: string; suffix: string; lineIndex: number }> = [];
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
        if (front.length >= 2 && back.length >= 4 && inlineRows.length < 4) {
          inlineRows.push({ front, back, suffix: `inline-${inlineIdx++}`, lineIndex: idx });
        }
      } else if (trimmed.length >= 3) {
        supportingLines.push(trimmed);
      }
    }
    if (inlineRows.length) {
      const contextBlock = supportingLines.length
        ? truncateMarkdownSafe(supportingLines.join('\n'), 420)
        : '';
      for (const row of inlineRows) {
        const back = contextBlock && !row.back.includes(contextBlock)
          ? `${row.back}\n\n${contextBlock}`.slice(0, 1400)
          : row.back;
        pairs.push({ front: row.front, back, suffix: row.suffix });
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

type IndexedTopic = CourseTopicCard & { diagnostics: ReturnType<typeof computeTopicDiagnostics> };

export function indexFlashcardTopics(topicCards: readonly CourseTopicCard[], now = getClientLogicalNow()) {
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

export function isWeakFlashcard(card: StudyFlashcard): boolean {
  return card.source === 'weakness'
    || card.band === 'weak'
    || card.band === 'shaky'
    || card.schedule.lapses > 0
    || card.schedule.lastRating === 'hard'
    || card.schedule.lastRating === 'again';
}

export function buildFlashcards({
  reviewDocs,
  notes,
  topicIndex = indexFlashcardTopics([]),
  store,
  project = null,
  locale = 'zh-CN',
  now = getClientLogicalNow(),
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
  const qaCardsByThread = new Map<string, StudyFlashcard[]>();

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
      priority: computeCardPriority(schedule, diag.band, 'weakness', now),
      milestoneBadge: schedule.milestoneBadge, forgettingRisk: schedule.forgettingRisk, schedule,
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
      const schedule = scheduleAt(store, id, now);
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
        noteId: entry.noteIds?.[0],
        page: entry.page,
        ...(entry.image ? { image: entry.image } : {}),
        ...(anchorExcerpt ? { anchorExcerpt } : {}),
        ...(entry.rect?.length ? { rect: entry.rect } : {}),
        topic: cleanTopic,
        topicKey: matched?.card.key,
        topicCard: matched?.card,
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

  // 3. Saved notes (explicit Q&A pairs, RemNote `::` pairs, or concept cards)
  for (const note of notes) {
    const noteProjects = note.sources.map(s => s.project).filter(Boolean);
    if (project !== null && !noteProjects.includes(project)) continue;
    const primarySource = note.sources.find(s => s.docId) ?? note.sources[0];
    const pairs = extractNoteFlashcardPairs(note);
    if (!pairs.length) continue;

    // Deduplicate one-click saved Q&A notes against existing QA flashcards sharing the same threadId,
    // while preserving explicit `::` inline cards created by the student.
    const hasDistinctInline = pairs.some(pair => pair.suffix.startsWith('inline-'));
    const linkedThreadIds = note.sources.map(s => s.threadId).filter((v): v is string => !!v);
    const matchingQaCards = linkedThreadIds.flatMap(tid => qaCardsByThread.get(tid) ?? []);
    if (matchingQaCards.length > 0 && !hasDistinctInline) {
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
      const schedule = scheduleAt(store, id, now);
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
        priority: computeCardPriority(schedule, undefined, 'note', now),
        milestoneBadge: schedule.milestoneBadge, forgettingRisk: schedule.forgettingRisk, schedule,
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
  const masteredCount = cards.filter(c => c.schedule.goodStreak >= 2 && c.schedule.scheduledDays >= 2).length;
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
