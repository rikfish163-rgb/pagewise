import { requestedPages } from '../lib/page-references.ts';
import {
  computeProjectDiagnostics,
  computeTopicDiagnostics,
  isMemoryErrorType,
  makeIndexTask,
  readModelObject,
  type Evidence,
  type IndexJob,
  type IndexSample,
  type MemoryErrorType,
  type MemoryKind,
  type MemorySourceRef,
  type ProjectMemoryView,
  type TopicCard,
} from '../lib/learning-memory.ts';
import {
  extractConceptAliases,
  normalizeConceptKey,
  tokenizeForMemoryFts,
} from '../lib/memory-fts.ts';
import { detectPendingFriction, type PendingFrictionThread } from './memory-retrieval.ts';
import {
  cleanupStaleMemorySnapshots,
  recordMemorySignal,
  retrieveMemoryRankedTopics,
  syncMemorySearchDoc,
  upsertConceptAlias,
} from './memory-signals.ts';
import { recordLearnerSignal } from './learner-profile-service.ts';
import type { StudySignal } from '../lib/learner-profile.ts';

const batchSize = 5;
const normalize = normalizeConceptKey;
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';

type StoredEvidence = Evidence & {
  turn: number;
  topicKey: string;
  topic: string;
  legacyMastered: number;
  confidence?: number | null;
  misconception?: string | null;
  errorType?: string | null;
  turnId?: string | null;
  currentTurnId?: string | null;
  sourceKind?: string | null;
};

type TopicIdentity = Pick<TopicCard, 'key' | 'topic'>;
export type JobSnapshot = {
  samples: Array<Pick<IndexSample, 'threadId' | 'turn' | 'askedAt'> & {
    turnId?: string | null;
    questionSnapshot?: string | null;
    docId?: string | null;
    page?: number | null;
  }>;
  existing: TopicIdentity[];
};
export type CompletedRecord = {
  threadId: string;
  turn: number;
  askedAt: number;
  turnId?: string | null;
  questionSnapshot?: string | null;
  docId?: string | null;
  page?: number | null;
  topicKey?: string;
  topic?: string;
  detail?: string;
  kind?: MemoryKind;
  confidence?: number | null;
  misconception?: string | null;
  errorType?: MemoryErrorType | null;
};

function unindexedFromClause(hasV4: boolean): string {
  const activeCondition = hasV4 ? ' AND e.invalidated_at IS NULL' : '';
  return `
  FROM threads t JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner
  JOIN json_each(t.messages) msg
  LEFT JOIN memory_evidence e ON e.owner=t.owner AND e.thread_id=t.id AND e.turn=CAST(msg.key AS INTEGER)${activeCondition}
  WHERE t.owner=? AND d.course=? AND e.turn IS NULL AND msg.key>0
    AND json_extract(msg.value,'$.role')='assistant'
    AND json_extract(t.messages,'$['||(msg.key-1)||'].role')='user'`;
}

const affected = (result: D1Result) => result.meta?.changes ?? (result as unknown as { changes: number }).changes;

function isMissingSchemaError(error: unknown): boolean {
  return error instanceof Error && /no such (?:table|column)/i.test(error.message);
}

