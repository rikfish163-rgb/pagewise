'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { AlertCircle, Info, X } from 'lucide-react';
import { SPRING_SNAPPY, resolveMotionTransition } from '../lib/motion-tokens';
import { useLocale } from './LocaleProvider';
import './gentle-toast.css';

export type GentleToastTone = 'info' | 'success' | 'error';

export type GentleToastActionSlot = 'retry' | 'copy' | 'undo' | 'custom';

export type GentleToastAction = {
  id?: string;
  label: string;
  slot?: GentleToastActionSlot;
  onClick: () => void;
};

export type ShowToastInput = {
  id?: string;
  tone?: GentleToastTone;
  message: string;
  actions?: readonly GentleToastAction[];
  /** Auto-hide delay in ms for info/success (default 5000). Errors are always persistent. */
  durationMs?: number;
};

export type GentleToastItem = {
  id: string;
  tone: GentleToastTone;
  message: string;
  actions: readonly GentleToastAction[];
  /** `null` means persistent until manually dismissed (always `null` for `error`). */
  durationMs: number | null;
  createdAt: number;
};

export type GentleToastProps = {
  /** Optional controlled toast list (defaults to the global gentle-toast store). */
  items?: readonly GentleToastItem[];
  onDismiss?: (id: string) => void;
  className?: string;
};

export const DEFAULT_TOAST_DURATION_MS = 5000;
const MAX_VISIBLE_TOASTS = 4;
const MOBILE_QUERY = '(max-width: 767px)';

const listeners = new Set<() => void>();
let toastSeq = 0;
let toastSnapshot: readonly GentleToastItem[] = [];

function emitToasts(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getToasts(): readonly GentleToastItem[] {
  return toastSnapshot;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Push or update a toast in the global store.
 * - `info` and `success` auto-dismiss after `durationMs` (default 5000ms) with hover/focus pause.
 * - `error` is always persistent (`durationMs: null`) until dismissed by the user.
 */
export function showToast(input: ShowToastInput): string {
  const tone: GentleToastTone = input.tone ?? 'info';
  const id = input.id ?? `gentle-toast-${++toastSeq}`;
  const durationMs =
    tone === 'error'
      ? null
      : typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)
        ? Math.max(0, input.durationMs)
        : DEFAULT_TOAST_DURATION_MS;

  const item: GentleToastItem = {
    id,
    tone,
    message: input.message,
    actions: input.actions ? [...input.actions] : [],
    durationMs,
    createdAt: Date.now(),
  };

  const withoutExisting = toastSnapshot.filter((entry) => entry.id !== id);
  const next = [...withoutExisting, item];
  toastSnapshot =
    next.length > MAX_VISIBLE_TOASTS ? next.slice(next.length - MAX_VISIBLE_TOASTS) : next;
  emitToasts();
  return id;
}

export function dismissToast(id: string): void {
  if (!toastSnapshot.some((entry) => entry.id === id)) return;
  toastSnapshot = toastSnapshot.filter((entry) => entry.id !== id);
  emitToasts();
}

export function clearToasts(): void {
  if (toastSnapshot.length === 0) return;
  toastSnapshot = [];
  emitToasts();
}

export function useGentleToast() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  return {
    toasts,
    showToast,
    dismissToast,
    clearToasts,
  };
}

function subscribeMobile(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener?.('change', onStoreChange);
  return () => mql.removeEventListener?.('change', onStoreChange);
}

function getMobileSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(MOBILE_QUERY).matches;
}

function GentleToastCard({
  item,
  isMobile,
  reducedMotion,
  onDismiss,
}: {
  item: GentleToastItem;
  isMobile: boolean;
  reducedMotion: boolean;
  onDismiss: (id: string) => void;
}) {
  const { t } = useLocale();
  const isError = item.tone === 'error';

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remainingRef = useRef<number | null>(item.durationMs);
  const startedAtRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const scheduleTimer = useCallback(() => {
    clearTimer();
    const remaining = remainingRef.current;
    if (isError || remaining === null || pausedRef.current) return;

    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      remainingRef.current = 0;
      onDismissRef.current(item.id);
    }, Math.max(0, remaining));
  }, [clearTimer, isError, item.id]);

  useEffect(() => {
    remainingRef.current = item.durationMs;
    pausedRef.current = false;
    scheduleTimer();
    return clearTimer;
  }, [clearTimer, item.createdAt, item.durationMs, scheduleTimer]);

  const pauseTimer = useCallback(() => {
    if (isError || pausedRef.current) return;
    pausedRef.current = true;
    if (startedAtRef.current !== null && remainingRef.current !== null) {
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    }
    startedAtRef.current = null;
    clearTimer();
  }, [clearTimer, isError]);

  const resumeTimer = useCallback(() => {
    if (isError || !pausedRef.current) return;
    pausedRef.current = false;
    scheduleTimer();
  }, [isError, scheduleTimer]);

  const transition = resolveMotionTransition(SPRING_SNAPPY, reducedMotion);

  const cardClasses = [
    'gentle-toast',
    isMobile ? 'gentle-toast--solid' : 'pw-glass-1',
  ].join(' ');

  return (
    <m.div
      className={cardClasses}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      data-tone={item.tone}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 6 }}
      transition={transition}
      onMouseEnter={pauseTimer}
      onMouseLeave={resumeTimer}
      onFocus={pauseTimer}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          resumeTimer();
        }
      }}
    >
      <span className="gentle-toast__icon" aria-hidden="true">
        {item.tone === 'success' ? (
          '✦'
        ) : item.tone === 'error' ? (
          <AlertCircle size={15} />
        ) : (
          <Info size={15} />
        )}
      </span>

      <span className="gentle-toast__message">{item.message}</span>

      {item.actions.length > 0 && (
        <span className="gentle-toast__actions">
          {item.actions.map((action, index) => (
            <button
              key={action.id ?? `${action.slot ?? 'custom'}-${index}`}
              type="button"
              className="gentle-toast__action"
              data-action-slot={action.slot ?? 'custom'}
              onClick={() => {
                action.onClick();
              }}
            >
              {action.label}
            </button>
          ))}
        </span>
      )}

      <button
        type="button"
        className="gentle-toast__dismiss"
        aria-label={t('关闭')}
        onClick={() => onDismiss(item.id)}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </m.div>
  );
}

export function GentleToast({ items, onDismiss, className }: GentleToastProps = {}) {
  const storeToasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  const isMobile = useSyncExternalStore(subscribeMobile, getMobileSnapshot, () => false);
  const reducedMotion = Boolean(useReducedMotion());

  const visibleItems = items ?? storeToasts;
  const handleDismiss = onDismiss ?? dismissToast;

  if (visibleItems.length === 0) {
    return null;
  }

  return (
    <div
      className={['gentle-toast-region', className ?? ''].filter(Boolean).join(' ')}
      data-testid="gentle-toast-region"
    >
      <AnimatePresence initial={false}>
        {visibleItems.map((item) => (
          <GentleToastCard
            key={item.id}
            item={item}
            isMobile={isMobile}
            reducedMotion={reducedMotion}
            onDismiss={handleDismiss}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}

export default GentleToast;
