'use client';

import { useLocale } from './LocaleProvider';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  ChevronDown,
  GripVertical,
  Info,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Sparkles,
  Square,
} from 'lucide-react';
import LumenRing from './LumenRing';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import { getClientLogicalNow, subscribeClientClock } from '../lib/dev-clock';
import { advanceFocus, defaultAfkThresholdMs, maxAfkMs, type FocusTelemetry } from '../lib/focus-telemetry';
import type { FocusActivityKind, FocusModeKind } from '../lib/v3-contract';
import './focus-mode.css';

export type FocusModeCapsuleProps = {
  course?: string;
  docId?: string;
  page?: number;
  open?: boolean;
  immersiveFocus?: boolean;
  onToggleImmersiveFocus?: () => void;
  afkThresholdMs?: number;
  onActiveChange?: (active: boolean) => void;
  onTodaySecondsChange?: (seconds: number) => void;
  onOpenDigest?: () => void;
};

const FOCUS_PREFS_KEY = 'pagewise:focus-prefs:v1';
const FOCUS_PRESETS = [15, 25, 45, 50] as const;
const DRIFT_WINDOW_MS = 20_000;
const MANUAL_KEEPALIVE_COOLDOWN_MS = 90_000;
const DAILY_FOCUS_GOAL_SECONDS = 90 * 60;

const docks = ['top-right', 'bottom-left', 'bottom-center', 'top-left'] as const;
type Dock = (typeof docks)[number];
type FocusVisualState = 'idle' | 'active' | 'drift' | 'paused' | 'rest';

const mmss = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':');

function readStoredFocusPrefs(): { mode: FocusModeKind; target: number } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(FOCUS_PREFS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { mode?: unknown; target?: unknown };
    const mode: FocusModeKind = parsed.mode === 'countup' ? 'countup' : 'pomodoro';
    const target = FOCUS_PRESETS.includes(parsed.target as (typeof FOCUS_PRESETS)[number])
      ? (parsed.target as number)
      : 25;
    return { mode, target };
  } catch {
    return null;
  }
}

function writeStoredFocusPrefs(mode: FocusModeKind, target: number): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(FOCUS_PREFS_KEY, JSON.stringify({ mode, target }));
  } catch {
    /* Ignore storage errors in private mode. */
  }
}

