'use client';

import { useId } from 'react';

type PagewiseLogoProps = {
  size?: number;
  animated?: boolean;
  tone?: 'brand' | 'mono';
  className?: string;
};

/**
 * Minimal architectural falling-leaf mark for Pagewise (页边).
 * Balanced diagonal geometry evokes both an autumn leaf and an open page spine.
 */
export default function PagewiseLogo({
  size = 20,
  animated = false,
  tone = 'brand',
  className = '',
}: PagewiseLogoProps) {
  const uid = useId().replace(/:/g, '');
  const fillId = `pw-leaf-fill-${uid}`;
  const sheenId = `pw-leaf-sheen-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`pw-leaf-logo ${animated ? 'is-animated' : ''} ${tone === 'mono' ? 'is-mono' : 'is-brand'} ${className}`.trim()}
    >
      {tone === 'brand' && (
        <defs>
          <linearGradient id={fillId} x1="20" y1="4" x2="5" y2="19" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="var(--pw-leaf-start, #d87a43)" />
            <stop offset="55%" stopColor="var(--pw-leaf-mid, #c96836)" />
            <stop offset="100%" stopColor="var(--pw-leaf-end, #9e4722)" />
          </linearGradient>
          <linearGradient id={sheenId} x1="19" y1="5" x2="7" y2="17" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.88" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.28" />
          </linearGradient>
        </defs>
      )}
      <g className="pw-leaf-sway">
        <path
          className="pw-leaf-blade"
          d="M20.2 3.8C14.2 3.2 7.4 6.6 5.8 18.2c11.6-1.6 15-8.4 14.4-14.4Z"
          fill={tone === 'brand' ? `url(#${fillId})` : 'currentColor'}
          fillOpacity={tone === 'brand' ? 0.2 : 0.14}
          stroke={tone === 'brand' ? `url(#${fillId})` : 'currentColor'}
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="pw-leaf-vein"
          d="M3.5 20.5c1.2-1.2 2.2-2.2 2.4-2.4 2.8-3 6.2-6.4 10.6-10.3"
          stroke={tone === 'brand' ? `url(#${fillId})` : 'currentColor'}
          strokeWidth="1.55"
          strokeLinecap="round"
        />
        <path
          className="pw-leaf-rib"
          d="M10.4 13.7c-.2-1.6.4-3.1 1.6-4.2M12.2 11.9c1.5.2 2.8-.3 3.9-1.3"
          stroke={tone === 'brand' ? `url(#${sheenId})` : 'currentColor'}
          strokeWidth="1.25"
          strokeLinecap="round"
          opacity={tone === 'brand' ? 0.72 : 0.58}
        />
      </g>
    </svg>
  );
}
