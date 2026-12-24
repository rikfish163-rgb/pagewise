/**
 * Memory v4 Diagnostic Math Engine:
 * - Pure TypeScript standard Bayesian Knowledge Tracing (BKT) for capability K in [0, 1]
 * - Official ts-fsrs@5.4.2 integration for retrievability R in [0, 1] and spaced schedule
 * - Diagnostic confidence C in [0, 1], manual mastery breaking, root-cause & task priority scoring
 */
import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import type {
  MemoryBand,
  MemorySignalOutcome,
  MemorySignalSourceKind,
} from './v4-memory-contract.ts';

export const DAY_MS = 24 * 60 * 60 * 1000;

export type BktParams = {
  /** Initial probability of mastery before evidence. */
  pInit: number;
  /** Probability of learning transition on an effective learning opportunity (T). */
  pTransit: number;
  /** Probability of slipping despite having mastered the concept (S). */
  pSlip: number;
  /** Probability of guessing correctly despite not mastering the concept (G). */
  pGuess: number;
};

export const DEFAULT_BKT_PARAMS: Readonly<BktParams> = {
  pInit: 0.35,
  pTransit: 0.14,
  pSlip: 0.10,
  pGuess: 0.20,
};

export type BktState = {
  /** Estimated capability probability K in [0.02, 0.99]. */
  pKnown: number;
  /** Diagnostic confidence C in [0.15, 0.99]. */
  confidence: number;
};

export type BktObservation = {
  sourceKind: MemorySignalSourceKind;
  outcome: MemorySignalOutcome;
  /** Optional relative weight multiplier (default 1.0). */
  weight?: number;
  /** Whether an instructional/learning opportunity occurred (applies transit T). */
  applyTransit?: boolean;
};

/**
 * Capability evidence weight per source kind (Scout Section 6.3).
 * Behavioral cues (highlight / dwell) never directly penalize BKT capability K;
 * they instead raise friction & diagnostic probe priority.
 */
const SOURCE_BKT_WEIGHT: Record<MemorySignalSourceKind, number> = {
  exam: 1.0,
  drill: 1.0,
  qa: 0.85,
  flashcard: 0.55,
  feedback: 1.0,
  highlight: 0,
  dwell: 0,
};

/** Confidence gain step per source kind (diminishing returns toward 0.99). */
const SOURCE_CONFIDENCE_STEP: Record<MemorySignalSourceKind, number> = {
  exam: 0.32,
  drill: 0.30,
  qa: 0.22,
  flashcard: 0.16,
  feedback: 0.28,
  highlight: 0.04,
  dwell: 0.04,
};

export function clampUnit(value: number, min = 0, max = 1): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Standard single-step Bayesian Knowledge Tracing posterior + transit update.
 *
 * Positive (correct):
 *   K' = K(1-S) / (K(1-S) + (1-K)G)
 *   K_next = K' + (1 - K') * T
 *
 * Negative (incorrect):
 *   K' = K*S / (K*S + (1-K)(1-G))
 */
export function bktPosterior(
  pKnown: number,
  correct: boolean,
  params: BktParams = DEFAULT_BKT_PARAMS,
  applyTransit = correct,
): number {
  const k = clampUnit(pKnown, 0.02, 0.99);
  const s = clampUnit(params.pSlip, 0.01, 0.45);
  const g = clampUnit(params.pGuess, 0.01, 0.45);
  const t = clampUnit(params.pTransit, 0, 0.5);

  const posterior = correct
    ? (k * (1 - s)) / (k * (1 - s) + (1 - k) * g)
    : (k * s) / (k * s + (1 - k) * (1 - g));

  const next = applyTransit ? posterior + (1 - posterior) * t : posterior;
  return clampUnit(next, 0.02, 0.99);
}

/**
 * Applies a multi-signal observation to the BKT capability (K) and diagnostic confidence (C).
 */
