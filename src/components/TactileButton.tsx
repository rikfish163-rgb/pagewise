'use client';

import { useState, type ComponentProps } from 'react';
import { Check, CircleAlert, LoaderCircle } from 'lucide-react';
import { prefersReducedMotion } from '../lib/motion-tokens';
import { useLocale } from './LocaleProvider';
import { Button } from './ui/button';

export type TactileButtonProps = Omit<ComponentProps<typeof Button>, 'asChild'> & {
  status?: 'idle' | 'loading' | 'success' | 'error';
  statusLabel?: string;
};

export function TactileButton({
  status = 'idle', statusLabel, type = 'button', children, disabled, onPointerDown, className, ...props
}: TactileButtonProps) {
  const [wave, setWave] = useState<{ x: number; y: number; size: number; id: number } | null>(null);
  const { locale } = useLocale();
  const labels = locale === 'en'
    ? { idle: '', loading: 'Loading', success: 'Done', error: 'Action failed' }
    : { idle: '', loading: '加载中', success: '已完成', error: '操作失败' };
  const loading = status === 'loading';
  const Icon = loading ? LoaderCircle : status === 'success' ? Check : CircleAlert;

  return (
    <Button
      {...props}
      type={type}
      className={`pw-tactile ${className ?? ''}`}
      data-status={status}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onPointerDown={event => {
        onPointerDown?.(event);
        const ariaDisabled = props['aria-disabled'];
        if (
          event.defaultPrevented
          || !event.isPrimary
          || event.button !== 0
          || disabled
          || loading
          || ariaDisabled === true
          || ariaDisabled === 'true'
          || prefersReducedMotion()
        ) return;
        const box = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - box.left;
        const y = event.clientY - box.top;
        const size = 2 * Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y));
        setWave(previous => ({ x, y, size, id: (previous?.id ?? 0) + 1 }));
      }}
    >
      <span className="pw-tactile-label">{children}</span>
      {status !== 'idle' && (
        <span key={status} className="pw-tactile-icon" aria-hidden="true">
          <Icon size={17} strokeWidth={2.4} />
        </span>
      )}
      {wave && (
        <span key={wave.id} className="pw-tactile-ripple" aria-hidden="true"
          style={{ left: wave.x, top: wave.y, width: wave.size, height: wave.size }}
          onAnimationEnd={() => setWave(current => current?.id === wave.id ? null : current)} />
      )}
      <span className="sr-only" role="status">{statusLabel ?? labels[status]}</span>
    </Button>
  );
}

export default TactileButton;
