'use client';

import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../lib/motion-tokens.ts';

export type FrameLoopCallback = (dtMs: number, nowMs: number) => void;

export type UseFrameLoopOptions = {
  /** Whether this subscriber should actively receive frames. Defaults to true. */
  active?: boolean;
};

const MAX_FRAME_DELTA_MS = 100;

const subscribers = new Set<FrameLoopCallback>();
let rafId: number | null = null;
let lastFrameTime: number | null = null;
let listenersAttached = false;
let reducedMotionQuery: MediaQueryList | null = null;

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden;
}

function isReducedMotionActive(): boolean {
  if (reducedMotionQuery) return reducedMotionQuery.matches;
  return prefersReducedMotion();
}

function shouldRun(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.requestAnimationFrame === 'function' &&
    subscribers.size > 0 &&
    !isDocumentHidden() &&
    !isReducedMotionActive()
  );
}

function stopLoop(): void {
  if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(rafId);
  }
  rafId = null;
  lastFrameTime = null;
}

function tick(nowMs: number): void {
  rafId = null;
  if (!shouldRun()) {
    lastFrameTime = null;
    return;
  }

  const dtMs =
    lastFrameTime === null
      ? 0
      : Math.min(Math.max(0, nowMs - lastFrameTime), MAX_FRAME_DELTA_MS);
  lastFrameTime = nowMs;

  // Snapshot subscribers so unsubscribing inside a callback is safe.
  const snapshot = Array.from(subscribers);
  for (const cb of snapshot) {
    if (subscribers.has(cb)) {
      cb(dtMs, nowMs);
    }
  }

  if (shouldRun() && rafId === null) {
    rafId = window.requestAnimationFrame(tick);
  } else if (!shouldRun()) {
    lastFrameTime = null;
  }
}

function syncLoop(): void {
  if (shouldRun()) {
    if (rafId === null) {
      lastFrameTime = null;
      rafId = window.requestAnimationFrame(tick);
    }
  } else {
    stopLoop();
  }
}

function attachGlobalListeners(): void {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', syncLoop);
  }
  if (typeof window.matchMedia === 'function') {
    reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionQuery.addEventListener?.('change', syncLoop);
  }
}

function detachGlobalListeners(): void {
  if (!listenersAttached) return;
  listenersAttached = false;

  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', syncLoop);
  }
  if (reducedMotionQuery) {
    reducedMotionQuery.removeEventListener?.('change', syncLoop);
    reducedMotionQuery = null;
  }
}

/**
 * Subscribe a callback to the single shared requestAnimationFrame loop.
 * The loop automatically pauses when there are no subscribers, when the tab
 * is hidden, or when `prefers-reduced-motion: reduce` is enabled.
 */
export function subscribeFrameLoop(callback: FrameLoopCallback): () => void {
  if (subscribers.size === 0) {
    attachGlobalListeners();
  }
  subscribers.add(callback);
  syncLoop();

  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0) {
      stopLoop();
      detachGlobalListeners();
    } else {
      syncLoop();
    }
  };
}

/** Exposed for diagnostics and tests. */
export function getFrameLoopSubscriberCount(): number {
  return subscribers.size;
}

/** Exposed for diagnostics and tests. */
export function isFrameLoopRunning(): boolean {
  return rafId !== null;
}

/**
 * Subscribe a React component to the single shared rAF loop.
 * Uses a ref for the callback so inline functions do not restart the loop.
 */
export function useFrameLoop(
  callback: FrameLoopCallback,
  options: UseFrameLoopOptions = {},
): void {
  const { active = true } = options;
  const callbackRef = useRef<FrameLoopCallback>(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!active) return undefined;
    const listener: FrameLoopCallback = (dtMs, nowMs) => {
      callbackRef.current(dtMs, nowMs);
    };
    return subscribeFrameLoop(listener);
  }, [active]);
}

export default useFrameLoop;
