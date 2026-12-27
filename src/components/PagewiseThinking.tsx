'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { useLocale } from './LocaleProvider';
import PagewiseLogo from './PagewiseLogo';

const THINKING_PHASES = [
  '正在思考',
  '正在结合讲义推演',
  '正在组织清晰解答',
] as const;

type PagewiseThinkingProps = {
  modelLabel?: string;
  onStop?: () => void;
};

export default function PagewiseThinking({ modelLabel, onStop }: PagewiseThinkingProps) {
  const { t } = useLocale();
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const phaseIndex = elapsedSeconds < 4 ? 0 : elapsedSeconds < 10 ? 1 : 2;
  const phaseLabel = t(THINKING_PHASES[phaseIndex]);

  return (
    <m.div
      className="pw-thinking"
      role="status"
      aria-live="polite"
      initial={false}
      animate={{ opacity: 1, y: 0 }}
      exit={{
        opacity: 0,
        y: -4,
        transition: { duration: 0.12, ease: [0.4, 0, 1, 1] },
      }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className="pw-thinking-rail" aria-hidden="true" />
      <div className="pw-thinking-head">
        <span className="pw-thinking-emblem" aria-hidden="true">
          <PagewiseLogo size={19} animated />
        </span>
        <span className="pw-thinking-brand">Pagewise</span>
        <span className="pw-thinking-activity" aria-hidden="true" />
        <AnimatePresence mode="wait" initial={false}>
          <m.span
            key={phaseIndex}
            className="pw-thinking-phase"
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] } }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            {phaseLabel}
          </m.span>
        </AnimatePresence>
        {elapsedSeconds >= 2 && (
          <span className="pw-thinking-timer" aria-label={t('已用时 {seconds} 秒', { seconds: elapsedSeconds })}>
            {elapsedSeconds}s
          </span>
        )}
        {onStop && (
          <button
            type="button"
            className="pw-thinking-stop"
            onClick={onStop}
            title={t('停止生成 (Esc)')}
          >
            {t('停止')}
          </button>
        )}
      </div>
      {modelLabel && <span className="pw-thinking-model">{modelLabel}</span>}
    </m.div>
  );
}
