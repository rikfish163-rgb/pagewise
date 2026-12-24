import { recordLearnerSignal } from './learner-profile-service.ts';
import { changed } from './learning-credits.ts';
import { recordMemorySignal } from './memory-signals.ts';
import { z } from 'zod';
import {
  atReviewTime,
  duePriority,
  FSRS_V5_ALGORITHM_VERSION,
  reviewCardFsrsV5,
  type FsrsCardSchedule,
} from '../lib/fsrs-ebbinghaus.ts';
import type { HybridFlashcardRating } from '../lib/v3-contract.ts';
import type { MemorySignalOutcome, TopicMasteryDelta } from '../lib/v4-memory-contract.ts';
import { getLogicalNow } from './dev-clock.ts';

const rating = z.enum(['again', 'hard', 'good', 'easy']);
const errorCategory = z.enum(['concept', 'derivation', 'boundary', 'application', 'recall']);
const algorithmVersionSchema = z.enum(['hybrid-v3', FSRS_V5_ALGORITHM_VERSION]);
const id = z.string().trim().min(1).max(1024);

const card = z.object({
  cardId: id,
  course: z.string().max(512).optional(),
  docId: id.optional(),
  threadId: id.optional(),
  noteId: id.optional(),
  page: z.int().positive().optional(),
  front: z.string().max(8192).optional(),
  topicKey: z.string().trim().min(1).max(512).optional(),
  topic: z.string().trim().min(1).max(512).optional(),
  turnId: z.string().trim().min(1).max(256).optional(),
});

const schedule = card.extend({
  stability: z.number().positive().max(10000),
  difficulty: z.number().min(1).max(10),
  elapsedDays: z.number().nonnegative(),
  scheduledDays: z.number().min(0).max(10000),
  ebbinghausStep: z.int().min(0).max(6),
  ease: z.number().min(1.3).max(3),
  reps: z.int().nonnegative(),
  lapses: z.int().nonnegative(),
  streak: z.int().nonnegative(),
  lastRating: rating.optional(),
  lastReviewedAt: z.int().optional(),
  nextReviewAt: z.int(),
  updatedAt: z.int(),
  algorithmVersion: algorithmVersionSchema.optional(),
  fsrsStateJson: z.string().max(4096).optional(),
  revision: z.int().nonnegative().optional(),
});

const syncEvent = card.extend({
  eventId: id,
  rating,
  reviewedAt: z.int(),
  errorType: errorCategory.optional(),
  scheduledDays: z.number().min(0).max(10000).optional(),
  forgettingRisk: z.number().min(0).max(1).optional(),
  algorithmVersion: algorithmVersionSchema.optional(),
  questionSnapshot: z.record(z.string(), z.unknown()).optional(),
});

const sync = z.object({
  schedules: z.array(schedule).max(100).optional().default([]),
  events: z.array(syncEvent).max(200).optional().default([]),
});

const review = card.extend({
  rating,
  previous: schedule.optional(),
  eventId: id.optional(),
  errorType: errorCategory.optional(),
  questionSnapshot: z.record(z.string(), z.unknown()).optional(),
});

const baseFields = {
  cardId: 'card_id', course: 'course', docId: 'doc_id', threadId: 'thread_id', noteId: 'note_id',
  page: 'page', front: 'front', stability: 'stability', difficulty: 'difficulty', elapsedDays: 'elapsed_days',
  scheduledDays: 'scheduled_days', ebbinghausStep: 'ebbinghaus_step', forgettingRisk: 'forgetting_risk',
  ease: 'ease', reps: 'reps', lapses: 'lapses', streak: 'streak', lastRating: 'last_rating',
  lastReviewedAt: 'last_reviewed_at', nextReviewAt: 'next_review_at', updatedAt: 'updated_at',
} as const;

const v4Fields = {
  ...baseFields,
  topicKey: 'topic_key',
  algorithmVersion: 'algorithm_version',
  fsrsStateJson: 'fsrs_state_json',
  revision: 'revision',
} satisfies Record<keyof FsrsCardSchedule, string>;

const baseKeys = Object.keys(baseFields) as (keyof typeof baseFields)[];
const v4Keys = Object.keys(v4Fields) as (keyof FsrsCardSchedule)[];

function isMissingSchemaError(error: unknown): boolean {
  return error instanceof Error && /no such (?:table|column)|has no column named/i.test(error.message);
}

// D1 represents absent optional fields as null. Omit them on the wire so
// a returned schedule is also a valid previous schedule or sync input.
function readSchedule(row: FsrsCardSchedule, now: number): FsrsCardSchedule {
  const optional = { ...row } as Record<string, unknown>;
  for (const key of v4Keys) {
    if (optional[key] === null || optional[key] === undefined) delete optional[key];
  }
  return atReviewTime(optional as FsrsCardSchedule, now);
}

