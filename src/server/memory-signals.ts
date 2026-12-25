/**
 * Unified Memory v4 Signal Bus, Evidence Invalidation, FTS5 Index Sync,
 * Concept Graph & Zero-Cost Four-Channel Hybrid Retrieval Engine (W1: mem-engine).
 */
import {
  advanceTopicFsrsCard,
  clampPercent,
  classifyMemoryBand,
  computeFsrsRetrievability,
  DAY_MS,
  DEFAULT_BKT_PARAMS,
  deserializeFsrsCard,
  outcomeToFsrsGrade,
  serializeFsrsCard,
  updateBktState,
} from '../lib/memory-bkt.ts';
import {
  buildFtsMatchQuery,
  extractConceptAliases,
  extractMemoryTokens,
  fuseRrfChannels,
  normalizeConceptKey,
  tokenizeForMemoryFts,
  type RrfChannelName,
} from '../lib/memory-fts.ts';
import type {
  MemoryEdgeRelation,
  MemoryFeedbackAction,
  MemorySignalInput,
  TopicMasteryDelta,
} from '../lib/v4-memory-contract.ts';
import { getLogicalNow } from './dev-clock.ts';
import { Rating } from 'ts-fsrs';

const affected = (result: D1Result) =>
  result.meta?.changes ?? (result as unknown as { changes: number }).changes ?? 0;

function isMissingSchemaError(error: unknown): boolean {
  return error instanceof Error && /no such (?:table|column|module)/i.test(error.message);
}

