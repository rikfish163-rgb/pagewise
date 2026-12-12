import type { FocusActivityKind, FocusSessionState } from './v3-contract.ts';

export const defaultAfkThresholdMs = 90_000;
export const focusActivities = ['page_turn','scroll','selection','ask','note_edit','flashcard_flip','highlight'] as const satisfies readonly FocusActivityKind[];
export type FocusCommand = {
  action?: 'heartbeat' | 'pause' | 'resume' | 'complete';
  activity?: FocusActivityKind;
  page?: number;
};
type Span = { start: number; end: number; afk: boolean };
export type FocusTelemetry = FocusSessionState & {
  cursor: number;
  afkThresholdMs: number;
  activeMs: number;
  afkMs: number;
  resumed?: boolean;
  breakUntil?: number;
  spans: Span[];
  visits: { at: number; lastAt?: number; page: number }[];
};

export function startFocus(input: Pick<FocusSessionState,'id'|'course'|'mode'|'docId'> & {
  targetMinutes?: number; page?: number; afkThresholdMs?: number;
}, now: number): FocusTelemetry {
  const { page, afkThresholdMs = defaultAfkThresholdMs, targetMinutes, ...identity } = input;
  return {
    ...identity, startedAt: now, lastActivityAt: now, cursor: now, afkThresholdMs,
    targetMinutes: input.mode === 'countup' ? 0 : targetMinutes ?? 25,
    activeMs: 0, afkMs: 0, activeSeconds: 0, afkPausedSeconds: 0, activityEvents: 0,
    status: 'active', pagesVisited: page ? [page] : [], spans: [], visits: page ? [{at:now,page}] : [],
  };
}

// A heartbeat advances the accounting cursor only. Settle the old interval before
// processing activity so a late event can never retroactively validate idle time.
export function advanceFocus(previous: FocusTelemetry, time: number, command: FocusCommand = {}): FocusTelemetry {
  if (previous.status === 'completed') return previous;
  const now = Math.max(time, previous.cursor);
  const s: FocusTelemetry = { ...previous, resumed: false, spans: [...previous.spans] };
  function accrue(end: number, afk: boolean) {
    if (end <= s.cursor) return;
    const last = s.spans.at(-1);
    if (last && last.afk === afk && last.end === s.cursor) s.spans[s.spans.length - 1] = { ...last, end };
    else s.spans.push({ start: s.cursor, end, afk });
    if (afk) s.afkMs += end - s.cursor;
    else s.activeMs += end - s.cursor;
    s.cursor = end;
    s.activeSeconds = Math.floor(s.activeMs / 1000);
    s.afkPausedSeconds = Math.floor(s.afkMs / 1000);
  }
  if (s.status === 'active') {
    const idleAt = s.lastActivityAt + s.afkThresholdMs;
    const goalAt = s.mode === 'pomodoro' ? s.cursor + s.targetMinutes * 60000 - s.activeMs : Infinity;
    accrue(Math.min(now, idleAt, goalAt), false);
    if (s.cursor >= goalAt) return { ...s, status:'completed', endedAt:s.cursor, breakUntil:s.cursor + 300000 };
    if (now >= idleAt) s.status = 'paused_afk';
  }
  if (s.status === 'paused_afk') accrue(now, true);
  s.cursor = now;
  const { activity, page, action } = command;
  const genuine = activity && focusActivities.includes(activity) && s.status !== 'paused_manual';
  if (genuine || (action === 'resume' && s.status !== 'active')) {
    s.resumed = s.status === 'paused_afk';
    s.status = 'active';
    s.lastActivityAt = now;
    if (genuine) {
      s.activityEvents++;
      if (page && !s.pagesVisited.includes(page)) s.pagesVisited = [...s.pagesVisited, page];
      const last = s.visits.at(-1);
      if (page && last?.page === page && now - (last.lastAt ?? last.at) <= s.afkThresholdMs) {
        s.visits = [...s.visits.slice(0,-1), { ...last, lastAt:now }];
      } else if (page) s.visits = [...s.visits, { at:now, page }];
    }
  }
  if (action === 'pause') s.status = 'paused_manual';
  if (action === 'complete') return { ...s, status: 'completed', endedAt: now };
  return s;
}

