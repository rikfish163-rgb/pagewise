import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card as TsFsrsCard,
  type Grade as TsFsrsGrade,
} from 'ts-fsrs';
import { EBBINGHAUS_MILESTONE_DAYS as ladder, type HybridCardSchedule, type HybridFlashcardRating } from './v3-contract.ts';
import type { MasteryBand } from './learning-memory.ts';

export { ladder as EBBINGHAUS_MILESTONE_DAYS };
export const DAY_MS = 86_400_000;
export const FSRS_V5_ALGORITHM_VERSION = 'ts-fsrs-v5' as const;
export type FsrsAlgorithmVersion = 'hybrid-v3' | typeof FSRS_V5_ALGORITHM_VERSION;

export type FsrsCardSchedule = HybridCardSchedule & {
  topicKey?: string;
  algorithmVersion?: FsrsAlgorithmVersion;
  fsrsStateJson?: string;
  revision?: number;
};

export type SerializedFsrsV5State = {
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: State;
  last_review?: number;
};

export const bandBoost = { weak: 45, shaky: 30, developing: 12, mastered: -25 };
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const milestoneBadge = (step: number) => 'Day ' + ladder[clamp(step - 1, 0, ladder.length - 1)];

const fsrsV5Engine = fsrs(generatorParameters({
  request_retention: 0.9,
  maximum_interval: 365,
  enable_fuzz: false,
  enable_short_term: false,
}));

const RATING_TO_FSRS: Record<HybridFlashcardRating, TsFsrsGrade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

export function serializeFsrsCard(card: TsFsrsCard): string {
  const payload: SerializedFsrsV5State = {
    due: card.due.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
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

export function parseFsrsStateJson(raw: string | null | undefined): TsFsrsCard | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SerializedFsrsV5State>;
    if (
      !parsed
      || typeof parsed !== 'object'
      || typeof parsed.due !== 'number'
      || !Number.isFinite(parsed.due)
      || typeof parsed.stability !== 'number'
      || !Number.isFinite(parsed.stability)
      || typeof parsed.difficulty !== 'number'
      || !Number.isFinite(parsed.difficulty)
    ) {
      return null;
    }
    const state = typeof parsed.state === 'number' && parsed.state >= State.New && parsed.state <= State.Relearning
      ? (parsed.state as State)
      : State.Review;
    return {
      due: new Date(parsed.due),
      stability: Math.max(0, parsed.stability),
      difficulty: clamp(parsed.difficulty, 0, 10),
      elapsed_days: typeof parsed.elapsed_days === 'number' && Number.isFinite(parsed.elapsed_days) ? Math.max(0, parsed.elapsed_days) : 0,
      scheduled_days: typeof parsed.scheduled_days === 'number' && Number.isFinite(parsed.scheduled_days) ? Math.max(0, parsed.scheduled_days) : 0,
      learning_steps: typeof parsed.learning_steps === 'number' && Number.isFinite(parsed.learning_steps) ? Math.max(0, Math.floor(parsed.learning_steps)) : 0,
      reps: typeof parsed.reps === 'number' && Number.isFinite(parsed.reps) ? Math.max(0, Math.floor(parsed.reps)) : 0,
      lapses: typeof parsed.lapses === 'number' && Number.isFinite(parsed.lapses) ? Math.max(0, Math.floor(parsed.lapses)) : 0,
      state,
      ...(typeof parsed.last_review === 'number' && Number.isFinite(parsed.last_review)
        ? { last_review: new Date(parsed.last_review) }
        : {}),
    };
  } catch {
    return null;
  }
}

function toTsFsrsCard(card: FsrsCardSchedule, now: number): TsFsrsCard {
  const existing = parseFsrsStateJson(card.fsrsStateJson);
  if (existing) return existing;
  if (!card.reps || card.lastReviewedAt == null) {
    return createEmptyCard(new Date(now));
  }
  return {
    due: new Date(card.nextReviewAt),
    stability: Math.max(0.1, card.stability),
    difficulty: clamp(card.difficulty, 1, 10),
    elapsed_days: Math.max(0, card.elapsedDays),
    scheduled_days: Math.max(0, card.scheduledDays),
    learning_steps: 0,
    reps: Math.max(0, card.reps),
    lapses: Math.max(0, card.lapses),
    state: card.lastRating === 'again' ? State.Relearning : State.Review,
    last_review: new Date(card.lastReviewedAt),
  };
}