function clampConfidence(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function evidencePages(question: string, fallback: number): number[] {
  try {
    const named = requestedPages(question);
    if (named.length) return named;
  } catch { /* Keep the recorded page for invalid or unsupported page ranges. */ }
  return [fallback];
}

export class ProjectMemory {
  private db: D1Database;
  private owner: string;
  private v2EvidenceColumns?: boolean;
  private v4EvidenceColumns?: boolean;
  private v4TopicStateColumns?: boolean;
  private v4MasteryColumns?: boolean;
  private pendingStateSync = new Set<string>();
  private pendingErrorSignals = new Map<string, StudySignal[]>();
  private pendingMemoryRecords = new Map<string, CompletedRecord[]>();

  constructor(db: D1Database, owner: string) {
    this.db = db;
    this.owner = owner;
  }

  private async hasV2EvidenceColumns(): Promise<boolean> {
    if (this.v2EvidenceColumns !== undefined) return this.v2EvidenceColumns;
    try {
      await this.db.prepare('SELECT confidence, misconception, error_type FROM memory_evidence LIMIT 0').all();
      this.v2EvidenceColumns = true;
    } catch (error) {
      if (isMissingSchemaError(error)) {
        this.v2EvidenceColumns = false;
      } else {
        throw error;
      }
    }
    return this.v2EvidenceColumns;
  }

  private async hasV4EvidenceColumns(): Promise<boolean> {
    if (this.v4EvidenceColumns !== undefined) return this.v4EvidenceColumns;
    try {
      await this.db
        .prepare('SELECT turn_id, question_snapshot, source_kind, invalidated_at, resolved_at FROM memory_evidence LIMIT 0')
        .all();
      this.v4EvidenceColumns = true;
      this.v2EvidenceColumns = true;
    } catch (error) {
      if (isMissingSchemaError(error)) {
        this.v4EvidenceColumns = false;
      } else {
        throw error;
      }
    }
    return this.v4EvidenceColumns;
  }

  private async hasV4TopicStateColumns(): Promise<boolean> {
    if (this.v4TopicStateColumns !== undefined) return this.v4TopicStateColumns;
    try {
      await this.db
        .prepare('SELECT bkt_mastery, diagnostic_confidence, fsrs_state_json, signal_counts_json, resolved_at, dismissed_at, revision FROM memory_topic_state LIMIT 0')
        .all();
      this.v4TopicStateColumns = true;
    } catch (error) {
      if (isMissingSchemaError(error)) {
        this.v4TopicStateColumns = false;
      } else {
        throw error;
      }
    }
    return this.v4TopicStateColumns;
  }

  private async hasV4MasteryColumns(): Promise<boolean> {
    if (this.v4MasteryColumns !== undefined) return this.v4MasteryColumns;
    try {
      await this.db.prepare('SELECT mastered_at FROM memory_mastery LIMIT 0').all();
      this.v4MasteryColumns = true;
    } catch (error) {
      if (isMissingSchemaError(error)) {
        this.v4MasteryColumns = false;
      } else {
        throw error;
      }
    }
    return this.v4MasteryColumns;
  }

  private async queryStoredEvidence(course: string): Promise<StoredEvidence[]> {
    const hasV4 = await this.hasV4EvidenceColumns();
    if (hasV4) {
      const result = await this.db
        .prepare(
          `SELECT e.thread_id AS threadId, e.turn, e.topic_key AS topicKey, e.topic, e.detail, e.kind,
                  e.asked_at AS askedAt, d.id AS documentId, d.name AS file,
                  COALESCE(json_extract(t.messages,'$['||(e.turn-1)||'].page'), t.page) AS page,
                  COALESCE(e.question_snapshot, json_extract(t.messages,'$['||(e.turn-1)||'].content')) AS question,
                  EXISTS(SELECT 1 FROM study_mastery m WHERE m.owner=e.owner AND m.thread_id=t.id
                    AND m.question=COALESCE(e.question_snapshot, json_extract(t.messages,'$['||(e.turn-1)||'].content'))) AS legacyMastered,
                  e.confidence, e.misconception, e.error_type AS errorType,
                  e.turn_id AS turnId,
                  json_extract(t.messages,'$['||(e.turn-1)||'].turnId') AS currentTurnId,
                  e.source_kind AS sourceKind
           FROM memory_evidence e
           JOIN threads t ON t.id=e.thread_id AND t.owner=e.owner
           JOIN documents d ON d.id=t.doc_id AND d.owner=e.owner
           WHERE e.owner=? AND d.course=? AND e.topic_key IS NOT NULL AND e.invalidated_at IS NULL
           ORDER BY e.asked_at DESC, e.turn DESC`,
        )
        .bind(this.owner, course)
        .all<StoredEvidence>();
      return result.results.filter(row => {
        // D1 guard: if the message at `turn-1` has an explicit turnId that differs from the
        // evidence's bound turnId, skip stale evidence even before explicit invalidation ran.
        if (row.turnId && row.currentTurnId && row.turnId !== row.currentTurnId) return false;
        return typeof row.question === 'string';
      });
    }

    const baseTail = `
      FROM memory_evidence e JOIN threads t ON t.id=e.thread_id AND t.owner=e.owner
      JOIN documents d ON d.id=t.doc_id AND d.owner=e.owner
      WHERE e.owner=? AND d.course=? AND e.topic_key IS NOT NULL
      ORDER BY e.asked_at DESC, e.turn DESC`;
    const baseSelect = `
      SELECT e.thread_id AS threadId, e.turn, e.topic_key AS topicKey, e.topic, e.detail, e.kind,
        e.asked_at AS askedAt, d.id AS documentId, d.name AS file,
        COALESCE(json_extract(t.messages,'$['||(e.turn-1)||'].page'),t.page) AS page,
        json_extract(t.messages,'$['||(e.turn-1)||'].content') AS question,
        EXISTS(SELECT 1 FROM study_mastery m WHERE m.owner=e.owner AND m.thread_id=t.id
          AND m.question=json_extract(t.messages,'$['||(e.turn-1)||'].content')) AS legacyMastered`;

    if (this.v2EvidenceColumns !== false) {
      try {
        const result = await this.db
          .prepare(`${baseSelect}, e.confidence, e.misconception, e.error_type AS errorType ${baseTail}`)
          .bind(this.owner, course)
          .all<StoredEvidence>();
        this.v2EvidenceColumns = true;
        return result.results;
      } catch (error) {
        if (!isMissingSchemaError(error)) throw error;
        this.v2EvidenceColumns = false;
      }
    }

    const legacy = await this.db
      .prepare(`${baseSelect} ${baseTail}`)
      .bind(this.owner, course)
      .all<StoredEvidence>();
    return legacy.results;
  }

  private async queryMasteredMap(course: string): Promise<Map<string, number | null>> {
    const hasV4Mastery = await this.hasV4MasteryColumns();
    const map = new Map<string, number | null>();
    if (hasV4Mastery) {
      const res = await this.db
        .prepare('SELECT topic_key, mastered_at FROM memory_mastery WHERE owner=? AND course=?')
        .bind(this.owner, course)
        .all<{ topic_key: string; mastered_at: number | null }>();
      for (const row of res.results) map.set(row.topic_key, row.mastered_at ?? null);
      return map;
    }
    const res = await this.db
      .prepare('SELECT topic_key FROM memory_mastery WHERE owner=? AND course=?')
      .bind(this.owner, course)
      .all<{ topic_key: string }>();
    for (const row of res.results) map.set(row.topic_key, null);
    return map;
  }

  async topics(course: string, now: number = Date.now()): Promise<TopicCard[]> {
    const [stored, masteredMap] = await Promise.all([
      this.queryStoredEvidence(course),
      this.queryMasteredMap(course),
    ]);
    const groups = new Map<string, TopicCard>();
    const allEvidenceByKey = new Map<string, Evidence[]>();
    const decided = new Set<string>();

    for (const row of stored) {
      const pages = evidencePages(row.question ?? '', row.page);
      const confidence = clampConfidence(row.confidence);
      const misconception = clean(row.misconception, 160);
      const errorType = isMemoryErrorType(row.errorType) ? row.errorType : undefined;
      const evidence: Evidence = {
        pages,
        documentId: row.documentId,
        threadId: row.threadId,
        turn: row.turn,
        ...(row.turnId ? { turnId: row.turnId } : {}),
        ...(row.sourceKind ? { sourceKind: row.sourceKind } : {}),
        file: row.file,
        page: pages[0],
        question: row.question ?? '',
        askedAt: row.askedAt,
        detail: row.detail,
        kind: row.kind,
        ...(confidence !== null ? { confidence } : {}),
        ...(misconception ? { misconception } : {}),
        ...(errorType ? { errorType } : {}),
      };
      const card = groups.get(row.topicKey) ?? { key: row.topicKey, topic: row.topic, stage: 'practice', count: 0, evidence: [] };
      groups.set(row.topicKey, card);
      card.count++;
      if (card.evidence.length < 6) card.evidence.push(evidence);
      const allList = allEvidenceByKey.get(row.topicKey) ?? [];
      allList.push(evidence);
      allEvidenceByKey.set(row.topicKey, allList);

      if (masteredMap.has(row.topicKey)) {
        card.stage = 'mastered';
      } else if (!decided.has(row.topicKey) && (row.legacyMastered || row.kind !== 'practice')) {
        card.stage = row.legacyMastered ? 'mastered' : row.kind === 'progress' ? 'practice' : 'review';
        decided.add(row.topicKey);
      }
    }

    for (const [key, card] of groups) {
      const allEvidence = allEvidenceByKey.get(key) ?? card.evidence;
      const hasMastery = masteredMap.has(key);
      const masteredAt = masteredMap.get(key) ?? null;
      const diag = computeTopicDiagnostics(allEvidence, card.stage === 'mastered', now, {
        masteredAt: hasMastery ? masteredAt : null,
      });
      card.diagnostics = diag;
      // D3: If a newer gap broke manual mastery, demote stage back to 'review'.
      if (diag.masteryBroken) {
        card.stage = 'review';
      } else if (card.stage === 'review' && diag.band === 'developing') {
        // D3: Sustained recovery graduates a topic out of 'review' into 'practice'.
        card.stage = 'practice';
      }
    }

    return [...groups.values()];
  }

  async searchCatalog(course: string, query: string, threadId: string) {
    const cards = (await this.topics(course)).flatMap(card => {
      const evidence = card.evidence.filter(source => source.threadId !== threadId);
      return evidence.length ? [{ ...card, evidence }] : [];
    });
    if (!cards.length) return [];

    // D2: Use four-channel zero-cost hybrid RRF retrieval (exact/alias + FTS5/BM25 + 1-2 hop graph + chapter context)
    // to prioritize genuinely relevant concepts even beyond the 40-card catalog window.
    const rankedHits = await retrieveMemoryRankedTopics({
      db: this.db,
      owner: this.owner,
      course,
      threadId,
      question: query,
    }).catch(() => []);

    const byKey = new Map(cards.map(card => [card.key, card]));
    const prioritized: TopicCard[] = [];
    const seen = new Set<string>();

    for (const hit of rankedHits) {
      const card = byKey.get(hit.topicKey);
      if (card && !seen.has(card.key)) {
        seen.add(card.key);
        prioritized.push(card);
      }
      if (prioritized.length >= 40) return prioritized;
    }

    const remainingCards = cards.filter(card => !seen.has(card.key));
    const fallback = selectMemoryCandidates(remainingCards, query, 40 - prioritized.length);
    return [...prioritized, ...fallback];
  }

  async view(course: string, now: number = Date.now()): Promise<ProjectMemoryView> {
    const hasV4 = await this.hasV4EvidenceColumns();
    const unindexedFrom = unindexedFromClause(hasV4);
    const activeEvidenceFilter = hasV4 ? ' AND e.invalidated_at IS NULL' : '';
    const unindexedThreadsQuery = `
      SELECT DISTINCT t.id AS threadId, d.id AS docId, d.name AS file, t.page AS page,
        t.selection_text AS selectionText, t.messages AS messages, t.created AS askedAt
      ${unindexedFrom}
      ORDER BY t.created DESC
      LIMIT 30`;
    const [cards, remaining, indexed, unindexedThreads] = await Promise.all([
      this.topics(course, now),
      this.db.prepare('SELECT COUNT(*) AS total ' + unindexedFrom).bind(this.owner, course).first<{ total: number }>(),
      this.db
        .prepare(
          `SELECT COUNT(*) AS total FROM memory_evidence e JOIN threads t ON t.id=e.thread_id AND t.owner=e.owner
           JOIN documents d ON d.id=t.doc_id AND d.owner=e.owner WHERE e.owner=? AND d.course=?${activeEvidenceFilter}`,
        )
        .bind(this.owner, course)
        .first<{ total: number }>(),
      this.db.prepare(unindexedThreadsQuery).bind(this.owner, course).all<PendingFrictionThread>(),
    ]);

    // D8: Automatically prune orphaned snapshots (e.g., after moving or deleting documents).
    if (hasV4) {
      await cleanupStaleMemorySnapshots(this.db, this.owner, course).catch(() => {});
    }

    const pendingSignals = detectPendingFriction(unindexedThreads.results);
    const base: ProjectMemoryView = { cards, remaining: remaining?.total ?? 0, indexed: indexed?.total ?? 0 };
    if (cards.length > 0 || pendingSignals.length > 0) {
      base.diagnostics = computeProjectDiagnostics(cards, pendingSignals, now);
    }
    return base;
  }

  async start(course: string, priorityThread?: string): Promise<{ job: IndexJob | null; busy?: boolean }> {
    const now = Date.now();
    const current = await this.db
      .prepare('SELECT expires_at FROM memory_jobs WHERE owner=? AND course=?')
      .bind(this.owner, course)
      .first<{ expires_at: number }>();
    if (current && current.expires_at > now) return { job: null, busy: true };

    const hasV4 = await this.hasV4EvidenceColumns();
    const unindexedFrom = unindexedFromClause(hasV4);
    const query = `SELECT t.id AS threadId, CAST(msg.key AS INTEGER) AS turn, d.id AS docId, d.name AS file,
      COALESCE(json_extract(t.messages,'$['||(msg.key-1)||'].page'),t.page) AS page,
      SUBSTR(json_extract(t.messages,'$['||(msg.key-1)||'].content'),1,1200) AS question,
      SUBSTR(json_extract(msg.value,'$.content'),1,1700) AS answer,
      SUBSTR(COALESCE(json_extract(t.messages,'$['||(msg.key-1)||'].excerpt'),t.selection_text,''),1,700) AS excerpt,
      CASE WHEN msg.key>=3 THEN COALESCE(SUBSTR(json_extract(t.messages,'$['||(msg.key-3)||'].content'),1,500),'') ELSE '' END AS previous,
      COALESCE(json_extract(t.messages,'$['||(msg.key-1)||'].createdAt'),t.created) AS askedAt,
      json_extract(t.messages,'$['||(msg.key-1)||'].turnId') AS turnId
      ${unindexedFrom} ORDER BY (t.id=?) DESC, askedAt DESC, turn DESC, t.id LIMIT ${batchSize}`;
    const { results } = await this.db
      .prepare(query)
      .bind(this.owner, course, priorityThread ?? '')
      .all<IndexSample & { docId?: string; turnId?: string | null }>();
    if (!results.length) return { job: null };

    const cards = selectMemoryCandidates(
      await this.topics(course),
      results.map(sample => sample.question + ' ' + sample.excerpt).join(' '),
    );
    const token = crypto.randomUUID();
    const snapshot: JobSnapshot = {
      samples: results.map(({ threadId, turn, askedAt, turnId, question, docId, page }) => ({
        threadId,
        turn,
        askedAt,
        turnId: typeof turnId === 'string' && turnId.trim() ? turnId.trim() : `${threadId}:${turn}:${askedAt}`,
        questionSnapshot: typeof question === 'string' ? question.slice(0, 1200) : null,
        docId: docId ?? null,
        page: typeof page === 'number' ? page : null,
      })),
      existing: cards.map(({ key, topic }) => ({ key, topic })),
    };
    const lease = await this.db
      .prepare(
        `INSERT INTO memory_jobs(owner,course,token,expires_at,samples) VALUES(?,?,?,?,?)
         ON CONFLICT(owner,course) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at,samples=excluded.samples
         WHERE memory_jobs.expires_at<=?`,
      )
      .bind(this.owner, course, token, now + 75_000, JSON.stringify(snapshot), now)
      .run();
    if (!affected(lease)) return { job: null, busy: true };
    return {
      job: {
        token,
        task: makeIndexTask(
          results.map(sample => ({ ...sample, page: evidencePages(sample.question, sample.page)[0] })),
          cards,
        ),
      },
    };
  }

  async cancel(course: string, token: string) {
    await this.db.prepare('DELETE FROM memory_jobs WHERE owner=? AND course=? AND token=?').bind(this.owner, course, token).run();
    // Site-model settlement invokes evidenceWrite() -> settleSiteMemory() -> cancel() in finally.
    // Sync memory_topic_state here so all three model paths persist topic diagnostics consistently.
    if (this.pendingStateSync.delete(course)) {
      await this.syncTopicStates(course).catch(() => { /* Pre-0010 DBs or transient read errors must not fail cleanup. */ });
    }
  }

  async finish(course: string, token: string, output: string) {
    try {
      const write = await this.evidenceWrite(course, token, output);
      await write.run();
      this.pendingStateSync.delete(course);
      await this.syncTopicStates(course);
    } finally {
      await this.cancel(course, token);
    }
  }

  // Site billing commits this evidence with its receipt in a single D1 transaction.
  async evidenceWrite(course: string, token: string, output: string) {
    const lease = await this.db
      .prepare('SELECT samples FROM memory_jobs WHERE owner=? AND course=? AND token=? AND expires_at>?')
      .bind(this.owner, course, token, Date.now())
      .first<{ samples: string }>();
    if (!lease) throw Error('这批整理已过期，请重试。');
    const snapshot = JSON.parse(lease.samples) as JobSnapshot;
    const completed = readEvidence(output, snapshot);
    const hasV4 = await this.hasV4EvidenceColumns();
    const hasV2 = hasV4 || (await this.hasV2EvidenceColumns());
    this.pendingStateSync.add(course);

    const priorRecords = this.pendingMemoryRecords.get(course) ?? [];
    this.pendingMemoryRecords.set(course, [...priorRecords, ...completed.filter(item => Boolean(item.topicKey))]);

    const gapErrorSignals: StudySignal[] = completed
      .filter((item): item is CompletedRecord & { kind: 'gap'; errorType: MemoryErrorType } =>
        item.kind === 'gap' && Boolean(item.errorType))
      .map((item) => ({
        kind: 'followup_why' as const,
        course,
        topic: item.topic,
        errorType: item.errorType,
        timestamp: item.askedAt,
      }));
    if (gapErrorSignals.length) {
      const prior = this.pendingErrorSignals.get(course) ?? [];
      this.pendingErrorSignals.set(course, [...prior, ...gapErrorSignals]);
    }

    // D1: Persist turn_id, question_snapshot, source_kind='qa', and allow re-indexing over
    // previously invalidated rows (invalidated_at IS NOT NULL) without overwriting valid rows.
    if (hasV4) {
      return this.db
        .prepare(
          `INSERT INTO memory_evidence(
             owner, thread_id, turn, topic_key, topic, detail, kind, asked_at,
             confidence, misconception, error_type, turn_id, question_snapshot, source_kind, invalidated_at, resolved_at
           )
           SELECT t.owner, t.id, value->>'$.turn', value->>'$.topicKey', value->>'$.topic', value->>'$.detail',
                  value->>'$.kind', value->>'$.askedAt', value->>'$.confidence', value->>'$.misconception',
                  value->>'$.errorType', value->>'$.turnId', value->>'$.questionSnapshot', 'qa', NULL, NULL
           FROM json_each(?) AS record
           JOIN threads t ON t.id=record.value->>'$.threadId'
           JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner
           JOIN memory_jobs j ON j.owner=t.owner AND j.course=d.course
           WHERE t.owner=? AND d.course=? AND j.token=? AND j.expires_at>?
           ON CONFLICT(owner, thread_id, turn) DO UPDATE SET
             topic_key = excluded.topic_key,
             topic = excluded.topic,
             detail = excluded.detail,
             kind = excluded.kind,
             asked_at = excluded.asked_at,
             confidence = excluded.confidence,
             misconception = excluded.misconception,
             error_type = excluded.error_type,
             turn_id = excluded.turn_id,
             question_snapshot = excluded.question_snapshot,
             source_kind = excluded.source_kind,
             invalidated_at = NULL,
             resolved_at = NULL
           WHERE memory_evidence.invalidated_at IS NOT NULL`,
        )
        .bind(JSON.stringify(completed), this.owner, course, token, Date.now());
    }

    // Recheck ownership, project, and lease in the write. Deleted or moved sources stay out.
    if (hasV2) {
      return this.db
        .prepare(
          `INSERT OR IGNORE INTO memory_evidence(owner,thread_id,turn,topic_key,topic,detail,kind,asked_at,confidence,misconception,error_type)
           SELECT t.owner,t.id,value->>'$.turn',value->>'$.topicKey',value->>'$.topic',value->>'$.detail',value->>'$.kind',value->>'$.askedAt',
             value->>'$.confidence',value->>'$.misconception',value->>'$.errorType'
           FROM json_each(?) AS record
           JOIN threads t ON t.id=record.value->>'$.threadId'
           JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner
           JOIN memory_jobs j ON j.owner=t.owner AND j.course=d.course
           WHERE t.owner=? AND d.course=? AND j.token=? AND j.expires_at>?`,
        )
        .bind(JSON.stringify(completed), this.owner, course, token, Date.now());
    }

    return this.db
      .prepare(
        `INSERT OR IGNORE INTO memory_evidence(owner,thread_id,turn,topic_key,topic,detail,kind,asked_at)
         SELECT t.owner,t.id,value->>'$.turn',value->>'$.topicKey',value->>'$.topic',value->>'$.detail',value->>'$.kind',value->>'$.askedAt'
         FROM json_each(?) AS record
         JOIN threads t ON t.id=record.value->>'$.threadId'
         JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner
         JOIN memory_jobs j ON j.owner=t.owner AND j.course=d.course
         WHERE t.owner=? AND d.course=? AND j.token=? AND j.expires_at>?`,
      )
      .bind(JSON.stringify(completed), this.owner, course, token, Date.now());
  }

  async syncTopicStates(course: string, onlyKey?: string, reviewedAt?: number, now = Date.now()): Promise<void> {
    const cards = await this.topics(course, now);
    const targets = onlyKey ? cards.filter(card => card.key === onlyKey) : cards;
    const hasV4State = await this.hasV4TopicStateColumns();

    if (targets.length > 0) {
      const statements = targets.map(card => {
        const diag = card.diagnostics ?? computeTopicDiagnostics(card.evidence, card.stage === 'mastered', now);
        // D8: Read full-history timestamps from diagnostics (never truncated to top 6 evidence).
        const lastGapAt = diag.lastGapAt !== undefined
          ? diag.lastGapAt
          : (card.evidence.find(item => item.kind === 'gap')?.askedAt ?? null);
        const lastProgressAt = diag.lastProgressAt !== undefined
          ? diag.lastProgressAt
          : (card.evidence.find(item => item.kind === 'progress')?.askedAt ?? null);
        const lastReviewedAt = reviewedAt ?? card.evidence[0]?.askedAt ?? null;
        const summary = clean(diag.latestMisconception ?? card.evidence[0]?.detail ?? '', 240) || null;
        const resolvedAt = card.stage === 'mastered' ? (reviewedAt ?? now) : null;

        if (hasV4State) {
          return this.db
            .prepare(
              `INSERT INTO memory_topic_state(
                 owner, course, topic_key, mastery_score, weakness_score,
                 gap_count, progress_count, practice_count,
                 last_gap_at, last_progress_at, last_reviewed_at, next_review_at,
                 summary, updated_at,
                 bkt_mastery, diagnostic_confidence, fsrs_state_json, resolved_at, revision
               ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
               ON CONFLICT(owner, course, topic_key) DO UPDATE SET
                 mastery_score=excluded.mastery_score,
                 weakness_score=excluded.weakness_score,
                 gap_count=excluded.gap_count,
                 progress_count=excluded.progress_count,
                 practice_count=excluded.practice_count,
                 last_gap_at=excluded.last_gap_at,
                 last_progress_at=excluded.last_progress_at,
                 last_reviewed_at=COALESCE(excluded.last_reviewed_at, memory_topic_state.last_reviewed_at),
                 next_review_at=excluded.next_review_at,
                 summary=excluded.summary,
                 updated_at=excluded.updated_at,
                 bkt_mastery=excluded.bkt_mastery,
                 diagnostic_confidence=excluded.diagnostic_confidence,
                 fsrs_state_json=COALESCE(excluded.fsrs_state_json, memory_topic_state.fsrs_state_json),
                 resolved_at=CASE WHEN excluded.resolved_at IS NOT NULL THEN excluded.resolved_at
                   WHEN excluded.weakness_score >= 20 THEN NULL ELSE memory_topic_state.resolved_at END,
                 dismissed_at=CASE WHEN excluded.last_gap_at IS NOT NULL AND memory_topic_state.dismissed_at IS NOT NULL
                   AND excluded.last_gap_at > memory_topic_state.dismissed_at THEN NULL ELSE memory_topic_state.dismissed_at END,
                 revision=memory_topic_state.revision + 1`,
            )
            .bind(
              this.owner,
              course,
              card.key,
              diag.masteryScore,
              diag.weaknessScore,
              diag.gapCount,
              diag.progressCount,
              diag.practiceCount,
              lastGapAt,
              lastProgressAt,
              lastReviewedAt,
              diag.nextReviewAt,
              summary,
              now,
              diag.bktMastery ?? 0.35,
              diag.diagnosticConfidence ?? 0.25,
              diag.fsrsStateJson ?? null,
              resolvedAt,
            );
        }

        return this.db
          .prepare(
            `INSERT INTO memory_topic_state(
               owner, course, topic_key, mastery_score, weakness_score,
               gap_count, progress_count, practice_count,
               last_gap_at, last_progress_at, last_reviewed_at, next_review_at,
               summary, updated_at
             ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
             ON CONFLICT(owner, course, topic_key) DO UPDATE SET
               mastery_score=excluded.mastery_score,
               weakness_score=excluded.weakness_score,
               gap_count=excluded.gap_count,
               progress_count=excluded.progress_count,
               practice_count=excluded.practice_count,
               last_gap_at=excluded.last_gap_at,
               last_progress_at=excluded.last_progress_at,
               last_reviewed_at=COALESCE(excluded.last_reviewed_at, memory_topic_state.last_reviewed_at),
               next_review_at=excluded.next_review_at,
               summary=excluded.summary,
               updated_at=excluded.updated_at`,
          )
          .bind(
            this.owner,
            course,
            card.key,
            diag.masteryScore,
            diag.weaknessScore,
            diag.gapCount,
            diag.progressCount,
            diag.practiceCount,
            lastGapAt,
            lastProgressAt,
            lastReviewedAt,
            diag.nextReviewAt,
            summary,
            now,
          );
      });

      try {
        if (statements.length === 1) await statements[0].run();
        else await this.db.batch(statements);
      } catch (error) {
        if (!isMissingSchemaError(error)) throw error;
      }

      // D2 / D5: Keep concept aliases and rebuildable FTS5 index synced for each topic.
      if (hasV4State) {
        for (const card of targets) {
          const aliases = extractConceptAliases(card.topic);
          for (const alias of aliases) {
            await upsertConceptAlias(this.db, {
              owner: this.owner,
              course,
              topicKey: card.key,
              canonicalName: card.topic,
              alias,
              origin: 'auto',
              now,
            });
          }
          const tokens = tokenizeForMemoryFts(
            [
              card.topic,
              ...card.evidence.map(ev => [ev.question, ev.detail, ev.misconception ?? '', ev.file].join(' ')),
            ].join(' '),
            aliases,
          );
          if (tokens) {
            await syncMemorySearchDoc(this.db, {
              entityKey: `${this.owner}:${course}:${card.key}`,
              owner: this.owner,
              course,
              topicKey: card.key,
              tokens,
              now,
            });
          }
        }
      }
    }

    // D8: Clean up orphaned course snapshots when performing a full course sync.
    if (!onlyKey && hasV4State) {
      await cleanupStaleMemorySnapshots(this.db, this.owner, course).catch(() => {});
    }

    // D5: Record QA indexing records into the unified idempotent `memory_signal_events` log (without double-mutating state).
    const queuedRecords = this.pendingMemoryRecords.get(course);
    if (queuedRecords?.length) {
      this.pendingMemoryRecords.delete(course);
      if (hasV4State) {
        for (const rec of queuedRecords) {
          if (!rec.topicKey || !rec.kind) continue;
          const outcome = rec.kind === 'gap' ? 'negative' : rec.kind === 'progress' ? 'positive' : 'neutral';
          const dedupeKey = `qa:${rec.threadId}:${rec.turn}:${rec.turnId ?? rec.askedAt}`;
          try {
            await this.db
              .prepare(
                `INSERT INTO memory_signal_events
                   (id, owner, course, topic_key, doc_id, page, thread_id, turn_id, source_kind, outcome, error_type, weight, dedupe_key, payload_json, occurred_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'qa', ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(owner, dedupe_key) DO NOTHING`,
              )
              .bind(
                crypto.randomUUID(),
                this.owner,
                course,
                rec.topicKey,
                rec.docId ?? null,
                rec.page ?? null,
                rec.threadId,
                rec.turnId ?? null,
                outcome,
                rec.errorType ?? null,
                typeof rec.confidence === 'number' ? Math.max(0.5, rec.confidence / 100) : 1.0,
                dedupeKey,
                JSON.stringify({
                  kind: rec.kind,
                  detail: rec.detail ?? '',
                  ...(rec.misconception ? { misconception: rec.misconception } : {}),
                }),
                rec.askedAt,
              )
              .run();
          } catch (error) {
            if (!isMissingSchemaError(error)) throw error;
          }
        }
      }
    }

    const queuedSignals = this.pendingErrorSignals.get(course);
    if (queuedSignals?.length) {
      this.pendingErrorSignals.delete(course);
      await recordLearnerSignal(this.db, this.owner, queuedSignals, now);
    }
  }

  async setMastered(course: string, key: string, mastered: boolean, now = Date.now()) {
    const hasV4 = await this.hasV4EvidenceColumns();
    const activeCondition = hasV4 ? ' AND e.invalidated_at IS NULL' : '';
    const exists = await this.db
      .prepare(
        `SELECT 1 AS ok FROM memory_evidence e
         JOIN threads t ON t.id=e.thread_id AND t.owner=e.owner
         JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner
         WHERE e.owner=? AND d.course=? AND e.topic_key=?${activeCondition} LIMIT 1`,
      )
      .bind(this.owner, course, key)
      .first<{ ok: number }>();
    if (!exists) return false;
    const hasV4Mastery = await this.hasV4MasteryColumns();
    if (mastered) {
      if (hasV4Mastery) {
        await this.db
          .prepare(
            `INSERT INTO memory_mastery(owner,course,topic_key,mastered_at) VALUES(?,?,?,?)
             ON CONFLICT(owner,course,topic_key) DO UPDATE SET mastered_at=excluded.mastered_at`,
          )
          .bind(this.owner, course, key, now)
          .run();
      } else {
        await this.db
          .prepare('INSERT OR IGNORE INTO memory_mastery(owner,course,topic_key) VALUES(?,?,?)')
          .bind(this.owner, course, key)
          .run();
      }
    } else {
      await this.db
        .prepare(
          `DELETE FROM study_mastery WHERE owner=? AND (thread_id,question) IN (
            SELECT e.thread_id,COALESCE(${hasV4 ? 'e.question_snapshot,' : ''}json_extract(t.messages,'$['||(e.turn-1)||'].content')) FROM memory_evidence e
            JOIN threads t ON t.id=e.thread_id AND t.owner=e.owner JOIN documents d ON d.id=t.doc_id AND d.owner=t.owner
            WHERE e.owner=? AND d.course=? AND e.topic_key=?)`,
        )
        .bind(this.owner, this.owner, course, key)
        .run();
      await this.db
        .prepare('DELETE FROM memory_mastery WHERE owner=? AND course=? AND topic_key=?')
        .bind(this.owner, course, key)
        .run();
    }
    await this.syncTopicStates(course, key, mastered ? now : undefined, now);
    if (mastered && hasV4) {
      await recordMemorySignal(
        this.db,
        this.owner,
        {
          course,
          topicKey: key,
          sourceKind: 'feedback',
          outcome: 'positive',
          dedupeKey: `status:${course}:${key}:mastered:${now}`,
          payload: { action: 'confirm_mastered' },
          occurredAt: now,
        },
        now,
      ).catch(() => {});
    }
    return true;
  }
}

export function readEvidence(raw: string, snapshot: JobSnapshot): CompletedRecord[] {
  const { records } = readModelObject(raw);
  if (!Array.isArray(records) || records.length < 1 || records.length > snapshot.samples.length) {
    throw Error('模型返回的整理结果不完整。');
  }
  const indexed = new Set<number>();
  return records.map(record => {
    const i = record?.n - 1;
    if (!Number.isInteger(record?.n) || !snapshot.samples[i] || indexed.has(i)) {
      throw Error('模型返回了无效的记录编号。');
    }
    indexed.add(i);
    const sample = snapshot.samples[i];
    if (record.kind === 'skip') return sample;
    if (!['gap', 'practice', 'progress'].includes(record.kind)) {
      throw Error('模型返回了无效的学习证据。');
    }
    const linked = Number.isInteger(record.existing) ? snapshot.existing[record.existing - 1] : undefined;
    const topic = linked?.topic ?? clean(record.topic, 64);
    const topicKey = linked?.key ?? normalize(topic);
    const detail = clean(record.detail, 230);
    if (!topicKey || !detail) throw Error('模型未返回主题或具体学习线索。');
    const confidence = clampConfidence(record.confidence);
    const misconception = clean(record.misconception, 160) || null;
    const errorType = isMemoryErrorType(record.errorType) ? record.errorType : null;
    return {
      ...sample,
      topicKey,
      topic,
      detail,
      kind: record.kind,
      confidence,
      misconception,
      errorType,
    };
  });
}

/** Keep a bounded semantic catalog with recent, difficult, and older concepts represented. */
function selectMemoryCandidates(cards: TopicCard[], query: string, limit = 40) {
  if (cards.length <= limit) return cards;
  const normalized = normalize(query).slice(0, 5500);
  const score = (card: TopicCard) => {
    const topic = normalize(card.topic);
    if (!topic) return 0;
    if (normalized.includes(topic)) return 100 + topic.length;
    let shared = 0;
    for (let i = 0; i + 2 <= topic.length; i++) if (normalized.includes(topic.slice(i, i + 2))) shared++;
    return shared / Math.max(1, topic.length);
  };
  const exact = cards.map(card => ({ card, score: score(card) })).filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score).slice(0, Math.min(12, limit)).map(item => item.card);
  const shortlist = new Map<string, TopicCard>();
  const weaknessRanked = [...cards]
    .filter(card => card.stage === 'review' || card.diagnostics?.band === 'weak' || card.diagnostics?.band === 'shaky')
    .sort((a, b) => (b.diagnostics?.weaknessScore ?? 0) - (a.diagnostics?.weaknessScore ?? 0));
  for (const card of [...exact, ...weaknessRanked.slice(0, 12), ...cards.slice(0, 10)]) {
    if (shortlist.size >= limit) break;
    shortlist.set(card.key, card);
  }
  const older = cards.filter(card => !shortlist.has(card.key));
  const free = limit - shortlist.size;
  for (let i = 0; i < free; i++) {
    const card = older[Math.floor(i * older.length / free)];
    if (card) shortlist.set(card.key, card);
  }
  return [...shortlist.values()];
}

export function memorySourceRefs(cards: TopicCard[]): MemorySourceRef[] {
  return cards.map(({ topic, evidence: [source] }) => ({ threadId: source.threadId, topic, page: source.page }));
}
