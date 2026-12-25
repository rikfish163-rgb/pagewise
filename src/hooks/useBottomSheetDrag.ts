'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import {
  INSTANT_TRANSITION,
  SPRING_DRAWER,
  resolveMotionTransition,
  type InstantTransition,
} from '../lib/motion-tokens.ts';

export const DEFAULT_BOTTOM_SHEET_SNAP_POINTS = ['62dvh', '92dvh'] as const;

export type BottomSheetSnapTransition = typeof SPRING_DRAWER | InstantTransition;

export type UseBottomSheetDragOptions = {
  /** Ordered ascending snap heights (e.g. `['62dvh', '92dvh']`). */
  snapPoints?: readonly string[];
  /** Called when the sheet is dragged/flung past the close threshold. */
  onClose: () => void;
  /** Initial index into `snapPoints`. Defaults to 0. */
  initialSnapIndex?: number;
  /** Disable pointer handling when rendered as a desktop side drawer. Defaults to true. */
  enabled?: boolean;
  /** Downward distance (px) required from lowest snap to close. Defaults to 96. */
  closeThresholdPx?: number;
  /** Downward fling velocity (px/ms) required to step down or close. Defaults to 0.55. */
  closeVelocityPxPerMs?: number;
  /** Optional external ref for the sheet container (receives `--kb-inset`). */
  sheetRef?: RefObject<HTMLElement | null>;
  /** Optional external ref for the scrollable inner body. */
  scrollRef?: RefObject<HTMLElement | null>;
};

export type BottomSheetPointerHandlers = {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
};

export type BottomSheetSnapDecision =
  | { action: 'close' }
  | { action: 'snap'; snapIndex: number };

export type ResolveBottomSheetSnapParams = {
  currentIndex: number;
  snapCount: number;
  deltaY: number;
  velocityPxPerMs: number;
  closeThresholdPx?: number;
  closeVelocityPxPerMs?: number;
  stepThresholdPx?: number;
};

/**
 * Pure decision function for bottom sheet release physics:
 * - Dragging up steps to a higher snap point (if one exists).
 * - Dragging down from a higher snap point steps down; from index 0, closes.
 */
export function resolveBottomSheetSnap({
  currentIndex,
  snapCount,
  deltaY,
  velocityPxPerMs,
  closeThresholdPx = 96,
  closeVelocityPxPerMs = 0.55,
  stepThresholdPx = 72,
}: ResolveBottomSheetSnapParams): BottomSheetSnapDecision {
  const maxIndex = Math.max(0, snapCount - 1);
  const safeIndex = Math.min(Math.max(0, currentIndex), maxIndex);

  // Upward drag or upward fling -> expand to next snap point.
  if (deltaY < -stepThresholdPx || velocityPxPerMs < -closeVelocityPxPerMs) {
    return { action: 'snap', snapIndex: Math.min(maxIndex, safeIndex + 1) };
  }

  // Downward drag or downward fling -> collapse or close.
  const exceedsClose = deltaY > closeThresholdPx || velocityPxPerMs > closeVelocityPxPerMs;
  if (exceedsClose) {
    if (safeIndex > 0) {
      if (deltaY > closeThresholdPx * 2.4 && velocityPxPerMs > closeVelocityPxPerMs) {
        return { action: 'close' };
      }
      return { action: 'snap', snapIndex: safeIndex - 1 };
    }
    return { action: 'close' };
  }

  return { action: 'snap', snapIndex: safeIndex };
}

/**
 * Compute bottom keyboard inset (in CSS pixels) from window + visualViewport metrics.
 */
export function computeKeyboardInset(
  windowInnerHeight: number,
  viewportHeight: number,
  viewportOffsetTop = 0,
): number {
  if (!Number.isFinite(windowInnerHeight) || !Number.isFinite(viewportHeight)) return 0;
  const raw =
    windowInnerHeight - viewportHeight - (Number.isFinite(viewportOffsetTop) ? viewportOffsetTop : 0);
  return raw > 1 ? Math.round(raw) : 0;
}

/**
 * Returns whether an inner scroll container allows bottom-sheet drag takeover:
 * only when scrolled to the very top (`scrollTop === 0`) and dragging downward (`dy > 0`).
 */
