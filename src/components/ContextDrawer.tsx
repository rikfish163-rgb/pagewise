'use client';

import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import type { DrawerKind } from '../lib/v4-memory-contract';
import {
  INSTANT_TRANSITION,
  SPRING_DRAWER,
  resolveMotionTransition,
} from '../lib/motion-tokens';
import {
  DEFAULT_BOTTOM_SHEET_SNAP_POINTS,
  useBottomSheetDrag,
} from '../hooks/useBottomSheetDrag';
import { useLocale } from './LocaleProvider';
import './context-drawer.css';

export type ContextDrawerProps = {
  open: boolean;
  kind: DrawerKind | null;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerExtra?: ReactNode;
  children: ReactNode;
  snapPoints?: readonly string[];
  className?: string;
};

const MOBILE_QUERY = '(max-width: 767px)';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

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

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  );
}

function ContextDrawerPanel({
  kind,
  onClose,
  title,
  subtitle,
  headerExtra,
  children,
  snapPoints = DEFAULT_BOTTOM_SHEET_SNAP_POINTS,
  className,
}: Omit<ContextDrawerProps, 'open'>) {
  const titleId = useId();
  const { t } = useLocale();
  const reducedMotion = Boolean(useReducedMotion());
  const isMobile = useSyncExternalStore(subscribeMobile, getMobileSnapshot, () => false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const focusMovedOutsideRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const drag = useBottomSheetDrag({
    snapPoints,
    onClose,
    enabled: isMobile,
    sheetRef: panelRef,
    scrollRef: bodyRef,
  });

  // Capture opener on mount, move focus into drawer, trap Tab & handle Esc, restore focus on unmount.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const panel = panelRef.current;
    focusMovedOutsideRef.current = false;
    if (panel) {
      const focusables = getFocusableElements(panel);
      const firstTarget = focusables[0] ?? panel;
      firstTarget.focus({ preventScroll: true });
    }

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      const currentPanel = panelRef.current ?? panel;
      if (
        target instanceof HTMLElement &&
        target !== document.body &&
        target !== document.documentElement &&
        currentPanel &&
        !currentPanel.contains(target)
      ) {
        focusMovedOutsideRef.current = true;
      } else if (target instanceof Node && currentPanel?.contains(target)) {
        focusMovedOutsideRef.current = false;
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab' || !panelRef.current) return;

      const focusables = getFocusableElements(panelRef.current);
      if (focusables.length === 0) {
        event.preventDefault();
        panelRef.current.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !panelRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panelRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      const active = document.activeElement;
      const activeIsExternal =
        active instanceof HTMLElement &&
        active.isConnected &&
        active !== document.body &&
        active !== document.documentElement &&
        (!panel || !panel.contains(active));
      const shouldRestore = !focusMovedOutsideRef.current && !activeIsExternal;
      if (shouldRestore) {
        const opener = openerRef.current;
        if (opener && opener.isConnected) {
          opener.focus({ preventScroll: true });
        }
      }
    };
  }, []);

  const drawerTransition = resolveMotionTransition(SPRING_DRAWER, reducedMotion);
  const drawerExitTransition = resolveMotionTransition(
    { duration: 0.13, ease: [0.4, 0, 1, 1] as const },
    reducedMotion,
  );
  const backdropTransition = reducedMotion
    ? INSTANT_TRANSITION
    : { duration: 0.16, ease: 'easeOut' as const };

  const panelClasses = [
    'context-drawer__panel',
    isMobile ? 'context-drawer__panel--sheet' : 'pw-glass-3',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="context-drawer-root" data-drawer-kind={kind ?? undefined}>
      <m.div
        className="context-drawer__backdrop"
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: drawerExitTransition }}
        transition={backdropTransition}
        onClick={onClose}
      />

      <m.div
        ref={panelRef}
        className={panelClasses}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-drawer-kind={kind ?? undefined}
        style={isMobile ? drag.sheetStyle : undefined}
        initial={isMobile ? { y: '100%' } : { x: '100%' }}
        animate={isMobile ? { y: drag.isDragging ? drag.dragOffsetY : 0 } : { x: 0 }}
        exit={isMobile
          ? { y: '100%', transition: drawerExitTransition }
          : { x: '100%', transition: drawerExitTransition }}
        transition={isMobile ? drag.sheetTransition : drawerTransition}
      >
        {isMobile && (
          <div
            className="context-drawer__handle"
            aria-hidden="true"
            {...drag.handleProps}
          >
            <span className="context-drawer__handle-bar" />
          </div>
        )}

        <header className="context-drawer__header">
          <div className="context-drawer__titles">
            <h2 id={titleId} className="context-drawer__title">
              {title}
            </h2>
            {subtitle && <p className="context-drawer__subtitle">{subtitle}</p>}
          </div>

          <div className="context-drawer__header-actions">
            {headerExtra}
            <button
              type="button"
              className="context-drawer__close"
              aria-label={t('关闭')}
              onClick={onClose}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div
          ref={bodyRef}
          className="context-drawer__body"
          {...(isMobile ? drag.bodyProps : undefined)}
        >
          {children}
        </div>
      </m.div>
    </div>
  );
}

export function ContextDrawer({ open, ...rest }: ContextDrawerProps) {
  return <AnimatePresence>{open ? <ContextDrawerPanel {...rest} /> : null}</AnimatePresence>;
}

export default ContextDrawer;
