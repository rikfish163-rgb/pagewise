/**
 * Pure Lumen Ring semantic state derivation & mastery-jump gating (v5 Phase-0).
 * Isomorphic: zero DOM, browser, or Node-only dependencies.
 */
import type {
  LumenState,
  MemoryBand,
  MemoryInsightsResponse,
  TopicMasteryDelta,
} from './v4-memory-contract.ts';

export type DeriveLumenStateInput = {
  docsCount: number;
  insights: MemoryInsightsResponse | null | undefined;
  loading?: boolean;
  offline?: boolean;
  error?: boolean | string | Error | null;
};

export type MasteryJumpOptions = {
  prevBand?: MemoryBand;
  seenDedupeKeys?: Set<string>;
  dedupeKey?: string;
};

/**
 * Monotonic progression rank for mastery bands.
 * Both `unverified` and `weak` share rank 0 so failing a cold probe
 * (`unverified` -> `weak`) never triggers a celebratory mastery jump.
 */
export const MEMORY_BAND_RANK: Readonly<Record<MemoryBand, number>> = {
  unverified: 0,
  weak: 0,
  shaky: 1,
  solid: 2,
  mastered: 3,
};

const MASTERY_JUMP_MIN_PCT_GAIN = 5;

/**
 * Derives the single semantic Lumen Ring state for a view.
 *
 * Precedence order (frozen v5 acceptance §8):
 * 1. `docsCount <= 0` -> `empty_onboarding` (Ring is not rendered)
 * 2. `offline` or `error` -> `offline`
 * 3. `loading` or `insights === undefined` -> `loading`
 * 4. `insights === null` (request failed / offline fallback) -> `offline`
 * 5. `needs_repair`: urgentTopicsCount > 0 or any todayQueue item has taskKind === 'repair'
 * 6. `due_retain`: dueFlashcardsCount > 0 or any todayQueue item has taskKind === 'retain'
 * 7. `cold_start_probe`: any todayQueue item has taskKind === 'probe' or hasStudyHistory === false
 * 8. `all_caught_up`: ONLY when summary.allCaughtUp && summary.hasStudyHistory !== false
 */
export function deriveLumenState(input: DeriveLumenStateInput): LumenState {
  if (!Number.isFinite(input.docsCount) || input.docsCount <= 0) {
    return 'empty_onboarding';
  }
  if (input.offline || Boolean(input.error)) {
    return 'offline';
  }
  if (input.loading || input.insights === undefined) {
    return 'loading';
  }
  if (input.insights === null) {
    return 'offline';
  }

  const { summary, todayQueue } = input.insights;
  const queue = Array.isArray(todayQueue) ? todayQueue : [];

  if (summary.urgentTopicsCount > 0 || queue.some(item => item.taskKind === 'repair')) {
    return 'needs_repair';
  }
  if (summary.dueFlashcardsCount > 0 || queue.some(item => item.taskKind === 'retain')) {
    return 'due_retain';
  }
  if (queue.some(item => item.taskKind === 'probe') || summary.hasStudyHistory === false) {
    return 'cold_start_probe';
  }
  // `summary.hasStudyHistory === false` already returned `cold_start_probe` above.
  if (summary.allCaughtUp) {
    return 'all_caught_up';
  }

  return 'cold_start_probe';
}

/**
 * Determines whether a real mastery delta qualifies for the transient L2 `mastery_jump` aurora effect.
 * - Never replays an already-seen `dedupeKey`.
 * - Triggers only when `masteryPct - prevMasteryPct >= 5` OR band rank strictly increases
 *   (excluding regressions from `unverified`).
 * - Records `dedupeKey` into `seenDedupeKeys` when triggered.
 */
export function shouldTriggerMasteryJump(
  delta: TopicMasteryDelta | null | undefined,
  options: MasteryJumpOptions = {},
): boolean {
  if (!delta) return false;
  const key = options.dedupeKey?.trim();
  if (key && options.seenDedupeKeys?.has(key)) {
    return false;
  }

  const pctGain = delta.masteryPct - delta.prevMasteryPct;
  const meetsPctThreshold = Number.isFinite(pctGain) && pctGain >= MASTERY_JUMP_MIN_PCT_GAIN;

  let bandIncreased = false;
  if (options.prevBand) {
    const prevRank = MEMORY_BAND_RANK[options.prevBand];
    const nextRank = MEMORY_BAND_RANK[delta.band];
    bandIncreased =
      nextRank > prevRank &&
      (options.prevBand !== 'unverified' || delta.masteryPct >= delta.prevMasteryPct);
  }

  const triggered = meetsPctThreshold || bandIncreased;
  if (triggered && key) {
    options.seenDedupeKeys?.add(key);
  }
  return triggered;
}

/**
 * Breathing is an invitation to act: only active study-action states breathe.
 * `empty_onboarding`, `loading`, `all_caught_up`, and `offline` stay static.
 */
export function lumenBreathes(state: LumenState): boolean {
  return state === 'needs_repair' || state === 'due_retain' || state === 'cold_start_probe';
}
