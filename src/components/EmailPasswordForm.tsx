'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff, LoaderCircle } from 'lucide-react';
import {
  normalizeLoginEmail, validatePasswordForm, type PasswordFormError, type PasswordFormField, type PasswordFormMode,
} from '../lib/password-form';
import { Button } from './ui/button';
import { Input } from './ui/input';
import HumanVerification from './HumanVerification';
import { useLocale } from './LocaleProvider';
import styles from '../app/login/login.module.css';

export default function EmailPasswordForm({ mode, ready, siteKey, returnTo, hasAlternativeMethods = true, beforeSubmit }: {
  mode: PasswordFormMode;
  ready: boolean;
  siteKey: string | null;
  returnTo?: string;
  hasAlternativeMethods?: boolean;
  beforeSubmit?: () => boolean;
}) {
  const { t, locale } = useLocale();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const pendingRef = useRef(false);
  const requestRef = useRef<AbortController | null>(null);
  const operationRef = useRef<{ values: string; id: string } | null>(null);
  const [email, setEmail] = useState('');
  const [passwordValue, setPasswordValue] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [humanToken, setHumanToken] = useState('');
  const [humanResetKey, setHumanResetKey] = useState(0);
  const [sentTo, setSentTo] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [pending, setPending] = useState<'send' | 'submit' | null>(null);
  const [fieldError, setFieldError] = useState<PasswordFormError | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const formErrorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => () => {
    requestRef.current?.abort();
    requestRef.current = null;
  }, []);

  useEffect(() => {
    if (!resendAt) return;
    function update() { setSeconds(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))); }
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [resendAt]);

  function focusField(field: PasswordFormField) {
    if (field === 'human') {
      const container = formRef.current?.querySelector<HTMLElement>('[data-human-verification]');
      const target = container?.querySelector<HTMLElement>('button:not(:disabled), iframe') ?? container;
      target?.scrollIntoView?.({ block: 'nearest' });
      target?.focus();
      return;
    }
    const input = formRef.current?.elements.namedItem(field);
    if (input instanceof HTMLInputElement) input.focus();
  }

  function showFieldError(problem: PasswordFormError) {
    setFieldError(problem);
    setError('');
    focusField(problem.field);
  }

  function clearFieldError(field: PasswordFormField) {
    if (fieldError?.field === field) setFieldError(null);
  }

  async function perform(operation: 'send' | 'submit') {
    if (pendingRef.current || !ready || !formRef.current) return;
    if (beforeSubmit && !beforeSubmit()) return;
    const values = new FormData(formRef.current);
    const normalizedEmail = normalizeLoginEmail(email);
    if (!normalizedEmail) {
      showFieldError({ field: 'email', message: '请输入有效的邮箱地址。' });
      return;
    }
    const password = String(values.get('password') ?? '');
    const name = String(values.get('name') ?? '');
    const code = String(values.get('code') ?? '');
    if (operation === 'submit') {
      const validation = validatePasswordForm(mode, { email: normalizedEmail, password, name, code });
      if (validation) { showFieldError(validation); return; }
    }
    const reusableProof = mode !== 'login' && sentTo === normalizedEmail;
    if ((mode === 'login' || operation === 'send') && !reusableProof && !humanToken) {
      showFieldError({ field: 'human', message: '请完成人机验证后再试。' });
      return;
    }

    pendingRef.current = true;
    setPending(operation);
    setError('');
    setFieldError(null);
    setNotice('');
    const controller = new AbortController();
    requestRef.current = controller;
    const body = new URLSearchParams({
      action: operation === 'send' ? `send_${mode}` : mode,
      email: normalizedEmail,
      locale,
      ...(returnTo ? { return_to: returnTo } : {}),
      ...(humanToken ? { human_token: humanToken } : {}),
    });
    if (operation === 'submit') {
      body.set('password', password);
      if (mode !== 'login') {
        body.set('code', code);
        if (mode === 'register') body.set('name', name);
        const snapshot = JSON.stringify([mode, normalizedEmail, name, password, code]);
        if (operationRef.current?.values !== snapshot) {
          operationRef.current = { values: snapshot, id: crypto.randomUUID() };
        }
        body.set('request_id', operationRef.current.id);
      }
    }
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST', body, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      });
      const result: unknown = await response.json();
      if (requestRef.current !== controller) return;
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Invalid auth response');
      const data = result as Record<string, unknown>;
      if (response.ok && data.ok === true) {
        if (operation === 'send') {
          setSentTo(normalizedEmail);
          setResendAt(Date.now() + 60_000);
          setSeconds(60);
          setNotice('验证码已发送，请查看邮箱。');
          focusField('code');
          return;
        }
        if (typeof data.redirect !== 'string' || !/^\/(?![/\\])/.test(data.redirect)) throw new Error('Invalid auth destination');
        window.location.assign(data.redirect);
        return;
      }
      if (typeof data.error !== 'string') throw new Error('Invalid auth response');
      if (operation === 'send' && typeof data.retryAfter === 'number') {
        setResendAt(Date.now() + Math.min(3600, Math.max(1, data.retryAfter)) * 1000);
      }
      if (data.emailRequested === true) setSentTo(normalizedEmail);
      if (['email', 'password', 'name', 'code', 'human'].includes(String(data.field))) {
        showFieldError({ field: data.field as PasswordFormField, message: data.error });
      } else {
        setError(data.error);
        requestAnimationFrame(() => formErrorRef.current?.focus());
      }
      if (mode === 'login' || data.field === 'human' || !reusableProof) {
        setHumanResetKey(value => value + 1);
      }
      if (data.field === 'human') setSentTo('');
    } catch {
      if (requestRef.current !== controller) return;
      setError('网络连接中断，请重试。输入内容已保留。');
      requestAnimationFrame(() => formErrorRef.current?.focus());
      if (mode === 'login' || !reusableProof) setHumanResetKey(value => value + 1);
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        pendingRef.current = false;
        setPending(null);
      }
    }
  }

  const resetSearch = new URLSearchParams({ mode: 'reset', ...(returnTo ? { return_to: returnTo } : {}) });
  const humanCompleted = mode !== 'login' && sentTo === normalizeLoginEmail(email);
  const busy = pending !== null;
  const fieldMessage = (field: PasswordFormField) => fieldError?.field === field ? t(fieldError.message) : '';
  const submitLabel = mode === 'login' ? '登录' : mode === 'register' ? '创建账号' : '保存新密码';
  const pendingLabel = mode === 'login' ? '正在登录…' : mode === 'register' ? '正在创建账号…' : '正在保存…';
  const passwordStrength = (() => {
    if (mode === 'login' || passwordValue.length === 0) return 0;
    let score = 0;
    if (passwordValue.length >= 8) score += 1;
    if (passwordValue.length >= 12) score += 1;
    if (/[a-z]/.test(passwordValue) && /[A-Z]/.test(passwordValue)) score += 1;
    else if (/\d/.test(passwordValue) && /[a-zA-Z]/.test(passwordValue)) score += 1;
    if (/[^a-zA-Z0-9]/.test(passwordValue)) score += 1;
    return Math.max(1, Math.min(4, score));
  })();
  const strengthLabels = ['', '较弱', '一般', '良好', '很强'] as const;
  const strengthLabel = strengthLabels[passwordStrength];

  return (
    <form ref={formRef} className={styles.passwordForm} noValidate method="post" action="/api/auth/password"
      aria-busy={busy} onSubmit={event => { event.preventDefault(); void perform('submit'); }}>
      {mode === 'register' && <div className={styles.field}>
        <label htmlFor={`${id}-name`}>{t('账号名称')}</label>
        <Input id={`${id}-name`} name="name" autoComplete="nickname" placeholder={t('你的名字或昵称')}
          aria-label={t('账号名称')} maxLength={60} required disabled={!ready} readOnly={busy}
          aria-invalid={fieldError?.field === 'name'} aria-describedby={`${id}-name-error`}
          onChange={() => clearFieldError('name')} />
        <p id={`${id}-name-error`} className={styles.fieldError} role="alert">{fieldMessage('name')}</p>
      </div>}
      <div className={styles.field}>
        <label htmlFor={`${id}-email`}>{t('邮箱地址')}</label>
        <Input id={`${id}-email`} type="email" name="email" autoComplete={mode === 'login' ? 'username' : 'email'}
          placeholder="name@example.com" aria-label={t('邮箱地址')} maxLength={254} value={email} required disabled={!ready} readOnly={busy}
          aria-invalid={fieldError?.field === 'email'} aria-describedby={`${id}-email-error`}
          onChange={event => {
            setEmail(event.target.value);
            clearFieldError('email');
            if (sentTo && normalizeLoginEmail(event.target.value) !== sentTo) {
              setSentTo('');
              setResendAt(0);
              setSeconds(0);
              setNotice('');
              setHumanResetKey(value => value + 1);
            }
          }} />
        <p id={`${id}-email-error`} className={styles.fieldError} role="alert">{fieldMessage('email')}</p>
      </div>
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={`${id}-password`}>{t(mode === 'reset' ? '新密码' : '密码')}</label>
          {mode === 'login' && <a className={styles.textAction} href={`/login?${resetSearch}`}>{t('忘记密码？')}</a>}
        </div>
        <div className={styles.passwordInput}>
          <Input id={`${id}-password`} type={showPassword ? 'text' : 'password'} name="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} maxLength={256} required
            placeholder={t(mode === 'login' ? '输入你的密码' : '设置至少 8 位密码')} aria-label={t(mode === 'reset' ? '新密码' : '密码')} disabled={!ready} readOnly={busy}
            aria-invalid={fieldError?.field === 'password'} aria-describedby={`${id}-password-help ${id}-password-error`}
            onChange={event => {
              setPasswordValue(event.target.value);
              clearFieldError('password');
            }} />
          <button className={styles.passwordToggle} type="button" disabled={busy || !ready}
            aria-label={t(showPassword ? '隐藏密码' : '显示密码')} aria-pressed={showPassword}
            aria-controls={`${id}-password`} onClick={() => setShowPassword(value => !value)}>
            {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
          </button>
        </div>
        {mode !== 'login' && (
          <div
            className={styles.strengthMeter}
            data-strength-meter="true"
            data-level={passwordStrength}
            role="meter"
            aria-label={t('密码强度')}
            aria-valuemin={0}
            aria-valuemax={4}
            aria-valuenow={passwordStrength}
            aria-valuetext={strengthLabel ? t('密码强度：{0}', { 0: t(strengthLabel) }) : undefined}
          >
            <div className={styles.strengthBars} aria-hidden="true">
              {[1, 2, 3, 4].map(step => (
                <span
                  key={step}
                  className={styles.strengthSegment}
                  data-active={passwordStrength >= step ? 'true' : 'false'}
                />
              ))}
            </div>
            {strengthLabel && (
              <span className={styles.strengthText}>{t('密码强度：{0}', { 0: t(strengthLabel) })}</span>
            )}
          </div>
        )}
        <p id={`${id}-password-help`} className={styles.fieldHelp}>
          {mode !== 'login' && t('8–128 个字符，支持空格和符号。')}
        </p>
        <p id={`${id}-password-error`} className={styles.fieldError} role="alert">{fieldMessage('password')}</p>
      </div>
      {ready && siteKey && <div className={styles.field}>
        <HumanVerification key={`${mode}-${locale}-${humanResetKey}`} siteKey={siteKey}
          action={mode === 'login' ? 'password_login' : `${mode}_send`}
          disabled={busy} completed={humanCompleted} resetKey={humanResetKey}
          invalid={fieldError?.field === 'human'} describedBy={`${id}-human-error`}
          onTokenChange={token => { setHumanToken(token); if (token) clearFieldError('human'); }} />
        <p id={`${id}-human-error`} className={styles.fieldError} role="alert">{fieldMessage('human')}</p>
      </div>}
      {mode !== 'login' && <div className={styles.field}>
        <label htmlFor={`${id}-code`}>{t('邮箱验证码')}</label>
        <div className={styles.codeField}>
          <Input id={`${id}-code`} className={styles.codeInput} name="code" dir="ltr" inputMode="numeric"
            autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder={t('6 位验证码')}
            aria-label={t('邮箱验证码')} required disabled={!ready} readOnly={busy} aria-invalid={fieldError?.field === 'code'}
            aria-describedby={`${id}-code-help ${id}-code-error`} onChange={() => clearFieldError('code')} />
          <Button className={styles.sendCode} variant="outline" type="button" disabled={busy || !ready || seconds > 0}
            onClick={() => { void perform('send'); }}>
            {pending === 'send' ? <LoaderCircle size={15} className={styles.spinner} aria-hidden="true" /> : null}
            {pending === 'send' ? t('正在发送…') : seconds > 0 ? t('{seconds} 秒后重发', { seconds })
              : t(sentTo ? '重新发送验证码' : '发送验证码')}
          </Button>
        </div>
        <p id={`${id}-code-help`} className={styles.fieldHelp}>
          {notice ? t(notice) : t('验证码 10 分钟内有效。')}
        </p>
        <p id={`${id}-code-error`} className={styles.fieldError} role="alert">{fieldMessage('code')}</p>
      </div>}
      {!ready && (
        <p className={styles.fieldHelp}>
          {t(hasAlternativeMethods ? '邮箱登录暂未开通，请使用其他登录方式。' : '邮箱登录暂未开通，请联系管理员配置登录方式。')}
        </p>
      )}
      {error && <p ref={formErrorRef} tabIndex={-1} className={styles.formError} role="alert">{t(error)}</p>}
      <Button className={styles.primary} type="submit" disabled={!ready} aria-disabled={!ready || busy}>
        {pending === 'submit' && <LoaderCircle size={17} className={styles.spinner} aria-hidden="true" />}
        {t(pending === 'submit' ? pendingLabel : submitLabel)}
      </Button>
    </form>
  );
}
