/**
 * Unified Memory v4 Signal Bus & Evidence Invalidation Helpers.
 * Frozen Phase-0 contract; full BKT/FSRS/FTS5 engine owned by W1 (mem-engine).
 */
import type { MemorySignalInput, TopicMasteryDelta } from '../lib/v4-memory-contract.ts';
import { getLogicalNow } from './dev-clock.ts';

function isMissingSchemaError(error: unknown): boolean {
  return error instanceof Error && /no such (?:table|column)/i.test(error.message);
}

/**
 * Records an idempotent learning signal into `memory_signal_events`.
 * Safe no-op on pre-0018 partial schemas so legacy migration tests never break.
 */
export async function recordMemorySignal(
  db: D1Database,
  owner: string,
  input: MemorySignalInput,
  now?: number,
): Promise<TopicMasteryDelta | null> {
  const course = input.course.trim();
  const dedupeKey = input.dedupeKey.trim();
  if (!owner || !course || !dedupeKey) return null;
  const occurredAt = input.occurredAt ?? now ?? (await getLogicalNow(db, owner));
  const topicKey = input.topicKey?.trim() || null;
  const weight = typeof input.weight === 'number' && Number.isFinite(input.weight) ? input.weight : 1.0;

  try {
    await db
      .prepare(
        `INSERT INTO memory_signal_events
          (id, owner, course, topic_key, doc_id, page, thread_id, turn_id, source_kind, outcome, error_type, weight, dedupe_key, payload_json, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner, dedupe_key) DO NOTHING`,
      )
      .bind(
        crypto.randomUUID(),
        owner,
        course,
        topicKey,
        input.docId ?? null,
        typeof input.page === 'number' && Number.isInteger(input.page) && input.page > 0 ? input.page : null,
        input.threadId ?? null,
        input.turnId ?? null,
        input.sourceKind,
        input.outcome,
        input.errorType ?? null,
        weight,
        dedupeKey,
        JSON.stringify(input.payload ?? {}),
        occurredAt,
      )
      .run();
  } catch (error) {
    if (isMissingSchemaError(error)) return null;
    throw error;
  }

  return null;
}

/**
 * Builds a D1 statement to invalidate `memory_evidence` rows at or after `fromTurn`
 * inside the same atomic transaction as a thread replace/regenerate commit (QA P0-02 / MEM D1).
 */
export function buildInvalidateEvidenceStmt(
  db: D1Database,
  owner: string,
  threadId: string,
  fromTurn: number,
  now: number,
): D1PreparedStatement {
  const safeFromTurn = Math.max(0, Math.floor(fromTurn));
  return db
    .prepare(
      `UPDATE memory_evidence
       SET invalidated_at = COALESCE(invalidated_at, ?)
       WHERE owner = ? AND thread_id = ? AND turn >= ?`,
    )
    .bind(now, owner, threadId, safeFromTurn);
}

/**
 * Builds a D1 statement to clear any in-flight `memory_jobs` for a course when thread history changes.
 */
export function buildCancelMemoryJobsStmt(
  db: D1Database,
  owner: string,
  course: string,
): D1PreparedStatement {
  return db
    .prepare('DELETE FROM memory_jobs WHERE owner = ? AND course = ?')
    .bind(owner, course);
}

/**
 * Lazily ensures the rebuildable FTS5 virtual table exists (outside `0018_memory_v4.sql`
 * so DDL migrations stay 0-DML and D1 SQL exports stay clean until populated).
 */
export async function ensureMemoryFts(db: D1Database): Promise<boolean> {
  try {
    await db
      .prepare(
        `CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
          entity_key UNINDEXED,
          owner UNINDEXED,
          course UNINDEXED,
          topic_key UNINDEXED,
          tokens,
          tokenize='unicode61'
        )`,
      )
      .run();
    return true;
  } catch {
    return false;
  }
}

export type MemoryAskRetrievalInput = {
  db: D1Database;
  owner: string;
  course: string;
  threadId: string;
  question: string;
  selectionText?: string | null;
};

export type MemoryAskRetrievalResult = {
  topicKeys: string[];
  snippets: string[];
};

/**
 * Phase-0 zero-cost multi-channel retrieval hook for `threads/:id/ask` (owned by W1, called by W3).
 * Returns empty results in Phase-0 baseline so existing retrieval behavior is preserved until W1 lands.
 */
export async function retrieveMemoryForAsk(
  _input: MemoryAskRetrievalInput,
): Promise<MemoryAskRetrievalResult> {
  return { topicKeys: [], snippets: [] };
}
