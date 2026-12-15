'use client';

import { useId } from 'react';

export function TomatoIcon({
  size = 16,
  animated = false,
  resting = false,
  className = '',
}: {
  size?: number;
  animated?: boolean;
  resting?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const gradId = `pw-tomato-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`pw-tomato-icon${animated ? ' is-animated' : ''}${resting ? ' is-resting' : ''}${className ? ' ' + className : ''}`}
    >
      <defs>
        <radialGradient id={gradId} cx="36%" cy="32%" r="68%">
          <stop offset="0%" stopColor={resting ? '#7fc985' : '#f57b5b'} />
          <stop offset="55%" stopColor={resting ? '#4f9e59' : '#df4d36'} />
          <stop offset="100%" stopColor={resting ? '#36743f' : '#b4301f'} />
        </radialGradient>
      </defs>
      {/* Plump warm tomato body */}
      <path
        className="pw-tomato-body"
        d="M12 6.6c-4.55 0-8.1 3.05-8.1 7.25 0 4.25 3.35 7.45 8.1 7.45s8.1-3.2 8.1-7.45c0-4.2-3.55-7.25-8.1-7.25Z"
        fill={`url(#${gradId})`}
      />
      {/* Subtle glossy sheen */}
      <path
        d="M7.6 10.6c.4-1.2 1.45-2.05 2.7-2.25"
        stroke="rgba(255,255,255,0.62)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* Calyx leaves & curved stem */}
      <g className="pw-tomato-calyx">
        <path
          d="M12 7.1c-.2-1.85.5-3.45 1.85-4.3"
          stroke="#467c47"
          strokeWidth="1.65"
          strokeLinecap="round"
        />
        <path
          d="M12 7.2c-1.35-1.15-3.2-1.45-4.45-.75 1.15.95 2.45 1.55 4.45 1.55 2 0 3.3-.6 4.45-1.55-1.25-.7-3.1-.4-4.45.75Z"
          fill="#559656"
        />
        <path
          d="M12 7.5c-.75.95-1.35 1.65-2.3 2.15.95-.05 1.8-.3 2.3-.8.5.5 1.35.75 2.3.8-.95-.5-1.55-1.2-2.3-2.15Z"
          fill="#417a43"
        />
      </g>
    </svg>
  );
}

export default TomatoIcon;
