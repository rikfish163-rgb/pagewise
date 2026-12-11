'use client';

import { useId, type CSSProperties, type ReactNode } from 'react';
import { LayoutGroup, m, useReducedMotion } from 'motion/react';
import { resolveMotionTransition, SPRING_SNAPPY } from '../lib/motion-tokens';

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
  const transition = resolveMotionTransition(SPRING_SNAPPY, reduced);

  return (
    <m.span
      aria-hidden="true"
      layoutId={layoutId}
      initial={false}
      transition={transition}
      className={className}
      style={style}
    />
  );
}

export function SpringPill(props: SpringIndicatorProps) {
  return <SpringIndicator {...props} />;
}

export function SpringUnderline(props: SpringIndicatorProps) {
  return <SpringIndicator {...props} />;
}
