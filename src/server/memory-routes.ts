/**
 * Memory & Insights HTTP Route Handler (`/api/study/memory/*`).
 * Owned by W1 (mem-engine): implements GET /api/study/memory/insights,
 * POST /api/study/memory/feedback, and all existing /api/study/memory/* routes.
 */
import {
  errorTypeLabels,
  isMemoryErrorType,
  weaknessDrillPrompt,
  type ModelTask,
  type TopicCard,
} from '../lib/learning-memory.ts';
import {
  clampPercent,
  classifyMemoryBand,
  computeFsrsRetrievability,
  computeRootCauseScore,
  computeTaskPriorityScore,
  DAY_MS,
  DEFAULT_BKT_PARAMS,
  deserializeFsrsCard,
} from '../lib/memory-bkt.ts';
import { resolveTutorSettings, type TutorSettings } from '../lib/tutor-models.ts';
import { buildStudyDeepLink, type LearnerErrorCategory } from '../lib/v3-contract.ts';
import type {
  AutoPilotBudgetMinutes,
  MemoryBand,
  MemoryEdgeRelation,
  MemoryFeedbackRequest,
  MemoryFeedbackResponse,
  MemoryInsightsResponse,
  MemoryRecommendedAction,
  MemoryRootCauseHint,
  MemoryTaskKind,
  PageHighlightBadge,
  TodayReviewItem,
} from '../lib/v4-memory-contract.ts';
import { getLogicalNow } from './dev-clock.ts';
import {
  releaseCreditRequest,
  settleSiteMemory,
  sitePricing,
} from './learning-credits.ts';
import {
  cleanupStaleMemorySnapshots,
  listCourseTopicEdges,
  recordMemorySignal,
  type CourseTopicEdge,
} from './memory-signals.ts';

export { listCourseTopicEdges, type CourseTopicEdge };
import type { PersonalProfile } from './personal-api.ts';
import { ProjectMemory } from './project-memory.ts';
import {
  holdForOperation,
  openSiteOperation,
  siteReceipt,
  UnpricedSiteUsage,
  type SiteOperation,
} from './site-billing.ts';

export type MemoryRouteContext = {
  db: D1Database;
  owner: string;
  key?: string;
  baseUrl?: string;
  defaultModel?: string;
  siteModelPause?: string;
  ensureMastery: () => Promise<unknown>;
  personalFor: (source: unknown, revision: unknown, model: unknown) => Promise<PersonalProfile | null>;
  runMemoryModel: (
    task: ModelTask,
    personal: PersonalProfile | null,
    settings: Partial<TutorSettings>,
    purpose: 'retrieval' | 'index',
    operation?: SiteOperation,
  ) => Promise<string>;
};

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const pausedSiteModel = (message: string) => json({ error: message, code: 'site_model_paused' }, 503);

function isMissingSchemaError(error: unknown): boolean {
  return error instanceof Error && /no such (?:table|column)/i.test(error.message);
}

type PersistedTopicStateRow = {
  course: string;
  topic_key: string;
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
};

type EdgeRow = {
  course: string;
  from_topic_key: string;
  to_topic_key: string;
  relation: MemoryEdgeRelation;
  weight: number;
  confidence: number;
};

type SignalSourceRow = {
  course: string;
  topic_key: string;
  doc_id: string | null;
  page: number | null;
  thread_id: string | null;
  source_kind: string;
  outcome: string;
  error_type: string | null;
  occurred_at: number;
};

type AliasNameRow = {
  course: string;
  topic_key: string;
  canonical_name: string;
};

type EnrichedTopic = {
  course: string;
  topicKey: string;
  topic: string;
  card?: TopicCard;
  pKnown: number;
  masteryPct: number;
  retrievabilityPct: number;
  confidence: number;
  weaknessScore: number;
  band: MemoryBand;
  gapCount: number;
  progressCount: number;
  frictionCount: number;
  dominantErrorType?: LearnerErrorCategory;
  latestMisconception?: string;
  nextReviewAt: number;
  lastActivityAt: number;
  isSnoozed: boolean;
  isDismissed: boolean;
  docCount: number;
  primarySource?: { docId: string; page: number; threadId?: string };
  pageSources: Array<{ docId: string; page: number; threadId?: string }>;
  hasFlashcardSignals: boolean;
};

