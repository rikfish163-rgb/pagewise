'use client';

import { BookOpen, CircleUserRound, LockKeyhole, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { SiteAccount } from '../app/site-account';
import { getAgreementDocument, type AgreementKind } from '../lib/legal-agreements';
import type { PasswordFormMode } from '../lib/password-form';
import styles from '../app/login/login.module.css';
import AmbientDustCanvas from './AmbientDustCanvas';
import EmailLoginForm from './EmailLoginForm';
import EmailPasswordForm from './EmailPasswordForm';
import LanguageSwitcher from './LanguageSwitcher';
import { useLocale } from './LocaleProvider';
import PagewiseLogo from './PagewiseLogo';

const loginMethods = [
  { method: 'google', label: 'Google', logo: '/auth/google.png' },
  { method: 'github', label: 'GitHub', logo: '/auth/github.png' },
  { method: 'microsoft', label: 'Microsoft', logo: null },
  { method: 'linuxdo', label: 'LINUX DO', logo: null },
  { method: 'x', label: 'X', logo: null },
] as const;

type LoginMethodId = (typeof loginMethods)[number]['method'];

function ProviderIcon({ method, logo }: { method: LoginMethodId; logo: string | null }) {
  if (logo) {
    return <Image className={styles.providerLogo} data-provider={method} src={logo} alt="" width={18} height={18} unoptimized />;
  }
  if (method === 'microsoft') {
    return (
      <svg className={styles.providerLogo} data-provider={method} viewBox="0 0 21 21" width={16} height={16} aria-hidden="true">
        <rect x="1" y="1" width="9" height="9" fill="#f25022" />
        <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
        <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
        <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
      </svg>
    );
  }
  if (method === 'linuxdo') {
    return (
      <svg className={styles.providerLogo} data-provider={method} viewBox="0 0 120 120" width={18} height={18} aria-hidden="true">
        <circle cx="60" cy="60" r="56" fill="#f0f0f0" />
        <path d="M9.89 35A56 56 0 0 1 110.11 35Z" fill="#1c1c1e" />
        <path d="M110.11 85A56 56 0 0 1 9.89 85Z" fill="#ffb003" />
        <circle cx="60" cy="60" r="56" fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth="3" />
      </svg>
    );
  }
  return (
    <svg className={styles.providerLogo} data-provider={method} viewBox="0 0 24 24" width={16} height={16} aria-hidden="true" fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function DevLogin({
  readerPath,
  expanded,
  registering,
  onToggleMode,
  beforeSubmit,
}: {
  readerPath: string;
  expanded: boolean;
  registering: boolean;
  onToggleMode?: (nextMode: 'login' | 'register') => void;
  beforeSubmit?: () => boolean;
}) {
  const {t} = useLocale();
  const fieldId = useId();
  const [error,setError] = useState('');
  const [pending,setPending] = useState(false);
  return <details open={expanded} className={styles.devNotice}>
    <summary className={styles.devSummary}>{t('邮箱密码认证（本地预览）')}</summary>
    <form className={styles.passwordForm} method="post" action="/api/auth/dev-login" onSubmit={async event => {
      event.preventDefault();
      if (beforeSubmit && !beforeSubmit()) return;
      const form = event.currentTarget;
      setPending(true);
      setError('');
      try {
        const response = await fetch(form.action,{method:'POST',body:new FormData(form)});
        const result = await response.json() as {ok?:boolean;error?:string};
        if (response.ok && result.ok) window.location.assign(readerPath);
        else setError(result.error || '登录请求无效。');
      } catch {
        setError('登录暂时失败，请重试。');
      } finally {
        setPending(false);
      }
    }}>
      <input type="hidden" name="mode" value={registering?'register':'login'}/>
      {registering && <div className={styles.field}>
        <label htmlFor={`${fieldId}-name`}>{t('账号名称')}</label>
        <input
          id={`${fieldId}-name`}
          name="name"
          autoComplete="nickname"
          placeholder={t('你的名字或昵称')}
          aria-label={t('账号名称')}
          required
          minLength={2}
          maxLength={30}
        />
      </div>}
      <div className={styles.field}>
        <label htmlFor={`${fieldId}-email`}>{t('邮箱地址')}</label>
        <input
          id={`${fieldId}-email`}
          name="email"
          type="email"
          autoComplete={registering ? 'email' : 'username'}
          placeholder="name@example.com"
          aria-label={t('邮箱地址')}
          required
        />
      </div>
      <div className={styles.field}>
        <label htmlFor={`${fieldId}-password`}>{t('密码')}</label>
        <input
          id={`${fieldId}-password`}
          name="password"
          type="password"
          autoComplete={registering?'new-password':'current-password'}
          placeholder={t(registering ? '设置至少 8 位密码' : '输入你的密码')}
          aria-label={t('密码')}
          required
          minLength={8}
          maxLength={128}
        />
      </div>
      {error && <p role="alert" className={styles.fieldError}>{t(error)}</p>}
      <button type="submit" className={styles.primary} disabled={pending}>{registering?t('创建账号'):t('登录')}</button>
      <button type="button" className={styles.textAction} disabled={pending} onClick={()=>{
        setError('');
        onToggleMode?.(registering ? 'login' : 'register');
      }}>
        {registering?t('已有账号？返回登录'):t('还没有账号？立即注册')}
      </button>
    </form>
  </details>;
}

export default function LoginScreen({ account, ready, localPreview = false, mode, emailChallenge, emailLink, returnTo, readerPath, returnQuery, message, linked }: {
  account: Pick<SiteAccount, 'displayName' | 'email' | 'source'> | null;
  ready: { google: boolean; github: boolean; microsoft: boolean; linuxdo: boolean; x: boolean; email: boolean; emailTurnstileSiteKey: string | null };
  localPreview?: boolean;
  mode: PasswordFormMode;
  emailChallenge: boolean;
  emailLink: boolean;
  returnTo?: string;
  readerPath: string;
  returnQuery: string;
  message?: string;
  linked: boolean;
}) {
  const { locale, t } = useLocale();
  const agreementId = useId();
  const agreementCheckboxRef = useRef<HTMLInputElement>(null);
  const agreementCloseRef = useRef<HTMLButtonElement>(null);
  const agreementTriggerRef = useRef<HTMLElement | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [agreementError, setAgreementError] = useState('');
  const [openAgreement, setOpenAgreement] = useState<AgreementKind | null>(null);
  const closeAgreementDialog = useCallback(() => {
    setOpenAgreement(null);
    const trigger = agreementTriggerRef.current;
    agreementTriggerRef.current = null;
    if (trigger) queueMicrotask(() => trigger.focus());
  }, []);
  const openAgreementDialog = useCallback((kind: AgreementKind, trigger: HTMLElement | null) => {
    agreementTriggerRef.current = trigger;
    setOpenAgreement(kind);
  }, []);
  const [allowMotion, setAllowMotion] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const devAuthOnly = process.env.NODE_ENV !== 'production' && localPreview && !ready.email;
  const [devModeOverride, setDevModeOverride] = useState<{ forMode: PasswordFormMode; mode: 'login' | 'register' } | null>(null);
  const activeMode: PasswordFormMode = devAuthOnly && !account
    ? (devModeOverride?.forMode === mode ? devModeOverride.mode : (mode === 'register' ? 'register' : 'login'))
    : mode;

  const ensureAgreed = useCallback(() => {
    if (agreed) return true;
    setAgreementError('请先阅读并勾选同意《用户服务协议》与《隐私政策》后再继续。');
    agreementCheckboxRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    agreementCheckboxRef.current?.focus();
    return false;
  }, [agreed]);

  useEffect(() => {
    if (!openAgreement) return;
    agreementCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAgreementDialog();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openAgreement, closeAgreementDialog]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setAllowMotion(!media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  const authPath = (destination: PasswordFormMode) => {
    const search = new URLSearchParams({
      ...(destination !== 'login' ? { mode: destination } : {}),
      ...(returnTo ? { return_to: returnTo } : {}),
    });
    return '/login' + (search.size ? `?${search}` : '');
  };
  const switchDevMode = (nextMode: 'login' | 'register') => {
    setDevModeOverride({ forMode: mode, mode: nextMode });
    try {
      window.history.replaceState(null, '', authPath(nextMode));
    } catch {
      /* Ignore history errors in restricted environments. */
    }
  };
  const title = account ? '我的账号' : emailChallenge ? '查看你的邮箱'
    : activeMode === 'register' ? '创建页边账号' : activeMode === 'reset' ? '重设登录密码' : '欢迎回到页边';
  const intro = account ? '你已登录，可以继续阅读。' : emailChallenge ? '验证码已发送，继续完成登录。'
    : activeMode === 'register' ? '注册后，资料和笔记会保存在你的账号中。'
      : activeMode === 'reset' ? '验证邮箱后，为你的账号设置新密码。' : '登录后，继续你的阅读与笔记。';
  const activeMethods = loginMethods.filter(({ method }) => ready[method]);
  const canLinkMore = ready.email || activeMethods.length > 0;
  const providers = activeMethods.length > 0 ? (
    <div className={styles.methods} data-linking={Boolean(account)} data-count={activeMethods.length}>
      {activeMethods.map(({ method, label, logo }) => account ? (
        <form key={method} method="post" action={`/api/auth/login?intent=link&method=${method}`}>
          {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
          <button className={styles.method} type="submit">
            <ProviderIcon method={method} logo={logo} />{label}
          </button>
        </form>
      ) : (
        <a key={method} className={styles.method}
          href={`/api/auth/login?method=${method}${returnQuery ? `&${returnQuery}` : ''}`}
          onClick={event => {
            if (!ensureAgreed()) event.preventDefault();
          }}>
          <ProviderIcon method={method} logo={logo} />{t(label)}
        </a>
      ))}
    </div>
  ) : null;

  return (
    <div className={styles.shell}>
      <aside className={styles.atelierPane} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- Pre-sized architectural gallery still */}
        <img
          className={styles.atelierStill}
          src="/art/login-atrium.webp"
          width={1080}
          height={1920}
          alt=""
          fetchPriority="high"
        />
        {allowMotion && (
          <video
            className={`${styles.atelierVideo} ${videoReady ? styles.atelierVideoReady : ''}`}
            src="/art/login-atrium-loop.mp4"
            poster="/art/login-atrium.webp"
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            onCanPlay={() => setVideoReady(true)}
            onError={() => setVideoReady(false)}
          />
        )}
        <div className={styles.atelierScrim} />
        <div className={styles.atelierOverlay}>
          <div className={styles.atelierWordmark}>
            <span className={styles.brandMark}><PagewiseLogo size={18} /></span>
            <span>{t('页边')}{locale === 'zh-CN' && <span className={styles.brandEnglish}>Pagewise</span>}</span>
          </div>
          <div className={styles.atelierCaption}>
            <p className={styles.atelierLead}>
              {locale === 'en' ? 'Read closely. Think in the margins.' : '深入阅读，在页边思考。'}
            </p>
            <p className={styles.atelierSub}>
              {locale === 'en' ? 'Open your slides and build lasting understanding beside the page.' : '翻开讲义，在原文旁建立持久的理解。'}
            </p>
          </div>
        </div>
      </aside>

      <div className={styles.authColumn}>
        <AmbientDustCanvas seed={108} count={36} />
        <header className={styles.header}>
          <Link className={styles.brand} href="/" prefetch={false} aria-label={t('页边首页')}>
            <span className={styles.brandMark}><PagewiseLogo size={18} /></span>
            <span>{t('页边')}<span className={styles.brandEnglish}>Pagewise</span></span>
          </Link>
          <nav className={styles.nav} aria-label={t('页边导航')}>
            {account ? (
              <a className={styles.navItem} href={readerPath}><BookOpen size={15} aria-hidden="true" />{t('我的阅读器')}</a>
            ) : (
              <Link className={styles.navItem} href="/" prefetch={false}><BookOpen size={15} aria-hidden="true" />{t('返回首页')}</Link>
            )}
            <LanguageSwitcher compact />
          </nav>
        </header>

        <main className={styles.main}>
          <section className={styles.authCard} aria-label={t(account ? '当前账号' : '登录与注册')}>
            <div className={styles.welcome}>
              <div className={styles.asideHeader}>
                <h1>{t(title)}</h1>
                <p className={styles.intro}>{t(intro)}</p>
                {activeMode === 'reset' && !account && <p className={styles.recoveryHelp}>
                  {t('曾用邮箱验证码登录？也可以在这里设置密码。')}
                </p>}
              </div>
            </div>
            <div className={styles.formPane}>
              {!account && !emailChallenge && (activeMode === 'reset' ? (
                <a className={styles.backToLogin} href={authPath('login')}>{t('返回登录')}</a>
              ) : (
                <nav className={styles.authNavigation} aria-label={t('登录与注册')}>
                  <a
                    href={authPath('login')}
                    aria-current={activeMode === 'login' ? 'page' : undefined}
                    onClick={devAuthOnly ? (event) => { event.preventDefault(); switchDevMode('login'); } : undefined}
                  >
                    {t('登录')}
                  </a>
                  <a
                    href={authPath('register')}
                    aria-current={activeMode === 'register' ? 'page' : undefined}
                    onClick={devAuthOnly ? (event) => { event.preventDefault(); switchDevMode('register'); } : undefined}
                  >
                    {t('注册')}
                  </a>
                </nav>
              ))}
              {process.env.NODE_ENV !== 'production' && localPreview && !account && (
                <DevLogin
                  readerPath={readerPath}
                  expanded={!ready.email}
                  registering={activeMode === 'register'}
                  onToggleMode={switchDevMode}
                  beforeSubmit={ensureAgreed}
                />
              )}
              {message && <p className={styles.notice}
                role={linked || message === '验证码已发送，请查看邮箱。' || message === '密码已重设，请使用新密码登录。' ? 'status' : 'alert'}>
                {t(message)}
              </p>}
              {account ? (<>
                  <div className={styles.identity}>
                    <CircleUserRound size={24} aria-hidden="true" />
                    <div>
                      <h2>{account.displayName || account.email || t('页边账号')}</h2>
                      {account.email && account.email !== account.displayName && <p>{account.email}</p>}
                    </div>
                  </div>
                  <a className={styles.primary} href={readerPath}>{t('继续阅读')}</a>
              </>) : devAuthOnly ? null : emailChallenge ? (
                <EmailLoginForm ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                  challenge={!emailLink && emailChallenge} returnTo={returnTo} beforeSubmit={ensureAgreed} />
              ) : (
                <EmailPasswordForm key={activeMode} mode={activeMode} ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                  returnTo={returnTo} hasAlternativeMethods={activeMethods.length > 0} beforeSubmit={ensureAgreed} />
              )}
              {!account && activeMode !== 'reset' && providers && <>
                <div className={styles.divider}><span>{t('或使用以下方式继续')}</span></div>
                {providers}
              </>}
              {!account && (
                <div className={`${styles.agreementBox} ${agreementError ? styles.agreementBoxError : ''}`}>
                  <label className={styles.agreementLabel} htmlFor={agreementId}>
                    <input
                      ref={agreementCheckboxRef}
                      id={agreementId}
                      type="checkbox"
                      className={styles.agreementCheckbox}
                      checked={agreed}
                      aria-invalid={Boolean(agreementError)}
                      aria-describedby={agreementError ? `${agreementId}-error` : undefined}
                      onChange={event => {
                        setAgreed(event.target.checked);
                        if (event.target.checked) setAgreementError('');
                      }}
                    />
                    <span className={styles.agreementText}>
                      {t('我已阅读并同意')}{' '}
                      <button type="button" className={styles.agreementLink} onClick={event => openAgreementDialog('terms', event.currentTarget)}>
                        {t('《用户服务协议》')}
                      </button>{' '}
                      {t('与')}{' '}
                      <button type="button" className={styles.agreementLink} onClick={event => openAgreementDialog('privacy', event.currentTarget)}>
                        {t('《隐私政策》')}
                      </button>
                    </span>
                  </label>
                  {agreementError && (
                    <p id={`${agreementId}-error`} className={styles.agreementError} role="alert">
                      {t(agreementError)}
                    </p>
                  )}
                </div>
              )}
              {account && canLinkMore && (
                <section className={styles.secondary} aria-labelledby="link-login-title">
                  <h2 id="link-login-title">{t('添加登录方式')}</h2>
                  <p>{t('关联新的登录方式，下次仍可进入同一资料库。')}</p>
                  {providers}
                  {ready.email && (
                    <EmailLoginForm ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                      link challenge={emailLink && emailChallenge} returnTo={returnTo} />
                  )}
                </section>
              )}
            </div>
          </section>
        </main>
        <footer className={styles.footer}>
          <LockKeyhole size={14} aria-hidden="true" />
          <p>{t('你的资料、笔记和讨论仅限你的账号访问。')}</p>
        </footer>
      </div>
      {openAgreement && (() => {
        const doc = getAgreementDocument(openAgreement, locale);
        return (
          <div
            className={styles.agreementBackdrop}
            role="presentation"
            onClick={event => {
              if (event.target === event.currentTarget) closeAgreementDialog();
            }}
          >
            <section
              className={styles.agreementDialog}
              role="dialog"
              aria-modal="true"
              aria-labelledby={`${agreementId}-dialog-title`}
            >
              <header className={styles.agreementDialogHeader}>
                <div className={styles.agreementTabs} role="tablist" aria-label={t('服务协议与隐私政策')}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={openAgreement === 'terms'}
                    className={styles.agreementTab}
                    onClick={() => setOpenAgreement('terms')}
                  >
                    {t('用户服务协议')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={openAgreement === 'privacy'}
                    className={styles.agreementTab}
                    onClick={() => setOpenAgreement('privacy')}
                  >
                    {t('隐私政策')}
                  </button>
                </div>
                <button
                  ref={agreementCloseRef}
                  type="button"
                  className={styles.agreementClose}
                  aria-label={t('关闭')}
                  onClick={closeAgreementDialog}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </header>
              <div className={styles.agreementDialogBody}>
                <h2 id={`${agreementId}-dialog-title`}>{doc.title}</h2>
                <p className={styles.agreementMeta}>{doc.updatedAt}</p>
                <p className={styles.agreementLead}>{doc.lead}</p>
                {doc.sections.map(section => (
                  <div key={section.heading} className={styles.agreementSection}>
                    <h3>{section.heading}</h3>
                    {section.paragraphs.map((paragraph, index) => (
                      <p key={index}>{paragraph}</p>
                    ))}
                  </div>
                ))}
              </div>
              <footer className={styles.agreementDialogFooter}>
                <button type="button" className={styles.agreementSecondaryBtn} onClick={closeAgreementDialog}>
                  {t('关闭')}
                </button>
                <button
                  type="button"
                  className={styles.agreementPrimaryBtn}
                  onClick={() => {
                    setAgreed(true);
                    setAgreementError('');
                    closeAgreementDialog();
                  }}
                >
                  {t('阅读并同意')}
                </button>
              </footer>
            </section>
          </div>
        );
      })()}
    </div>
  );
}
