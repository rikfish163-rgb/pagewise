'use client';

import { useEffect, useRef } from 'react';
import { computeSpotlightPercent, isSpotlightAllowed } from '../lib/pointer-spotlight';

export type PointerSpotlightProps = {
  className?: string;
};

export default function PointerSpotlight({ className }: PointerSpotlightProps) {
  const layerRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const layer = layerRef.current;
    const host = layer?.parentElement;
    if (!layer || !host) return;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let rafId = 0;
    let pendingClientX = 0;
    let pendingClientY = 0;
    let pendingPointerType = 'mouse';

    const clearSpotlight = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      layer.style.removeProperty('--spot-x');
      layer.style.removeProperty('--spot-y');
      layer.style.removeProperty('--spot-glow');
    };

    const isEligible = (pointerType: string): boolean => {
      return isSpotlightAllowed({
        pointerType,
        reducedMotion: reducedMotionQuery.matches,
        background: document.documentElement.dataset.background ?? 'paper',
        motion: document.documentElement.dataset.backgroundMotion ?? 'on',
        reading: Boolean(document.querySelector('.desk:not([hidden])')),
      });
    };

    const flush = () => {
      rafId = 0;
      if (!isEligible(pendingPointerType)) {
        clearSpotlight();
        return;
      }
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        clearSpotlight();
        return;
      }
      const { x, y } = computeSpotlightPercent(pendingClientX, pendingClientY, rect);
      layer.style.setProperty('--spot-x', `${x.toFixed(2)}%`);
      layer.style.setProperty('--spot-y', `${y.toFixed(2)}%`);
      layer.style.setProperty('--spot-glow', '1');
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!isEligible(event.pointerType)) {
        clearSpotlight();
        return;
      }
      pendingClientX = event.clientX;
      pendingClientY = event.clientY;
      pendingPointerType = event.pointerType;
      if (!rafId) {
        rafId = window.requestAnimationFrame(flush);
      }
    };

    const syncEligibility = () => {
      if (!isEligible('mouse')) {
        clearSpotlight();
      }
    };

    const rootObserver = new MutationObserver(syncEligibility);
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-background', 'data-background-motion'],
    });

    const deskObserver = new MutationObserver(syncEligibility);
    deskObserver.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });

    reducedMotionQuery.addEventListener('change', syncEligibility);
    host.addEventListener('pointermove', onPointerMove, { passive: true });
    host.addEventListener('pointerleave', clearSpotlight, { passive: true });
    host.addEventListener('pointercancel', clearSpotlight, { passive: true });

    return () => {
      clearSpotlight();
      rootObserver.disconnect();
      deskObserver.disconnect();
      reducedMotionQuery.removeEventListener('change', syncEligibility);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerleave', clearSpotlight);
      host.removeEventListener('pointercancel', clearSpotlight);
    };
  }, []);

  return (
    <span
      ref={layerRef}
      className={className ? `spotlight-layer ${className}` : 'spotlight-layer'}
      aria-hidden="true"
    />
  );
}