const selectV4 = 'SELECT ' + v4Keys.map(k => v4Fields[k] + ' AS ' + k).join(',') +
  ' FROM study_flashcard_schedules WHERE owner=?';
const selectBase = 'SELECT ' + baseKeys.map(k => baseFields[k] + ' AS ' + k).join(',') +
  ' FROM study_flashcard_schedules WHERE owner=?';

const insertV4 = `INSERT INTO study_flashcard_schedules(owner,${Object.values(v4Fields)})
  VALUES(?,${v4Keys.map(() => '?')}) ON CONFLICT(owner,card_id) DO UPDATE SET
  ${Object.values(v4Fields).map(c => c + '=excluded.' + c)} WHERE `;
const insertBase = `INSERT INTO study_flashcard_schedules(owner,${Object.values(baseFields)})
  VALUES(?,${baseKeys.map(() => '?')}) ON CONFLICT(owner,card_id) DO UPDATE SET
  ${Object.values(baseFields).map(c => c + '=excluded.' + c)} WHERE `;

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

function ratingToOutcome(grade: HybridFlashcardRating): MemorySignalOutcome {
  if (grade === 'again') return 'negative';
  if (grade === 'hard') return 'partial';
  return 'positive';
}

function ratingToWeight(grade: HybridFlashcardRating): number {
  if (grade === 'again') return 1.4;
  if (grade === 'hard') return 0.9;
  if (grade === 'easy') return 1.2;
  return 1.0;
}

function deriveTopicKey(cardId: string, explicitTopicKey?: string): string | undefined {
  if (explicitTopicKey?.trim()) return explicitTopicKey.trim();
  if (cardId.startsWith('fc:weak:')) {
    const rest = cardId.slice('fc:weak:'.length);
    const sep = rest.indexOf('::');
    const key = sep >= 0 ? rest.slice(sep + 2) : rest;
    return key.trim() || undefined;
  }
  return undefined;
}

async function detectV4Columns(db: D1Database): Promise<boolean> {
  try {
    await db.prepare('SELECT algorithm_version, fsrs_state_json, topic_key, revision FROM study_flashcard_schedules LIMIT 0').all();
    await db.prepare('SELECT event_id, topic_key, error_type, algorithm_version, question_snapshot_json FROM study_review_logs LIMIT 0').all();
    return true;
  } catch (error) {
    if (isMissingSchemaError(error)) return false;
    throw error;
  }
}

function bindScheduleValue(s: FsrsCardSchedule, key: keyof FsrsCardSchedule) {
  const value = s[key];
  if (value !== undefined && value !== null) return value;
  if (key === 'front') return '';
  if (key === 'algorithmVersion') return FSRS_V5_ALGORITHM_VERSION;
  if (key === 'revision') return 1;
  return null;
}

