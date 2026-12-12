import { recordLearnerSignal } from './learner-profile-service.ts';
import { changed } from './learning-credits.ts';
import { z } from 'zod';
import { atReviewTime, duePriority, reviewCard } from '../lib/fsrs-ebbinghaus.ts';
import type { HybridCardSchedule } from '../lib/v3-contract.ts';
import { getLogicalNow } from './dev-clock.ts';

const rating = z.enum(['again', 'hard', 'good', 'easy']);
const id = z.string().trim().min(1).max(1024);
const card = z.object({
  cardId: id, course: z.string().max(512).optional(), docId: id.optional(), threadId: id.optional(),
  noteId: id.optional(), page: z.int().positive().optional(), front: z.string().max(8192).optional(),
});
const schedule = card.extend({
  stability: z.number().positive().max(10000), difficulty: z.number().min(1).max(10),
  elapsedDays: z.number().nonnegative(), scheduledDays: z.number().min(0).max(10000),
  ebbinghausStep: z.int().min(0).max(6), ease: z.number().min(1.3).max(3),
  reps: z.int().nonnegative(), lapses: z.int().nonnegative(), streak: z.int().nonnegative(),
  lastRating: rating.optional(), lastReviewedAt: z.int().optional(), nextReviewAt: z.int(), updatedAt: z.int(),
});
const sync = z.object({ schedules: z.array(schedule).max(100) });
const review = card.extend({ rating, previous: schedule.optional() });
const fields = {
  cardId: 'card_id', course: 'course', docId: 'doc_id', threadId: 'thread_id', noteId: 'note_id',
  page: 'page', front: 'front', stability: 'stability', difficulty: 'difficulty', elapsedDays: 'elapsed_days',
  scheduledDays: 'scheduled_days', ebbinghausStep: 'ebbinghaus_step', forgettingRisk: 'forgetting_risk',
  ease: 'ease', reps: 'reps', lapses: 'lapses', streak: 'streak', lastRating: 'last_rating',
  lastReviewedAt: 'last_reviewed_at', nextReviewAt: 'next_review_at', updatedAt: 'updated_at',
} satisfies Record<keyof HybridCardSchedule, string>;
const keys = Object.keys(fields) as (keyof HybridCardSchedule)[];
// D1 represents absent optional fields as null. Omit them on the wire so
// a returned schedule is also a valid previous schedule or sync input.
function readSchedule(row: HybridCardSchedule, now: number) {
  const optional = { ...row };
  for (const key of keys) if (optional[key] === null) delete optional[key];
  return atReviewTime(optional, now);
}

const select = 'SELECT ' + keys.map(k => fields[k] + ' AS ' + k).join(',') +
  ' FROM study_flashcard_schedules WHERE owner=?';
const insert = `INSERT INTO study_flashcard_schedules(owner,${Object.values(fields)})
  VALUES(?,${keys.map(() => '?')}) ON CONFLICT(owner,card_id) DO UPDATE SET
  ${Object.values(fields).map(c => c + '=excluded.' + c)} WHERE `;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function handleFsrsReview(request: Request, path: string[], { db, owner }: { db: D1Database; owner: string }) {
  const route = path.join('/');
  const now = await getLogicalNow(db, owner);
  const save = (s: HybridCardSchedule, predicate: string) =>
    db.prepare(insert + predicate).bind(owner, ...keys.map(k => s[k] ?? (k === 'front' ? '' : null)));
  if (request.method === 'GET' && route === 'review/fsrs') {
    const rows = await db.prepare(select).bind(owner).all<HybridCardSchedule>();
    const schedules = rows.results.map(row => readSchedule(row, now));
    const priority = (s: HybridCardSchedule) => duePriority(s, now, s.cardId.startsWith('fc:weak:') ? 'weak' : undefined);
    const dueQueue = schedules.filter(s => s.nextReviewAt <= now)
      .sort((a,b) => priority(b) - priority(a) || a.nextReviewAt - b.nextReviewAt || a.cardId.localeCompare(b.cardId));
    return json({ now, schedules, dueQueue });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const body = await request.json().catch(() => null);
  if (route === 'review/fsrs/sync') {
    const parsed = sync.safeParse(body);
    if (!parsed.success) return json({ error: '无效的复习计划' }, 400);
    const rows = parsed.data.schedules;
    if (rows.length) await db.batch(rows.map(row => save(atReviewTime(row, now),
      'excluded.reps > reps OR (excluded.reps = reps AND excluded.updated_at > updated_at)')));
    return json({ now, processed: rows.length });
  }
  if (route !== 'review/fsrs') return json({ error: 'Not found' }, 404);
  const parsed = review.safeParse(body);
  if (!parsed.success) return json({ error: '无效的闪卡或评分' }, 400);
  const { rating: grade, previous, ...source } = parsed.data;
  const stored = await db.prepare(select + ' AND card_id=?').bind(owner, source.cardId).first<HybridCardSchedule>();
  const base = previous?.cardId === source.cardId && previous.reps > (stored?.reps ?? 0) ? previous : stored && readSchedule(stored, now);
  const current = atReviewTime({ ...base, ...source }, now);
  const next = reviewCard(current, grade, now);
  // Only append a log when this write won the revision race.
  const [, logged] = await db.batch([
    save(next, 'reps = ' + (stored?.reps ?? 0)),
    db.prepare(`INSERT INTO study_review_logs(id,owner,card_id,course,rating,scheduled_days,forgetting_risk,reviewed_at)
      SELECT ?,?,?,?,?,?,?,? WHERE changes()=1`)
      .bind(crypto.randomUUID(), owner, next.cardId, next.course, grade, next.scheduledDays, current.forgettingRisk, now),
  ]);
  if (!changed(logged)) return json({ error: '复习记录已更新，请刷新' }, 409);
  await recordLearnerSignal(db, owner, grade === 'again' || grade === 'hard'
    ? {kind:'flashcard_lapse', topic:next.front, course:next.course}
    : {kind:grade === 'easy' ? 'flashcard_easy' : 'flashcard_good'}, now);
  return json({ now, schedule: next });
}
