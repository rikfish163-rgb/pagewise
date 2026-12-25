'use client';

import { useLocale } from './LocaleProvider';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock3, ChevronDown, ChevronUp } from 'lucide-react';
import { getClientLogicalNow, setClientClockOffsetMs } from '../lib/dev-clock';
import type { DevClockState } from '../lib/v3-contract';
import './dev-time-travel.css';

export type DevTimeTravelBarProps = { onClockChanged?: (state: DevClockState) => void };

export function shouldShowDevTimeTravel(
  envFlag?: string,
  search = '',
  storageValue?: string | null,
): boolean {
  if (envFlag === '1') return true;
  if (storageValue === '1') return true;
  if (search) {
    try {
      const params = new URLSearchParams(search);
      if (params.get('devClock') === '1' || params.get('devclock') === '1') return true;
    } catch { /* Ignore malformed search string. */ }
  }
  return false;
}

export default function DevTimeTravelBar(props: DevTimeTravelBarProps) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem('pagewise:dev-clock');
    } catch { /* Storage disabled. */ }
    if (shouldShowDevTimeTravel(process.env.NEXT_PUBLIC_DEV_TIME_TRAVEL, window.location.search, stored)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Client-only dev opt-in prevents SSR hydration mismatch.
      setEnabled(true);
    }
  }, []);

  if (process.env.NODE_ENV === 'production' || !enabled) return null;
  return <ClockDock {...props} />;
}

function ClockDock({ onClockChanged }: DevTimeTravelBarProps) {
  const { t } = useLocale();
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState<number>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [days, setDays] = useState(0);
  const callback = useRef(onClockChanged);
  useEffect(() => { callback.current = onClockChanged; }, [onClockChanged]);

  const change = useCallback(async (body?: {advanceDays?:number; advanceHours?:number; reset?:boolean}, signal?:AbortSignal) => {
    try {
      const response = await fetch('/api/study/dev/clock', {
        method:body ? body.reset ? 'DELETE' : 'POST' : 'GET',
        ...(!body || body.reset ? {} : { headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) }),
        cache:'no-store', signal,
      });
      if (!response.ok) throw new Error();
      const state:DevClockState = await response.json();
      if (signal?.aborted) return;
      setClientClockOffsetMs(state.offsetMs);
      setNow(state.logicalNow);
      const day = (timestamp:number) => {
        const date = new Date(timestamp);
        return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate());
      };
      setDays((day(state.logicalNow) - day(state.realNow))/86400000);
      setError(false);
      callback.current?.(state);
    } catch {
      if (!signal?.aborted) setError(true);
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function initialize() {
      await change(undefined,controller.signal);
    }
    void initialize();
    const timer = setInterval(() => setNow(getClientLogicalNow()), 10000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [change]);

  function adjust(body: NonNullable<Parameters<typeof change>[0]>) {
    setBusy(true);
    void change(body);
  }

  function evening() {
    const current = getClientLogicalNow();
    const target = new Date(current);
    target.setHours(22,0,0,0);
    // The worker can be on UTC. Use the browser's local 22:00.
    adjust({advanceHours:(target.getTime()-current)/3600000});
  }
  const timestamp=now ? new Date(now).toLocaleString('sv-SE').slice(0,16) : '…';
  const offset = (days >= 0 ? '+' : '') + days;
  return <aside className="dev-clock" aria-label={t('开发时间控制台')}>
    <button type="button" title={timestamp} aria-label={t('开发时钟，偏移 {days} 天',{days:offset})} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Clock3 size={14} aria-hidden/> {t('调时')} {offset}
      {expanded ? <ChevronDown size={14}/> : <ChevronUp size={14}/>}
    </button>
    {expanded && <div role="group" aria-label={t('开发时间控制台')}>
      <strong><time dateTime={now ? new Date(now).toISOString() : undefined}>{timestamp}</time></strong>
      {[1,2,3].map(advanceDays => <button type="button" disabled={busy} key={advanceDays} aria-label={t('开发时钟前进 {days} 天',{days:advanceDays})}
        onClick={() => adjust({ advanceDays })}>{t('+{days} 天',{days:advanceDays})}</button>)}
      <button type="button" disabled={busy} aria-label={t('跳到本地时间 22:00')} onClick={evening}>{t('22:00 日报时刻')}</button>
      <button type="button" disabled={busy} aria-label={t('重置时间')} onClick={() => adjust({ reset:true })}>{t('重置时间')}</button>
    </div>}
    {error && <button type="button" aria-label={t('读取时间失败，重试')} onClick={() => void change()}>{t('读取时间失败，重试')}</button>}
  </aside>;
}
