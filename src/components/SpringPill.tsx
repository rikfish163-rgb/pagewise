'use client';

import { useId, type CSSProperties, type ReactNode } from 'react';
import { LayoutGroup, m, useReducedMotion } from 'motion/react';
import { SPRING_SNAPPY } from '../lib/motion-tokens';

export type SpringLayoutGroupProps = {
  id?: string;
  children: ReactNode;
};

export function SpringLayoutGroup({ id, children }: SpringLayoutGroupProps) {
  const generatedId = useId();
  const groupId = id ?? generatedId;
  return <LayoutGroup id={groupId}>{children}</LayoutGroup>;
}

export type SpringIndicatorProps = {
  layoutId: string;
  className?: string;
  style?: CSSProperties;
};

function SpringIndicator({ layoutId, className, style }: SpringIndicatorProps) {
  const reduced = Boolean(useReducedMotion());
  const indicatorProps = { 'aria-hidden': true, className, style } as const;

  if (reduced) return <span {...indicatorProps} />;

  return (
    <m.span
      {...indicatorProps}
      layoutId={layoutId}
      initial={false}
      transition={SPRING_SNAPPY}
    />
  );
}

export function SpringPill(props: SpringIndicatorProps) {
  return <SpringIndicator {...props} />;
}

export function SpringUnderline(props: SpringIndicatorProps) {
  return <SpringIndicator {...props} />;
}
