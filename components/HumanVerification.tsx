'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Script from 'next/script';
import { Check, GripVertical, LoaderCircle, RotateCw } from 'lucide-react';
import type { EmailAction } from '../server/email-login';
import { turnstileErrorMessage } from '../lib/turnstile-errors';
import { useLocale } from './LocaleProvider';
import styles from '../app/login/login.module.css';

export type Turnstile = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  execute: (container: HTMLElement | string) => void;
  reset: (widget: string) => void;
  remove: (widget: string) => void;
};

declare global {
  interface Window { turnstile?: Turnstile }
}

const scriptUrl = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export default function HumanVerification({
  siteKey, action, disabled = false, completed = false, resetKey, invalid = false, describedBy, onTokenChange,
}: {
  siteKey: string;
  action: EmailAction;
  disabled?: boolean;
  completed?: boolean;
  resetKey: number;
  invalid?: boolean;
  describedBy?: string;
  onTokenChange: (token: string) => void;
}) {
  const { t, locale } = useLocale();
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<string | null>(null);
  const retryScriptRef = useRef<HTMLScriptElement | null>(null);
  const checkingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tokenCallback = useRef(onTokenChange);
  const [scriptReady, setScriptReady] = useState(false);
  const [revision, setRevision] = useState(0);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'checking' | 'verified' | 'error'>('loading');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => { tokenCallback.current = onTokenChange; }, [onTokenChange]);

  useEffect(() => {
    if (completed) {
      tokenCallback.current('');
      return;
    }
    tokenCallback.current('');
    if (!scriptReady) return;
    const container = containerRef.current;
    const api = window.turnstile;
    let active = true;
    if (!container || !api) {
      queueMicrotask(() => {
        if (!active) return;
        setPhase('error');
        setError(t('人机验证加载失败，请刷新页面重试。'));
      });
      return () => { active = false; };
    }
    function fail(message = '人机验证未完成，请重试。') {
      if (!active) return;
      checkingRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      tokenCallback.current('');
      setProgress(0);
      setPhase('error');
      setError(t(message));
    }
    try {
      widgetRef.current = api.render(container, {
        sitekey: siteKey,
        action: `email_${action}`,
        execution: 'execute',
        appearance: 'interaction-only',
        size: (container.parentElement?.clientWidth ?? container.clientWidth) < 300 ? 'compact' : 'flexible',
        language: locale.toLowerCase(),
        theme: 'auto',
        'response-field': false,
        retry: 'never',
        'refresh-expired': 'manual',
        'refresh-timeout': 'manual',
        callback(token: string) {
          if (!active || !checkingRef.current) return;
          if (!token || token.length > 2048) { fail(); return; }
          checkingRef.current = false;
          if (timerRef.current) clearTimeout(timerRef.current);
          tokenCallback.current(token);
          setPhase('verified');
          setProgress(100);
          setError('');
        },
        'error-callback': (code: string) => {
          if (active) console.warn('Cloudflare Turnstile verification error', code);
          fail(turnstileErrorMessage(code));
          return true;
        },
        'expired-callback': () => fail('安全验证已过期，请重新加载后再试。'),
        'timeout-callback': () => fail('安全验证已超时，请重新加载后再试。'),
        'unsupported-callback': () => fail('当前浏览器无法完成安全验证，请更新浏览器后重试。'),
      });
    } catch {
      fail();
    }
    return () => {
      active = false;
      checkingRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      tokenCallback.current('');
      if (widgetRef.current) api.remove(widgetRef.current);
      widgetRef.current = null;
    };
  }, [action, completed, locale, resetKey, revision, scriptReady, siteKey, t]);

  useEffect(() => {
    if (scriptReady || completed) return;
    const timer = setTimeout(() => {
      setPhase('error');
      setError(t('人机验证加载失败，请刷新页面重试。'));
    }, 20_000);
    return () => clearTimeout(timer);
  }, [completed, revision, scriptReady, t]);

  useEffect(() => () => {
    const script = retryScriptRef.current;
    if (script) {
      script.onload = null;
      script.onerror = null;
      script.remove();
    }
  }, []);

  function retryVerification() {
    tokenCallback.current('');
    const previousScript = retryScriptRef.current;
    if (previousScript) {
      previousScript.onload = null;
      previousScript.onerror = null;
      previousScript.remove();
      retryScriptRef.current = null;
    }
    setError('');
    setProgress(0);
    setRevision(value => value + 1);
    if (window.turnstile) {
      setScriptReady(true);
      setPhase('ready');
      return;
    }
    setScriptReady(false);
    setPhase('loading');
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    retryScriptRef.current = script;
    script.onload = () => {
      if (retryScriptRef.current !== script) return;
      const loaded = Boolean(window.turnstile);
      setScriptReady(loaded);
      setPhase(loaded ? 'ready' : 'error');
      if (!loaded) setError(t('人机验证加载失败，请刷新页面重试。'));
      script.remove();
      retryScriptRef.current = null;
    };
    script.onerror = () => {
      if (retryScriptRef.current !== script) return;
      setPhase('error');
      setError(t('人机验证加载失败，请刷新页面重试。'));
      script.remove();
      retryScriptRef.current = null;
    };
    document.head.appendChild(script);
  }

  function verify(value: number) {
    if (value < 98 || disabled || phase !== 'ready' || checkingRef.current) {
      if (phase === 'ready') setProgress(0);
      return;
    }
    const container = containerRef.current;
    if (!container || !window.turnstile || !widgetRef.current) return;
    checkingRef.current = true;
    setProgress(100);
    setPhase('checking');
    setError('');
    timerRef.current = setTimeout(() => {
      checkingRef.current = false;
      tokenCallback.current('');
      setPhase('error');
      setProgress(0);
      setError(t('验证等待超时，请重新加载后再试。'));
    }, 45_000);
    try {
      window.turnstile.execute(container);
    } catch {
      checkingRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      setPhase('error');
      setProgress(0);
      setError(t('人机验证未完成，请重试。'));
    }
  }

  const displayPhase = completed ? 'verified' : phase;
  const displayProgress = completed ? 100 : progress;
  const label = displayPhase === 'verified' ? t('安全验证已完成')
    : phase === 'checking' ? t('正在安全验证…')
    : phase === 'loading' ? t('正在加载安全验证…')
    : phase === 'error' ? t('验证失败，请重新加载')
    : t('向右滑动完成验证');

  return (
    <div className={styles.humanVerification} aria-busy={displayPhase === 'checking'}>
      <Script src={scriptUrl}
        strategy="afterInteractive" onReady={() => { setScriptReady(true); setPhase('ready'); }}
        onError={() => { setPhase('error'); setError(t('人机验证加载失败，请刷新页面重试。')); }} />
      <div className={styles.sliderTrack} data-phase={displayPhase}>
        <div className={styles.sliderFill} style={{ width: `${displayProgress}%` }} />
        <span className={styles.sliderText} aria-hidden="true">{label}</span>
        <div className={styles.sliderTravel} aria-hidden="true">
          <span className={styles.sliderHandle}
            style={{ left: `${displayProgress}%`, transform: `translateX(-${displayProgress}%)` }}>
            {displayPhase === 'verified' ? <Check size={19} />
              : phase === 'checking' ? <LoaderCircle size={19} className={styles.spinner} />
              : <GripVertical size={19} />}
          </span>
        </div>
        <input id={`${id}-slider`} className={styles.sliderInput} type="range" min="0" max="100" step="1"
          value={displayProgress} aria-label={t('滑动完成安全验证')} aria-valuetext={label}
          aria-describedby={`${id}-help${describedBy ? ` ${describedBy}` : ''}`} aria-invalid={invalid}
          disabled={disabled || displayPhase !== 'ready'}
          onChange={event => setProgress(Number(event.currentTarget.value))}
          onPointerUp={event => verify(Number(event.currentTarget.value))}
          onPointerCancel={() => { if (phase === 'ready') setProgress(0); }}
          onKeyUp={event => {
            const value = Number(event.currentTarget.value);
            if (value >= 98) verify(value);
          }} />
      </div>
      <div ref={containerRef} className={styles.verificationWidget} />
      <p id={`${id}-help`} className={styles.verificationHelp}>
        <span className="sr-only">{t('也可以使用方向键移动，按 End 完成滑动。')}</span>
        <span role="status">{displayPhase === 'verified' ? t('安全验证已完成') : t('安全验证由 Cloudflare 提供')}</span>
        <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">{t('隐私')}</a>
        <a href="https://www.cloudflare.com/website-terms/" target="_blank" rel="noopener noreferrer">{t('条款')}</a>
      </p>
      {error && !completed && <div className={styles.verificationError}>
        <p role="alert">{error}</p>
        <button type="button" className={styles.textAction} disabled={disabled}
          onClick={retryVerification}>
          <RotateCw size={14} aria-hidden="true" />{t('重新加载人机验证')}
        </button>
      </div>}
    </div>
  );
}
