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
  const activeMethods = loginMethods.filter(({ method }) => ready[method]);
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
          href={`/api/auth/login?method=${method}${returnQuery ? `&${returnQuery}` : ''}`}>
          <ProviderIcon method={method} logo={logo} />{t(label)}
        </a>
      ))}
    </div>
  ) : null;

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
            <div className={styles.asideHeader}>
              <span className={styles.kicker}>
                <span className={styles.kickerDot} aria-hidden="true" />
                {t('深度阅读与页边笔记')}
              </span>
              <h1>{t(title)}</h1>
              <p className={styles.intro}>{t(intro)}</p>
              {mode === 'reset' && !account && <p className={styles.recoveryHelp}>
                {t('曾用邮箱验证码登录？也可以在这里设置密码。')}
              </p>}
            </div>
            {!account && mode !== 'reset' && !emailChallenge && (
              <div className={styles.bookplate} aria-hidden="true">
                <div className={styles.bookplateBar}>
                  <span className={styles.bookplateDoc}>
                    <span className={styles.bookplateBadge}>PDF</span>
                    <span>{t('采样与混叠')}</span>
                  </span>
                  <span>{t('信号与系统 · 第 1 页')}</span>
                </div>
                <div className={styles.bookplateSpread}>
                  <div className={styles.bookplatePage}>
                    <div className={styles.bookplateFig}>
                      <svg viewBox="0 0 180 76" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <line x1="12" y1="38" x2="168" y2="38" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
                        <path
                          d="M14 38 C28 10, 44 10, 58 38 C72 66, 88 66, 102 38 C116 10, 132 10, 146 38 C154 54, 162 54, 168 38"
                          stroke="currentColor"
                          strokeOpacity="0.72"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                        />
                        <line x1="36" y1="38" x2="36" y2="17" stroke="var(--accent)" strokeWidth="1.2" />
                        <circle cx="36" cy="17" r="2.2" fill="var(--accent)" />
                        <line x1="80" y1="38" x2="80" y2="59" stroke="var(--accent)" strokeWidth="1.2" />
                        <circle cx="80" cy="59" r="2.2" fill="var(--accent)" />
                        <line x1="124" y1="38" x2="124" y2="17" stroke="var(--accent)" strokeWidth="1.2" />
                        <circle cx="124" cy="17" r="2.2" fill="var(--accent)" />
                      </svg>
                    </div>
                    <div className={styles.bookplateLines}>
                      <span className={styles.textLine} style={{ width: '92%' }} />
                      <span className={`${styles.textLine} ${styles.textLineAccent}`} style={{ width: '78%' }} />
                      <span className={styles.textLine} style={{ width: '64%' }} />
                    </div>
                  </div>
                  <div className={styles.bookplateMargin}>
                    <div className={styles.marginNote}>
                      <span className={styles.marginNoteLabel}>{t('页边批注')}</span>
                      <span className={styles.marginNoteText}>{t('当采样频率低于两倍最高频率时，高频分量会折叠进基带。')}</span>
                    </div>
                    <div className={styles.marginLink}>
                      <span className={styles.marginLinkLabel}>{t('知识蛛网')}</span>
                      <span>{t('与傅里叶频谱关联')}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
            <p className={styles.privacy}>
              <LockKeyhole size={15} aria-hidden="true" />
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
            {!account && mode !== 'reset' && providers && <>
              <div className={styles.divider}><span>{t('或使用以下方式继续')}</span></div>
              {providers}
            </>}
            {account && (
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
