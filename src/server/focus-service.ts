import { recordMemorySignal } from './memory-signals.ts';
import { recordLearnerSignal } from './learner-profile-service.ts';
import { z } from 'zod';
import { advanceFocus, focusActivities, focusForDay, focusTotals, focusSnapshot, logicalDay, readFocus, startFocus,
  type FocusRow, type FocusTelemetry } from '../lib/focus-telemetry.ts';
import { getLogicalNow } from './dev-clock.ts';

const page = z.int().positive().optional();
const course = z.string().max(512);
const docId = z.string().min(1).max(512);
const startSchema = z.object({
  course: course.default(''), docId: docId.optional(), page,
  mode: z.enum(['pomodoro','countup']).default('pomodoro'),
  targetMinutes: z.union([z.literal(15), z.literal(25), z.literal(45), z.literal(50)]).optional(),
  afkThresholdMs: z.int().positive().max(90000).optional(),
});
const command = z.object({ sessionId:z.string().min(1), activity:z.enum(focusActivities).optional(), page, docId:docId.nullish(), course:course.optional() });
const json = (data: unknown, status = 200) => Response.json(data, { status, headers:{'Cache-Control':'private, no-store'} });

export async function handleFocus(request: Request, path: string[], { db, owner }: { db: D1Database; owner: string }) {
  const now = await getLogicalNow(db, owner);
  const action = path[1];
  const get = request.method === 'GET' && !action;
  if (path[0] !== 'focus' || path.length > 2 || (!get && request.method !== 'POST')) return json({ error:'Not found' },404);
  const body = get ? null : await request.json().catch(() => null);
  const current = await db.prepare("SELECT * FROM study_focus_sessions WHERE owner=? AND status!='completed' ORDER BY started_at DESC LIMIT 1")
    .bind(owner).first<FocusRow>();

  async function persist(row: FocusRow, s: FocusTelemetry) {
    const result = await db.prepare(`UPDATE study_focus_sessions SET course=?,doc_id=?,active_seconds=?,afk_paused_seconds=?,activity_events=?,
      pages_json=?,status=?,last_activity_at=?,ended_at=? WHERE owner=? AND id=? AND pages_json=? AND status=?`)
      .bind(s.course,s.docId ?? null,s.activeSeconds,s.afkPausedSeconds,s.activityEvents,focusSnapshot(s),s.status,s.lastActivityAt,s.endedAt ?? null,
        owner,row.id,row.pages_json,row.status).run();
    if (!result.meta.changes) return false;
    if (s.status === 'completed' && s.activeSeconds > 0) {
      await recordLearnerSignal(db, owner, {kind:'focus_completed'}, s.endedAt ?? now);
    }
    const idle = s.status === 'paused_afk' && row.status !== 'paused_afk';
    if (idle || s.status === 'completed') {
      const {focusByDocument} = focusTotals([s],s.startedAt,s.cursor);
      for (const {docId,course,activeSeconds} of focusByDocument) {
        if (!course || !activeSeconds || (idle && (docId !== s.docId || course !== s.course))) continue;
        const page = s.visits.findLast(v=>v.docId===docId)?.page;
        const dedupeKey = JSON.stringify(['focus',s.id,course,docId,idle ? s.lastActivityAt : 'end']);
        await recordMemorySignal(db,owner,{sourceKind:'dwell',outcome:idle?'friction':'neutral',course,docId,page,dedupeKey,payload:{activeSeconds,status:s.status}},s.endedAt ?? now);
      }
    }
    return true;
  }
  const conflict = () => json({ error:'专注会话已变化，请刷新' }, 409);
  async function snapshot(session: FocusTelemetry | null) {
    const settings = await db.prepare('SELECT timezone FROM study_digest_settings WHERE owner=?').bind(owner).first<{timezone:string}>();
    const { start, end } = logicalDay(now, settings?.timezone);
    const rows = await db.prepare(`SELECT * FROM study_focus_sessions WHERE owner=? AND started_at<? AND (ended_at IS NULL OR ended_at>?)`)
      .bind(owner,end,start).all<FocusRow>();
    const { pages, ...today } = focusForDay(rows.results,start,end,now);
    return json({ now, session, today:{ ...today, sessions:rows.results.length, pagesReadCount:pages.size } });
  }
  if (get) {
    const session = current && advanceFocus(readFocus(current), now);
    if (session && current && session.status !== current.status && !await persist(current, session)) return conflict();
    return snapshot(session?.status === 'completed' ? null : session);
  }
  if (action === 'start') {
    const parsed = startSchema.safeParse(body);
    if (!parsed.success) return json({ error:'专注参数无效' },400);
    if (current) {
      const old = advanceFocus(readFocus(current), now);
      if (old.status !== 'completed' || !await persist(current, old)) return conflict();
    }
    const s = startFocus({ ...parsed.data, id:crypto.randomUUID() }, now);
    const result = await db.prepare(`INSERT INTO study_focus_sessions
      (id,owner,course,doc_id,mode,target_minutes,pages_json,started_at,last_activity_at)
      SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM study_focus_sessions WHERE owner=? AND status!='completed')`)
      .bind(s.id,owner,s.course,s.docId ?? null,s.mode,s.targetMinutes,focusSnapshot(s),now,now,owner).run();
    return result.meta.changes ? snapshot(s) : conflict();
  }
  if (action !== 'heartbeat' && action !== 'pause' && action !== 'resume' && action !== 'complete') return json({error:'Not found'},404);
  const parsed = command.safeParse(body);
  if (!parsed.success) return json({error:'无效的学习事件'},400);
  if (!current || current.id !== parsed.data.sessionId) return json({error:'未找到专注会话'},404);
  const event = parsed.data;
  if (event.docId && event.docId !== current.doc_id && !event.course) {
    // Flashcard events carry a document and page but no course.
    const doc = await db.prepare('SELECT course FROM documents WHERE owner=? AND id=?')
      .bind(owner,event.docId).first<{course:string}>();
    event.course = doc?.course;
  }
  const session = advanceFocus(readFocus(current),now,{ ...event, action });
  return await persist(current,session) ? snapshot(session) : conflict();
}
