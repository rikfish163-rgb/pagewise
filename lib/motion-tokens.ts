export type MotionEaseTuple = readonly [number, number, number, number];

export const SPRING_SNAPPY = {
  type: 'spring',
  stiffness: 460,
  damping: 36,
  mass: 0.7,
} as const;

export const SPRING_GENTLE = {
  type: 'spring',
  visualDuration: 0.28,
  bounce: 0.06,
} as const;

export const EASE_GALLERY: MotionEaseTuple = [0.22, 1, 0.36, 1] as const;

export const INSTANT_TRANSITION = {
  duration: 0,
} as const;

export type InstantTransition = typeof INSTANT_TRANSITION;

export function resolveMotionTransition<T extends Record<string, unknown>>(
  transition: T,
  reduced: boolean,
): T | InstantTransition {
  return reduced ? INSTANT_TRANSITION : transition;
}