export function retrievability(elapsedDays: number, stability: number) {
  return 1 / (1 + Math.max(0, elapsedDays) / (9 * stability));
}

export function forgettingRisk(elapsedDays: number, stability: number) {
  return 1 - retrievability(elapsedDays, stability);
}

export function fsrsV5Retrievability(fsrsStateJson: string | null | undefined, now: number): number | null {
  const parsed = parseFsrsStateJson(fsrsStateJson);
  if (!parsed || parsed.state === State.New || !parsed.last_review || parsed.stability <= 0) return null;
  if (now <= parsed.last_review.getTime()) return 1;
  const r = fsrsV5Engine.get_retrievability(parsed, new Date(now), false);
  return Number.isFinite(r) ? clamp(r, 0, 1) : null;
}

type Card = Pick<HybridCardSchedule, 'cardId'> & Partial<FsrsCardSchedule>;

export function atReviewTime(card: Card, now: number): FsrsCardSchedule {
  const elapsedDays = card.lastReviewedAt == null ? 0 : Math.max(0, now - card.lastReviewedAt) / DAY_MS;
  const stability = card.stability ?? 1;
  const v5R = card.algorithmVersion === FSRS_V5_ALGORITHM_VERSION
    ? fsrsV5Retrievability(card.fsrsStateJson, now)
    : null;
  const risk = v5R !== null ? clamp(1 - v5R, 0, 1) : forgettingRisk(elapsedDays, stability);
  return {
    course: '', difficulty: 5, ease: 2.3, ebbinghausStep: 0, scheduledDays: 0,
    nextReviewAt: now, updatedAt: now, reps: 0, streak: 0, lapses: 0,
    ...card, stability, elapsedDays, forgettingRisk: risk,
  };
}

// Step counts successful anchors. Keep the first six Good intervals predictable,
// then use the retention gain and SM-2 ease for mature cards.
// Preserved verbatim for backward compatibility with existing hybrid-v3 tests and clients.
export function reviewCard(input: Card, rating: HybridFlashcardRating, now: number): HybridCardSchedule {
  const card = atReviewTime(input, now);
  const { stability: s, difficulty: d, ebbinghausStep: step, forgettingRisk: risk } = card;
  const ease = clamp(Math.round(100 * (card.ease + { again: -.2, hard: -.08, good: .08, easy: .15 }[rating])) / 100, 1.3, 3);
  const difficulty = clamp(.98 * d + .1 + { again: 1.6, hard: .8, good: -.2, easy: -.9 }[rating], 1, 10);
  const gain = (11 - difficulty) * s ** -.2 * Math.expm1(1.5 * risk);
  const anchor = ladder[step] ?? Math.min(365, Math.ceil(Math.max(30, card.scheduledDays * ease, s * (1 + gain))));
  let scheduledDays: number, stability: number;
  if (rating === 'again') {
    scheduledDays = 1 / 144;
    stability = s * .3;
  } else if (rating === 'hard') {
    scheduledDays = Math.max(.5, Math.floor(Math.min(anchor * .75, s * ease / 3)));
    stability = s * .8;
  } else {
    const easy = rating === 'easy';
    stability = Math.max(anchor, s * (1 + gain)) * (easy ? 1.35 : 1);
    scheduledDays = easy ? Math.min(540, Math.ceil(anchor + (ease - 1) * stability / 3)) : anchor;
  }
  return {
    ...card, ease, difficulty, scheduledDays, stability: clamp(stability, 1 / 144, 540),
    ebbinghausStep: rating === 'again' ? 0 : Math.min(ladder.length, step + Number(rating !== 'hard')),
    streak: rating === 'again' ? 0 : rating === 'hard' ? Math.max(1, card.streak) : card.streak + 1,
    reps: card.reps + 1, lapses: card.lapses + Number(rating === 'again'), forgettingRisk: 0,
    lastRating: rating, lastReviewedAt: now, updatedAt: now, nextReviewAt: now + Math.round(scheduledDays * DAY_MS),
  };
}

