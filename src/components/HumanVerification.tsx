'use client';

import { useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { Check, RotateCw } from 'lucide-react';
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
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<string | null>(null);
  const retryScriptRef = useRef<HTMLScriptElement | null>(null);
  const tokenCallback = useRef(onTokenChange);
  const [scriptReady, setScriptReady] = useState(() => typeof window !== 'undefined' && Boolean(window.turnstile));
  const [revision, setRevision] = useState(0);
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
        setError(t('人机验证加载失败，请刷新页面重试。'));
      });
      return () => { active = false; };
    }
    function fail(message = '人机验证未完成，请重试。') {
      if (!active) return;
      tokenCallback.current('');
      setError(t(message));
    }
    try {
      widgetRef.current = api.render(container, {
        sitekey: siteKey,
        action: `email_${action}`,
        execution: 'render',
        appearance: 'always',
        size: (container.parentElement?.clientWidth ?? container.clientWidth) < 300 ? 'compact' : 'flexible',
        language: locale.toLowerCase(),
        theme: 'auto',
        'response-field': false,
        retry: 'auto',
        'refresh-expired': 'auto',
        'refresh-timeout': 'auto',
        callback(token: string) {
          if (!active) return;
          if (!token || token.length > 2048) { fail(); return; }
          tokenCallback.current(token);
          setError('');
        },
        'error-callback': (code: string) => {
          if (active) console.warn('Cloudflare Turnstile verification error', code);
          fail(turnstileErrorMessage(code));
          return true;
        },
        'expired-callback': () => fail('安全验证已过期，请重新完成验证。'),
        'timeout-callback': () => fail('安全验证已超时，请重新加载后再试。'),
        'unsupported-callback': () => fail('当前浏览器无法完成安全验证，请更新浏览器后重试。'),
      });
    } catch {
      fail();
    }
    return () => {
      active = false;
      tokenCallback.current('');
      if (widgetRef.current) api.remove(widgetRef.current);
      widgetRef.current = null;
    };
  }, [action, completed, locale, resetKey, revision, scriptReady, siteKey, t]);

  useEffect(() => {
    if (scriptReady || completed) return;
    if (typeof window !== 'undefined' && window.turnstile) {
      queueMicrotask(() => setScriptReady(true));
      return;
    }
    const timer = setTimeout(() => {
      if (typeof window !== 'undefined' && window.turnstile) {
        setScriptReady(true);
      } else {
        setError(t('人机验证加载失败，请刷新页面重试。'));
      }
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
    setRevision(value => value + 1);
    if (window.turnstile) {
      setScriptReady(true);
      return;
    }
    setScriptReady(false);
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    retryScriptRef.current = script;
    script.onload = () => {
      if (retryScriptRef.current !== script) return;
      const loaded = Boolean(window.turnstile);
      setScriptReady(loaded);
      if (!loaded) setError(t('人机验证加载失败，请刷新页面重试。'));
      script.remove();
      retryScriptRef.current = null;
    };
    script.onerror = () => {
      if (retryScriptRef.current !== script) return;
      setError(t('人机验证加载失败，请刷新页面重试。'));
      script.remove();
      retryScriptRef.current = null;
    };
    document.head.appendChild(script);
  }

  return (
    <div
      className={styles.humanVerification}
      data-human-verification="true"
      tabIndex={-1}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
    >
      <Script
        src={scriptUrl}
        strategy="afterInteractive"
        onReady={() => { setScriptReady(true); setError(''); }}
        onError={() => { setError(t('人机验证加载失败，请刷新页面重试。')); }}
      />
      {completed ? (
        <div className={styles.verificationVerified} role="status">
          <Check size={16} aria-hidden="true" />
          <span>{t('安全验证已完成')}</span>
        </div>
      ) : (
        <div ref={containerRef} className={styles.verificationWidget} />
      )}
      {error && !completed && (
        <div className={styles.verificationError}>
          <p role="alert">{error}</p>
          <button
            type="button"
            className={styles.textAction}
            disabled={disabled}
            onClick={retryVerification}
          >
            <RotateCw size={14} aria-hidden="true" />
            {t('重新加载人机验证')}
          </button>
        </div>
      )}
    </div>
  );
}