export function canTakeOverBodyDrag(scrollTop: number, dy: number): boolean {
  return scrollTop <= 0 && dy > 0;
}

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
  mql.addEventListener?.('change', onStoreChange);
  return () => mql.removeEventListener?.('change', onStoreChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function subscribeKeyboardInset(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const vv = window.visualViewport;
  vv?.addEventListener('resize', onStoreChange);
  vv?.addEventListener('scroll', onStoreChange);
  window.addEventListener('resize', onStoreChange);
  return () => {
    vv?.removeEventListener('resize', onStoreChange);
    vv?.removeEventListener('scroll', onStoreChange);
    window.removeEventListener('resize', onStoreChange);
  };
}

function getKeyboardInsetSnapshot(): number {
  if (typeof window === 'undefined' || !window.visualViewport) return 0;
  return computeKeyboardInset(
    window.innerHeight,
    window.visualViewport.height,
    window.visualViewport.offsetTop,
  );
}

type DragSession = {
  pointerId: number;
  startY: number;
  lastY: number;
  lastTime: number;
  velocityPxPerMs: number;
  source: 'handle' | 'body';
  active: boolean;
  captureTarget: HTMLElement | null;
};

export type UseBottomSheetDragResult = {
  sheetRef: RefObject<HTMLElement | null>;
  scrollRef: RefObject<HTMLElement | null>;
  snapIndex: number;
  setSnapIndex: (index: number) => void;
  snapHeight: string;
  dragOffsetY: number;
  isDragging: boolean;
  keyboardInset: number;
  reducedMotion: boolean;
  sheetTransition: BottomSheetSnapTransition;
  handleProps: BottomSheetPointerHandlers & { style: CSSProperties };
  bodyProps: BottomSheetPointerHandlers;
  sheetStyle: CSSProperties & { '--kb-inset': string };
};

export function useBottomSheetDrag({
  snapPoints = DEFAULT_BOTTOM_SHEET_SNAP_POINTS,
  onClose,
  initialSnapIndex = 0,
  enabled = true,
  closeThresholdPx = 96,
  closeVelocityPxPerMs = 0.55,
  sheetRef: externalSheetRef,
  scrollRef: externalScrollRef,
}: UseBottomSheetDragOptions): UseBottomSheetDragResult {
  const internalSheetRef = useRef<HTMLElement | null>(null);
  const internalScrollRef = useRef<HTMLElement | null>(null);
  const sheetRef = externalSheetRef ?? internalSheetRef;
  const scrollRef = externalScrollRef ?? internalScrollRef;

  const safePoints = snapPoints.length > 0 ? snapPoints : DEFAULT_BOTTOM_SHEET_SNAP_POINTS;
  const clampedInitial = Math.min(Math.max(0, initialSnapIndex), safePoints.length - 1);

  const [snapIndex, setSnapIndexState] = useState(clampedInitial);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );

  const rawKeyboardInset = useSyncExternalStore(
    subscribeKeyboardInset,
    getKeyboardInsetSnapshot,
    () => 0,
  );
  const keyboardInset = enabled ? rawKeyboardInset : 0;

  const sessionRef = useRef<DragSession | null>(null);
  const onCloseRef = useRef(onClose);
  const snapIndexRef = useRef(snapIndex);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    snapIndexRef.current = snapIndex;
  }, [snapIndex]);

  // Keep `--kb-inset` synchronized on the sheet DOM node when mounted.
  useEffect(() => {
    if (!enabled) return;
    sheetRef.current?.style.setProperty('--kb-inset', `${keyboardInset}px`);
  }, [enabled, keyboardInset, sheetRef]);

  const setSnapIndex = useCallback(
    (index: number) => {
      const clamped = Math.min(Math.max(0, index), safePoints.length - 1);
      setSnapIndexState(clamped);
    },
    [safePoints.length],
  );

  const releaseCapture = (session: DragSession) => {
    try {
      if (session.captureTarget?.hasPointerCapture?.(session.pointerId)) {
        session.captureTarget.releasePointerCapture(session.pointerId);
      }
    } catch {
      // Ignore already-released pointer captures.
    }
  };

  const startSession = useCallback(
    (source: 'handle' | 'body', event: ReactPointerEvent<HTMLElement>) => {
      if (!enabled) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;

      const target = event.currentTarget;
      const immediate = source === 'handle';

      if (immediate) {
        try {
          target.setPointerCapture?.(event.pointerId);
        } catch {
          // Ignore synthetic pointer events that cannot be captured.
        }
      }

      sessionRef.current = {
        pointerId: event.pointerId,
        startY: event.clientY,
        lastY: event.clientY,
        lastTime: event.timeStamp || Date.now(),
        velocityPxPerMs: 0,
        source,
        active: immediate,
        captureTarget: immediate ? target : null,
      };

      if (immediate) {
        setIsDragging(true);
      }
    },
    [enabled],
  );

  const moveSession = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const session = sessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;

      const dy = event.clientY - session.startY;
      const now = event.timeStamp || Date.now();
      const dt = Math.max(1, now - session.lastTime);

      if (!session.active) {
        // Body drag: only take over when inner scrollTop === 0 && dy > 0.
        const scrollEl = scrollRef.current ?? event.currentTarget;
        const scrollTop = scrollEl ? scrollEl.scrollTop : 0;
        if (!canTakeOverBodyDrag(scrollTop, dy)) {
          if (dy < -4) {
            sessionRef.current = null;
          }
          return;
        }

        session.active = true;
        session.startY = event.clientY;
        session.lastY = event.clientY;
        session.lastTime = now;
        session.captureTarget = event.currentTarget;
        try {
          event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
          // Ignore synthetic pointer events that cannot be captured.
        }
        setIsDragging(true);
        return;
      }

      const activeDy = event.clientY - session.startY;
      session.velocityPxPerMs = (event.clientY - session.lastY) / dt;
      session.lastY = event.clientY;
      session.lastTime = now;

      const atMaxSnap = snapIndexRef.current >= safePoints.length - 1;
      const clampedOffset =
        activeDy < 0
          ? atMaxSnap
            ? Math.round(activeDy * 0.22)
            : Math.round(activeDy * 0.65)
          : Math.round(activeDy);

      setDragOffsetY(clampedOffset);
    },
    [safePoints.length, scrollRef],
  );

  const finishSession = useCallback(
    (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      const session = sessionRef.current;
      if (!session || session.pointerId !== event.pointerId) return;

      const wasActive = session.active;
      const deltaY = event.clientY - session.startY;
      const velocity = session.velocityPxPerMs;

      releaseCapture(session);
      sessionRef.current = null;
      setIsDragging(false);
      setDragOffsetY(0);

      if (!wasActive || cancelled) return;

      const decision = resolveBottomSheetSnap({
        currentIndex: snapIndexRef.current,
        snapCount: safePoints.length,
        deltaY,
        velocityPxPerMs: velocity,
        closeThresholdPx,
        closeVelocityPxPerMs,
      });

      if (decision.action === 'close') {
        onCloseRef.current();
      } else {
        setSnapIndexState(decision.snapIndex);
      }
    },
    [closeThresholdPx, closeVelocityPxPerMs, safePoints.length],
  );

  const handleProps = useMemo(
    () => ({
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startSession('handle', e),
      onPointerMove: moveSession,
      onPointerUp: (e: ReactPointerEvent<HTMLElement>) => finishSession(e, false),
      onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => finishSession(e, true),
      style: { touchAction: 'none' } as CSSProperties,
    }),
    [finishSession, moveSession, startSession],
  );

  const bodyProps = useMemo(
    () => ({
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startSession('body', e),
      onPointerMove: moveSession,
      onPointerUp: (e: ReactPointerEvent<HTMLElement>) => finishSession(e, false),
      onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => finishSession(e, true),
    }),
    [finishSession, moveSession, startSession],
  );

  const safeSnapIndex = Math.min(Math.max(0, snapIndex), safePoints.length - 1);
  const snapHeight = safePoints[safeSnapIndex] ?? DEFAULT_BOTTOM_SHEET_SNAP_POINTS[0];

  const sheetTransition: BottomSheetSnapTransition = isDragging
    ? INSTANT_TRANSITION
    : resolveMotionTransition(SPRING_DRAWER, reducedMotion);

  const sheetStyle = useMemo(
    () =>
      ({
        height: snapHeight,
        '--kb-inset': `${keyboardInset}px`,
      }) as CSSProperties & { '--kb-inset': string },
    [keyboardInset, snapHeight],
  );

  return {
    sheetRef,
    scrollRef,
    snapIndex: safeSnapIndex,
    setSnapIndex,
    snapHeight,
    dragOffsetY,
    isDragging,
    keyboardInset,
    reducedMotion,
    sheetTransition,
    handleProps,
    bodyProps,
    sheetStyle,
  };
}

export default useBottomSheetDrag;
