import { buildClockState } from '../lib/dev-clock.ts';
import type { DevClockState } from '../lib/v3-contract.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_OFFSET_MS = 365 * DAY_MS;

export function isDevClockEnabled(): boolean {
  return process.env.NODE_ENV !== 'production';
}

export async function getClockOffsetMs(db: D1Database, owner: string): Promise<number> {
  if (!isDevClockEnabled() || !owner) return 0;
  try {
    const row = await db
      .prepare('SELECT offset_ms FROM dev_clock_offsets WHERE owner = ?')
      .bind(owner)
      .first<{ offset_ms: number }>();
    return typeof row?.offset_ms === 'number' && Number.isFinite(row.offset_ms) ? row.offset_ms : 0;
  } catch (error) {
    if (error instanceof Error && /no such table: (main\.)?dev_clock_offsets/i.test(error.message)) {
      return 0;
    }
    throw error;
  }
}

export async function getLogicalNow(db: D1Database, owner: string, realNow = Date.now()): Promise<number> {
  if (!isDevClockEnabled()) return realNow;
  return realNow + (await getClockOffsetMs(db, owner));
}

export async function getDevClockState(db: D1Database, owner: string, realNow = Date.now()): Promise<DevClockState> {
  const enabled = isDevClockEnabled();
  const offsetMs = enabled ? await getClockOffsetMs(db, owner) : 0;
  return buildClockState(offsetMs, realNow, enabled);
}

export async function setClockOffsetMs(
  db: D1Database,
  owner: string,
  offsetMs: number,
  realNow = Date.now(),
): Promise<DevClockState> {
  if (!isDevClockEnabled()) {
    return buildClockState(0, realNow, false);
  }
  const clamped = Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, Math.trunc(offsetMs)));
  await db
    .prepare(
      `INSERT INTO dev_clock_offsets (owner, offset_ms, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(owner) DO UPDATE SET offset_ms = excluded.offset_ms, updated_at = excluded.updated_at`,
    )
    .bind(owner, clamped, realNow)
    .run();
  return buildClockState(clamped, realNow, true);
}

export async function handleDevClockRequest(
  request: Request,
  db: D1Database,
  owner: string,
): Promise<Response> {
  const json = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

  if (!isDevClockEnabled()) {
    return json({ error: 'Not found' }, 404);
  }

  const realNow = Date.now();
  if (request.method === 'GET') {
    return json(await getDevClockState(db, owner, realNow));
  }
  if (request.method === 'DELETE') {
    return json(await setClockOffsetMs(db, owner, 0, realNow));
  }
  if (request.method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      advanceDays?: number;
      advanceHours?: number;
      setHour?: number;
      reset?: boolean;
    };
    if (body.reset === true) {
      return json(await setClockOffsetMs(db, owner, 0, realNow));
    }
    let offset = await getClockOffsetMs(db, owner);
    if (typeof body.advanceDays === 'number' && Number.isFinite(body.advanceDays)) {
      offset += Math.trunc(body.advanceDays * DAY_MS);
    }
    if (typeof body.advanceHours === 'number' && Number.isFinite(body.advanceHours)) {
      offset += Math.trunc(body.advanceHours * 60 * 60 * 1000);
    }
    if (typeof body.setHour === 'number' && Number.isInteger(body.setHour) && body.setHour >= 0 && body.setHour <= 23) {
      const current = new Date(realNow + offset);
      const target = new Date(current);
      target.setHours(body.setHour, 0, 0, 0);
      offset = target.getTime() - realNow;
    }
    return json(await setClockOffsetMs(db, owner, offset, realNow));
  }

  return json({ error: 'Method not allowed' }, 405);
}
