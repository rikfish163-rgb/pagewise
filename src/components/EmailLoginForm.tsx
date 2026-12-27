'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Script from 'next/script';
import { LoaderCircle, Mail } from 'lucide-react';
import { turnstileErrorMessage } from '../lib/turnstile-errors';
import { useLocale } from './LocaleProvider';
import styles from '../app/login/login.module.css';

export default function EmailLoginForm({ ready, siteKey, link, challenge, returnTo, beforeSubmit }: {
  ready: boolean;
  siteKey: string | null;
  link?: boolean;
  challenge: boolean;
  returnTo?: string;
  beforeSubmit?: () => boolean;
}) {
  const { t, locale } = useLocale();
  const fieldId = useId();
  const widgetRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef<HTMLInputElement>(null);
  const widgetId = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const [scriptReady, setScriptReady] = useState(false);
  const [widgetReady, setWidgetReady] = useState(false);
  const [verified, setVerified] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const action = challenge ? 'verify' : 'send';

  useEffect(() => {
    if (!ready || !siteKey || !scriptReady || !widgetRef.current || widgetId.current) return;
    const api = window.turnstile;
    const container = widgetRef.current;
    const tokenInput = tokenRef.current;
    let active = true;
    const fail = (message = '人机验证未完成，请重试。') => {
      if (!active || submittingRef.current) return;
      if (tokenRef.current) tokenRef.current.value = '';
      setVerified(false);
      setError(t(message));
    };
    queueMicrotask(() => {
      if (!active) return;
      setWidgetReady(false);
      setVerified(false);
      setSubmitting(false);
      setError('');
      if (!api) {
        setError(t('人机验证加载失败，请刷新页面重试。'));
        return;
      }
      try {
        widgetId.current = api.render(container, {
          sitekey: siteKey,
          action: `email_${action}`,
          execution: 'render',
          appearance: 'always',
          size: container.clientWidth < 300 ? 'compact' : 'flexible',
          language: locale.toLowerCase(),
          theme: 'auto',
          'response-field': false,
          retry: 'never',
          'refresh-expired': 'auto',
          'refresh-timeout': 'auto',
          callback(token: string) {
            if (!active || submittingRef.current || !tokenRef.current) return;
            tokenRef.current.value = token;
            setVerified(Boolean(token));
            setError('');
          },
          'error-callback': (code: string) => {
            if (active) console.warn('Cloudflare Turnstile verification error', code);
            fail(turnstileErrorMessage(code));
            return true;
          },
          'expired-callback': () => fail(),
          'timeout-callback': () => fail(),
          'unsupported-callback': () => fail(),
        });
        setWidgetReady(true);
      } catch {
        fail();
      }
    });
    return () => {
      active = false;
      submittingRef.current = false;
      if (tokenInput) tokenInput.value = '';
      if (widgetId.current) api?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [action, locale, ready, scriptReady, siteKey, t]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    if (beforeSubmit && !beforeSubmit()) {
      event.preventDefault();
      return;
    }
    if (submittingRef.current) {
      event.preventDefault();
      return;
    }
    if (!ready || !widgetReady || !window.turnstile || !widgetRef.current) {
      event.preventDefault();
      setError(t('请等待人机验证加载完成。'));
      return;
    }
    if (!tokenRef.current?.value) {
      event.preventDefault();
      setError(t('请完成人机验证'));
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError('');
  }

  function retryVerification() {
    if (submittingRef.current || !widgetId.current || !window.turnstile) return;
    if (tokenRef.current) tokenRef.current.value = '';
    setVerified(false);
    setError('');
    try {
      window.turnstile.reset(widgetId.current);
    } catch {
      setError(t('人机验证未完成，请重试。'));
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
      <form className={styles.emailForm} method="post" action="/api/auth/email"
        onSubmit={submit} aria-busy={submitting}>
        <input type="hidden" name="action" value={action} />
        {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
        {link && <input type="hidden" name="intent" value="link" />}
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={`${fieldId}-${action}`}>
            <Mail size={16} aria-hidden="true" /> {t(challenge ? '邮箱验证码' : '邮箱地址')}
          </label>
          {challenge ? (
            <input id={`${fieldId}-${action}`} className={styles.codeInput} name="code" dir="ltr" inputMode="numeric"
              autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000"
              aria-label={t('邮箱验证码')}
              required autoFocus readOnly={submitting} aria-describedby={`${fieldId}-help`} />
          ) : (
            <input id={`${fieldId}-${action}`} type="email" name="email" autoComplete="email" maxLength={254}
              placeholder="name@example.com" aria-label={t('邮箱地址')} required disabled={!ready} readOnly={submitting}
              aria-describedby={`${fieldId}-help`} />
          )}
          <p id={`${fieldId}-help`} className={styles.fieldHelp}>
            {t(challenge ? '输入邮件中的 6 位验证码，10 分钟内有效。' : '我们会发送 6 位验证码。首次登录将自动创建账号。')}
          </p>
        </div>
        {ready && siteKey ? (
          <div className={styles.verification}>
            <div ref={widgetRef} className={styles.turnstile} />
          </div>
        ) : <p className={styles.fieldHelp}>{t('邮箱登录暂未开通，请使用其他登录方式。')}</p>}
        <input ref={tokenRef} type="hidden" name="cf-turnstile-response" />
        <p className={styles.formStatus} role={error ? 'alert' : 'status'} aria-live="polite">
          {error}
        </p>
        {error && widgetReady && <button className={styles.textAction} type="button"
          onClick={retryVerification} disabled={submitting}>{t('重新加载人机验证')}</button>}
        <button className={styles.primary} type="submit" disabled={!ready || !widgetReady || !verified || submitting}
          aria-live="polite">
          {submitting && <LoaderCircle size={15} className={styles.spinner} aria-hidden="true" />}
          {submitting ? t(challenge ? '正在登录…' : '正在发送…')
            : t(challenge ? (link ? '验证并关联' : '验证并登录') : '发送验证码')}
        </button>
      </form>
      {challenge && <a className={styles.textAction} href={resetUrl}>{t('更换邮箱或重新发送验证码')}</a>}
    </div>
  );
}