function safeParseJsonObject(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

type TopicStateRow = {
  mastery_score: number;
  weakness_score: number;
  gap_count: number;
  progress_count: number;
  practice_count: number;
  last_gap_at: number | null;
  last_progress_at: number | null;
  last_reviewed_at: number | null;
  next_review_at: number | null;
  summary: string | null;
  updated_at: number;
  bkt_mastery?: number | null;
  diagnostic_confidence?: number | null;
  fsrs_state_json?: string | null;
  signal_counts_json?: string | null;
  root_cause_topic_key?: string | null;
  resolved_at?: number | null;
  dismissed_at?: number | null;
  revision?: number | null;
};

type MasteryRow = {
  topic_key: string;
  mastered_at?: number | null;
};

async function readMasteryRow(
  db: D1Database,
  owner: string,
  course: string,
  topicKey: string,
): Promise<MasteryRow | null> {
  try {
    return await db
      .prepare('SELECT topic_key, mastered_at FROM memory_mastery WHERE owner = ? AND course = ? AND topic_key = ?')
      .bind(owner, course, topicKey)
      .first<MasteryRow>();
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
    try {
      return await db
        .prepare('SELECT topic_key FROM memory_mastery WHERE owner = ? AND course = ? AND topic_key = ?')
        .bind(owner, course, topicKey)
        .first<MasteryRow>();
    } catch (inner) {
      if (isMissingSchemaError(inner)) return null;
      throw inner;
    }
  }
}

async function resolveTopicKey(
  db: D1Database,
  owner: string,
  course: string,
  input: MemorySignalInput,
): Promise<string | null> {
  const explicit = input.topicKey?.trim();
  if (explicit) return explicit;

  const rawTopic = input.topic?.trim();
  if (rawTopic) {
    const aliasNorm = normalizeConceptKey(rawTopic);
    if (aliasNorm) {
      try {
        const aliasRow = await db
          .prepare('SELECT topic_key FROM memory_concept_aliases WHERE owner = ? AND course = ? AND alias_norm = ? LIMIT 1')
          .bind(owner, course, aliasNorm)
          .first<{ topic_key: string }>();
        if (aliasRow?.topic_key) return aliasRow.topic_key;
      } catch (error) {
        if (!isMissingSchemaError(error)) throw error;
      }
      return aliasNorm;
    }
  }

  if (input.threadId) {
    try {
      if (input.turnId) {
        const byTurn = await db
          .prepare(
            `SELECT topic_key FROM memory_evidence
             WHERE owner = ? AND thread_id = ? AND turn_id = ? AND invalidated_at IS NULL AND topic_key IS NOT NULL
             ORDER BY asked_at DESC LIMIT 1`,
          )
          .bind(owner, input.threadId, input.turnId)
          .first<{ topic_key: string }>();
        if (byTurn?.topic_key) return byTurn.topic_key;
      }
      const byThread = await db
        .prepare(
          `SELECT topic_key FROM memory_evidence
           WHERE owner = ? AND thread_id = ? AND invalidated_at IS NULL AND topic_key IS NOT NULL
           ORDER BY asked_at DESC, turn DESC LIMIT 1`,
        )
        .bind(owner, input.threadId)
        .first<{ topic_key: string }>();
      if (byThread?.topic_key) return byThread.topic_key;
    } catch (error) {
      if (!isMissingSchemaError(error)) throw error;
    }
  }

  return null;
}

/**
 * Upserts a normalized concept alias into `memory_concept_aliases`.
 */
export async function upsertConceptAlias(
  db: D1Database,
  params: {
    owner: string;
    course: string;
    topicKey: string;
    canonicalName: string;
    alias: string;
    origin?: string;
    now?: number;
  },
): Promise<void> {
  const aliasNorm = normalizeConceptKey(params.alias);
  if (!aliasNorm || !params.topicKey || !params.course || !params.owner) return;
  const updatedAt = params.now ?? Date.now();
  try {
    await db
      .prepare(
        `INSERT INTO memory_concept_aliases (owner, course, alias_norm, topic_key, canonical_name, origin, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner, course, alias_norm) DO UPDATE SET
           topic_key = excluded.topic_key,
           canonical_name = excluded.canonical_name,
           updated_at = excluded.updated_at`,
      )
      .bind(
        params.owner,
        params.course,
        aliasNorm,
        params.topicKey,
        params.canonicalName.slice(0, 80),
        params.origin ?? 'auto',
        updatedAt,
      )
      .run();
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }
}

/**
 * Upserts a directed concept edge into `memory_topic_edges`.
 * Direction convention: `fromTopicKey prerequisite toTopicKey` means `fromTopicKey` is a prerequisite of `toTopicKey`.
 */
export async function upsertConceptEdge(
  db: D1Database,
  params: {
    owner: string;
    course: string;
    fromTopicKey: string;
    toTopicKey: string;
    relation: MemoryEdgeRelation;
    weight?: number;
    confidence?: number;
    origin?: string;
    validTo?: number | null;
    now?: number;
  },
): Promise<void> {
  if (!params.owner || !params.course || !params.fromTopicKey || !params.toTopicKey) return;
  if (params.fromTopicKey === params.toTopicKey) return;
  const weight = typeof params.weight === 'number' && Number.isFinite(params.weight)
    ? Math.max(0.05, Math.min(1, params.weight))
    : 0.6;
  const confidence = typeof params.confidence === 'number' && Number.isFinite(params.confidence)
    ? Math.max(0.05, Math.min(1, params.confidence))
    : 0.7;
  const updatedAt = params.now ?? Date.now();
  try {
    await db
      .prepare(
        `INSERT INTO memory_topic_edges
          (owner, course, from_topic_key, to_topic_key, relation, weight, confidence, origin, valid_to, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner, course, from_topic_key, to_topic_key, relation) DO UPDATE SET
           weight = excluded.weight,
           confidence = excluded.confidence,
           origin = excluded.origin,
           valid_to = excluded.valid_to,
           updated_at = excluded.updated_at`,
      )
      .bind(
        params.owner,
        params.course,
        params.fromTopicKey,
        params.toTopicKey,
        params.relation,
        weight,
        confidence,
        params.origin ?? 'ai',
        params.validTo ?? null,
        updatedAt,
      )
      .run();
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }
}

export type CourseTopicEdge = {
  fromTopicKey: string;
  toTopicKey: string;
  relation: MemoryEdgeRelation;
  weight: number;
  confidence: number;
};

const DEFAULT_GRAPH_RELATIONS: readonly MemoryEdgeRelation[] = ['prerequisite', 'contrast', 'resolves'];

/**
 * Lists active directed concept edges strictly scoped to `(owner, course)` at zero LLM cost.
 * Consumed by NoteGraphView / memory insights to render course-isolated knowledge relations.
 */
export async function listCourseTopicEdges(
  db: D1Database,
  owner: string,
  course: string,
  options?: { relations?: readonly MemoryEdgeRelation[]; now?: number },
): Promise<CourseTopicEdge[]> {
  const cleanCourse = course.trim();
  if (!owner || !cleanCourse) return [];
  const now = options?.now ?? Date.now();
  const allowed = new Set(options?.relations?.length ? options.relations : DEFAULT_GRAPH_RELATIONS);
  try {
    const res = await db
      .prepare(
        `SELECT from_topic_key, to_topic_key, relation, weight, confidence
         FROM memory_topic_edges
         WHERE owner = ? AND course = ? AND (valid_to IS NULL OR valid_to > ?)
         ORDER BY weight DESC, confidence DESC, from_topic_key ASC, to_topic_key ASC`,
      )
      .bind(owner, cleanCourse, now)
      .all<EdgeRow>();
    return res.results
      .filter((row) => allowed.has(row.relation))
      .map((row) => ({
        fromTopicKey: row.from_topic_key,
        toTopicKey: row.to_topic_key,
        relation: row.relation,
        weight: row.weight,
        confidence: row.confidence,
      }));
  } catch (error) {
    if (isMissingSchemaError(error)) return [];
    throw error;
  }
}

/**
 * Records a cold-start self-assessment probe result with zero BKT capability inflation:
 * - `knewIt === true`: logs `neutral` (K unchanged, raises coverage confidence only)
 * - `knewIt === false`: logs `friction` (K unchanged, raises diagnostic attention)
 */
export async function recordColdProbeResult(
  db: D1Database,
  owner: string,
  params: {
    course: string;
    topicKey?: string;
    topic?: string;
    docId?: string;
    page?: number;
    knewIt: boolean;
    dedupeKey: string;
    occurredAt?: number;
  },
  now?: number,
): Promise<TopicMasteryDelta | null> {
  return recordMemorySignal(
    db,
    owner,
    {
      course: params.course,
      topicKey: params.topicKey,
      topic: params.topic,
      docId: params.docId,
      page: params.page,
      sourceKind: 'drill',
      outcome: params.knewIt ? 'neutral' : 'friction',
      weight: 0,
      dedupeKey: params.dedupeKey,
      payload: { probeSelf: true, knewIt: params.knewIt },
      occurredAt: params.occurredAt,
    },
    now,
  );
}

/**
 * Records an idempotent learning signal into `memory_signal_events` and incrementally
 * updates `memory_topic_state` using pure-TS BKT (K, C) + official ts-fsrs@5.4.2 (R, due).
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
  const topicKey = await resolveTopicKey(db, owner, course, input);
  const isColdProbeSelf = input.payload?.probeSelf === true;
  // Cold-start self-assessment never inflates or penalizes BKT capability K directly.
  const effectiveOutcome = isColdProbeSelf
    ? (input.outcome === 'positive' || input.outcome === 'neutral' ? 'neutral' : 'friction')
    : input.outcome;
  const weight = isColdProbeSelf
    ? 0
    : (typeof input.weight === 'number' && Number.isFinite(input.weight) ? input.weight : 1.0);

  let inserted = false;
  try {
    const res = await db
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
        effectiveOutcome,
        input.errorType ?? null,
        weight,
        dedupeKey,
        JSON.stringify(input.payload ?? {}),
        occurredAt,
      )
      .run();
    inserted = affected(res) > 0;
  } catch (error) {
    if (isMissingSchemaError(error)) return null;
    throw error;
  }

  if (!topicKey) return null;

  let existing: TopicStateRow | null = null;
  try {
    existing = await db
      .prepare(
        `SELECT mastery_score, weakness_score, gap_count, progress_count, practice_count,
                last_gap_at, last_progress_at, last_reviewed_at, next_review_at, summary, updated_at,
                bkt_mastery, diagnostic_confidence, fsrs_state_json, signal_counts_json,
                root_cause_topic_key, resolved_at, dismissed_at, revision
         FROM memory_topic_state
         WHERE owner = ? AND course = ? AND topic_key = ?`,
      )
      .bind(owner, course, topicKey)
      .first<TopicStateRow>();
  } catch (error) {
    if (isMissingSchemaError(error)) return null;
    throw error;
  }

  const masteryRow = await readMasteryRow(db, owner, course, topicKey);
  const prevBkt = typeof existing?.bkt_mastery === 'number' && Number.isFinite(existing.bkt_mastery)
    ? existing.bkt_mastery
    : DEFAULT_BKT_PARAMS.pInit;
  const prevConf = typeof existing?.diagnostic_confidence === 'number' && Number.isFinite(existing.diagnostic_confidence)
    ? existing.diagnostic_confidence
    : 0.25;
  const prevFsrsCard = deserializeFsrsCard(existing?.fsrs_state_json, occurredAt);
  const prevMasteryPct = existing ? clampPercent(existing.mastery_score) : clampPercent(prevBkt * 100);
  const prevWeakness = existing ? clampPercent(existing.weakness_score) : 0;

  // Idempotent duplicate replay: do NOT double-count or mutate state; return stable snapshot.
  if (!inserted) {
    const retrievabilityPct = clampPercent(
      computeFsrsRetrievability(prevFsrsCard, occurredAt, 3, existing?.last_reviewed_at ?? occurredAt) * 100,
    );
    const band = classifyMemoryBand({
      pKnown: prevBkt,
      confidence: prevConf,
      weaknessScore: prevWeakness,
      manuallyMastered: Boolean(masteryRow),
      masteryBroken: false,
      hasDirectEvidence: (existing?.gap_count ?? 0) + (existing?.progress_count ?? 0) > 0,
    });
    return {
      topicKey,
      course,
      prevMasteryPct,
      masteryPct: prevMasteryPct,
      retrievabilityPct,
      band,
      updatedAt: existing?.updated_at ?? occurredAt,
    };
  }

  const signalCounts = safeParseJsonObject(existing?.signal_counts_json);
  signalCounts[input.sourceKind] = (signalCounts[input.sourceKind] ?? 0) + 1;

  let nextBkt = prevBkt;
  let nextConf = prevConf;
  let nextFsrsCard = prevFsrsCard;
  let gapCount = existing?.gap_count ?? 0;
  let progressCount = existing?.progress_count ?? 0;
  let practiceCount = existing?.practice_count ?? 0;
  let lastGapAt = existing?.last_gap_at ?? null;
  let lastProgressAt = existing?.last_progress_at ?? null;
  let lastReviewedAt = existing?.last_reviewed_at ?? null;
  let nextReviewAt = existing?.next_review_at ?? occurredAt + 3 * DAY_MS;
  let weaknessScore = prevWeakness;
  let masteryScore = prevMasteryPct;
  let resolvedAt = existing?.resolved_at ?? null;
  let dismissedAt = existing?.dismissed_at ?? null;
  let summary = existing?.summary ?? (input.topic?.trim() ? input.topic.trim().slice(0, 240) : null);
  let manuallyMastered = Boolean(masteryRow);
  let masteryBroken = false;

  if (input.sourceKind === 'feedback') {
    const action = input.payload?.action as MemoryFeedbackAction | undefined;
    if (action === 'confirm_mastered') {
      nextBkt = Math.max(prevBkt, 0.92);
      nextConf = Math.max(prevConf, 0.78);
      nextFsrsCard = advanceTopicFsrsCard(prevFsrsCard, Rating.Easy, occurredAt);
      masteryScore = 95;
      weaknessScore = Math.min(prevWeakness, 8);
      lastReviewedAt = occurredAt;
      nextReviewAt = occurredAt + 21 * DAY_MS;
      resolvedAt = occurredAt;
      dismissedAt = null;
      manuallyMastered = true;
      try {
        await db
          .prepare(
            `INSERT INTO memory_mastery (owner, course, topic_key, mastered_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(owner, course, topic_key) DO UPDATE SET mastered_at = excluded.mastered_at`,
          )
          .bind(owner, course, topicKey, occurredAt)
          .run();
      } catch (error) {
        if (!isMissingSchemaError(error)) throw error;
      }
    } else if (action === 'dismiss_false_positive') {
      weaknessScore = 0;
      dismissedAt = occurredAt;
      resolvedAt = occurredAt;
      lastReviewedAt = occurredAt;
    } else if (action === 'snooze') {
      const rawDays = typeof input.payload?.snoozeDays === 'number' && Number.isFinite(input.payload.snoozeDays)
        ? input.payload.snoozeDays
        : 3;
      const snoozeDays = Math.max(1, Math.min(30, Math.round(rawDays)));
      lastReviewedAt = occurredAt;
      nextReviewAt = occurredAt + snoozeDays * DAY_MS;
    }
  } else {
    const updatedBkt = updateBktState(
      { pKnown: prevBkt, confidence: prevConf },
      { sourceKind: input.sourceKind, outcome: effectiveOutcome, weight },
    );
    nextBkt = updatedBkt.pKnown;
    nextConf = updatedBkt.confidence;

    const fsrsGrade = isColdProbeSelf ? null : outcomeToFsrsGrade(effectiveOutcome, input.sourceKind);
    if (fsrsGrade !== null) {
      nextFsrsCard = advanceTopicFsrsCard(prevFsrsCard, fsrsGrade, occurredAt);
      lastReviewedAt = occurredAt;
      nextReviewAt = Math.max(occurredAt + DAY_MS, nextFsrsCard.due.getTime());
    }

    // D3: Newer negative evidence strictly after `mastered_at` breaks manual mastery shield!
    if (effectiveOutcome === 'negative' && manuallyMastered) {
      const mAt = masteryRow?.mastered_at;
      if (mAt == null || occurredAt > mAt) {
        masteryBroken = true;
        manuallyMastered = false;
        try {
          await db
            .prepare('DELETE FROM memory_mastery WHERE owner = ? AND course = ? AND topic_key = ?')
            .bind(owner, course, topicKey)
            .run();
        } catch (error) {
          if (!isMissingSchemaError(error)) throw error;
        }
      }
    }

    if (effectiveOutcome === 'negative') {
      gapCount += 1;
      lastGapAt = Math.max(lastGapAt ?? 0, occurredAt);
      const bump = input.sourceKind === 'exam' || input.sourceKind === 'drill' ? 30
        : input.sourceKind === 'flashcard' ? 22
          : 26;
      weaknessScore = clampPercent(Math.max(prevWeakness + bump * Math.min(1.2, weight), (1 - nextBkt) * 85));
      resolvedAt = null;
      dismissedAt = null;
      nextReviewAt = Math.min(nextReviewAt, occurredAt + DAY_MS);
    } else if (effectiveOutcome === 'positive') {
      progressCount += 1;
      lastProgressAt = Math.max(lastProgressAt ?? 0, occurredAt);
      weaknessScore = clampPercent(Math.max(0, prevWeakness * 0.62 - 10));
      if (weaknessScore <= 10 && nextBkt >= 0.8) {
        resolvedAt = occurredAt;
      }
    } else if (effectiveOutcome === 'partial') {
      practiceCount += 1;
      weaknessScore = clampPercent(Math.max(prevWeakness * 0.9, (1 - nextBkt) * 55));
    } else if (effectiveOutcome === 'friction') {
      practiceCount += 1;
      weaknessScore = Math.max(prevWeakness, 14);
    } else {
      practiceCount += 1;
    }

    if (manuallyMastered && !masteryBroken) {
      masteryScore = 95;
      weaknessScore = Math.min(weaknessScore, 10);
    } else if (progressCount === 0 && effectiveOutcome !== 'positive') {
      masteryScore = Math.min(55, clampPercent(nextBkt * 100));
    } else {
      masteryScore = Math.min(92, clampPercent(nextBkt * 100));
    }

    const payloadSummary = typeof input.payload?.summary === 'string'
      ? input.payload.summary.trim().slice(0, 240)
      : typeof input.payload?.misconception === 'string'
        ? input.payload.misconception.trim().slice(0, 240)
        : '';
    if (payloadSummary) summary = payloadSummary;
  }

  const fsrsStateJson = nextFsrsCard ? serializeFsrsCard(nextFsrsCard) : existing?.fsrs_state_json ?? null;
  const retrievabilityPct = clampPercent(
    computeFsrsRetrievability(nextFsrsCard, occurredAt, 3, lastReviewedAt ?? occurredAt) * 100,
  );
  const band = classifyMemoryBand({
    pKnown: nextBkt,
    confidence: nextConf,
    weaknessScore,
    manuallyMastered,
    masteryBroken,
    hasDirectEvidence: gapCount > 0 || progressCount > 0 || input.sourceKind === 'feedback',
  });

  try {
    await db
      .prepare(
        `INSERT INTO memory_topic_state (
           owner, course, topic_key, mastery_score, weakness_score,
           gap_count, progress_count, practice_count,
           last_gap_at, last_progress_at, last_reviewed_at, next_review_at,
           summary, updated_at,
           bkt_mastery, diagnostic_confidence, fsrs_state_json, signal_counts_json,
           resolved_at, dismissed_at, revision
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(owner, course, topic_key) DO UPDATE SET
           mastery_score = excluded.mastery_score,
           weakness_score = excluded.weakness_score,
           gap_count = excluded.gap_count,
           progress_count = excluded.progress_count,
           practice_count = excluded.practice_count,
           last_gap_at = excluded.last_gap_at,
           last_progress_at = excluded.last_progress_at,
           last_reviewed_at = COALESCE(excluded.last_reviewed_at, memory_topic_state.last_reviewed_at),
           next_review_at = excluded.next_review_at,
           summary = COALESCE(excluded.summary, memory_topic_state.summary),
           updated_at = excluded.updated_at,
           bkt_mastery = excluded.bkt_mastery,
           diagnostic_confidence = excluded.diagnostic_confidence,
           fsrs_state_json = COALESCE(excluded.fsrs_state_json, memory_topic_state.fsrs_state_json),
           signal_counts_json = excluded.signal_counts_json,
           resolved_at = excluded.resolved_at,
           dismissed_at = excluded.dismissed_at,
           revision = memory_topic_state.revision + 1`,
      )
      .bind(
        owner,
        course,
        topicKey,
        masteryScore,
        weaknessScore,
        gapCount,
        progressCount,
        practiceCount,
        lastGapAt,
        lastProgressAt,
        lastReviewedAt,
        nextReviewAt,
        summary,
        occurredAt,
        Number(nextBkt.toFixed(4)),
        Number(nextConf.toFixed(4)),
        fsrsStateJson,
        JSON.stringify(signalCounts),
        resolvedAt,
        dismissedAt,
      )
      .run();
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }

  // Keep concept aliases & searchable index updated for newly signaled topics.
  if (input.topic?.trim()) {
    const canonical = input.topic.trim().slice(0, 80);
    const aliases = extractConceptAliases(canonical);
    for (const alias of aliases) {
      await upsertConceptAlias(db, {
        owner,
        course,
        topicKey,
        canonicalName: canonical,
        alias,
        origin: input.sourceKind,
        now: occurredAt,
      });
    }
    const tokens = tokenizeForMemoryFts([canonical, summary ?? ''].join(' '), aliases);
    if (tokens) {
      await syncMemorySearchDoc(db, {
        entityKey: `${owner}:${course}:${topicKey}`,
        owner,
        course,
        topicKey,
        tokens,
        now: occurredAt,
      });
    }
  }

  return {
    topicKey,
    course,
    prevMasteryPct,
    masteryPct: masteryScore,
    retrievabilityPct,
    band,
    updatedAt: occurredAt,
  };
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
 * Builds a D1 statement to invalidate a `memory_signal_events` row by `dedupeKey`
 * inside an atomic batch (preserving any earlier `invalidated_at` timestamp).
 */
export function buildInvalidateSignalStmt(
  db: D1Database,
  owner: string,
  dedupeKey: string,
  now: number,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE memory_signal_events
       SET invalidated_at = COALESCE(invalidated_at, ?)
       WHERE owner = ? AND dedupe_key = ?`,
    )
    .bind(now, owner, dedupeKey);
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

/**
 * Writes a pre-tokenized search document into `memory_search_docs` and keeps `memory_fts` in sync.
 */
export async function syncMemorySearchDoc(
  db: D1Database,
  doc: {
    entityKey: string;
    owner: string;
    course: string;
    topicKey: string;
    tokens: string;
    now?: number;
  },
): Promise<void> {
  if (!doc.entityKey || !doc.owner || !doc.course || !doc.topicKey || !doc.tokens.trim()) return;
  const updatedAt = doc.now ?? Date.now();
  try {
    await db
      .prepare(
        `INSERT INTO memory_search_docs (entity_key, owner, course, topic_key, tokens, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(entity_key) DO UPDATE SET
           course = excluded.course,
           topic_key = excluded.topic_key,
           tokens = excluded.tokens,
           updated_at = excluded.updated_at`,
      )
      .bind(doc.entityKey, doc.owner, doc.course, doc.topicKey, doc.tokens, updatedAt)
      .run();
  } catch (error) {
    if (isMissingSchemaError(error)) return;
    throw error;
  }

  const hasFts = await ensureMemoryFts(db);
  if (!hasFts) return;
  try {
    await db.prepare('DELETE FROM memory_fts WHERE entity_key = ?').bind(doc.entityKey).run();
    await db
      .prepare('INSERT INTO memory_fts (entity_key, owner, course, topic_key, tokens) VALUES (?, ?, ?, ?, ?)')
      .bind(doc.entityKey, doc.owner, doc.course, doc.topicKey, doc.tokens)
      .run();
  } catch {
    // FTS5 is strictly rebuildable from memory_search_docs.
  }
}

/**
 * Rebuilds `memory_fts` rows from the authoritative regular table `memory_search_docs`.
 */
export async function rebuildMemoryFts(
  db: D1Database,
  owner: string,
  course?: string,
): Promise<number> {
  const hasFts = await ensureMemoryFts(db);
  if (!hasFts) return 0;
  try {
    const docs = course
      ? await db
          .prepare('SELECT entity_key, owner, course, topic_key, tokens FROM memory_search_docs WHERE owner = ? AND course = ?')
          .bind(owner, course)
          .all<{ entity_key: string; owner: string; course: string; topic_key: string; tokens: string }>()
      : await db
          .prepare('SELECT entity_key, owner, course, topic_key, tokens FROM memory_search_docs WHERE owner = ?')
          .bind(owner)
          .all<{ entity_key: string; owner: string; course: string; topic_key: string; tokens: string }>();

    if (course) {
      await db.prepare('DELETE FROM memory_fts WHERE owner = ? AND course = ?').bind(owner, course).run();
    } else {
      await db.prepare('DELETE FROM memory_fts WHERE owner = ?').bind(owner).run();
    }

    for (const row of docs.results) {
      await db
        .prepare('INSERT INTO memory_fts (entity_key, owner, course, topic_key, tokens) VALUES (?, ?, ?, ?, ?)')
        .bind(row.entity_key, row.owner, row.course, row.topic_key, row.tokens)
        .run();
    }
    return docs.results.length;
  } catch (error) {
    if (isMissingSchemaError(error)) return 0;
    throw error;
  }
}

/**
 * D8: Removes stale `memory_topic_state`, `memory_search_docs`, `memory_fts`, `memory_mastery`,
 * `memory_concept_aliases`, and `memory_topic_edges` rows for topics whose documents were
 * moved out of a course or deleted, while preserving topics backed by active evidence or
 * active course-level learning signals.
 */
export async function cleanupStaleMemorySnapshots(
  db: D1Database,
  owner: string,
  course?: string,
): Promise<number> {
  if (!owner) return 0;
  const courseClause = course ? ' AND s.course = ?' : '';
  const bindParams = course ? [owner, course] : [owner];

  let staleRows: Array<{ course: string; topic_key: string }> = [];
  try {
    const query = `
      SELECT s.course, s.topic_key
      FROM memory_topic_state s
      WHERE s.owner = ?${courseClause}
        AND NOT EXISTS (
          SELECT 1
          FROM memory_evidence e
          JOIN threads t ON t.id = e.thread_id AND t.owner = e.owner
          JOIN documents d ON d.id = t.doc_id AND d.owner = e.owner
          WHERE e.owner = s.owner
            AND d.course = s.course
            AND e.topic_key = s.topic_key
            AND e.invalidated_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1
          FROM memory_signal_events ev
          WHERE ev.owner = s.owner
            AND ev.course = s.course
            AND ev.topic_key = s.topic_key
            AND ev.invalidated_at IS NULL
            AND ev.source_kind <> 'feedback'
            AND (
              ev.doc_id IS NULL
              OR EXISTS (
                SELECT 1 FROM documents d2
                WHERE d2.id = ev.doc_id AND d2.owner = ev.owner AND d2.course = ev.course
              )
            )
        )`;
    const res = await db.prepare(query).bind(...bindParams).all<{ course: string; topic_key: string }>();
    staleRows = res.results;
  } catch (error) {
    if (isMissingSchemaError(error)) return 0;
    throw error;
  }

  if (!staleRows.length) return 0;

  let removed = 0;
  for (const row of staleRows) {
    const entityKey = `${owner}:${row.course}:${row.topic_key}`;
    try {
      const del = await db
        .prepare('DELETE FROM memory_topic_state WHERE owner = ? AND course = ? AND topic_key = ?')
        .bind(owner, row.course, row.topic_key)
        .run();
      removed += affected(del);
      await db
        .prepare('DELETE FROM memory_search_docs WHERE owner = ? AND course = ? AND topic_key = ?')
        .bind(owner, row.course, row.topic_key)
        .run()
        .catch(() => {});
      await db
        .prepare('DELETE FROM memory_fts WHERE entity_key = ?')
        .bind(entityKey)
        .run()
        .catch(() => {});
      await db
        .prepare('DELETE FROM memory_concept_aliases WHERE owner = ? AND course = ? AND topic_key = ?')
        .bind(owner, row.course, row.topic_key)
        .run()
        .catch(() => {});
      await db
        .prepare('DELETE FROM memory_mastery WHERE owner = ? AND course = ? AND topic_key = ?')
        .bind(owner, row.course, row.topic_key)
        .run()
        .catch(() => {});
    } catch (error) {
      if (!isMissingSchemaError(error)) throw error;
    }
  }
  return removed;
}

/* ==================== Four-Channel Zero-Cost Hybrid Retrieval ==================== */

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

export type RankedTopicHit = {
  topicKey: string;
  score: number;
  channels: RrfChannelName[];
};

type EdgeRow = {
  from_topic_key: string;
  to_topic_key: string;
  relation: MemoryEdgeRelation;
  weight: number;
  confidence: number;
};

const RELATION_DIFFUSION_WEIGHT: Record<MemoryEdgeRelation, { upstream: number; downstream: number }> = {
  prerequisite: { upstream: 1.0, downstream: 0.65 },
  contrast: { upstream: 0.85, downstream: 0.85 },
  resolves: { upstream: 0.85, downstream: 0.85 },
  applies_to: { upstream: 0.72, downstream: 0.72 },
  extends: { upstream: 0.62, downstream: 0.68 },
};

/**
 * Lazily ensures active `memory_evidence` topics for `(owner, course)` have rows in
 * `memory_search_docs` and `memory_fts` so FTS5/BM25 retrieval works immediately even
 * for pre-existing or directly inserted evidence.
 */
async function ensureCourseSearchDocsSynced(
  db: D1Database,
  owner: string,
  course: string,
  now: number,
): Promise<void> {
  try {
    const missing = await db
      .prepare(
        `SELECT e.topic_key AS topicKey,
                MAX(e.topic) AS topic,
                GROUP_CONCAT(COALESCE(e.question_snapshot, json_extract(t.messages, '$['||(e.turn-1)||'].content'), ''), ' ') AS questions,
                GROUP_CONCAT(COALESCE(e.detail, ''), ' ') AS details,
                GROUP_CONCAT(COALESCE(e.misconception, ''), ' ') AS misconceptions,
                GROUP_CONCAT(DISTINCT d.name) AS files
         FROM memory_evidence e
         JOIN threads t ON t.id = e.thread_id AND t.owner = e.owner
         JOIN documents d ON d.id = t.doc_id AND d.owner = e.owner
         LEFT JOIN memory_search_docs s
           ON s.owner = e.owner AND s.course = d.course AND s.topic_key = e.topic_key
         WHERE e.owner = ? AND d.course = ? AND e.topic_key IS NOT NULL AND e.invalidated_at IS NULL
           AND s.entity_key IS NULL
         GROUP BY e.topic_key
         LIMIT 60`,
      )
      .bind(owner, course)
      .all<{
        topicKey: string;
        topic: string | null;
        questions: string | null;
        details: string | null;
        misconceptions: string | null;
        files: string | null;
      }>();

    for (const row of missing.results) {
      const canonical = (row.topic ?? row.topicKey).trim();
      const aliases = extractConceptAliases(canonical);
      for (const alias of aliases) {
        await upsertConceptAlias(db, {
          owner,
          course,
          topicKey: row.topicKey,
          canonicalName: canonical,
          alias,
          origin: 'auto',
          now,
        });
      }
      const tokens = tokenizeForMemoryFts(
        [canonical, row.questions ?? '', row.details ?? '', row.misconceptions ?? '', row.files ?? ''].join(' '),
        aliases,
      );
      if (tokens) {
        await syncMemorySearchDoc(db, {
          entityKey: `${owner}:${course}:${row.topicKey}`,
          owner,
          course,
          topicKey: row.topicKey,
          tokens,
          now,
        });
      }
    }
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }
}

/**
 * Runs 1–2 hop directed graph diffusion over `memory_topic_edges` starting from seed topics.
 */
export function diffuseConceptGraph(
  seedTopicKeys: readonly string[],
  edges: readonly EdgeRow[],
  limit = 16,
): string[] {
  if (!seedTopicKeys.length || !edges.length) return [];
  const seedSet = new Set(seedTopicKeys);
  const scores = new Map<string, number>();

  const hop1 = new Map<string, number>();
  for (const seed of seedTopicKeys) {
    for (const edge of edges) {
      const relWeights = RELATION_DIFFUSION_WEIGHT[edge.relation] ?? { upstream: 0.6, downstream: 0.6 };
      const base = Math.max(0.1, edge.weight) * Math.max(0.1, edge.confidence);
      if (edge.to_topic_key === seed && !seedSet.has(edge.from_topic_key)) {
        const s = base * relWeights.upstream;
        hop1.set(edge.from_topic_key, Math.max(hop1.get(edge.from_topic_key) ?? 0, s));
        scores.set(edge.from_topic_key, (scores.get(edge.from_topic_key) ?? 0) + s);
      } else if (edge.from_topic_key === seed && !seedSet.has(edge.to_topic_key)) {
        const s = base * relWeights.downstream;
        hop1.set(edge.to_topic_key, Math.max(hop1.get(edge.to_topic_key) ?? 0, s));
        scores.set(edge.to_topic_key, (scores.get(edge.to_topic_key) ?? 0) + s);
      }
    }
  }

  // Hop 2 (decayed by 0.55)
  for (const [node, nodeScore] of hop1) {
    for (const edge of edges) {
      const relWeights = RELATION_DIFFUSION_WEIGHT[edge.relation] ?? { upstream: 0.6, downstream: 0.6 };
      const base = nodeScore * 0.55 * Math.max(0.1, edge.weight) * Math.max(0.1, edge.confidence);
      if (edge.to_topic_key === node && !seedSet.has(edge.from_topic_key) && edge.from_topic_key !== node) {
        scores.set(edge.from_topic_key, (scores.get(edge.from_topic_key) ?? 0) + base * relWeights.upstream);
      } else if (edge.from_topic_key === node && !seedSet.has(edge.to_topic_key) && edge.to_topic_key !== node) {
        scores.set(edge.to_topic_key, (scores.get(edge.to_topic_key) ?? 0) + base * relWeights.downstream);
      }
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key]) => key);
}

/**
 * Executes the four-channel zero-cost hybrid primary retrieval (Memory D2):
 *  1. Exact / Alias / Math-Symbol match (budget 8)
 *  2. D1 `memory_fts` FTS5/BM25 pre-tokenized search (budget 24)
 *  3. 1–2 hop directed concept graph diffusion over `memory_topic_edges` (budget 16)
 *  4. Current chapter / document context & nearby weak spots (budget 8)
 * Merged via Reciprocal Rank Fusion (RRF, k=60).
 */
export async function retrieveMemoryRankedTopics(
  input: MemoryAskRetrievalInput,
  now = Date.now(),
): Promise<RankedTopicHit[]> {
  const { db, owner, course, threadId, question, selectionText } = input;
  if (!owner || !course) return [];

  const queryText = [selectionText ?? '', question ?? ''].filter(Boolean).join(' ').trim();
  const queryTokens = extractMemoryTokens(queryText);
  const queryNorm = normalizeConceptKey(queryText);
  const queryAliases = new Set(extractConceptAliases(queryText).map(normalizeConceptKey).filter(Boolean));
  const hasTopicSignal = queryTokens.length > 0;

  await ensureCourseSearchDocsSynced(db, owner, course, now);

  // Exclude dismissed topics.
  const dismissedKeys = new Set<string>();
  try {
    const dismissed = await db
      .prepare('SELECT topic_key FROM memory_topic_state WHERE owner = ? AND course = ? AND dismissed_at IS NOT NULL')
      .bind(owner, course)
      .all<{ topic_key: string }>();
    for (const row of dismissed.results) dismissedKeys.add(row.topic_key);
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }

  // Channel 1: Exact concept key, canonical name, & alias match (budget 8).
  const exactScores = new Map<string, number>();
  if (hasTopicSignal) {
    try {
      const aliases = await db
        .prepare('SELECT alias_norm, topic_key, canonical_name FROM memory_concept_aliases WHERE owner = ? AND course = ?')
        .bind(owner, course)
        .all<{ alias_norm: string; topic_key: string; canonical_name: string }>();

      for (const row of aliases.results) {
        if (dismissedKeys.has(row.topic_key)) continue;
        const aliasNorm = row.alias_norm;
        if (!aliasNorm || aliasNorm.length < 2) continue;
        if (queryAliases.has(aliasNorm) || queryTokens.includes(aliasNorm)) {
          exactScores.set(row.topic_key, Math.max(exactScores.get(row.topic_key) ?? 0, 100 + aliasNorm.length));
        } else if (aliasNorm.length >= 2 && queryNorm.includes(aliasNorm)) {
          exactScores.set(row.topic_key, Math.max(exactScores.get(row.topic_key) ?? 0, 60 + aliasNorm.length));
        }
      }
    } catch (error) {
      if (!isMissingSchemaError(error)) throw error;
    }

    // Also match directly against active topic keys/names from memory_evidence.
    try {
      const topics = await db
        .prepare(
          `SELECT DISTINCT e.topic_key AS topicKey, e.topic
           FROM memory_evidence e
           JOIN threads t ON t.id = e.thread_id AND t.owner = e.owner
           JOIN documents d ON d.id = t.doc_id AND d.owner = e.owner
           WHERE e.owner = ? AND d.course = ? AND e.topic_key IS NOT NULL AND e.invalidated_at IS NULL AND e.thread_id <> ?`,
        )
        .bind(owner, course, threadId || '')
        .all<{ topicKey: string; topic: string | null }>();

      for (const row of topics.results) {
        if (dismissedKeys.has(row.topicKey)) continue;
        const normKey = normalizeConceptKey(row.topic ?? row.topicKey);
        if (!normKey || normKey.length < 2) continue;
        if (queryNorm.includes(normKey) || queryAliases.has(normKey)) {
          exactScores.set(row.topicKey, Math.max(exactScores.get(row.topicKey) ?? 0, 90 + normKey.length));
        }
      }
    } catch (error) {
      if (!isMissingSchemaError(error)) throw error;
    }
  }
  const exactKeys = [...exactScores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([k]) => k);

  // Channel 2: D1 FTS5 + BM25 pre-tokenized search (budget 24).
  const ftsKeys: string[] = [];
  const ftsMatchQuery = hasTopicSignal ? buildFtsMatchQuery(queryText) : null;
  if (ftsMatchQuery) {
    const hasFts = await ensureMemoryFts(db);
    let ftsSucceeded = false;
    if (hasFts) {
      try {
        const ftsRes = await db
          .prepare(
            `SELECT d.topic_key AS topicKey, bm25(memory_fts) AS rankScore
             FROM memory_fts
             JOIN memory_search_docs d ON d.entity_key = memory_fts.entity_key
             WHERE memory_fts MATCH ? AND d.owner = ? AND d.course = ?
             ORDER BY bm25(memory_fts) ASC
             LIMIT 24`,
          )
          .bind(ftsMatchQuery, owner, course)
          .all<{ topicKey: string; rankScore: number }>();
        ftsSucceeded = true;
        for (const row of ftsRes.results) {
          if (!dismissedKeys.has(row.topicKey) && !ftsKeys.includes(row.topicKey)) {
            ftsKeys.push(row.topicKey);
          }
        }
      } catch {
        ftsSucceeded = false;
      }
    }

    // Fallback to token-overlap over memory_search_docs if FTS5 is unavailable.
    if (!ftsSucceeded) {
      try {
        const docs = await db
          .prepare('SELECT topic_key, tokens FROM memory_search_docs WHERE owner = ? AND course = ?')
          .bind(owner, course)
          .all<{ topic_key: string; tokens: string }>();
        const querySet = new Set(queryTokens);
        const scored: Array<{ key: string; score: number }> = [];
        for (const row of docs.results) {
          if (dismissedKeys.has(row.topic_key)) continue;
          const docTokens = row.tokens.split(/\s+/);
          let overlap = 0;
          for (const tok of docTokens) if (querySet.has(tok)) overlap++;
          if (overlap > 0) scored.push({ key: row.topic_key, score: overlap / Math.sqrt(docTokens.length + 1) });
        }
        scored.sort((a, b) => b.score - a.score);
        for (const item of scored.slice(0, 24)) ftsKeys.push(item.key);
      } catch (error) {
        if (!isMissingSchemaError(error)) throw error;
      }
    }
  }

  // Channel 3: 1–2 hop directed concept graph diffusion (budget 16).
  let graphKeys: string[] = [];
  const seeds = [...new Set([...exactKeys.slice(0, 4), ...ftsKeys.slice(0, 4)])];
  if (seeds.length) {
    try {
      const edgeRes = await db
        .prepare(
          `SELECT from_topic_key, to_topic_key, relation, weight, confidence
           FROM memory_topic_edges
           WHERE owner = ? AND course = ? AND (valid_to IS NULL OR valid_to > ?)`,
        )
        .bind(owner, course, now)
        .all<EdgeRow>();
      graphKeys = diffuseConceptGraph(seeds, edgeRes.results, 16)
        .filter(key => !dismissedKeys.has(key));
    } catch (error) {
      if (!isMissingSchemaError(error)) throw error;
    }
  }

  // Channel 4: Current chapter / same-document nearby-page context (budget 8).
  // Conservative abstention: only pull same-document chapter context when the query has real topic signal
  // or directly anchors to the same document page with active weak/shaky evidence.
  const contextKeys: string[] = [];
  if (threadId && hasTopicSignal) {
    try {
      const currentThread = await db
        .prepare('SELECT doc_id, page FROM threads WHERE id = ? AND owner = ?')
        .bind(threadId, owner)
        .first<{ doc_id: string; page: number }>();
      if (currentThread) {
        const nearby = await db
          .prepare(
            `SELECT e.topic_key AS topicKey,
                    MIN(ABS(COALESCE(json_extract(t.messages, '$['||(e.turn-1)||'].page'), t.page) - ?)) AS pageDist,
                    MAX(CASE WHEN e.kind = 'gap' THEN 1 ELSE 0 END) AS hasGap,
                    MAX(e.asked_at) AS latestAt
             FROM memory_evidence e
             JOIN threads t ON t.id = e.thread_id AND t.owner = e.owner
             WHERE e.owner = ? AND t.doc_id = ? AND e.thread_id <> ?
               AND e.topic_key IS NOT NULL AND e.invalidated_at IS NULL
             GROUP BY e.topic_key
             HAVING pageDist <= 3
             ORDER BY hasGap DESC, pageDist ASC, latestAt DESC
             LIMIT 8`,
          )
          .bind(currentThread.page, owner, currentThread.doc_id, threadId)
          .all<{ topicKey: string }>();
        for (const row of nearby.results) {
          if (!dismissedKeys.has(row.topicKey)) contextKeys.push(row.topicKey);
        }
      }
    } catch (error) {
      if (!isMissingSchemaError(error)) throw error;
    }
  }

  // RRF Fusion across all 4 channels.
  const fused = fuseRrfChannels([
    { channel: 'exact', weight: 1.6, keys: exactKeys },
    { channel: 'fts', weight: 1.3, keys: ftsKeys },
    { channel: 'graph', weight: 0.95, keys: graphKeys },
    { channel: 'context', weight: 0.7, keys: contextKeys },
  ]);

  return fused.map(item => ({
    topicKey: item.key,
    score: item.score,
    channels: item.channels,
  }));
}

/**
 * Zero-cost four-channel hybrid primary retrieval hook for `threads/:id/ask` (owned by W1, called by W3).
 * Never requires an LLM call; returns top matched `topicKeys` and evidence-grounded `snippets`.
 */
export async function retrieveMemoryForAsk(
  input: MemoryAskRetrievalInput,
): Promise<MemoryAskRetrievalResult> {
  const ranked = await retrieveMemoryRankedTopics(input);
  if (!ranked.length) return { topicKeys: [], snippets: [] };

  const topKeys = ranked.slice(0, 5).map(item => item.topicKey);
  const snippets: string[] = [];

  for (const topicKey of topKeys) {
    try {
      const ev = await input.db
        .prepare(
          `SELECT e.topic, e.detail, e.misconception, e.kind, d.name AS file,
                  COALESCE(json_extract(t.messages, '$['||(e.turn-1)||'].page'), t.page) AS page,
                  COALESCE(e.question_snapshot, json_extract(t.messages, '$['||(e.turn-1)||'].content')) AS question
           FROM memory_evidence e
           JOIN threads t ON t.id = e.thread_id AND t.owner = e.owner
           JOIN documents d ON d.id = t.doc_id AND d.owner = e.owner
           WHERE e.owner = ? AND d.course = ? AND e.topic_key = ?
             AND e.thread_id <> ? AND e.invalidated_at IS NULL
           ORDER BY CASE WHEN e.kind = 'gap' THEN 0 ELSE 1 END, e.asked_at DESC
           LIMIT 2`,
        )
        .bind(input.owner, input.course, topicKey, input.threadId || '')
        .all<{
          topic: string | null;
          detail: string | null;
          misconception: string | null;
          kind: string | null;
          file: string;
          page: number;
          question: string | null;
        }>();

      for (const row of ev.results) {
        const label = row.topic || topicKey;
        const clue = row.misconception || row.detail || row.question?.slice(0, 120) || '';
        if (clue) {
          snippets.push(`[${label} · ${row.file} p.${row.page}] ${clue}`);
        }
      }
    } catch (error) {
      if (isMissingSchemaError(error)) break;
      throw error;
    }
  }

  return { topicKeys: topKeys, snippets };
}
