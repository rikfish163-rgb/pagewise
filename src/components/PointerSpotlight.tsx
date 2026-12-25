'use client';

import { useEffect, useRef } from 'react';
import { computeSpotlightPercent, isSpotlightAllowed } from '../lib/pointer-spotlight';

export type PointerSpotlightProps = {
  className?: string;
};

// Module-level singleton environment subscription (zero document.body subtree observers, zero rAF loops).
const envListeners = new Set<() => void>();
let rootEnvObserver: MutationObserver | null = null;
let deskEnvObserver: MutationObserver | null = null;
let reducedMotionEnvQuery: MediaQueryList | null = null;

function notifyEnvListeners(): void {
  for (const listener of envListeners) {
    listener();
  }
}

function subscribeSpotlightEnv(listener: () => void): () => void {
  envListeners.add(listener);
  if (envListeners.size === 1 && typeof window !== 'undefined' && typeof document !== 'undefined') {
    reducedMotionEnvQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionEnvQuery.addEventListener('change', notifyEnvListeners);

    rootEnvObserver = new MutationObserver(notifyEnvListeners);
    rootEnvObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-background', 'data-background-motion'],
    });

    const deskEl = document.querySelector('.desk');
    if (deskEl) {
      deskEnvObserver = new MutationObserver(notifyEnvListeners);
      deskEnvObserver.observe(deskEl, {
        attributes: true,
        attributeFilter: ['hidden'],
      });
    }
  }

  return () => {
    envListeners.delete(listener);
    if (envListeners.size === 0) {
      rootEnvObserver?.disconnect();
      rootEnvObserver = null;
      deskEnvObserver?.disconnect();
      deskEnvObserver = null;
      reducedMotionEnvQuery?.removeEventListener('change', notifyEnvListeners);
      reducedMotionEnvQuery = null;
    }
  };
}

export default function PointerSpotlight({ className }: PointerSpotlightProps) {
  const layerRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const layer = layerRef.current;
    const host = layer?.parentElement;
    if (!layer || !host) return;

    const clearSpotlight = () => {
      layer.style.removeProperty('--spot-x');
      layer.style.removeProperty('--spot-y');
      layer.style.removeProperty('--spot-glow');
    };

    const isEligible = (pointerType: string): boolean => {
      return isSpotlightAllowed({
        pointerType,
        reducedMotion: Boolean(reducedMotionEnvQuery?.matches),
        background: document.documentElement.dataset.background ?? 'paper',
        motion: document.documentElement.dataset.backgroundMotion ?? 'on',
        reading: Boolean(document.querySelector('.desk:not([hidden])')),
      });
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!isEligible(event.pointerType)) {
        clearSpotlight();
        return;
      }
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        clearSpotlight();
        return;
      }
      const { x, y } = computeSpotlightPercent(event.clientX, event.clientY, rect);
      layer.style.setProperty('--spot-x', `${x.toFixed(2)}%`);
      layer.style.setProperty('--spot-y', `${y.toFixed(2)}%`);
      layer.style.setProperty('--spot-glow', '1');
    };

    const syncEligibility = () => {
      if (!isEligible('mouse')) {
        clearSpotlight();
      }
    };

    const unsubscribeEnv = subscribeSpotlightEnv(syncEligibility);
    host.addEventListener('pointermove', onPointerMove, { passive: true });
    host.addEventListener('pointerleave', clearSpotlight, { passive: true });
    host.addEventListener('pointercancel', clearSpotlight, { passive: true });

    return () => {
      clearSpotlight();
      unsubscribeEnv();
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
