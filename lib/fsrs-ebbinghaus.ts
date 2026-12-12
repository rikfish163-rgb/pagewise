import { EBBINGHAUS_MILESTONE_DAYS as ladder, type HybridCardSchedule, type HybridFlashcardRating } from './v3-contract.ts';
import type { MasteryBand } from './learning-memory.ts';

export { ladder as EBBINGHAUS_MILESTONE_DAYS };
export const DAY_MS = 86_400_000;
export const bandBoost = { weak: 45, shaky: 30, developing: 12, mastered: -25 };
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const milestoneBadge = (step: number) => 'Day ' + ladder[clamp(step - 1, 0, ladder.length - 1)];

export function retrievability(elapsedDays: number, stability: number) {
  return 1 / (1 + Math.max(0, elapsedDays) / (9 * stability));
}

export function forgettingRisk(elapsedDays: number, stability: number) {
  return 1 - retrievability(elapsedDays, stability);
}

type Card = Pick<HybridCardSchedule, 'cardId'> & Partial<HybridCardSchedule>;

export function atReviewTime(card: Card, now: number): HybridCardSchedule {
  const elapsedDays = card.lastReviewedAt == null ? 0 : Math.max(0, now - card.lastReviewedAt) / DAY_MS;
  const stability = card.stability ?? 1;
  return {
    course: '', difficulty: 5, ease: 2.3, ebbinghausStep: 0, scheduledDays: 0,
    nextReviewAt: now, updatedAt: now, reps: 0, streak: 0, lapses: 0,
    ...card, stability, elapsedDays, forgettingRisk: forgettingRisk(elapsedDays, stability),
  };
}

// Step counts successful anchors. Keep the first six Good intervals predictable,
// then use the retention gain and SM-2 ease for mature cards.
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

export function duePriority(card: HybridCardSchedule, now: number, band?: MasteryBand) {
  const overdue = Math.max(0, now - card.nextReviewAt) / (DAY_MS * Math.max(1 / 144, card.scheduledDays));
  return Math.min(80, overdue * 20) + atReviewTime(card, now).forgettingRisk * 60
    + (band ? bandBoost[band] : 10) + Math.min(25, card.lapses * 10);
}
