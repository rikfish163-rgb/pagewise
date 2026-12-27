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
export const EASE_EXIT: MotionEaseTuple = [0.4, 0, 1, 1] as const;

export const DUR = {
  instant: 0.065,
  exit: 0.12,
  hover: 0.15,
  fast: 0.16,
  panel: 0.2,
  dialog: 0.22,
  base: 0.24,
  slow: 0.42,
} as const;

export const EXIT_TRANSITION = {
  duration: DUR.exit,
  ease: EASE_EXIT,
} as const;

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

// Critical damping (2√km) keeps the key from bouncing above its resting height.
export const SPRING_TACTILE = { type: 'spring', stiffness: 800, damping: 40, mass: 0.5 } as const;
export const SPRING_DRAWER = { type: 'spring', stiffness: 400, damping: 36, mass: 0.81 } as const;
export const SPRING_SPOTLIGHT = { type: 'spring', stiffness: 140, damping: 22, mass: 1 } as const;
export const SPRING_CHECKMARK = { type: 'spring', stiffness: 560, damping: 26, mass: 0.6 } as const;

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function runViewTransition(update: () => void, reduced = prefersReducedMotion()): void {
  if (reduced || typeof document === 'undefined' || typeof document.startViewTransition !== 'function') {
    update();
    return;
  }

  let applied = false;
  const apply = () => {
    if (applied) return;
    applied = true;
    update();
  };
  try {
    const transition = document.startViewTransition(apply);
    // Superseding an in-flight transition skips its animation, but still runs the update.
    transition?.ready?.catch(() => {});
  } catch (error) {
    if (applied) throw error;
    apply();
  }
}