function safeSignalCounts(raw: string | null | undefined): Record<string, number> {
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

function buildHumanSummary(topic: EnrichedTopic, taskKind: MemoryTaskKind, rootCause?: MemoryRootCauseHint): string {
  if (rootCause) {
    return `前置概念「${rootCause.topic}」还不稳，建议先补它再回头攻克本题。`;
  }
  if (taskKind === 'repair') {
    if (topic.latestMisconception) {
      return `易错点：${topic.latestMisconception.slice(0, 90)}`;
    }
    if (topic.dominantErrorType) {
      return `最近多次在「${errorTypeLabels[topic.dominantErrorType]}」环节出错，建议先做一道短诊断题。`;
    }
    if (topic.gapCount > 0) {
      return '最近多次在同类问题上出错，建议先做一道短诊断题巩固。';
    }
    return '这个概念掌握还不够稳固，建议做一道短练习巩固。';
  }
  if (taskKind === 'retain') {
    return '上次练习后已过去几天，记忆开始淡化，花几分钟回忆一次。';
  }
  if (taskKind === 'probe') {
    return '尚未经过独立验证，做一道短题确认是否真的掌握。';
  }
  return '已有明显进步，保持轻度巩固即可。';
}

function buildEvidenceBadges(topic: EnrichedTopic, rootCause?: MemoryRootCauseHint): string[] {
  const badges: string[] = [];
  if (topic.gapCount > 0) badges.push(`出现 ${topic.gapCount} 次卡点`);
  if (topic.dominantErrorType) badges.push(`易错：${errorTypeLabels[topic.dominantErrorType]}`);
  if (topic.docCount >= 2) badges.push(`涉及 ${topic.docCount} 份讲义`);
  if (topic.hasFlashcardSignals) badges.push('含闪卡复习记录');
  if (rootCause) badges.push(`先补前置：${rootCause.topic}`);
  if (topic.retrievabilityPct < 75 && badges.length < 4) {
    badges.push(`记忆保持率 ${topic.retrievabilityPct}%`);
  }
  return badges.slice(0, 4);
}

function pickRecommendedAction(
  topic: EnrichedTopic,
  taskKind: MemoryTaskKind,
): MemoryRecommendedAction {
  if (taskKind === 'retain' || topic.dominantErrorType === 'recall') return 'flashcard';
  if (topic.dominantErrorType === 'concept' && topic.primarySource) return 'source';
  if (taskKind === 'probe' && topic.primarySource && topic.frictionCount > 0) return 'source';
  return 'drill';
}

function buildShortPageReason(topic: EnrichedTopic, rootCause?: MemoryRootCauseHint): string {
  if (rootCause) return `先补前置：${rootCause.topic}`;
  if (topic.dominantErrorType) return `易错：${errorTypeLabels[topic.dominantErrorType]}`;
  if (topic.band === 'weak' || topic.band === 'shaky') return '当前页面关联薄弱点';
  if (topic.band === 'unverified') return '需要短自测验证';
  return '记忆淡化中';
}

function buildDrillPromptForTopic(topic: EnrichedTopic): string {
  if (topic.card) return weaknessDrillPrompt(topic.card, 'zh-CN');
  const errHint = topic.dominantErrorType ? `请着重检验「${errorTypeLabels[topic.dominantErrorType]}」类问题。` : '';
  const misHint = topic.latestMisconception ? `重点针对易错误区：「${topic.latestMisconception}」。` : '';
  return `请围绕「${topic.topic}」为我出一道针对性诊断自测题。${misHint}${errHint}请先只给出题目，等我作答后再给针对性提示与完整解析。`;
}

/**
 * Finds the highest-scoring 1–2 hop weak prerequisite root cause for a struggling topic:
 *   RootScore(u) = (1 - K_u) * C_u * W_path * Impact_u
 */
function findPrerequisiteRootCause(
  target: EnrichedTopic,
  courseTopics: Map<string, EnrichedTopic>,
  edges: readonly EdgeRow[],
  downstreamImpactMap: Map<string, number>,
): MemoryRootCauseHint | undefined {
  if (target.band !== 'weak' && target.band !== 'shaky') return undefined;
  const prereqEdges = edges.filter(edge => edge.course === target.course && edge.relation === 'prerequisite');
  if (!prereqEdges.length) return undefined;

  // Traverse upstream prerequisite edges up to 2 hops (from_topic_key -> to_topic_key).
  const candidatePathWeight = new Map<string, number>();

  // Hop 1: u -> target
  const hop1: Array<{ key: string; weight: number }> = [];
  for (const edge of prereqEdges) {
    if (edge.to_topic_key === target.topicKey && edge.from_topic_key !== target.topicKey) {
      const pathW = Math.max(0.1, edge.weight) * Math.max(0.1, edge.confidence);
      hop1.push({ key: edge.from_topic_key, weight: pathW });
      candidatePathWeight.set(edge.from_topic_key, Math.max(candidatePathWeight.get(edge.from_topic_key) ?? 0, pathW));
    }
  }

  // Hop 2: v -> u -> target
  for (const h1 of hop1) {
    for (const edge of prereqEdges) {
      if (edge.to_topic_key === h1.key && edge.from_topic_key !== target.topicKey && edge.from_topic_key !== h1.key) {
        const pathW = h1.weight * 0.6 * Math.max(0.1, edge.weight) * Math.max(0.1, edge.confidence);
        candidatePathWeight.set(edge.from_topic_key, Math.max(candidatePathWeight.get(edge.from_topic_key) ?? 0, pathW));
      }
    }
  }

  let best: { topic: EnrichedTopic; score: number } | null = null;
  for (const [key, pathWeight] of candidatePathWeight) {
    const prereq = courseTopics.get(key);
    if (!prereq || prereq.isDismissed) continue;
    // Only suggest prerequisite as root cause if it is itself unmastered/shaky (K < 0.75).
    if (prereq.pKnown >= 0.75 && prereq.band !== 'weak' && prereq.band !== 'shaky') continue;
    const downstreamImpact = downstreamImpactMap.get(`${target.course}::${key}`) ?? 0.35;
    const score = computeRootCauseScore({
      pKnown: prereq.pKnown,
      confidence: prereq.confidence,
      pathWeight,
      downstreamImpact,
    });
    if (!best || score > best.score) {
      best = { topic: prereq, score };
    }
  }

  if (!best) return undefined;
  const sourceDeepLink = best.topic.primarySource
    ? buildStudyDeepLink(best.topic.primarySource)
    : undefined;
  return {
    topicKey: best.topic.topicKey,
    topic: best.topic.topic,
    reason: best.topic.latestMisconception
      ? `前置基础「${best.topic.topic}」存在易错：${best.topic.latestMisconception.slice(0, 60)}`
      : `「${best.topic.topic}」是「${target.topic}」的直接先修基础，当前掌握度偏低（${best.topic.masteryPct}%）。`,
    confidence: Number(Math.max(0.25, Math.min(0.95, best.topic.confidence * 0.9)).toFixed(2)),
    ...(sourceDeepLink ? { sourceDeepLink } : {}),
  };
}

async function computeMemoryInsights(
  db: D1Database,
  owner: string,
  projectMemory: ProjectMemory,
  courseFilter: string | null,
  docIdFilter: string | null,
  now: number,
): Promise<MemoryInsightsResponse> {
  // 1. Determine active courses.
  const courses = new Set<string>();
  if (courseFilter) {
    courses.add(courseFilter);
  } else {
    const queries = [
      'SELECT DISTINCT course FROM documents WHERE owner = ?',
      'SELECT DISTINCT course FROM memory_topic_state WHERE owner = ?',
      'SELECT DISTINCT course FROM memory_signal_events WHERE owner = ? AND invalidated_at IS NULL',
      'SELECT DISTINCT course FROM study_flashcard_schedules WHERE owner = ?',
    ];
    for (const sql of queries) {
      try {
        const res = await db.prepare(sql).bind(owner).all<{ course: string }>();
        for (const row of res.results) {
          if (row.course?.trim()) courses.add(row.course.trim());
        }
      } catch (error) {
        if (!isMissingSchemaError(error)) throw error;
      }
    }
  }

  // 2. Clean up stale snapshots across target courses (D8).
  for (const c of courses) {
    await cleanupStaleMemorySnapshots(db, owner, c).catch(() => {});
  }

  // 3. Load ProjectMemory views (cards + pending friction), persisted states, edges, aliases, signal sources, due flashcards.
  const cardsByCourse = new Map<string, TopicCard[]>();
  let pendingSignalsCount = 0;

  for (const c of courses) {
    const view = await projectMemory.view(c, now);
    cardsByCourse.set(c, view.cards);
    pendingSignalsCount += view.diagnostics?.pendingSignals.length ?? 0;
  }

  const courseWhere = courseFilter ? ' AND course = ?' : '';
  const courseBind = courseFilter ? [owner, courseFilter] : [owner];

  let stateRows: PersistedTopicStateRow[] = [];
  try {
    const res = await db
      .prepare(
        `SELECT course, topic_key, mastery_score, weakness_score, gap_count, progress_count, practice_count,
                last_gap_at, last_progress_at, last_reviewed_at, next_review_at, summary, updated_at,
                bkt_mastery, diagnostic_confidence, fsrs_state_json, signal_counts_json,
                root_cause_topic_key, resolved_at, dismissed_at
         FROM memory_topic_state
         WHERE owner = ?${courseWhere}`,
      )
      .bind(...courseBind)
      .all<PersistedTopicStateRow>();
    stateRows = res.results;
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }

  let edges: EdgeRow[] = [];
  try {
    const res = await db
      .prepare(
        `SELECT course, from_topic_key, to_topic_key, relation, weight, confidence
         FROM memory_topic_edges
         WHERE owner = ?${courseWhere} AND (valid_to IS NULL OR valid_to > ?)`,
      )
      .bind(...courseBind, now)
      .all<EdgeRow>();
    edges = res.results;
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }

  const aliasNameMap = new Map<string, string>();
  try {
    const res = await db
      .prepare(`SELECT course, topic_key, canonical_name FROM memory_concept_aliases WHERE owner = ?${courseWhere}`)
      .bind(...courseBind)
      .all<AliasNameRow>();
    for (const row of res.results) {
      const k = `${row.course}::${row.topic_key}`;
      if (!aliasNameMap.has(k) && row.canonical_name) aliasNameMap.set(k, row.canonical_name);
    }
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }

  const signalsByTopic = new Map<string, SignalSourceRow[]>();
  try {
    const res = await db
      .prepare(
        `SELECT course, topic_key, doc_id, page, thread_id, source_kind, outcome, error_type, occurred_at
         FROM memory_signal_events
         WHERE owner = ?${courseWhere} AND topic_key IS NOT NULL AND invalidated_at IS NULL
         ORDER BY occurred_at DESC
         LIMIT 500`,
      )
      .bind(...courseBind)
      .all<SignalSourceRow>();
    for (const row of res.results) {
      const k = `${row.course}::${row.topic_key}`;
      const list = signalsByTopic.get(k) ?? [];
      list.push(row);
      signalsByTopic.set(k, list);
    }
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }

  let dueFlashcardsCount = 0;
  try {
    const fcRow = await db
      .prepare(
        `SELECT COUNT(*) AS total FROM study_flashcard_schedules
         WHERE owner = ?${courseWhere} AND next_review_at <= ?`,
      )
      .bind(...courseBind, now)
      .first<{ total: number }>();
    dueFlashcardsCount = fcRow?.total ?? 0;
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }

  let reviewedFlashcardsCount = 0;
  try {
    const revRow = await db
      .prepare(
        `SELECT COUNT(*) AS total FROM study_review_logs
         WHERE owner = ?${courseWhere}`,
      )
      .bind(...courseBind)
      .first<{ total: number }>();
    reviewedFlashcardsCount = revRow?.total ?? 0;
  } catch (error) {
    if (!isMissingSchemaError(error)) throw error;
  }

  // 4. Merge ProjectMemory cards and persisted multi-signal memory_topic_state rows.
  const stateMap = new Map(stateRows.map(row => [`${row.course}::${row.topic_key}`, row]));
  const allKeys = new Set<string>();
  const cardLookup = new Map<string, { course: string; card: TopicCard }>();

  for (const [c, cards] of cardsByCourse) {
    for (const card of cards) {
      const k = `${c}::${card.key}`;
      allKeys.add(k);
      cardLookup.set(k, { course: c, card });
    }
  }
  for (const row of stateRows) {
    allKeys.add(`${row.course}::${row.topic_key}`);
  }

  const topicsByCourse = new Map<string, Map<string, EnrichedTopic>>();

  for (const compositeKey of allKeys) {
    const cardEntry = cardLookup.get(compositeKey);
    const state = stateMap.get(compositeKey);
    const course = cardEntry?.course ?? state?.course ?? '';
    const topicKey = cardEntry?.card.key ?? state?.topic_key ?? '';
    if (!course || !topicKey) continue;

    const card = cardEntry?.card;
    const diag = card?.diagnostics;
    const topicSignals = signalsByTopic.get(compositeKey) ?? [];
    const signalCounts = safeSignalCounts(state?.signal_counts_json);

    const isDismissed = state?.dismissed_at != null;
    const pKnown = state && typeof state.bkt_mastery === 'number' && Number.isFinite(state.bkt_mastery)
      ? (diag?.bktMastery !== undefined && !topicSignals.some(s => s.source_kind !== 'qa')
        ? diag.bktMastery
        : state.bkt_mastery)
      : (diag?.bktMastery ?? DEFAULT_BKT_PARAMS.pInit);
    const confidence = state && typeof state.diagnostic_confidence === 'number' && Number.isFinite(state.diagnostic_confidence)
      ? Math.max(state.diagnostic_confidence, diag?.diagnosticConfidence ?? 0.25)
      : (diag?.diagnosticConfidence ?? 0.25);

    const fsrsCard = deserializeFsrsCard(state?.fsrs_state_json ?? diag?.fsrsStateJson, now);
    const lastActivityAt = Math.max(
      card?.evidence[0]?.askedAt ?? 0,
      state?.last_reviewed_at ?? 0,
      state?.updated_at ?? 0,
      topicSignals[0]?.occurred_at ?? 0,
    ) || now;
    const retrievabilityRatio = computeFsrsRetrievability(
      fsrsCard,
      now,
      diag?.stabilityDays ?? 3,
      lastActivityAt,
    );
    const retrievabilityPct = clampPercent(retrievabilityRatio * 100);

    const hasNonQaSignals = topicSignals.some(s => s.source_kind !== 'qa');
    const weaknessScore = hasNonQaSignals && state
      ? clampPercent(state.weakness_score)
      : (diag?.weaknessScore ?? clampPercent(state?.weakness_score ?? 0));
    const masteryPct = hasNonQaSignals && state
      ? clampPercent(state.mastery_score)
      : (diag?.masteryScore ?? clampPercent(state?.mastery_score ?? pKnown * 100));
    const gapCount = Math.max(diag?.gapCount ?? 0, state?.gap_count ?? 0);
    const progressCount = Math.max(diag?.progressCount ?? 0, state?.progress_count ?? 0);
    // Read-time highlight friction dedupe by distinct (doc_id, page):
    // 5 coral highlights on the same page count as 1 page friction, and invalidating all 5 drops friction to 0.
    const highlightFrictionPages = new Set<string>();
    let otherFrictionCount = 0;
    for (let idx = 0; idx < topicSignals.length; idx += 1) {
      const sig = topicSignals[idx];
      if (sig.outcome !== 'friction') continue;
      if (sig.source_kind === 'highlight') {
        const key = sig.doc_id ? `${sig.doc_id}:${sig.page ?? 0}` : `highlight:${idx}`;
        highlightFrictionPages.add(key);
      } else {
        otherFrictionCount += 1;
      }
    }
    const frictionCount = highlightFrictionPages.size + otherFrictionCount;

    const manuallyMastered = card?.stage === 'mastered' || (state?.resolved_at != null && weaknessScore <= 10 && masteryPct >= 90);
    const band: MemoryBand = hasNonQaSignals || !diag?.memoryBand
      ? classifyMemoryBand({
          pKnown,
          confidence,
          weaknessScore,
          manuallyMastered,
          masteryBroken: Boolean(diag?.masteryBroken),
          hasDirectEvidence: gapCount > 0 || progressCount > 0 || manuallyMastered,
        })
      : diag.memoryBand;

    const nextReviewAt = state?.next_review_at ?? diag?.nextReviewAt ?? (lastActivityAt + 3 * DAY_MS);

    // Snooze check: if user snoozed this topic and no newer negative signal occurred after the snooze.
    const latestFeedback = topicSignals.find(s => s.source_kind === 'feedback');
    const latestNegative = topicSignals.find(s => s.outcome === 'negative');
    const isSnoozed = Boolean(
      latestFeedback &&
      nextReviewAt > now &&
      (!latestNegative || latestNegative.occurred_at <= latestFeedback.occurred_at) &&
      (state?.last_reviewed_at ?? 0) >= latestFeedback.occurred_at &&
      !manuallyMastered,
    );

    const errorTypeCounts = new Map<LearnerErrorCategory, number>();
    if (diag?.dominantErrorType) {
      errorTypeCounts.set(diag.dominantErrorType, (errorTypeCounts.get(diag.dominantErrorType) ?? 0) + 2);
    }
    for (const sig of topicSignals) {
      if (isMemoryErrorType(sig.error_type)) {
        errorTypeCounts.set(sig.error_type, (errorTypeCounts.get(sig.error_type) ?? 0) + 1);
      }
    }
    const dominantErrorType = [...errorTypeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

    const docIds = new Set<string>();
    const pageSources: Array<{ docId: string; page: number; threadId?: string }> = [];
    const seenPageKeys = new Set<string>();

    if (card) {
      for (const ev of card.evidence) {
        if (ev.documentId) {
          docIds.add(ev.documentId);
          const pk = `${ev.documentId}:${ev.page}`;
          if (!seenPageKeys.has(pk)) {
            seenPageKeys.add(pk);
            pageSources.push({ docId: ev.documentId, page: ev.page, threadId: ev.threadId });
          }
        }
      }
    }
    for (const sig of topicSignals) {
      if (sig.doc_id) {
        docIds.add(sig.doc_id);
        const page = typeof sig.page === 'number' && sig.page > 0 ? sig.page : 1;
        const pk = `${sig.doc_id}:${page}`;
        if (!seenPageKeys.has(pk)) {
          seenPageKeys.add(pk);
          pageSources.push({
            docId: sig.doc_id,
            page,
            ...(sig.thread_id ? { threadId: sig.thread_id } : {}),
          });
        }
      }
    }

    const topicName = card?.topic ?? aliasNameMap.get(compositeKey) ?? state?.summary?.slice(0, 48) ?? topicKey;
    const enriched: EnrichedTopic = {
      course,
      topicKey,
      topic: topicName,
      card,
      pKnown,
      masteryPct,
      retrievabilityPct,
      confidence: Number(confidence.toFixed(2)),
      weaknessScore,
      band,
      gapCount,
      progressCount,
      frictionCount,
      dominantErrorType,
      latestMisconception: diag?.latestMisconception ?? (gapCount > 0 && state?.summary && state.summary !== topicName ? state.summary : undefined),
      nextReviewAt,
      lastActivityAt,
      isSnoozed,
      isDismissed,
      docCount: docIds.size,
      primarySource: pageSources[0],
      pageSources,
      hasFlashcardSignals: (signalCounts.flashcard ?? 0) > 0 || topicSignals.some(s => s.source_kind === 'flashcard'),
    };

    const courseMap = topicsByCourse.get(course) ?? new Map<string, EnrichedTopic>();
    courseMap.set(topicKey, enriched);
    topicsByCourse.set(course, courseMap);
  }

  // 5. Compute downstream prerequisite impact for each topic.
  const downstreamImpactMap = new Map<string, number>();
  for (const edge of edges) {
    if (edge.relation !== 'prerequisite') continue;
    const fromKey = `${edge.course}::${edge.from_topic_key}`;
    const targetTopic = topicsByCourse.get(edge.course)?.get(edge.to_topic_key);
    const targetNeed = targetTopic ? (1 - targetTopic.pKnown) : 0.5;
    downstreamImpactMap.set(fromKey, Math.min(1, (downstreamImpactMap.get(fromKey) ?? 0) + 0.35 + 0.45 * targetNeed));
  }

  // 6. Score and classify items into dueNow (`todayQueue`) vs `extraRecommended` and build `pageHighlights`.
  const dueItems: TodayReviewItem[] = [];
  const extraItems: TodayReviewItem[] = [];
  const pageHighlights: PageHighlightBadge[] = [];
  const activeTopics: EnrichedTopic[] = [];

  for (const [course, courseMap] of topicsByCourse) {
    for (const topic of courseMap.values()) {
      if (topic.isDismissed) continue;
      activeTopics.push(topic);

      const rootCause = findPrerequisiteRootCause(topic, courseMap, edges, downstreamImpactMap);
      const isOverdue = now >= topic.nextReviewAt;
      const hasGapEvidence = topic.gapCount > 0 || topic.weaknessScore >= 20 || Boolean(topic.latestMisconception);
      const taskKind: MemoryTaskKind =
        topic.band === 'weak' || (topic.band === 'shaky' && hasGapEvidence)
          ? 'repair'
          : topic.band === 'unverified'
            ? 'probe'
            : 'retain';
      const estimatedMinutes = taskKind === 'repair' ? (rootCause ? 5 : 4) : taskKind === 'probe' ? 2 : 3;
      const downstreamImpact = downstreamImpactMap.get(`${course}::${topic.topicKey}`) ?? 0.25;
      const decay = Math.min(1, (1 - topic.retrievabilityPct / 100) + (isOverdue ? 0.35 : 0));
      const friction = Math.min(1, (topic.frictionCount * 0.25) + (topic.docCount >= 2 ? 0.35 : 0));
      const uncertainty = (1 - topic.confidence) * (0.5 + 0.5 * downstreamImpact);
      const urgencyScore = computeTaskPriorityScore({
        weakness: Math.max(1 - topic.pKnown, topic.weaknessScore / 100),
        impact: downstreamImpact,
        decay,
        friction,
        uncertainty,
        estimatedMinutes,
      });

      const recommendedAction = pickRecommendedAction(topic, taskKind);
      const item: TodayReviewItem = {
        topicKey: topic.topicKey,
        topic: topic.topic,
        course,
        taskKind,
        urgencyScore,
        masteryPct: topic.masteryPct,
        retrievabilityPct: topic.retrievabilityPct,
        confidence: topic.confidence,
        band: topic.band,
        ...(topic.dominantErrorType ? { dominantErrorType: topic.dominantErrorType } : {}),
        ...(topic.latestMisconception ? { latestMisconception: topic.latestMisconception } : {}),
        humanSummary: buildHumanSummary(topic, taskKind, rootCause),
        estimatedMinutes,
        recommendedAction,
        evidenceBadges: buildEvidenceBadges(topic, rootCause),
        ...(rootCause ? { rootCause } : {}),
        actions: {
          drillPrompt: buildDrillPromptForTopic(topic),
          ...(topic.primarySource ? { sourceDeepLink: buildStudyDeepLink(topic.primarySource) } : {}),
          flashcardFilterKey: topic.topicKey,
        },
      };

      const isUrgentOrDue = !topic.isSnoozed && (
        topic.band === 'weak' ||
        (topic.band === 'shaky' && (hasGapEvidence || isOverdue)) ||
        (topic.band !== 'mastered' && topic.band !== 'shaky' && isOverdue) ||
        (topic.band === 'mastered' && isOverdue && topic.retrievabilityPct < 75) ||
        (topic.band === 'unverified' && topic.frictionCount >= 1)
      );

      if (isUrgentOrDue) {
        dueItems.push(item);
      } else if (!topic.isSnoozed && (topic.band === 'unverified' || topic.retrievabilityPct < 85)) {
        extraItems.push(item);
      }

      // Build Reader page highlight badges for non-mastered or fading topics.
      if (topic.band !== 'mastered' || topic.retrievabilityPct < 75) {
        const reasonShort = buildShortPageReason(topic, rootCause);
        for (const src of topic.pageSources) {
          if (docIdFilter && src.docId !== docIdFilter) continue;
          pageHighlights.push({
            docId: src.docId,
            page: src.page,
            topicKey: topic.topicKey,
            topic: topic.topic,
            course,
            band: topic.band,
            retrievabilityPct: topic.retrievabilityPct,
            reasonShort,
            recommendedAction,
          });
        }
      }
    }
  }

  dueItems.sort((a, b) => b.urgencyScore - a.urgencyScore || a.masteryPct - b.masteryPct || a.topicKey.localeCompare(b.topicKey));
  extraItems.sort((a, b) => b.urgencyScore - a.urgencyScore || a.masteryPct - b.masteryPct);

  const bandWeight: Record<MemoryBand, number> = { weak: 4, shaky: 3, unverified: 2, solid: 1, mastered: 0 };
  pageHighlights.sort(
    (a, b) => bandWeight[b.band] - bandWeight[a.band] || a.retrievabilityPct - b.retrievabilityPct || a.page - b.page,
  );

  // Today queue strictly holds top 3 genuinely due/urgent items; overflow goes to extraRecommended.
  // Single-course deep focus (?course=) retains expanded extraRecommended depth (up to 12) for Auto-Pilot flows.
  // allCaughtUp requires real study history (active topics OR review logs) AND nothing due today.
  const todayQueue = dueItems.slice(0, 3);
  const extraLimit = courseFilter ? 12 : 6;
  const extraRecommended = courseFilter
    ? [...dueItems.slice(3, 15), ...extraItems.slice(0, 6)].slice(0, extraLimit)
    : [...dueItems.slice(3, 8), ...extraItems.slice(0, 4)].slice(0, extraLimit);
  const dueTodayCount = dueItems.length + dueFlashcardsCount;
  const hasStudyHistory = activeTopics.length > 0 || reviewedFlashcardsCount > 0;
  const allCaughtUp = hasStudyHistory && dueItems.length === 0 && dueFlashcardsCount === 0;
  const urgentTopicsCount = activeTopics.filter(t => t.band === 'weak' || t.band === 'shaky').length;
  const onlyColdStart =
    !hasStudyHistory ||
    (dueItems.length > 0 && dueItems.every(item => item.taskKind === 'probe') && dueFlashcardsCount === 0);
  const recommendedBudget: AutoPilotBudgetMinutes =
    onlyColdStart || (urgentTopicsCount <= 1 && dueFlashcardsCount <= 3) ? 3 : 10;
  const estimatedMinutes = todayQueue.reduce((sum, item) => sum + item.estimatedMinutes, 0) +
    (todayQueue.length === 0 && dueFlashcardsCount > 0 ? Math.max(1, Math.ceil(dueFlashcardsCount * 0.5)) : 0);
  const overallMasteryPct = activeTopics.length
    ? clampPercent(activeTopics.reduce((sum, t) => sum + t.masteryPct, 0) / activeTopics.length)
    : 0;

  return {
    generatedAt: now,
    course: courseFilter,
    summary: {
      dueTodayCount,
      dueFlashcardsCount,
      allCaughtUp,
      urgentTopicsCount,
      estimatedMinutes,
      overallMasteryPct,
      pendingSignalsCount,
      hasStudyHistory,
      reviewedFlashcardsCount,
    },
    todayQueue,
    extraRecommended,
    pageHighlights: pageHighlights.slice(0, 24),
    recommendedBudget,
  };
}

export async function handleMemoryRoutes(
  request: Request,
  path: string[],
  ctx: MemoryRouteContext,
): Promise<Response> {
  const { db, owner } = ctx;
  const projectMemory = new ProjectMemory(db, owner);

  if (path.length === 2 && path[1] === 'insights' && request.method === 'GET') {
    const url = new URL(request.url);
    const course = url.searchParams.get('course')?.trim() || null;
    const docId = url.searchParams.get('docId')?.trim() || null;
    const now = await getLogicalNow(db, owner);
    await ctx.ensureMastery();
    const response = await computeMemoryInsights(db, owner, projectMemory, course, docId, now);
    return json(response);
  }

  if (path.length === 2 && path[1] === 'feedback' && request.method === 'POST') {
    const body = (await request.json().catch(() => null)) as Partial<MemoryFeedbackRequest> | null;
    const course = typeof body?.course === 'string' ? body.course.trim() : '';
    const topicKey = typeof body?.topicKey === 'string' ? body.topicKey.trim() : '';
    const action = body?.action;
    if (
      !course ||
      course.length > 100 ||
      !topicKey ||
      topicKey.length > 200 ||
      (action !== 'dismiss_false_positive' && action !== 'confirm_mastered' && action !== 'snooze')
    ) {
      return json({ error: '无效的薄弱点反馈参数。' }, 400);
    }
    const now = await getLogicalNow(db, owner);
    const delta = await recordMemorySignal(
      db,
      owner,
      {
        course,
        topicKey,
        sourceKind: 'feedback',
        outcome: action === 'confirm_mastered' ? 'positive' : 'neutral',
        dedupeKey: `feedback:${course}:${topicKey}:${action}:${now}:${crypto.randomUUID().slice(0, 8)}`,
        payload: {
          action,
          ...(typeof body?.note === 'string' && body.note.trim() ? { note: body.note.trim().slice(0, 300) } : {}),
          ...(typeof body?.snoozeDays === 'number' && Number.isFinite(body.snoozeDays)
            ? { snoozeDays: Math.max(1, Math.min(30, Math.round(body.snoozeDays))) }
            : {}),
        },
        occurredAt: now,
      },
      now,
    );
    const reply: MemoryFeedbackResponse = { ok: true, delta };
    return json(reply);
  }

  const payload =
    request.method === 'POST'
      ? ((await request.json()) as {
          course?: string;
          threadId?: string;
          token?: string;
          requestId?: unknown;
          maxCredits?: unknown;
          output?: string;
          topic?: string;
          mastered?: boolean;
          source?: unknown;
          revision?: unknown;
          model?: unknown;
          reasoningEffort?: unknown;
          speed?: unknown;
        })
      : undefined;
  const course = payload?.course ?? new URL(request.url).searchParams.get('course');
  if (typeof course !== 'string' || !course || course.length > 100) return json({ error: '请选择项目。' }, 400);
  await ctx.ensureMastery();
  if (path.length === 1 && request.method === 'GET') {
    return json(await projectMemory.view(course, await getLogicalNow(db, owner)));
  }
  if (payload && path.length === 2 && request.method === 'POST') {
    if (path[1] === 'status' && typeof payload.topic === 'string' && typeof payload.mastered === 'boolean') {
      const now = await getLogicalNow(db, owner);
      const updated = await projectMemory.setMastered(course, payload.topic, payload.mastered, now);
      return updated ? json({ ok: true }) : json({ error: '找不到这个学习主题。' }, 404);
    }
    if (path[1] === 'start') {
      return json(await projectMemory.start(course, typeof payload.threadId === 'string' ? payload.threadId : undefined));
    }
    if (path[1] === 'index') {
      const personal = await ctx.personalFor(payload.source, payload.revision, payload.model);
      if (!personal && !ctx.key) return json({ error: '请先选择可用的模型来整理记忆。' }, 503);
      const settings = personal
        ? {}
        : resolveTutorSettings(payload, {
            allowCustomModel: Boolean(ctx.baseUrl),
            defaultModel: ctx.defaultModel,
            preferDefaultForLegacyOpenAi: Boolean(ctx.baseUrl),
          });
      const priority = typeof payload.threadId === 'string' ? payload.threadId : undefined;
      let operation: SiteOperation | undefined;
      let jobToken: string | undefined;
      if (!personal) {
        const opened = await openSiteOperation(
          db,
          owner,
          payload.requestId,
          ['index', course, priority ?? null, settings],
          payload.maxCredits,
          'index',
        );
        if (opened.reply) return opened.reply;
        operation = opened.operation;
      }
      try {
        if (operation && ctx.siteModelPause) return pausedSiteModel(ctx.siteModelPause);
        const { job, busy } = await projectMemory.start(course, priority);
        if (!job) return json({ indexed: false, busy: !!busy, creditsCharged: 0 });
        jobToken = job.token;
        if (operation) {
          const rejected = await holdForOperation(db, owner, operation, payload.maxCredits, sitePricing.memoryCap);
          if (rejected) return rejected;
        }
        const output = await ctx.runMemoryModel(job.task, personal, settings, 'index', operation);
        if (!operation) {
          const tokenToFinish = job.token;
          jobToken = undefined;
          await projectMemory.finish(course, tokenToFinish, output);
          return json({ indexed: true, creditsCharged: 0 });
        }
        const action = await projectMemory.evidenceWrite(course, job.token, output);
        const usage = siteReceipt(operation);
        const response = { indexed: true, creditsCharged: usage.creditsCharged };
        const detail = { course, operation: 'index', source: 'site', model: usage.calls.at(-1)?.model, ...usage };
        const settled = await settleSiteMemory(db, {
          owner,
          requestId: operation.id,
          token: operation.token,
          charge: usage.creditsCharged,
          sourceId: course,
          detail,
          response: JSON.stringify(response),
          action,
        });
        return settled ? json(response) : json({ error: '整理状态已变更，本次未扣费，请重试。' }, 409);
      } catch (error) {
        if (error instanceof UnpricedSiteUsage) {
          return json({ error: '站点模型本次无法核算用量，整理未保存，未扣积分。' }, 502);
        }
        return json({ error: '当前模型未能完成整理，可以稍后重试。' }, 502);
      } finally {
        if (jobToken) await projectMemory.cancel(course, jobToken);
        if (operation) await releaseCreditRequest(db, owner, operation.id, operation.token);
      }
    }
    if (typeof payload.token === 'string' && payload.token.length <= 40) {
      if (path[1] === 'cancel') {
        await projectMemory.cancel(course, payload.token);
        return json({ ok: true });
      }
      if (path[1] === 'finish' && typeof payload.output === 'string' && payload.output.length <= 24_000) {
        try {
          await projectMemory.finish(course, payload.token, payload.output);
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : '未能整理记忆。' }, 422);
        }
        return json({ ok: true });
      }
    }
  }
  return json({ error: '找不到这个操作。' }, 404);
}