/**
 * Official ts-fsrs@5.4.2 scheduler.
 * Persists genuine FSRS-5 card state in `fsrsStateJson` with `algorithmVersion = 'ts-fsrs-v5'`.
 * When `anchorMilestones` is true (default for Ebbinghaus-anchored study sessions), early Good
 * intervals follow the Ebbinghaus milestone ladder while stability, difficulty, state, and
 * mature intervals are driven by ts-fsrs v5.
 */
export function reviewCardFsrsV5(
  input: Card,
  rating: HybridFlashcardRating,
  now: number,
  options: { anchorMilestones?: boolean } = {},
): FsrsCardSchedule {
  const { anchorMilestones = true } = options;
  const card = atReviewTime(input, now);
  const tsCard = toTsFsrsCard(card, now);
  const { card: nextTsCard } = fsrsV5Engine.next(tsCard, new Date(now), RATING_TO_FSRS[rating]);

  const step = card.ebbinghausStep;
  const nextStep = rating === 'again' ? 0 : Math.min(ladder.length, step + Number(rating !== 'hard'));
  const ease = clamp(Math.round(100 * (card.ease + { again: -.2, hard: -.08, good: .08, easy: .15 }[rating])) / 100, 1.3, 3);
  const stability = clamp(nextTsCard.stability || 0.2, 1 / 144, 3650);
  const difficulty = clamp(nextTsCard.difficulty || 5, 1, 10);

  let scheduledDays: number;
  if (rating === 'again') {
    scheduledDays = 1 / 144;
  } else if (anchorMilestones) {
    const milestone = ladder[step];
    if (rating === 'good') {
      scheduledDays = milestone ?? clamp(Math.max(1, Math.round(nextTsCard.scheduled_days)), 1, 365);
    } else if (rating === 'hard') {
      const cap = milestone ? milestone * 0.75 : Math.max(1, nextTsCard.scheduled_days);
      scheduledDays = Math.max(0.5, Math.floor(cap) || 0.5);
    } else {
      const base = milestone ?? Math.max(30, nextTsCard.scheduled_days);
      scheduledDays = clamp(Math.max(Math.round(nextTsCard.scheduled_days), Math.ceil(base * 1.25)), 2, 540);
    }
  } else {
    scheduledDays = nextTsCard.scheduled_days > 0
      ? clamp(nextTsCard.scheduled_days, 0.5, 540)
      : rating === 'hard'
        ? 0.5
        : 1;
  }

  const nextReviewAt = now + Math.round(scheduledDays * DAY_MS);
  const syncedTsCard: TsFsrsCard = {
    ...nextTsCard,
    due: new Date(nextReviewAt),
    scheduled_days: scheduledDays,
    last_review: new Date(now),
  };

  return {
    ...card,
    ease,
    difficulty,
    stability,
    scheduledDays,
    ebbinghausStep: nextStep,
    streak: rating === 'again' ? 0 : rating === 'hard' ? Math.max(1, card.streak) : card.streak + 1,
    reps: card.reps + 1,
    lapses: card.lapses + Number(rating === 'again'),
    forgettingRisk: 0,
    lastRating: rating,
    lastReviewedAt: now,
    updatedAt: now,
    nextReviewAt,
    algorithmVersion: FSRS_V5_ALGORITHM_VERSION,
    fsrsStateJson: serializeFsrsCard(syncedTsCard),
    revision: (card.revision ?? 0) + 1,
  };
}

export function duePriority(card: HybridCardSchedule, now: number, band?: MasteryBand) {
  const overdue = Math.max(0, now - card.nextReviewAt) / (DAY_MS * Math.max(1 / 144, card.scheduledDays));
  return Math.min(80, overdue * 20) + atReviewTime(card, now).forgettingRisk * 60
    + (band ? bandBoost[band] : 10) + Math.min(25, card.lapses * 10);
}
