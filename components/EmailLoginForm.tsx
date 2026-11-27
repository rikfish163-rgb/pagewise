'use client';

import { useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { Mail } from 'lucide-react';
import { useLocale } from './LocaleProvider';
import styles from '../app/login/login.module.css';

type Turnstile = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  execute: (container: HTMLElement) => void;
  reset: (widget: string) => void;
  remove: (widget: string) => void;
};

type SubmissionPhase = 'idle' | 'checking' | 'submitting';

declare global {
  interface Window { turnstile?: Turnstile }
}

export default function EmailLoginForm({ ready, siteKey, link, challenge, returnTo }: {
  ready: boolean;
  siteKey: string | null;
  link?: boolean;
  challenge: boolean;
  returnTo?: string;
}) {
  const { t, locale } = useLocale();
  const formRef = useRef<HTMLFormElement>(null);
  const widgetRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef<HTMLInputElement>(null);
  const widgetId = useRef<string | null>(null);
  const timeoutId = useRef<number | null>(null);
  const phaseRef = useRef<SubmissionPhase>('idle');
  const [scriptReady, setScriptReady] = useState(false);
  const [widgetReady, setWidgetReady] = useState(false);
  const [phase, setPhase] = useState<SubmissionPhase>('idle');
  const [error, setError] = useState('');
  const action = challenge ? 'verify' : 'send';

  useEffect(() => {
    if (!ready || !siteKey || !scriptReady || !widgetRef.current || widgetId.current) return;
    const api = window.turnstile;
    const container = widgetRef.current;
    let active = true;
    setWidgetReady(false);
    setPhase('idle');
    setError('');
    if (!api) {
      setError(t('人机验证加载失败，请刷新页面重试。'));
      return;
    }
    const fail = () => {
      if (!active) return;
      if (timeoutId.current !== null) window.clearTimeout(timeoutId.current);
      timeoutId.current = null;
      phaseRef.current = 'idle';
      if (tokenRef.current) tokenRef.current.value = '';
      setPhase('idle');
      setError(t('人机验证未完成，请重试。'));
    };
    try {
      widgetId.current = api.render(container, {
        sitekey: siteKey,
        action: `email_${action}`,
        execution: 'execute',
        appearance: 'always',
        size: 'flexible',
        language: locale,
        theme: 'auto',
        'response-field': false,
        retry: 'never',
        'refresh-expired': 'manual',
        'refresh-timeout': 'manual',
        callback(token: string) {
          if (!active || phaseRef.current !== 'checking' || !formRef.current || !tokenRef.current) return;
          if (timeoutId.current !== null) window.clearTimeout(timeoutId.current);
          timeoutId.current = null;
          tokenRef.current.value = token;
          phaseRef.current = 'submitting';
          setPhase('submitting');
          HTMLFormElement.prototype.submit.call(formRef.current);
        },
        'error-callback': () => { fail(); return true; },
        'expired-callback': fail,
        'timeout-callback': fail,
        'unsupported-callback': fail,
      });
      setWidgetReady(true);
    } catch {
      fail();
    }
    return () => {
      active = false;
      if (timeoutId.current !== null) window.clearTimeout(timeoutId.current);
      timeoutId.current = null;
      phaseRef.current = 'idle';
      if (tokenRef.current) tokenRef.current.value = '';
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [action, locale, ready, scriptReady, siteKey, t]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    if (phaseRef.current !== 'idle') { event.preventDefault(); return; }
    if (!ready || !widgetReady || !window.turnstile || !widgetRef.current) {
      event.preventDefault();
      setError(t('请等待人机验证加载完成。'));
      return;
    }
    event.preventDefault();
    phaseRef.current = 'checking';
    setPhase('checking');
    setError('');
    if (tokenRef.current) tokenRef.current.value = '';
    const api = window.turnstile;
    timeoutId.current = window.setTimeout(() => {
      timeoutId.current = null;
      phaseRef.current = 'idle';
      setPhase('idle');
      if (widgetId.current) api.reset(widgetId.current);
      setError(t('人机验证未完成，请重试。'));
    }, 65_000);
    try {
      if (widgetId.current) api.reset(widgetId.current);
      api.execute(widgetRef.current);
    } catch {
      if (timeoutId.current !== null) window.clearTimeout(timeoutId.current);
      timeoutId.current = null;
      phaseRef.current = 'idle';
      setPhase('idle');
      setError(t('人机验证加载失败，请刷新页面重试。'));
    }
  }

  const resetUrl = `/login?${new URLSearchParams({
    ...(returnTo ? { return_to: returnTo } : {}),
    ...(link ? { email_link: '1' } : {}),
  })}`;

  return (
    <div className={styles.emailMethods}>
      {ready && siteKey && <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
        onError={() => setError(t('人机验证加载失败，请刷新页面重试。'))}
      />}
      <form ref={formRef} className={styles.emailForm} method="post" action="/api/auth/email"
        onSubmit={submit} aria-busy={phase !== 'idle'}>
        <input type="hidden" name="action" value={action} />
        {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
        {link && <input type="hidden" name="intent" value="link" />}
        <label className={styles.fieldLabel} htmlFor={`email-${action}`}>
          <Mail size={16} aria-hidden="true" /> {t(challenge ? '邮箱验证码' : '邮箱地址')}
        </label>
        {challenge ? (
          <input id={`email-${action}`} className={styles.codeInput} name="code" inputMode="numeric"
            autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000"
            required autoFocus readOnly={phase !== 'idle'} aria-describedby="email-help" />
        ) : (
          <input id={`email-${action}`} type="email" name="email" autoComplete="email" maxLength={254}
            placeholder="name@example.com" required disabled={!ready} readOnly={phase !== 'idle'}
            aria-describedby="email-help" />
        )}
        <p id="email-help" className={styles.fieldHelp}>
          {t(challenge ? '输入邮件中的 6 位验证码，10 分钟内有效。' : '我们会发送 6 位验证码。首次登录将自动创建账号。')}
        </p>
        {ready && siteKey ? (
          <div className={styles.verification}>
            <div ref={widgetRef} className={styles.turnstile} />
          </div>
        ) : <p className={styles.fieldHelp}>{t('邮箱登录暂未开通，请使用其他登录方式。')}</p>}
        <input ref={tokenRef} type="hidden" name="cf-turnstile-response" />
        <p className={styles.formStatus} role={error ? 'alert' : 'status'} aria-live="polite">
          {error}
        </p>
        <button className={styles.primary} type="submit" disabled={!ready || !widgetReady || phase !== 'idle'}
          aria-live="polite">
          {phase === 'checking' ? t('请完成人机验证')
            : phase === 'submitting' ? t(challenge ? '正在登录…' : '正在发送…')
            : t(challenge ? (link ? '验证并关联' : '验证并登录') : '发送验证码')}
        </button>
      </form>
      {challenge && <a className={styles.textAction} href={resetUrl}>{t('更换邮箱或重新发送验证码')}</a>}
    </div>
  );
}