function MonochromeTomatoGlyph() {
  return (
    <svg
      className="focus-tomato-glyph"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 7.2c-4.1 0-7.2 2.75-7.2 6.55 0 3.85 3.05 6.75 7.2 6.75s7.2-2.9 7.2-6.75c0-3.8-3.1-6.55-7.2-6.55Z"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M12 7.2c-.15-1.5.45-2.8 1.6-3.5M8.8 7.1c1.1.7 2.15 1.05 3.2 1.05s2.1-.35 3.2-1.05"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function FocusModeCapsule({
  course = '',
  docId,
  page,
  open,
  immersiveFocus,
  onToggleImmersiveFocus,
  afkThresholdMs,
  onActiveChange,
  onTodaySecondsChange,
  onOpenDigest,
}: FocusModeCapsuleProps) {
  const { t, locale } = useLocale();
  const [dock, setDock] = useState<Dock>('top-right');
  const [mode, setMode] = useState<FocusModeKind>(() => readStoredFocusPrefs()?.mode ?? 'pomodoro');
  const [target, setTarget] = useState<number>(() => readStoredFocusPrefs()?.target ?? 25);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [popoverClosing, setPopoverClosing] = useState(false);
  const [showPolicyInfo, setShowPolicyInfo] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);
  const [lastManualKeepAliveAt, setLastManualKeepAliveAt] = useState(-Infinity);
  const [now, setNow] = useState(getClientLogicalNow);
  const [session, setSession] = useState<FocusTelemetry | null>(null);
  const [today, setToday] = useState(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const serial = useRef(Promise.resolve());
  const capsule = useRef<HTMLElement>(null);
  const timerTriggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const modeGroupId = useId();
  const dragged = useRef(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const popoverCloseTimer = useRef<number | null>(null);

  const openPopover = useCallback(() => {
    if (popoverCloseTimer.current !== null) {
      window.clearTimeout(popoverCloseTimer.current);
      popoverCloseTimer.current = null;
    }
    setPopoverClosing(false);
    setPopoverOpen(true);
  }, []);

  const closePopover = useCallback(() => {
    if (!popoverOpen) return;
    if (popoverCloseTimer.current !== null) window.clearTimeout(popoverCloseTimer.current);
    setPopoverClosing(true);
    popoverCloseTimer.current = window.setTimeout(() => {
      setPopoverOpen(false);
      setPopoverClosing(false);
      popoverCloseTimer.current = null;
    }, 120);
  }, [popoverOpen]);

  const togglePopover = useCallback(() => {
    if (popoverOpen && !popoverClosing) closePopover();
    else openPopover();
  }, [closePopover, openPopover, popoverClosing, popoverOpen]);

  useEffect(() => () => {
    if (popoverCloseTimer.current !== null) window.clearTimeout(popoverCloseTimer.current);
  }, []);

  const updateMode = useCallback((nextMode: FocusModeKind) => {
    setMode(nextMode);
    writeStoredFocusPrefs(nextMode, target);
  }, [target]);

  const updateTarget = useCallback((nextTarget: number) => {
    setTarget(nextTarget);
    writeStoredFocusPrefs(mode, nextTarget);
  }, [mode]);

  const request = useCallback(
    (action = '', data?: object) => {
      serial.current = serial.current.then(async () => {
        if (action && action !== 'heartbeat') setBusy(true);
        try {
          const response = await fetch('/api/study/focus' + (action && '/' + action), {
            cache: 'no-store',
            signal: AbortSignal.timeout(6000),
            ...(action && {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(data),
            }),
          });
          const result = (await response.json()) as {
            session: FocusTelemetry | null;
            error?: string;
            today?: { activeSeconds: number };
          };
          if (!response.ok) throw new Error(result.error || '专注同步失败');
          const next: FocusTelemetry | null = result.session;
          setSession(next);
          if (next) {
            setMode(next.mode);
            if (next.mode === 'pomodoro' && next.targetMinutes > 0) setTarget(next.targetMinutes);
          }
          setNow(getClientLogicalNow());
          setError('');
          if (result.today) setToday(result.today.activeSeconds);
          if (next?.resumed) setNotice(t('已恢复专注，欢迎回来'));
          if (next?.status === 'completed') {
            if (next.breakUntil) {
              setJustCompleted(true);
            } else {
              setNotice(t('本轮专注 {time}', { time: mmss(next.activeSeconds) }));
            }
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : '专注同步失败');
        } finally {
          if (action && action !== 'heartbeat') setBusy(false);
        }
      });
    },
    [t],
  );

  useEffect(() => {
    request();
    const unsubscribe = subscribeClientClock(() => {
      setNow(getClientLogicalNow());
      request();
    });
    return unsubscribe;
  }, [request]);

  const ticking = !!session && (session.status !== 'completed' || !!session.breakUntil);
  useEffect(() => {
    if (!ticking) return;
    const clock = setInterval(() => setNow(getClientLogicalNow()), 1000);
    return () => clearInterval(clock);
  }, [ticking]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!justCompleted) return;
    const timer = setTimeout(() => setJustCompleted(false), 1800);
    return () => clearTimeout(timer);
  }, [justCompleted]);

  // Move focus into the configuration popover when it opens.
  useEffect(() => {
    if (!popoverOpen) return;
    const popover = popoverRef.current;
    if (!popover) return;
    const firstFocusable = popover.querySelector<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    (firstFocusable ?? popover).focus({ preventScroll: true });
  }, [popoverOpen]);

  // Unified Escape handler: closes popover first (in any mode) and restores focus to trigger;
  // only exits immersive focus sanctuary when popover is already closed.
  useEffect(() => {
    if (!popoverOpen && !(immersiveFocus && onToggleImmersiveFocus)) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      if (popoverOpen) {
        e.preventDefault();
        e.stopPropagation();
        closePopover();
        timerTriggerRef.current?.focus({ preventScroll: true });
        return;
      }
      if (immersiveFocus && onToggleImmersiveFocus) {
        onToggleImmersiveFocus();
      }
    };
    window.addEventListener('keydown', onKeyDown, popoverOpen);
    return () => window.removeEventListener('keydown', onKeyDown, popoverOpen);
  }, [closePopover, immersiveFocus, onToggleImmersiveFocus, popoverOpen]);

  // Close popover on outside pointerdown.
  useEffect(() => {
    if (!popoverOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (capsule.current && e.target instanceof Node && !capsule.current.contains(e.target)) {
        closePopover();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [closePopover, popoverOpen]);

  const running = session && session.status !== 'completed' ? session : null;
  const isRunning = Boolean(running);

  useEffect(() => {
    onActiveChange?.(isRunning);
  }, [isRunning, onActiveChange]);

  useEffect(() => () => {
    onActiveChange?.(false);
  }, [onActiveChange]);

  const sessionId = running?.id;
  const previousPage = useRef({ docId, page });
  const lastSignal = useRef(-Infinity);
  const signal = useCallback(
    (activity: FocusActivityKind, card?: { docId?: string; page?: number }) => {
      if (!sessionId || running?.status === 'paused_manual') return;
      const time = performance.now();
      if (
        (activity === 'scroll' || activity === 'note_edit') &&
        time - lastSignal.current < Math.min(2000, (afkThresholdMs ?? defaultAfkThresholdMs) / 3)
      ) {
        return;
      }
      lastSignal.current = time;
      const source = card ?? { docId, page };
      request('heartbeat', {
        sessionId,
        activity,
        docId: source.docId ?? null,
        page: source.page,
        course: source.docId === docId ? course : undefined,
      });
    },
    [sessionId, running?.status, page, docId, course, request, afkThresholdMs],
  );

  useEffect(() => {
    const prev = previousPage.current;
    previousPage.current = { docId, page };
    if (!document.hidden && docId && page && (prev.docId !== docId || page !== prev.page)) {
      signal('page_turn');
    }
  }, [docId, page, signal]);

  useEffect(() => {
    if (!sessionId) return;
    const timer = setInterval(() => request('heartbeat', { sessionId }), 15000);
    function activity(e: Event) {
      if (document.hidden) return;
      if (e instanceof CustomEvent) {
        if (e.detail?.activity === 'flashcard_flip') signal('flashcard_flip', e.detail);
        return;
      }
      if (!e.isTrusted || !(e.target instanceof Element)) return;
      const el = e.target;
      if (e.type === 'input' && el.closest('.nb-editor,.nl-split-editor')) signal('note_edit');
      if (e.type === 'submit' && el.matches('.composer:not(.is-generating)')) signal('ask');
      if (e.type === 'scroll' && el.matches('.reader-scroll')) signal('scroll');
      if (e.type === 'pointerup' && el.closest('.reader-scroll') && window.getSelection()?.toString().trim()) {
        signal('selection');
      }
      if (e.type === 'input' && el.closest('.hl-inspector')) signal('highlight');
    }
    const events = ['scroll', 'input', 'submit', 'pointerup', 'pagewise:study-activity'];
    for (const event of events) window.addEventListener(event, activity, true);
    return () => {
      clearInterval(timer);
      for (const event of events) window.removeEventListener(event, activity, true);
    };
  }, [sessionId, request, signal]);

  const live = running && advanceFocus(running, now);
  const liveDeltaSeconds = live && session ? Math.max(0, live.activeSeconds - session.activeSeconds) : 0;
  const liveTodaySeconds = Math.max(0, today + liveDeltaSeconds);
  useEffect(() => {
    onTodaySecondsChange?.(liveTodaySeconds);
  }, [liveTodaySeconds, onTodaySecondsChange]);
  const finished = live?.status === 'completed';
  useEffect(() => {
    if (finished) request('heartbeat', { sessionId });
  }, [finished, sessionId, request]);

  const rest = Math.max(0, Math.ceil(((live?.breakUntil ?? session?.breakUntil ?? 0) - now) / 1000));
  const paused = live && live.status !== 'active';
  const elapsed = live?.activeSeconds ?? 0;
  const activeMode = live?.mode ?? mode;
  const totalSeconds = Math.max(60, (live?.targetMinutes ?? target) * 60);
  const seconds = activeMode === 'countup' ? elapsed : Math.max(0, totalSeconds - elapsed);

  // Pure client-side soft drift state when <= 20s remain before idleAt.
  const thresholdMs = live?.afkThresholdMs ?? afkThresholdMs ?? defaultAfkThresholdMs;
  const msUntilIdle = live && live.status === 'active' ? live.lastActivityAt + thresholdMs - now : Infinity;
  const isDrifting =
    Boolean(live) &&
    live?.status === 'active' &&
    msUntilIdle > 0 &&
    msUntilIdle <= Math.min(DRIFT_WINDOW_MS, thresholdMs * 0.45);

  const progressRatio = rest > 0
    ? Math.max(0, Math.min(1, rest / (5 * 60)))
    : live
      ? activeMode === 'countup'
        ? (elapsed % 60) / 60
        : Math.max(0, Math.min(1, seconds / totalSeconds))
      : 1;

  const visualState: FocusVisualState =
    rest > 0 ? 'rest' : live ? (paused ? 'paused' : isDrifting ? 'drift' : 'active') : 'idle';

  const canManualKeepAlive = now - lastManualKeepAliveAt >= MANUAL_KEEPALIVE_COOLDOWN_MS;
  const handleStillReading = () => {
    if (!sessionId || !canManualKeepAlive) return;
    setLastManualKeepAliveAt(now);
    signal('scroll');
  };

  const handleStart = (enterSanctuary: boolean) => {
    closePopover();
    request('start', { course, docId, page, mode, targetMinutes: target, afkThresholdMs });
    if (enterSanctuary && !immersiveFocus && onToggleImmersiveFocus) {
      onToggleImmersiveFocus();
    }
  };

  if (!open && !running && !rest && !notice) return null;

  const toggleLabel = immersiveFocus
    ? (locale === 'en' ? 'Exit focus view' : '退出专注视图')
    : (locale === 'en' ? 'Focus view' : '专注视图');
  const timerSettingsLabel = locale === 'en' ? 'Focus timer settings' : '专注计时设置';
  const startLabel = mode === 'pomodoro'
    ? (locale === 'en' ? `Start ${target} minutes` : `开始 ${target} 分钟`)
    : (locale === 'en' ? 'Start count-up' : '开始正计时');
  const thresholdSeconds = Math.ceil(thresholdMs / 1000);
  const todayMinutes = Math.floor(today / 60);
  const todayPct = Math.min(100, Math.round((today / DAILY_FOCUS_GOAL_SECONDS) * 100));

  return (
    <aside
      ref={capsule}
      className={`focus-capsule pw-glass-2${justCompleted ? ' is-aurora-complete' : ''}`}
      data-dock={dock}
      data-state={visualState}
      aria-label={t('专注计时')}
    >
      <div className="focus-controls">
        <button
          className="focus-grip"
          type="button"
          aria-label={t('拖动或切换停靠位置')}
          onPointerDown={(e) => {
            dragged.current = false;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            capsule.current!.style.translate =
              e.clientX - drag.current.x + 'px ' + (e.clientY - drag.current.y) + 'px';
          }}
          onPointerCancel={() => {
            drag.current = null;
            capsule.current!.style.translate = '';
          }}
          onPointerUp={(e) => {
            capsule.current!.style.translate = '';
            const start = drag.current;
            drag.current = null;
            if (!start || Math.hypot(start.x - e.clientX, start.y - e.clientY) < 5) return;
            dragged.current = true;
            setDock(
              e.clientY < innerHeight * 0.35
                ? e.clientX < innerWidth * 0.5
                  ? 'top-left'
                  : 'top-right'
                : e.clientX < innerWidth * 0.42
                  ? 'bottom-left'
                  : 'bottom-center',
            );
          }}
          onClick={(e) => {
            if (!dragged.current || e.detail === 0) setDock(docks[(docks.indexOf(dock) + 1) % docks.length]);
          }}
        >
          <GripVertical size={14} />
        </button>

        <span className="focus-lumen-wrap" data-state={visualState}>
          <LumenRing
            size={36}
            state={justCompleted ? 'all_caught_up' : 'due_retain'}
            progress={progressRatio}
            quiet
            label={<MonochromeTomatoGlyph />}
            ariaLabel={
              visualState === 'rest'
                ? t('休息中')
                : visualState === 'paused'
                  ? t('已暂停')
                  : visualState === 'drift'
                    ? t('即将暂停')
                    : visualState === 'active'
                      ? t('专注中')
                      : t('专注准备就绪')
            }
          />
        </span>

        {rest > 0 ? (
          <>
            <span className="focus-phase-label">{t('小憩')}</span>
            <strong role="timer">{mmss(rest)}</strong>
            {onOpenDigest && (
              <button
                type="button"
                className="focus-digest-link"
                onClick={onOpenDigest}
                title={t('查看今日星图')}
              >
                <Sparkles size={13} />
                <span>{t('星图')}</span>
              </button>
            )}
            <button type="button" onClick={() => setSession(null)}>
              {t('跳过')}
            </button>
          </>
        ) : (
          <>
            <button
              ref={timerTriggerRef}
              type="button"
              className="focus-timer-trigger"
              aria-expanded={popoverOpen}
              aria-haspopup="dialog"
              aria-label={timerSettingsLabel}
              title={timerSettingsLabel}
              onClick={togglePopover}
            >
              <strong role="timer">{mmss(seconds)}</strong>
              {!live && <ChevronDown size={13} className="focus-caret" aria-hidden="true" />}
            </button>

            {live ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={paused ? t('恢复专注') : t('暂停专注')}
                  title={paused ? t('恢复专注') : t('暂停专注')}
                  onClick={() =>
                    paused
                      ? request('resume', { sessionId, course, docId: docId ?? null, page })
                      : request('pause', { sessionId })
                  }
                >
                  {paused ? <Play size={15} /> : <Pause size={15} />}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={t('结束专注')}
                  title={t('结束专注')}
                  onClick={() => request('complete', { sessionId })}
                >
                  <Square size={13} />
                </button>
              </>
            ) : (
              <button
                className="focus-start"
                type="button"
                disabled={busy}
                onClick={() => handleStart(false)}
              >
                {t('开始')}
              </button>
            )}
          </>
        )}

        {onToggleImmersiveFocus && (
          <button
            type="button"
            className="focus-sanctuary-toggle"
            aria-label={toggleLabel}
            title={toggleLabel}
            aria-pressed={immersiveFocus}
            onClick={onToggleImmersiveFocus}
          >
            {immersiveFocus ? (
              <>
                <Minimize2 size={15} />
                <span className="focus-exit-label">{toggleLabel}</span>
              </>
            ) : (
              <Maximize2 size={15} />
            )}
          </button>
        )}
      </div>

      {/* Soft drift gentle prompt (pure client-side <= 20s before idleAt) */}
      {isDrifting && (
        <div className="focus-drift-bar" role="status">
          <span>{t('还在思考？')}</span>
          <button
            type="button"
            className="focus-keepalive-btn"
            disabled={!canManualKeepAlive}
            onClick={handleStillReading}
          >
            {t('我还在读')}
          </button>
        </div>
      )}

      {/* .pw-glass-3 Configuration Popover */}
      {popoverOpen && (
        <div
          ref={popoverRef}
          className={`focus-popover pw-glass-3${popoverClosing ? ' is-exiting' : ''}`}
          role="dialog"
          aria-label={t('专注结界设置')}
          tabIndex={-1}
        >
          <div className="focus-popover-head">
            <span className="focus-popover-title">{t('专注结界')}</span>
            <button
              type="button"
              className="focus-info-btn"
              aria-expanded={showPolicyInfo}
              aria-label={t('了解专注计时规则')}
              title={t('了解专注计时规则')}
              onClick={() => setShowPolicyInfo((prev) => !prev)}
            >
              <Info size={14} />
            </button>
          </div>

          {showPolicyInfo && (
            <p className="focus-policy-note" role="note">
              {t('连续 {n} 秒无翻页、划选、提问、笔记或翻卡将轻声暂停；离开 {m} 分钟自动结束。', {
                n: thresholdSeconds,
                m: Math.round(maxAfkMs / 60000),
              })}
            </p>
          )}

          {!live && (
            <>
              <SpringLayoutGroup id={modeGroupId}>
                <div className="focus-segmented has-spring-pill" role="group" aria-label={t('切换计时模式')}>
                  <button
                    type="button"
                    aria-pressed={mode === 'pomodoro'}
                    onClick={() => updateMode('pomodoro')}
                  >
                    {mode === 'pomodoro' && (
                      <SpringPill layoutId={`${modeGroupId}-pill`} className="focus-segmented-pill" />
                    )}
                    <span className="focus-segmented-label">{t('番茄钟')}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === 'countup'}
                    onClick={() => updateMode('countup')}
                  >
                    {mode === 'countup' && (
                      <SpringPill layoutId={`${modeGroupId}-pill`} className="focus-segmented-pill" />
                    )}
                    <span className="focus-segmented-label">{t('正计时')}</span>
                  </button>
                </div>
              </SpringLayoutGroup>

              {mode === 'pomodoro' && (
                <div className="focus-presets" role="group" aria-label={t('番茄钟分钟数')}>
                  {FOCUS_PRESETS.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      aria-pressed={target === mins}
                      onClick={() => updateTarget(mins)}
                    >
                      {t('{n} 分', { n: mins })}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          <div className="focus-today-progress">
            <div className="focus-today-row">
              <span>{t('今日有效专注')}</span>
              <strong>{t('{n} 分钟', { n: todayMinutes })}</strong>
            </div>
            <div className="focus-today-track" aria-hidden="true">
              <div className="focus-today-fill" style={{ width: `${todayPct}%` }} />
            </div>
          </div>

          {!live && (
            <button
              type="button"
              className="focus-popover-cta"
              disabled={busy}
              onClick={() => handleStart(false)}
            >
              {startLabel}
            </button>
          )}
        </div>
      )}

      {(error || notice || live?.status === 'paused_afk') && (
        <div role={error ? 'alert' : 'status'} className="focus-toast">
          {error ? (
            <button type="button" onClick={() => request()}>
              {t(error)} · {t('刷新')}
            </button>
          ) : (
            notice ||
            t('翻页、划选、提问或翻卡可恢复，离开 {n} 分钟自动结束', {
              n: Math.round(maxAfkMs / 60000),
            })
          )}
        </div>
      )}
    </aside>
  );
}