export function updateBktState(
  state: BktState,
  observation: BktObservation,
  params: BktParams = DEFAULT_BKT_PARAMS,
): BktState {
  const k = clampUnit(state.pKnown, 0.02, 0.99);
  const c = clampUnit(state.confidence, 0.15, 0.99);
  const baseWeight = SOURCE_BKT_WEIGHT[observation.sourceKind] ?? 0;
  const weightScale = typeof observation.weight === 'number' && Number.isFinite(observation.weight)
    ? clampUnit(observation.weight, 0, 1.5)
    : 1.0;
  const effectiveWeight = clampUnit(baseWeight * weightScale, 0, 1);

  const confStep = (SOURCE_CONFIDENCE_STEP[observation.sourceKind] ?? 0.05) *
    (observation.outcome === 'neutral' ? 0.35 : 1.0);
  const nextConfidence = clampUnit(1 - (1 - c) * (1 - confStep), 0.15, 0.99);

  if (effectiveWeight <= 0 || observation.outcome === 'neutral' || observation.outcome === 'friction') {
    return { pKnown: k, confidence: nextConfidence };
  }

  if (observation.outcome === 'positive') {
    const full = bktPosterior(k, true, params, observation.applyTransit ?? true);
    return {
      pKnown: clampUnit(k + effectiveWeight * (full - k), 0.02, 0.99),
      confidence: nextConfidence,
    };
  }

  if (observation.outcome === 'negative') {
    const full = bktPosterior(k, false, params, observation.applyTransit ?? false);
    return {
      pKnown: clampUnit(k + effectiveWeight * (full - k), 0.02, 0.99),
      confidence: nextConfidence,
    };
  }

  // 'partial': retrieval hesitation or partially correct reasoning -> gentle downward nudge if K is high,
  // tiny upward learning nudge if K is very low.
  const neg = bktPosterior(k, false, params, false);
  const blendedTarget = 0.55 * k + 0.45 * neg;
  const partialWeight = effectiveWeight * 0.5;
  return {
    pKnown: clampUnit(k + partialWeight * (blendedTarget - k), 0.02, 0.99),
    confidence: nextConfidence,
  };
}

/* ==================== Official ts-fsrs@5.4.2 Topic Retention Engine ==================== */

/**
 * Deterministic FSRS-5 scheduler for concept-level retention (R).
 * Fuzz and short-term minute steps are disabled so topic-level stability & retrievability
 * remain strictly monotonic, reproducible, and day-scale aligned.
 */
const topicFsrs = fsrs({
  enable_fuzz: false,
  enable_short_term: false,
});

export type SerializedFsrsCard = {
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: number;
};

export function serializeFsrsCard(card: Card): string {
  const payload: SerializedFsrsCard = {
    due: card.due.getTime(),
    stability: Number(card.stability.toFixed(4)),
    difficulty: Number(card.difficulty.toFixed(4)),
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    ...(card.last_review ? { last_review: card.last_review.getTime() } : {}),
  };
  return JSON.stringify(payload);
}

export function deserializeFsrsCard(raw: string | null | undefined, fallbackNow = Date.now()): Card | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SerializedFsrsCard>;
    if (typeof parsed.due !== 'number' || typeof parsed.stability !== 'number') return null;
    const base = createEmptyCard(new Date(fallbackNow));
    return {
      ...base,
      due: new Date(parsed.due),
      stability: Number.isFinite(parsed.stability) ? parsed.stability : base.stability,
      difficulty: typeof parsed.difficulty === 'number' && Number.isFinite(parsed.difficulty) ? parsed.difficulty : base.difficulty,
      elapsed_days: typeof parsed.elapsed_days === 'number' && Number.isFinite(parsed.elapsed_days) ? parsed.elapsed_days : 0,
      scheduled_days: typeof parsed.scheduled_days === 'number' && Number.isFinite(parsed.scheduled_days) ? parsed.scheduled_days : 0,
      learning_steps: typeof parsed.learning_steps === 'number' && Number.isFinite(parsed.learning_steps) ? parsed.learning_steps : 0,
      reps: typeof parsed.reps === 'number' && Number.isFinite(parsed.reps) ? parsed.reps : 0,
      lapses: typeof parsed.lapses === 'number' && Number.isFinite(parsed.lapses) ? parsed.lapses : 0,
      state: typeof parsed.state === 'number' ? (parsed.state as State) : State.New,
      ...(typeof parsed.last_review === 'number' && Number.isFinite(parsed.last_review)
        ? { last_review: new Date(parsed.last_review) }
        : {}),
    };
  } catch {
    return null;
  }
}

export function outcomeToFsrsGrade(
  outcome: MemorySignalOutcome,
  sourceKind?: MemorySignalSourceKind,
): Grade | null {
  if (outcome === 'negative') return Rating.Again;
  if (outcome === 'partial' || outcome === 'friction') return Rating.Hard;
  if (outcome === 'positive') {
    return sourceKind === 'feedback' ? Rating.Easy : Rating.Good;
  }
  return null;
}

