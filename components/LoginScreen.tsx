'use client';

import { BookOpen, CircleUserRound, GitFork, Globe, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import type { SiteAccount } from '../app/site-account';
import styles from '../app/login/login.module.css';
import EmailLoginForm from './EmailLoginForm';
import LanguageSwitcher from './LanguageSwitcher';
import { useLocale } from './LocaleProvider';

const loginMethods = [
  { method: 'google', label: 'Google', Icon: Globe },
  { method: 'github', label: 'GitHub', Icon: GitFork },
] as const;

export default function LoginScreen({ account, ready, emailChallenge, emailLink, returnTo, readerPath, returnQuery, message, linked, chatgptSignInUrl }: {
  account: Pick<SiteAccount, 'displayName' | 'email' | 'source'> | null;
  ready: { google: boolean; github: boolean; email: boolean; emailTurnstileSiteKey: string | null };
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
  const providers = (
    <div className={styles.methods}>
      {loginMethods.map(({ method, label, Icon }) => account ? (
        <form key={method} method="post" action={`/api/auth/login?intent=link&method=${method}`}>
          {returnTo && <input type="hidden" name="return_to" value={returnTo} />}
          <button className={styles.method} type="submit" disabled={!ready[method]}>
            <Icon size={18} aria-hidden="true" /> {label}
          </button>
        </form>
      ) : ready[method] ? (
        <a key={method} className={styles.method}
          href={`/api/auth/login?method=${method}${returnQuery ? `&${returnQuery}` : ''}`}>
          <Icon size={18} aria-hidden="true" /> {t(label)}
        </a>
      ) : (
        <button key={method} className={styles.method} type="button" disabled>
          <Icon size={18} aria-hidden="true" /> {t(label)}
        </button>
      ))}
    </div>
  );

  return (
    <div className={styles.shell}>
      <header className={styles.sidebar}>
        <Link className={styles.brand} href="/" aria-label={t('页边首页')}>
          <span className={styles.brandMark}><BookOpen size={20} aria-hidden="true" /></span>
          <span>{t('页边')}</span>
        </Link>
        <nav className={styles.nav} aria-label={t('页边导航')}>
          <a className={styles.navItem} href={readerPath}><BookOpen size={16} aria-hidden="true" />{t('我的阅读器')}</a>
          <a className={styles.navItem} href={returnQuery ? `/login?${returnQuery}` : '/login'} aria-current="page">
            <CircleUserRound size={16} aria-hidden="true" />{account ? t('我的账号') : t('登录')}
          </a>
          <LanguageSwitcher />
        </nav>
      </header>

      <main className={styles.main}>
        <div className={styles.content}>
          <h1>{account ? t('我的账号') : t(emailChallenge ? '查看你的邮箱' : '登录页边')}</h1>
          <p className={styles.intro}>
            {account ? t('你已登录，可以继续阅读。') : t(emailChallenge
              ? '验证码已发送，继续完成登录。'
              : '保存资料、笔记和每一次讨论。')}
          </p>
          {message && <p className={styles.notice} role={linked || message === '验证码已发送，请查看邮箱。' ? 'status' : 'alert'}>{t(message)}</p>}
          <section className={styles.panel} aria-label={t(account ? '当前账号' : '登录与注册')}>
            {account ? (
              <>
                <div className={styles.identity}>
                  <CircleUserRound size={24} aria-hidden="true" />
                  <div>
                    <h2>{account.displayName || account.email || t('页边账号')}</h2>
                    {account.email && account.email !== account.displayName && <p>{account.email}</p>}
                  </div>
                </div>
                <a className={styles.primary} href={readerPath}>{t('继续阅读')}</a>
              </>
            ) : (
              <>
                <EmailLoginForm ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                  challenge={!emailLink && emailChallenge} returnTo={returnTo} />
                <div className={styles.divider}><span>{t('或使用以下方式继续')}</span></div>
                {providers}
              </>
            )}
          </section>
          {account?.source === 'chatgpt' && (
            <section className={styles.secondary} aria-labelledby="link-login-title">
              <h2 id="link-login-title">{t('添加登录方式')}</h2>
              <p>{t('关联新的登录方式，下次仍可进入同一资料库。')}</p>
              {providers}
              <EmailLoginForm ready={ready.email} siteKey={ready.emailTurnstileSiteKey}
                link challenge={emailLink && emailChallenge} returnTo={returnTo} />
            </section>
          )}
          {!account && (
            <section className={styles.legacy}>
              <p>{t('受邀使用过页边？')}</p>
              <a href={chatgptSignInUrl} target="_top">{t('使用原 ChatGPT 账号登录')}</a>
            </section>
          )}
          <p className={styles.privacy}><LockKeyhole size={15} aria-hidden="true" />{t('你的资料、笔记和讨论仅限你的账号访问。')}</p>
        </div>
      </main>
    </div>
  );
}
