'use client';

import { useLocale } from './LocaleProvider';

import { useCallback, useEffect, useRef, useState } from 'react';
import { GripVertical, Maximize2, Minimize2, Pause, Play, Square } from 'lucide-react';
import TomatoIcon from './TomatoIcon';
import { getClientLogicalNow, subscribeClientClock } from '../lib/dev-clock';
import { advanceFocus, defaultAfkThresholdMs, maxAfkMs, type FocusTelemetry } from '../lib/focus-telemetry';
import type { FocusActivityKind, FocusModeKind } from '../lib/v3-contract';
import './focus-mode.css';

export type FocusModeCapsuleProps = {
  course?:string; docId?:string; page?:number; open?:boolean; immersiveFocus?:boolean;
  onToggleImmersiveFocus?: () => void; afkThresholdMs?:number;
  onActiveChange?: (active: boolean) => void;
  onOpenDigest?: () => void;
};

const docks = ['top-right','bottom-left','bottom-center','top-left'] as const;
type Dock = typeof docks[number];
const mmss = (seconds:number) => [Math.floor(seconds / 60),seconds % 60].map(n => String(n).padStart(2,'0')).join(':');

export default function FocusModeCapsule({
  course = '', docId, page, open, immersiveFocus, onToggleImmersiveFocus, afkThresholdMs,
}:FocusModeCapsuleProps) {
  const { t } = useLocale();
  const [dock,setDock] = useState<Dock>('top-right');
  const [mode,setMode] = useState<FocusModeKind>('pomodoro');
  const [target,setTarget] = useState(25);
  const [now,setNow] = useState(getClientLogicalNow);
  const [session,setSession] = useState<FocusTelemetry|null>(null);
  const [documentName,setDocumentName] = useState('');
  useEffect(() => {
    // Workspace supplies the id; its reader heading carries the display title.
    const frame = requestAnimationFrame(() => {
      setDocumentName(docId ? document.querySelector<HTMLElement>('.desk:not([hidden]) .document-identity h1')?.title ?? '' : '');
    });
    return () => cancelAnimationFrame(frame);
  },[docId]);
  const [today,setToday] = useState(0);
  const [notice,setNotice] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const serial = useRef(Promise.resolve());
  const capsule = useRef<HTMLElement>(null);
  const dragged = useRef(false);
  const drag = useRef<{x:number;y:number}|null>(null);

  const request = useCallback((action = '', data?:object) => {
    serial.current = serial.current.then(async () => {
      if (action && action !== 'heartbeat') setBusy(true);
      try {
        const response = await fetch('/api/study/focus' + (action && '/' + action), {
          cache:'no-store', signal:AbortSignal.timeout(6000),
          ...(action && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),
        });
        const result = await response.json() as {session:FocusTelemetry|null; error?:string; today?:{activeSeconds:number}};
        if (!response.ok) throw new Error(result.error || '专注同步失败');
        const next:FocusTelemetry|null = result.session;
        setSession(next);
        if (next) {
          setMode(next.mode);
          if (next.mode === 'pomodoro') setTarget(next.targetMinutes);
        }
        setNow(getClientLogicalNow());
        setError('');
        if (result.today) setToday(result.today.activeSeconds);
        if (next?.resumed) setNotice(t('已恢复专注，欢迎回来'));
        if (next?.status === 'completed' && !next.breakUntil) setNotice(t('本轮专注 {time}',{time:mmss(next.activeSeconds)}));
      } catch (err) {
        setError(err instanceof Error ? err.message : '专注同步失败');
      } finally {
        if (action && action !== 'heartbeat') setBusy(false);
      }
    });
  }, [t]);
  useEffect(() => {
    request();
    const unsubscribe = subscribeClientClock(() => { setNow(getClientLogicalNow()); request(); });
    return unsubscribe;
  },[request]);
  const ticking = !!session && (session.status !== 'completed' || !!session.breakUntil);
  useEffect(() => {
    if (!ticking) return;
    const clock = setInterval(() => setNow(getClientLogicalNow()),1000);
    return () => clearInterval(clock);
  },[ticking]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''),3000);
    return () => clearTimeout(timer);
  },[notice]);

  const running = session && session.status !== 'completed' ? session : null;
  const sessionId = running?.id;
  const previousPage = useRef({docId,page});
  const lastSignal = useRef(-Infinity);
  const signal = useCallback((activity:FocusActivityKind, card?:{docId?:string;page?:number}) => {
    if (!sessionId || running?.status === 'paused_manual') return;
    const time = performance.now();
    if ((activity === 'scroll' || activity === 'note_edit') && time - lastSignal.current < Math.min(2000,(afkThresholdMs ?? defaultAfkThresholdMs)/3)) return;
    lastSignal.current = time;
    const source = card ?? {docId,page};
    request('heartbeat',{sessionId,activity,docId:source.docId ?? null,page:source.page,
      course:source.docId === docId ? course : undefined});
  },[sessionId,running?.status,page,docId,course,request,afkThresholdMs]);

  useEffect(() => {
    const prev = previousPage.current;
    previousPage.current = { docId,page };
    if (!document.hidden && docId && page && (prev.docId !== docId || page !== prev.page)) signal('page_turn');
  },[docId,page,signal]);

  useEffect(() => {
    if (!sessionId) return;
    const timer = setInterval(() => request('heartbeat',{sessionId}),15000);
    function activity(e:Event) {
      if (document.hidden) return;
      if (e instanceof CustomEvent) {
        if (e.detail?.activity === 'flashcard_flip') signal('flashcard_flip',e.detail);
        return;
      }
      if (!e.isTrusted || !(e.target instanceof Element)) return;
      const el = e.target;
      if (e.type === 'input' && el.closest('.nb-editor,.nl-split-editor')) signal('note_edit');
      if (e.type === 'submit' && el.matches('.composer:not(.is-generating)')) signal('ask');
      if (e.type === 'scroll' && el.matches('.reader-scroll')) signal('scroll');
      if (e.type === 'pointerup' && el.closest('.reader-scroll') && window.getSelection()?.toString().trim()) signal('selection');
      if (e.type === 'input' && el.closest('.hl-inspector')) signal('highlight');
    }
    const events = ['scroll','input','submit','pointerup','pagewise:study-activity'];
    for (const event of events) window.addEventListener(event,activity,true);
    return () => {
      clearInterval(timer);
      for (const event of events) window.removeEventListener(event,activity,true);
    };
  },[sessionId,request,signal]);

  const live = running && advanceFocus(running,now);
  const finished = live?.status === 'completed';
  useEffect(() => {
    if (finished) request('heartbeat',{sessionId});
  },[finished,sessionId,request]);
  const rest = Math.max(0,Math.ceil(((live?.breakUntil ?? session?.breakUntil ?? 0) - now)/1000));
  const paused = live && live.status !== 'active';
  const elapsed = live?.activeSeconds ?? 0;
  const activeMode = live?.mode ?? mode;
  const totalSeconds = Math.max(60, (live?.targetMinutes ?? target) * 60);
  const seconds = activeMode === 'countup' ? elapsed : Math.max(0, totalSeconds - elapsed);
  const ringRadius = 13;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const progressRatio = rest > 0
    ? Math.max(0, Math.min(1, rest / (5 * 60)))
    : live
      ? activeMode === 'countup'
        ? ((elapsed % 60) / 60)
        : Math.max(0, Math.min(1, seconds / totalSeconds))
      : 1;
  const ringOffset = ringCircumference * (1 - progressRatio);
  const tomatoState = rest > 0 ? 'rest' : live ? (paused ? 'paused' : 'active') : 'idle';
  if (!open && !running && !rest && !notice) return null;
  const toggleLabel = immersiveFocus ? t('退出专注') : t('进入沉浸专注模式');
  const context = [docId ? course : live?.course || course,documentName,page && t('第 {page} 页',{page})].filter(Boolean).join(' · ');
  const threshold = Math.ceil((live?.afkThresholdMs ?? afkThresholdMs ?? defaultAfkThresholdMs)/1000);
  const policy = t('防挂机 · {n} 秒无操作暂停',{n:threshold});
  return <aside ref={capsule} className="focus-capsule" data-dock={dock} data-state={tomatoState} aria-label={t('专注计时')}>
    <div className="focus-context">
      <span title={context}>{context || t('自由学习')}</span>
      <span className="focus-badge" role="status" title={t('翻页、划选、提问或翻卡可恢复，离开 {n} 分钟自动结束',{n:maxAfkMs/60000})}>
        {live?.status === 'paused_afk' ? t('防挂机 · 已离开') : live?.status === 'paused_manual' ? t('手动暂停') : rest ? t('休息') : policy}
      </span>
    </div>
    <div className="focus-controls">
      <button className="focus-grip" type="button" aria-label={t('拖动或切换停靠位置')}
        onPointerDown={e => {
          dragged.current = false;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {x:e.clientX,y:e.clientY};
        }}
        onPointerMove={e => {
          if (!drag.current) return;
          capsule.current!.style.translate = (e.clientX-drag.current.x)+'px '+(e.clientY-drag.current.y)+'px';
        }}
        onPointerCancel={() => { drag.current=null; capsule.current!.style.translate=''; }}
        onPointerUp={e => {
          capsule.current!.style.translate='';
          const start = drag.current;
          drag.current = null;
          if (!start || Math.hypot(start.x-e.clientX,start.y-e.clientY)<5) return;
          dragged.current = true;
          setDock(
            e.clientY < innerHeight * 0.35
              ? (e.clientX < innerWidth * 0.5 ? 'top-left' : 'top-right')
              : (e.clientX < innerWidth * 0.42 ? 'bottom-left' : 'bottom-center'),
          );
        }}
        onClick={e => { if (!dragged.current || e.detail === 0) setDock(docks[(docks.indexOf(dock)+1)%docks.length]); }}>
        <GripVertical size={15}/>
      </button>
      <span className="focus-tomato-ring" data-state={tomatoState} data-mode={activeMode} aria-hidden="true">
        <svg className="focus-ring-svg" width="32" height="32" viewBox="0 0 32 32">
          <circle className="focus-ring-track" cx="16" cy="16" r={ringRadius} />
          <circle
            className="focus-ring-progress"
            cx="16"
            cy="16"
            r={ringRadius}
            strokeDasharray={ringCircumference}
            strokeDashoffset={ringOffset}
          />
        </svg>
        <TomatoIcon size={18} animated={tomatoState === 'active'} resting={rest > 0} />
      </span>
      {rest ? <><span>{t('休息')}</span><strong>{mmss(rest)}</strong><button type="button" onClick={() => setSession(null)}>{t('跳过')}</button></> :
        <>
          {!live && <>
            <select aria-label={t('切换计时模式')} value={mode} onChange={e=>setMode(e.target.value as FocusModeKind)}>
              <option value="pomodoro">{t('番茄钟')}</option>
              <option value="countup">{t('正计时')}</option>
            </select>
            {mode === 'pomodoro' && <select aria-label={t('番茄钟分钟数')} value={target} onChange={e => setTarget(Number(e.target.value))}>
              {[25,45,50].map(n => <option key={n} value={n}>{t('{n} 分钟',{n})}</option>)}
            </select>}
          </>}
          {live && <i key={live.activityEvents} className="focus-pulse" data-active={!paused} aria-label={paused ? t('暂停') : t('专注中')}/>}
          <strong role="timer" title={t('今日有效专注 {time}',{time:mmss(today)})}>{mmss(seconds)}</strong>
          {live && <span>{activeMode === 'pomodoro' ? t('番茄钟') : t('正计时')}</span>}
          {live ? <>
            <button type="button" disabled={busy} aria-label={paused ? t('恢复专注') : t('暂停专注')} title={paused ? t('恢复专注') : t('暂停专注')}
              onClick={() => paused ? request('resume',{sessionId,course,docId:docId ?? null,page}) : request('pause',{sessionId})}>
              {paused ? <Play size={16}/> : <Pause size={16}/>}</button>
            <button type="button" disabled={busy} aria-label={t('结束专注')} title={t('结束专注')} onClick={() => request('complete',{sessionId})}><Square size={14}/></button>
          </> : <button className="focus-start" type="button" disabled={busy}
            onClick={() => request('start',{course,docId,page,mode,targetMinutes:target,afkThresholdMs})}>{t('开始')}</button>}
        </>}
      {onToggleImmersiveFocus && <button type="button" aria-label={toggleLabel} title={toggleLabel}
        aria-pressed={immersiveFocus} onClick={onToggleImmersiveFocus}>{immersiveFocus ? <><Minimize2 size={16}/><span className="focus-exit-label">{toggleLabel}</span></> : <Maximize2 size={16}/>}</button>}
    </div>
    {(error || notice || live?.status === 'paused_afk') && <div role={error ? "alert" : "status"} className="focus-toast">
      {error ? <button type="button" onClick={() => request()}>{t(error)} · {t('刷新')}</button> : notice || t('翻页、划选、提问或翻卡可恢复，离开 {n} 分钟自动结束',{n:maxAfkMs/60000})}
    </div>}
  </aside>;
}