export type FocusRow = {
  id: string; course: string; doc_id: string | null; mode: FocusSessionState['mode']; target_minutes: number;
  active_seconds: number; afk_paused_seconds: number; activity_events: number; pages_json: string;
  status: FocusSessionState['status']; started_at: number; last_activity_at: number; ended_at: number | null;
};

// The frozen schema has no heartbeat cursor. Co-locate it with the visit timeline,
// retaining support for the original plain page arrays.
export function focusSnapshot(s: FocusTelemetry) {
  const { cursor, afkThresholdMs, activeMs, afkMs, pagesVisited, spans, visits, breakUntil } = s;
  return JSON.stringify({ cursor, afkThresholdMs, activeMs, afkMs, pagesVisited, spans, visits, breakUntil });
}

export function readFocus(row: FocusRow): FocusTelemetry {
  const snapshot = JSON.parse(row.pages_json);
  const legacy = Array.isArray(snapshot);
  const activeMs = row.active_seconds * 1000, afkMs = row.afk_paused_seconds * 1000;
  return {
    id: row.id, course: row.course, docId: row.doc_id ?? undefined, mode: row.mode, targetMinutes: row.target_minutes,
    activeSeconds: row.active_seconds, afkPausedSeconds: row.afk_paused_seconds, activityEvents: row.activity_events,
    status: row.status, startedAt: row.started_at, lastActivityAt: row.last_activity_at, endedAt: row.ended_at ?? undefined,
    ...(legacy ? {
      activeMs, afkMs, afkThresholdMs: defaultAfkThresholdMs, pagesVisited: snapshot, spans: [], visits: [],
      cursor: Math.max(row.last_activity_at, row.started_at + activeMs + afkMs),
    } : snapshot),
  };
}

export function focusForDay(rows: FocusRow[], start: number, end: number, now: number) {
  let active = 0, afk = 0;
  const pages = new Set<string>();
  for (const row of rows) {
    const s = advanceFocus(readFocus(row), now);
    const startedToday = s.startedAt >= start && s.startedAt < end;
    let recordedActive = 0, recordedAfk = 0;
    for (const span of s.spans) {
      const ms = Math.max(0, Math.min(end, span.end) - Math.max(start, span.start));
      if (span.afk) { afk += ms; recordedAfk += span.end - span.start; }
      else { active += ms; recordedActive += span.end - span.start; }
    }
    if (startedToday) {
      active += s.activeMs - recordedActive;
      afk += s.afkMs - recordedAfk;
    }
    if (!s.docId) continue;
    const timed = new Set(s.visits.map(v => v.page));
    const visited = startedToday ? s.pagesVisited.filter(page => !timed.has(page)) : [];
    for (const v of s.visits) if ((v.lastAt ?? v.at) >= start && v.at < end) visited.push(v.page);
    for (const page of visited) pages.add(s.docId + ':' + page);
  }
  return { activeSeconds: Math.floor(active/1000), afkPausedSeconds: Math.floor(afk/1000), pages };
}

export function logicalDay(now: number, timeZone = 'Asia/Shanghai') {
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone, year:'numeric', month:'2-digit', day:'2-digit' });
  const digestDate = fmt.format(now);
  // Find local midnights even in zones with DST transitions.
  function boundary(lo: number, hi: number, date: string) {
    while (hi - lo > 1) {
      const mid = Math.floor((hi + lo) / 2);
      if (fmt.format(mid) < date) lo = mid;
      else hi = mid;
    }
    return hi;
  }
  const start = boundary(now - 2 * 86400000, now, digestDate);
  const tomorrow = new Date(Date.parse(digestDate) + 86400000).toISOString().slice(0, 10);
  return { start, end: boundary(now, now + 2 * 86400000, tomorrow), digestDate };
}
