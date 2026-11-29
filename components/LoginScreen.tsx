'use client';

import { BookOpen, CircleUserRound, LockKeyhole } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import type { SiteAccount } from '../app/site-account';
import type { PasswordFormMode } from '../lib/password-form';
import styles from '../app/login/login.module.css';
import EmailLoginForm from './EmailLoginForm';
import EmailPasswordForm from './EmailPasswordForm';
import LanguageSwitcher from './LanguageSwitcher';
import { useLocale } from './LocaleProvider';

const loginMethods = [
  { method: 'google', label: 'Google', logo: '/auth/google.png' },
  { method: 'github', label: 'GitHub', logo: '/auth/github.png' },
] as const;

export default function LoginScreen({ account, ready, localPreview = false, mode, emailChallenge, emailLink, returnTo, readerPath, returnQuery, message, linked, chatgptSignInUrl }: {
  account: Pick<SiteAccount, 'displayName' | 'email' | 'source'> | null;
  ready: { google: boolean; github: boolean; email: boolean; emailTurnstileSiteKey: string | null };
  localPreview?: boolean;
  mode: PasswordFormMode;
  emailChallenge: boolean;
  emailLink: boolean;
  returnTo?: string;
  readerPath: string;
  returnQuery: string;
  message?: string;
  linked: boolean;
  chatgptSignInUrl: string;
}) {
  const { t } = useLocale();
  const authPath = (destination: PasswordFormMode) => {
    const search = new URLSearchParams({
      ...(destination !== 'login' ? { mode: destination } : {}),
      ...(returnTo ? { return_to: returnTo } : {}),
    });
    return '/login' + (search.size ? `?${search}` : '');
  };
  const title = account ? '我的账号' : emailChallenge ? '查看你的邮箱'
    : mode === 'register' ? '创建页边账号' : mode === 'reset' ? '重设登录密码' : '欢迎回到页边';
  const intro = account ? '你已登录，可以继续阅读。' : emailChallenge ? '验证码已发送，继续完成登录。'
    : mode === 'register' ? '注册后，资料和笔记会保存在你的账号中。'
      : mode === 'reset' ? '验证邮箱后，为你的账号设置新密码。' : '登录后，继续你的阅读与笔记。';
  const providers = (
    <div className={styles.methods} data-linking={Boolean(account)}>
      {loginMethods.map(({ method, label, logo }) => account ? (
        <form key={method} method="post" action={`/api/auth/login?intent=link&method=${method}`}>
          {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
          <button className={styles.method} type="submit" disabled={!ready[method]}>
            <Image className={styles.providerLogo} data-provider={method} src={logo} alt="" width={18} height={18} unoptimized />{label}
          </button>
        </form>
      ) : ready[method] ? (
        <a key={method} className={styles.method}
          href={`/api/auth/login?method=${method}${returnQuery ? `&${returnQuery}` : ''}`}>
          <Image className={styles.providerLogo} data-provider={method} src={logo} alt="" width={18} height={18} unoptimized />{t(label)}
        </a>
      ) : (
        <button key={method} className={styles.method} type="button" disabled>
          <Image className={styles.providerLogo} data-provider={method} src={logo} alt="" width={18} height={18} unoptimized />{t(label)}
        </button>
      ))}
      {!account && <a className={styles.method} href={chatgptSignInUrl} target="_top"
        aria-label={t('使用原 ChatGPT 账号登录')}>
        <CircleUserRound size={18} aria-hidden="true" />ChatGPT
      </a>}
    </div>
  );

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/" prefetch={false} aria-label={t('页边首页')}>
          <span className={styles.brandMark}><BookOpen size={20} aria-hidden="true" /></span>
          <span>{t('页边')}<span className={styles.brandEnglish}>Pagewise</span></span>
        </Link>
        <nav className={styles.nav} aria-label={t('页边导航')}>
          <a className={styles.navItem} href={readerPath}><BookOpen size={16} aria-hidden="true" />{t('我的阅读器')}</a>
          <LanguageSwitcher compact />
        </nav>
      </header>

      <main className={styles.main}>
        <section className={styles.authCard} aria-label={t(account ? '当前账号' : '登录与注册')}>
          <div className={styles.welcome}>
            <h1>{t(title)}</h1>
            <p className={styles.intro}>{t(intro)}</p>
            {mode === 'reset' && !account && <p className={styles.recoveryHelp}>
              {t('曾用邮箱验证码登录？也可以在这里设置密码。')}
            </p>}
            <p className={styles.privacy}>
              <LockKeyhole size={17} aria-hidden="true" />
              <span>{t('你的资料、笔记和讨论仅限你的账号访问。')}</span>
            </p>
          </div>
          <div className={styles.formPane}>
            {localPreview && <p className={styles.notice} role="status">
              {t('本地界面预览，安全验证使用测试模式。')}
              {' '}<a className={styles.textAction} href={`https://pagewise.htsjustin.com${authPath(mode)}`}>
                {t('前往正式站点完成注册与登录')}
              </a>
            </p>}
            {!account && !emailChallenge && (mode === 'reset' ? (
              <a className={styles.backToLogin} href={authPath('login')}>{t('返回登录')}</a>
            ) : (
              <nav className={styles.authNavigation} aria-label={t('登录与注册')}>
                <a href={authPath('login')} aria-current={mode === 'login' ? 'page' : undefined}>{t('登录')}</a>
                <a href={authPath('register')} aria-current={mode === 'register' ? 'page' : undefined}>{t('注册')}</a>
              </nav>
            ))}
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
            </>) : emailChallenge ? (
              <EmailLoginForm ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                challenge={!emailLink && emailChallenge} returnTo={returnTo} />
            ) : (
              <EmailPasswordForm key={mode} mode={mode} ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                returnTo={returnTo} />
            )}
            {!account && mode !== 'reset' && <>
              <div className={styles.divider}><span>{t('或使用以下方式继续')}</span></div>
              {providers}
            </>}
            {account?.source === 'chatgpt' && (
              <section className={styles.secondary} aria-labelledby="link-login-title">
                <h2 id="link-login-title">{t('添加登录方式')}</h2>
                <p>{t('关联新的登录方式，下次仍可进入同一资料库。')}</p>
                {providers}
                <EmailLoginForm ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                  link challenge={emailLink && emailChallenge} returnTo={returnTo} />
              </section>
            )}
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <LockKeyhole size={15} aria-hidden="true" />
        <p>{t('你的资料、笔记和讨论仅限你的账号访问。')}</p>
      </footer>
    </div>
  );
}
