'use client';

import { useId, type CSSProperties, type ReactNode } from 'react';
import { m, useReducedMotion } from 'motion/react';
import type { LumenState } from '../lib/v4-memory-contract';
import { SPRING_SNAPPY, resolveMotionTransition } from '../lib/motion-tokens';
import './lumen-ring.css';

export type LumenRingSize = 108 | 88 | 36 | 20;

export type LumenRingProps = {
  size: LumenRingSize;
  state: LumenState;
  /** Progress fraction in [0, 1]. Ignored for loading/offline (no arc). */
  progress?: number;
  /** Force dashed arc; defaults to true when state === 'cold_start_probe'. */
  dashed?: boolean;
  /** Center number/text inside the ring (suppressed in loading/offline). */
  label?: ReactNode;
  /** Optional secondary caption below label (108 / 88 sizes). */
  sublabel?: ReactNode;
  /** Suppresses breathing animation (e.g. focus mode active or reading-view mini ring). */
  quiet?: boolean;
  /** Accessible label for screen readers. */
  ariaLabel?: string;
  /** Optional activation handler; renders an interactive button when provided. */
  onActivate?: () => void;
  /** Optional Motion layoutId for shared-element transitions between views. */
  layoutId?: string;
  className?: string;
};

type RingGeometry = {
  strokeWidth: number;
  dashPattern: string;
};

const RING_GEOMETRY: Readonly<Record<LumenRingSize, RingGeometry>> = {
  108: { strokeWidth: 4.5, dashPattern: '7 5' },
  88: { strokeWidth: 4, dashPattern: '6 4.5' },
  36: { strokeWidth: 3, dashPattern: '4 3' },
  20: { strokeWidth: 2.25, dashPattern: '2.5 2' },
};

const BREATHING_STATES = new Set<LumenState>([
  'needs_repair',
  'due_retain',
  'cold_start_probe',
]);

const NEUTRAL_STATES = new Set<LumenState>(['loading', 'offline']);

function clampProgress(value: number | undefined, state: LumenState): number {
  if (NEUTRAL_STATES.has(state)) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    if (state === 'all_caught_up' || state === 'cold_start_probe') return 1;
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export function LumenRing({
  size,
  state,
  progress,
  dashed,
  label,
  sublabel,
  quiet = false,
  ariaLabel,
  onActivate,
  layoutId,
  className,
}: LumenRingProps) {
  const maskId = useId();
  const reducedMotion = Boolean(useReducedMotion());

  if (state === 'empty_onboarding') {
    return null;
  }

  const isNeutral = NEUTRAL_STATES.has(state);
  const isDashed = !isNeutral && (dashed ?? state === 'cold_start_probe');
  const isBreathing = BREATHING_STATES.has(state) && !quiet;
  const showGlow = !isNeutral && !quiet && size > 20;
  const arcFraction = clampProgress(progress, state);

  const { strokeWidth, dashPattern } = RING_GEOMETRY[size];
  const center = size / 2;
  const radius = Math.max(2, (size - strokeWidth) / 2 - 1);
  const circumference = Number((2 * Math.PI * radius).toFixed(2));

  const ringStyle = {
    '--lumen-size': `${size}px`,
    '--lumen-circ': `${circumference}`,
    '--lumen-arc': `${arcFraction}`,
    '--lumen-dash': dashPattern,
  } as CSSProperties;

  const classes = [
    'lumen-ring',
    isBreathing ? 'lumen-ring--breathe' : '',
    showGlow ? 'lumen-ring--glow' : '',
    isDashed ? 'lumen-ring--dashed' : '',
    quiet ? 'lumen-ring--quiet' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const computedAriaLabel =
    ariaLabel ??
    (typeof label === 'string' || typeof label === 'number'
      ? `${state}: ${label}`
      : state);

  const showLabel = !isNeutral && (label !== undefined && label !== null && label !== '');
  const showSublabel = !isNeutral && size >= 88 && sublabel !== undefined && sublabel !== null && sublabel !== '';

  const content = (
    <>
      <svg
        className="lumen-ring__svg"
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
      >
        {isDashed && (
          <defs>
            <mask id={maskId}>
              <circle
                className="lumen-ring__arc-mask"
                cx={center}
                cy={center}
                r={radius}
                strokeWidth={strokeWidth + 1}
                strokeLinecap="butt"
                transform={`rotate(-90 ${center} ${center})`}
              />
            </mask>
          </defs>
        )}
        {size >= 88 && (
          <g className="lumen-ring__ticks" aria-hidden="true">
            <path
              className="lumen-ring__tick lumen-ring__tick--datum"
              d={`M${center} 1.5v3`}
              vectorEffect="non-scaling-stroke"
            />
            <path
              className="lumen-ring__tick"
              d={`M${size - 4} ${center}h2.5`}
              vectorEffect="non-scaling-stroke"
            />
            <path
              className="lumen-ring__tick"
              d={`M${center} ${size - 4}v2.5`}
              vectorEffect="non-scaling-stroke"
            />
            <path
              className="lumen-ring__tick"
              d={`M1.5 ${center}h2.5`}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}
        <circle
          className="lumen-ring__track"
          cx={center}
          cy={center}
          r={radius}
          strokeWidth={strokeWidth}
        />
        {!isNeutral && (
          <circle
            className={isDashed ? 'lumen-ring__arc lumen-ring__arc--dashed' : 'lumen-ring__arc'}
            cx={center}
            cy={center}
            r={radius}
            strokeWidth={strokeWidth}
            strokeLinecap={isDashed ? 'butt' : 'round'}
            strokeDasharray={isDashed ? dashPattern : undefined}
            mask={isDashed ? `url(#${maskId})` : undefined}
            data-dashed={isDashed ? 'true' : undefined}
            transform={`rotate(-90 ${center} ${center})`}
          />
        )}
      </svg>
      {(showLabel || showSublabel) && (
        <span className="lumen-ring__center">
          {showLabel && <span className="lumen-ring__label">{label}</span>}
          {showSublabel && <span className="lumen-ring__sublabel">{sublabel}</span>}
        </span>
      )}
    </>
  );

  const layoutTransition = resolveMotionTransition(SPRING_SNAPPY, reducedMotion);

  if (onActivate) {
    return (
      <m.button
        type="button"
        className={classes}
        style={ringStyle}
        data-state={state}
        data-size={size}
        aria-label={computedAriaLabel}
        layoutId={layoutId}
        transition={layoutId ? layoutTransition : undefined}
        onClick={onActivate}
      >
        {content}
      </m.button>
    );
  }

  return (
    <m.div
      className={classes}
      style={ringStyle}
      data-state={state}
      data-size={size}
      role="img"
      aria-label={computedAriaLabel}
      layoutId={layoutId}
      transition={layoutId ? layoutTransition : undefined}
    >
      {content}
    </m.div>
  );
}

export default LumenRing;