export function advanceTopicFsrsCard(
  existing: Card | null,
  grade: Grade,
  reviewedAt: number,
): Card {
  const safeTime = Number.isFinite(reviewedAt) ? reviewedAt : Date.now();
  const reviewDate = new Date(safeTime);
  const baseCard: Card = existing ?? (createEmptyCard(reviewDate) as Card);
  // Guard against non-monotonic timestamps when replaying out-of-order signals.
  const effectiveDate = baseCard.last_review && reviewDate.getTime() < baseCard.last_review.getTime()
    ? baseCard.last_review
    : reviewDate;
  const scheduled = topicFsrs.repeat(baseCard, effectiveDate);
  return scheduled[grade].card;
}

/**
 * Computes current retrievability R in [0, 1] using official ts-fsrs@5.4.2 forgetting curve.
 */
export function computeFsrsRetrievability(
  card: Card | null,
  now: number,
  fallbackStabilityDays = 3,
  fallbackLastReviewAt?: number,
): number {
  if (card && card.state !== State.New && card.stability > 0 && card.last_review) {
    const safeNow = Math.max(card.last_review.getTime(), now);
    const r = topicFsrs.get_retrievability(card, new Date(safeNow), false);
    return clampUnit(typeof r === 'number' ? r : Number(r), 0, 1);
  }
  if (typeof fallbackLastReviewAt === 'number' && Number.isFinite(fallbackLastReviewAt)) {
    const elapsedDays = Math.max(0, (now - fallbackLastReviewAt) / DAY_MS);
    return clampUnit(1 / (1 + elapsedDays / (9 * Math.max(0.5, fallbackStabilityDays))), 0, 1);
  }
  return 0.85;
}

/* ==================== Unified Band, Root-Cause & Priority Scoring ==================== */

export function classifyMemoryBand(params: {
  pKnown: number;
  confidence: number;
  weaknessScore: number;
  manuallyMastered: boolean;
  masteryBroken: boolean;
  hasDirectEvidence: boolean;
}): MemoryBand {
  if (params.manuallyMastered && !params.masteryBroken) return 'mastered';
  if (!params.hasDirectEvidence && params.confidence < 0.36 && params.weaknessScore < 20) {
    return 'unverified';
  }
  if (params.weaknessScore >= 55 || (params.pKnown < 0.35 && params.confidence >= 0.35)) {
    return 'weak';
  }
  if (params.weaknessScore >= 20 || params.pKnown < 0.65) {
    return 'shaky';
  }
  return 'solid';
}

/**
 * Prerequisite root-cause ranking score (Scout Section 8):
 *   RootScore(u) = (1 - K_u) * C_u * W_path * Impact_u
 */
export function computeRootCauseScore(params: {
  pKnown: number;
  confidence: number;
  pathWeight: number;
  downstreamImpact: number;
}): number {
  const weakness = 1 - clampUnit(params.pKnown);
  const conf = clampUnit(params.confidence, 0.15, 1);
  const path = clampUnit(params.pathWeight, 0.05, 1);
  const impact = clampUnit(params.downstreamImpact, 0.1, 1);
  return weakness * conf * path * impact;
}

/**
 * Today review task priority score normalized to 0..100 (Scout Section 11):
 *   Priority = (0.35W + 0.25I + 0.20D + 0.10F + 0.10V) / sqrt(1 + Minutes)
 */
export function computeTaskPriorityScore(params: {
  /** Verified capability gap W in [0, 1]. */
  weakness: number;
  /** Downstream dependency impact I in [0, 1]. */
  impact: number;
  /** Due urgency / forgetting risk D in [0, 1]. */
  decay: number;
  /** Cross-context friction F in [0, 1]. */
  friction: number;
  /** Diagnostic information value V in [0, 1]. */
  uncertainty: number;
  /** Estimated task duration in minutes. */
  estimatedMinutes: number;
}): number {
  const w = clampUnit(params.weakness);
  const i = clampUnit(params.impact);
  const d = clampUnit(params.decay);
  const f = clampUnit(params.friction);
  const v = clampUnit(params.uncertainty);
  const mins = Math.max(1, Number.isFinite(params.estimatedMinutes) ? params.estimatedMinutes : 3);
  const raw = (0.35 * w + 0.25 * i + 0.20 * d + 0.10 * f + 0.10 * v) / Math.sqrt(1 + mins);
  // Scale so a high-urgency 3-minute task (~0.5) maps cleanly into 85..100.
  return clampPercent(raw * 200);
}
