'use client';

import { useEffect, useRef } from 'react';
import {
  DEFAULT_DUST_CONFIG,
  applyPointerImpulse,
  computeCanvasBacking,
  createDustField,
  stepDustField,
  type DustConfig,
  type DustParticle,
  type PointerPoint,
} from '../lib/ambient-particles';

export type AmbientDustState = 'idle' | 'active' | 'static' | 'disabled';

export type AmbientDustCanvasProps = {
  seed?: number;
  count?: number;
  paused?: boolean;
  className?: string;
};

function isPaperBackdrop(): boolean {
  return (document.documentElement.dataset.background ?? 'paper') === 'paper';
}

function isReadingDeskVisible(): boolean {
  return Boolean(document.querySelector('.desk:not([hidden])'));
}

export default function AmbientDustCanvas({
  seed = 42,
  count = DEFAULT_DUST_CONFIG.count,
  paused = false,
  className,
}: AmbientDustCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  const syncRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
    syncRef.current?.();
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const config: DustConfig = { ...DEFAULT_DUST_CONFIG, count };
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointerQuery = window.matchMedia('(pointer: fine)');

    let disposed = false;
    let rafId = 0;
    let lastTime = 0;
    let cssWidth = 0;
    let cssHeight = 0;
    let backingWidth = 0;
    let backingHeight = 0;
    let inView = true;
    let particles: DustParticle[] = [];
    let prevPointer: PointerPoint | null = null;

    const setDustState = (state: AmbientDustState) => {
      canvas.dataset.dustState = state;
    };

    const stopRaf = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const clearCanvas = () => {
      if (backingWidth > 0 && backingHeight > 0) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, backingWidth, backingHeight);
      } else if (canvas.width > 0 && canvas.height > 0) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    const resetParticlesToRest = () => {
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x = p.restX;
        p.y = p.restY;
        p.vx = 0;
        p.vy = 0;
      }
    };

    const isEligible = (): boolean => {
      if (disposed || pausedRef.current) return false;
      if (!isPaperBackdrop()) return false;
      if (document.documentElement.dataset.backgroundMotion === 'off') return false;
      if (isReadingDeskVisible()) return false;
      return true;
    };

    const isStaticMode = (): boolean => {
      return reducedMotionQuery.matches || !finePointerQuery.matches;
    };

    const ensureField = (): boolean => {
      const rect = container.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (nextW <= 0 || nextH <= 0) return false;

      const backing = computeCanvasBacking(
        nextW,
        nextH,
        window.devicePixelRatio || 1,
        config.maxDpr,
        config.maxBackingArea,
      );

      const resized =
        nextW !== cssWidth ||
        nextH !== cssHeight ||
        backing.backingWidth !== backingWidth ||
        backing.backingHeight !== backingHeight;

      if (resized || particles.length === 0) {
        cssWidth = nextW;
        cssHeight = nextH;
        backingWidth = backing.backingWidth;
        backingHeight = backing.backingHeight;
        canvas.width = backingWidth;
        canvas.height = backingHeight;
        particles = createDustField(cssWidth, cssHeight, config.count, seed);
        prevPointer = null;
      }

      return true;
    };

    const drawFrame = (timeSec = 0) => {
      if (cssWidth <= 0 || cssHeight <= 0 || backingWidth <= 0 || backingHeight <= 0) return;
      const scaleX = backingWidth / cssWidth;
      const scaleY = backingHeight / cssHeight;
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      ctx.clearRect(0, 0, cssWidth, cssHeight);

      const isDark = document.documentElement.dataset.theme === 'dark';
      const dotRgb = isDark ? '232, 236, 244' : '20, 20, 22';
      const animateDrift = !isStaticMode();
      const pointer = prevPointer;
      const rendered: Array<{ x: number; y: number }> = [];

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const phase = p.restX * 0.017 + p.restY * 0.013 + i * 0.71;
        const driftX = animateDrift ? Math.sin(timeSec * 0.42 + phase) * 5.2 : 0;
        const driftY = animateDrift ? Math.cos(timeSec * 0.34 + phase * 1.13) * 4.4 : 0;
        const px = p.x + driftX;
        const py = p.y + driftY;
        rendered.push({ x: px, y: py });

        // Normalize p.alpha (seeded in [0.14, 0.32]) into ultra-restrained monochrome budgets
        const normAlpha = Math.max(0, Math.min(1, (p.alpha - 0.14) / 0.18));
        const twinkle = animateDrift ? 0.84 + 0.16 * Math.sin(timeSec * 0.88 + phase * 1.7) : 1;
        const baseAlpha = isDark ? 0.16 + normAlpha * 0.12 : 0.065 + normAlpha * 0.065;
        const alpha = Math.min(isDark ? 0.28 : 0.13, baseAlpha * twinkle);
        // Normalize p.radius (seeded in [1.0, 2.0]) cleanly into [0.9, 1.5] px
        const normRadius = Math.max(0, Math.min(1, p.radius - 1.0));
        const radius = 0.9 + normRadius * 0.6;

        if (isDark) {
          ctx.fillStyle = `rgba(${dotRgb}, ${(alpha * 0.22).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, radius * 1.9, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(${dotRgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Razor-thin architectural hairlines strictly within 115px of an active pointer
      if (animateDrift && pointer) {
        const linkRadius = 115;
        const linkRadiusSq = linkRadius * linkRadius;
        const nearby: Array<{ x: number; y: number }> = [];
        ctx.lineWidth = 0.6;
        for (let i = 0; i < rendered.length; i++) {
          const item = rendered[i];
          const dx = item.x - pointer.x;
          const dy = item.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq <= linkRadiusSq) {
            const dist = Math.sqrt(distSq);
            nearby.push(item);
            const falloff = 1 - dist / linkRadius;
            const lineAlpha = falloff * (isDark ? 0.14 : 0.095);
            ctx.strokeStyle = `rgba(${dotRgb}, ${lineAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(pointer.x, pointer.y);
            ctx.lineTo(item.x, item.y);
            ctx.stroke();
          }
        }
        const pairRadius = 86;
        const pairRadiusSq = pairRadius * pairRadius;
        for (let i = 0; i < nearby.length; i++) {
          for (let j = i + 1; j < nearby.length; j++) {
            const dx = nearby[i].x - nearby[j].x;
            const dy = nearby[i].y - nearby[j].y;
            const distSq = dx * dx + dy * dy;
            if (distSq < pairRadiusSq) {
              const dist = Math.sqrt(distSq);
              const lineAlpha = (1 - dist / pairRadius) * (isDark ? 0.08 : 0.055);
              ctx.strokeStyle = `rgba(${dotRgb}, ${lineAlpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(nearby[i].x, nearby[i].y);
              ctx.lineTo(nearby[j].x, nearby[j].y);
              ctx.stroke();
            }
          }
        }
      }
    };

    const syncEnvironment = () => {
      if (!isEligible()) {
        stopRaf();
        prevPointer = null;
        resetParticlesToRest();
        clearCanvas();
        setDustState('disabled');
        return;
      }

      if (!ensureField()) {
        stopRaf();
        setDustState(isStaticMode() ? 'static' : 'idle');
        return;
      }

      if (isStaticMode()) {
        stopRaf();
        prevPointer = null;
        resetParticlesToRest();
        if (inView && document.visibilityState === 'visible') {
          drawFrame();
        }
        setDustState('static');
        return;
      }

      if (!inView || document.visibilityState !== 'visible') {
        stopRaf();
        prevPointer = null;
        resetParticlesToRest();
        setDustState('idle');
        return;
      }

      if (!rafId) {
        lastTime = performance.now();
        drawFrame(lastTime / 1000);
        setDustState('active');
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const tick = (now: number) => {
      rafId = 0;
      if (!isEligible()) {
        prevPointer = null;
        resetParticlesToRest();
        clearCanvas();
        setDustState('disabled');
        return;
      }

      if (isStaticMode()) {
        prevPointer = null;
        resetParticlesToRest();
        drawFrame(0);
        setDustState('static');
        return;
      }

      if (!inView || document.visibilityState !== 'visible') {
        prevPointer = null;
        resetParticlesToRest();
        setDustState('idle');
        return;
      }

      const dtSec = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      stepDustField(particles, dtSec, config);
      drawFrame(now / 1000);

      setDustState('active');
      rafId = window.requestAnimationFrame(tick);
    };

    const onPointerEnter = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || !isEligible() || isStaticMode()) return;
      if (!inView || document.visibilityState !== 'visible') return;
      const rect = container.getBoundingClientRect();
      prevPointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || !isEligible() || isStaticMode()) return;
      if (!inView || document.visibilityState !== 'visible') return;
      if (!ensureField()) return;

      const rect = container.getBoundingClientRect();
      const nextPointer: PointerPoint = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };

      const perturbed = applyPointerImpulse(
        particles,
        prevPointer,
        nextPointer,
        config.influenceRadius,
        config.maxImpulse,
      );
      prevPointer = nextPointer;

      if (perturbed && !rafId) {
        setDustState('active');
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onPointerReset = () => {
      prevPointer = null;
    };

    const resizeObserver = new ResizeObserver(() => {
      syncEnvironment();
    });
    resizeObserver.observe(container);

    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[entries.length - 1];
              inView = Boolean(entry?.isIntersecting);
              syncEnvironment();
            },
            { threshold: 0 },
          )
        : null;
    intersectionObserver?.observe(canvas);

    const rootObserver = new MutationObserver(() => {
      syncEnvironment();
    });
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-background', 'data-background-motion'],
    });

    const deskEl = document.querySelector('.desk');
    const deskObserver = deskEl
      ? new MutationObserver(() => {
          syncEnvironment();
        })
      : null;
    if (deskEl && deskObserver) {
      deskObserver.observe(deskEl, {
        attributes: true,
        attributeFilter: ['hidden'],
      });
    }

    reducedMotionQuery.addEventListener('change', syncEnvironment);
    finePointerQuery.addEventListener('change', syncEnvironment);
    document.addEventListener('visibilitychange', syncEnvironment);
    container.addEventListener('pointerenter', onPointerEnter, { passive: true });
    container.addEventListener('pointermove', onPointerMove, { passive: true });
    container.addEventListener('pointerleave', onPointerReset, { passive: true });
    container.addEventListener('pointercancel', onPointerReset, { passive: true });

    syncRef.current = syncEnvironment;
    syncEnvironment();

    return () => {
      disposed = true;
      syncRef.current = null;
      stopRaf();
      clearCanvas();
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      rootObserver.disconnect();
      deskObserver?.disconnect();
      reducedMotionQuery.removeEventListener('change', syncEnvironment);
      finePointerQuery.removeEventListener('change', syncEnvironment);
      document.removeEventListener('visibilitychange', syncEnvironment);
      container.removeEventListener('pointerenter', onPointerEnter);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerleave', onPointerReset);
      container.removeEventListener('pointercancel', onPointerReset);
    };
  }, [count, seed]);

  return (
    <canvas
      ref={canvasRef}
      className={className ? `ambient-dust-canvas ${className}` : 'ambient-dust-canvas'}
      aria-hidden="true"
      data-dust-state="idle"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
}