export async function handleFsrsReview(request: Request, path: string[], { db, owner }: { db: D1Database; owner: string }) {
  const route = path.join('/');
  const now = await getLogicalNow(db, owner);
  const hasV4 = await detectV4Columns(db);
  const selectSql = hasV4 ? selectV4 : selectBase;

  const save = (s: FsrsCardSchedule, predicate: string) =>
    hasV4
      ? db.prepare(insertV4 + predicate).bind(owner, ...v4Keys.map(k => bindScheduleValue(s, k)))
      : db.prepare(insertBase + predicate).bind(owner, ...baseKeys.map(k => s[k] ?? (k === 'front' ? '' : null)));

  if (request.method === 'GET' && route === 'review/fsrs') {
    const rows = await db.prepare(selectSql).bind(owner).all<FsrsCardSchedule>();
    const schedules = rows.results.map(row => readSchedule(row, now));
    const priority = (s: FsrsCardSchedule) => duePriority(s, now, s.cardId.startsWith('fc:weak:') ? 'weak' : undefined);
    const dueQueue = schedules.filter(s => s.nextReviewAt <= now)
      .sort((a, b) => priority(b) - priority(a) || a.nextReviewAt - b.nextReviewAt || a.cardId.localeCompare(b.cardId));
    return json({ now, schedules, dueQueue });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const body = await request.json().catch(() => null);

  if (route === 'review/fsrs/sync') {
    const parsed = sync.safeParse(body);
    if (!parsed.success) return json({ error: '无效的复习计划' }, 400);
    const rows = parsed.data.schedules;
    const events = [...parsed.data.events].sort((a, b) => a.reviewedAt - b.reviewedAt);

    if (rows.length) {
      await db.batch(rows.map(row => save(atReviewTime({
        ...row,
        topicKey: deriveTopicKey(row.cardId, row.topicKey),
        algorithmVersion: row.algorithmVersion ?? (row.fsrsStateJson ? FSRS_V5_ALGORITHM_VERSION : 'hybrid-v3'),
      }, now), 'excluded.reps > reps OR (excluded.reps = reps AND excluded.updated_at > updated_at)')));
    }

    let eventsProcessed = 0;
    let eventsDeduplicated = 0;
    const masteryDeltas: TopicMasteryDelta[] = [];
    const updatedSchedules = new Map<string, FsrsCardSchedule>();
    const syncedScheduleCardIds = new Set(rows.map(r => r.cardId));

    for (const ev of events) {
      const eventAt = ev.reviewedAt;
      const topicKey = deriveTopicKey(ev.cardId, ev.topicKey);
      const snapshotJson = ev.questionSnapshot
        ? JSON.stringify(ev.questionSnapshot).slice(0, 4096)
        : ev.front
          ? JSON.stringify({ front: ev.front.slice(0, 512) })
          : null;

      let inserted = false;
      if (hasV4) {
        const logRes = await db.prepare(
          `INSERT OR IGNORE INTO study_review_logs
            (id, owner, card_id, course, rating, scheduled_days, forgetting_risk, reviewed_at, event_id, topic_key, error_type, algorithm_version, question_snapshot_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          crypto.randomUUID(),
          owner,
          ev.cardId,
          ev.course ?? '',
          ev.rating,
          ev.scheduledDays ?? 0,
          ev.forgettingRisk ?? 0,
          eventAt,
          ev.eventId,
          topicKey ?? null,
          ev.errorType ?? null,
          ev.algorithmVersion ?? FSRS_V5_ALGORITHM_VERSION,
          snapshotJson,
        ).run();
        inserted = changed(logRes);
      } else {
        const logRes = await db.prepare(
          `INSERT INTO study_review_logs(id, owner, card_id, course, rating, scheduled_days, forgetting_risk, reviewed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          crypto.randomUUID(),
          owner,
          ev.cardId,
          ev.course ?? '',
          ev.rating,
          ev.scheduledDays ?? 0,
          ev.forgettingRisk ?? 0,
          eventAt,
        ).run();
        inserted = changed(logRes);
      }

      if (!inserted) {
        eventsDeduplicated += 1;
        continue;
      }

      eventsProcessed += 1;

      // Derive and persist FSRS-v5 schedule server-side when no snapshot for this card was supplied.
      if (!syncedScheduleCardIds.has(ev.cardId)) {
        const stored = await db.prepare(selectSql + ' AND card_id=?').bind(owner, ev.cardId).first<FsrsCardSchedule>();
        const current = atReviewTime({
          ...(stored ? readSchedule(stored, eventAt) : {}),
          cardId: ev.cardId,
          course: ev.course ?? stored?.course ?? '',
          ...(ev.docId ? { docId: ev.docId } : {}),
          ...(ev.threadId ? { threadId: ev.threadId } : {}),
          ...(ev.noteId ? { noteId: ev.noteId } : {}),
          ...(ev.page ? { page: ev.page } : {}),
          ...(ev.front ? { front: ev.front } : {}),
          ...(topicKey ? { topicKey } : {}),
        }, eventAt);
        const next = reviewCardFsrsV5(current, ev.rating, eventAt, { anchorMilestones: true });
        await save(next, 'excluded.reps > reps OR (excluded.reps = reps AND excluded.updated_at >= updated_at)').run();
        updatedSchedules.set(ev.cardId, atReviewTime(next, now));
      }

      await recordLearnerSignal(db, owner, ev.rating === 'again' || ev.rating === 'hard'
        ? { kind: 'flashcard_lapse', topic: ev.topic ?? ev.front, course: ev.course ?? '', errorType: ev.errorType }
        : { kind: ev.rating === 'easy' ? 'flashcard_easy' : 'flashcard_good', course: ev.course ?? '' }, eventAt);

      if (ev.course?.trim()) {
        const delta = await recordMemorySignal(db, owner, {
          course: ev.course,
          ...(topicKey ? { topicKey } : {}),
          ...(ev.topic ? { topic: ev.topic } : {}),
          ...(ev.docId ? { docId: ev.docId } : {}),
          ...(ev.page ? { page: ev.page } : {}),
          ...(ev.threadId ? { threadId: ev.threadId } : {}),
          ...(ev.turnId ? { turnId: ev.turnId } : {}),
          sourceKind: 'flashcard',
          outcome: ratingToOutcome(ev.rating),
          ...(ev.errorType ? { errorType: ev.errorType } : {}),
          weight: ratingToWeight(ev.rating),
          dedupeKey: `flashcard:${ev.eventId}`,
          payload: {
            cardId: ev.cardId,
            rating: ev.rating,
            scheduledDays: ev.scheduledDays ?? updatedSchedules.get(ev.cardId)?.scheduledDays ?? 0,
            algorithmVersion: ev.algorithmVersion ?? FSRS_V5_ALGORITHM_VERSION,
            syncedOffline: true,
          },
          occurredAt: eventAt,
        }, eventAt);
        if (delta) masteryDeltas.push(delta);
      }
    }

    return json({
      now,
      processed: rows.length,
      eventsProcessed,
      eventsDeduplicated,
      schedules: [...updatedSchedules.values()],
      masteryDeltas,
    });
  }

  if (route !== 'review/fsrs') return json({ error: 'Not found' }, 404);
  const parsed = review.safeParse(body);
  if (!parsed.success) return json({ error: '无效的闪卡或评分' }, 400);

  const {
    rating: grade,
    previous,
    eventId,
    errorType,
    questionSnapshot,
    topic,
    turnId,
    ...source
  } = parsed.data;
  const resolvedEventId = eventId ?? crypto.randomUUID();
  const topicKey = deriveTopicKey(source.cardId, source.topicKey);

  // Idempotent replay check when client supplies an explicit eventId
  if (hasV4 && eventId) {
    const existingLog = await db
      .prepare('SELECT id FROM study_review_logs WHERE owner=? AND event_id=?')
      .bind(owner, eventId)
      .first<{ id: string }>();
    if (existingLog) {
      const stored = await db.prepare(selectSql + ' AND card_id=?').bind(owner, source.cardId).first<FsrsCardSchedule>();
      return json({
        now,
        schedule: stored ? readSchedule(stored, now) : atReviewTime({ ...source, topicKey }, now),
        eventId,
        deduplicated: true,
        masteryDelta: null,
      });
    }
  }

  const stored = await db.prepare(selectSql + ' AND card_id=?').bind(owner, source.cardId).first<FsrsCardSchedule>();
  const base = previous?.cardId === source.cardId && previous.reps > (stored?.reps ?? 0)
    ? previous
    : stored && readSchedule(stored, now);
  const current = atReviewTime({ ...base, ...source, ...(topicKey ? { topicKey } : {}) }, now);
  const next = reviewCardFsrsV5(current, grade, now, { anchorMilestones: true });
  const snapshotJson = questionSnapshot
    ? JSON.stringify(questionSnapshot).slice(0, 4096)
    : next.front
      ? JSON.stringify({ front: next.front.slice(0, 512) })
      : null;

  // Only append a log when this write won the revision race.
  const logInsert = hasV4
    ? db.prepare(
        `INSERT OR IGNORE INTO study_review_logs
          (id, owner, card_id, course, rating, scheduled_days, forgetting_risk, reviewed_at, event_id, topic_key, error_type, algorithm_version, question_snapshot_json)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes()=1`,
      ).bind(
        crypto.randomUUID(),
        owner,
        next.cardId,
        next.course,
        grade,
        next.scheduledDays,
        current.forgettingRisk,
        now,
        resolvedEventId,
        topicKey ?? null,
        errorType ?? null,
        FSRS_V5_ALGORITHM_VERSION,
        snapshotJson,
      )
    : db.prepare(
        `INSERT INTO study_review_logs(id, owner, card_id, course, rating, scheduled_days, forgetting_risk, reviewed_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE changes()=1`,
      ).bind(
        crypto.randomUUID(),
        owner,
        next.cardId,
        next.course,
        grade,
        next.scheduledDays,
        current.forgettingRisk,
        now,
      );

  const [, logged] = await db.batch([
    save(next, 'reps = ' + (stored?.reps ?? 0)),
    logInsert,
  ]);
  if (!changed(logged)) return json({ error: '复习记录已更新，请刷新' }, 409);

  await recordLearnerSignal(db, owner, grade === 'again' || grade === 'hard'
    ? { kind: 'flashcard_lapse', topic: topic ?? next.front, course: next.course, errorType }
    : { kind: grade === 'easy' ? 'flashcard_easy' : 'flashcard_good', course: next.course }, now);

  let masteryDelta: TopicMasteryDelta | null = null;
  if (next.course.trim()) {
    masteryDelta = await recordMemorySignal(db, owner, {
      course: next.course,
      ...(topicKey ? { topicKey } : {}),
      ...(topic ? { topic } : {}),
      ...(next.docId ? { docId: next.docId } : {}),
      ...(next.page ? { page: next.page } : {}),
      ...(next.threadId ? { threadId: next.threadId } : {}),
      ...(turnId ? { turnId } : {}),
      sourceKind: 'flashcard',
      outcome: ratingToOutcome(grade),
      ...(errorType ? { errorType } : {}),
      weight: ratingToWeight(grade),
      dedupeKey: `flashcard:${resolvedEventId}`,
      payload: {
        cardId: next.cardId,
        rating: grade,
        scheduledDays: next.scheduledDays,
        algorithmVersion: FSRS_V5_ALGORITHM_VERSION,
      },
      occurredAt: now,
    }, now);
  }

  return json({ now, schedule: next, eventId: resolvedEventId, masteryDelta });
}
