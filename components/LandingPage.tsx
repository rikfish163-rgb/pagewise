'use client';

import { BookOpen, FileText, Network, Sparkles } from 'lucide-react';
import Link from 'next/link';
import LanguageSwitcher from './LanguageSwitcher';
import { useLocale } from './LocaleProvider';
import styles from './landing-page.module.css';

export default function LandingPage() {
  const { t } = useLocale();

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/" prefetch={false} aria-label={t('页边首页')}>
          <span className={styles.brandMark}><BookOpen size={19} aria-hidden="true" /></span>
          <span>{t('页边')}<span className={styles.brandEnglish}>Pagewise</span></span>
        </Link>
        <nav className={styles.nav} aria-label={t('页边导航')}>
          <LanguageSwitcher compact />
          <a className={styles.navLink} href="/login">{t('登录')}</a>
          <a className={styles.navCta} href="/login?mode=register">{t('创建账号')}</a>
        </nav>
      </header>

      <main className={styles.main}>
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <span className={styles.kicker}>
              <span className={styles.kickerDot} aria-hidden="true" />
              {t('深度阅读与页边笔记')}
            </span>
            <h1>{t('把疑问留在页边，让零散阅读连成知识网络')}</h1>
            <p className={styles.lead}>
              {t('页边是一款面向 PDF 与讲义的学习阅读器。支持框选图文直接提问、按课程沉淀可溯源笔记，并把相关概念织成可复习的知识蛛网。')}
            </p>
            <div className={styles.actions}>
              <a className={styles.primaryBtn} href="/login">{t('进入阅读工作区')}</a>
              <a className={styles.secondaryBtn} href="/login?mode=register">{t('免费注册账号')}</a>
            </div>
          </div>

          <div className={styles.previewCard} aria-hidden="true">
            <div className={styles.previewBar}>
              <span className={styles.previewDoc}>
                <span className={styles.previewBadge}>PDF</span>
                <span>{t('采样与混叠')}</span>
              </span>
              <span>{t('信号与系统 · 第 1 页')}</span>
            </div>
            <div className={styles.previewSpread}>
              <div className={styles.previewPage}>
                <div className={styles.previewFig}>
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
                <div className={styles.previewLines}>
                  <span className={styles.textLine} style={{ width: '92%' }} />
                  <span className={`${styles.textLine} ${styles.textLineAccent}`} style={{ width: '78%' }} />
                  <span className={styles.textLine} style={{ width: '64%' }} />
                </div>
              </div>
              <div className={styles.previewMargin}>
                <div className={styles.marginNote}>
                  <span className={styles.marginLabel}>{t('页边批注')}</span>
                  <span className={styles.marginText}>{t('当采样频率低于两倍最高频率时，高频分量会折叠进基带。')}</span>
                </div>
                <div className={styles.marginLink}>
                  <span className={styles.marginLinkLabel}>{t('知识蛛网')}</span>
                  <span>{t('与傅里叶频谱关联')}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.features} aria-label={t('核心功能')}>
          <article className={styles.featureCard}>
            <span className={styles.featureIcon}><FileText size={18} aria-hidden="true" /></span>
            <h2>{t('原文框选与页边问答')}</h2>
            <p>{t('阅读 PDF 或 PPT 讲义时随时框选公式、图表或段落发起讨论，所有问答自动锚定到原页坐标。')}</p>
          </article>
          <article className={styles.featureCard}>
            <span className={styles.featureIcon}><Network size={18} aria-hidden="true" /></span>
            <h2>{t('可溯源笔记本与知识蛛网')}</h2>
            <p>{t('一键把关键讲解收录为结构化笔记，保留出处回跳，并以知识图谱呈现概念之间的关联脉络。')}</p>
          </article>
          <article className={styles.featureCard}>
            <span className={styles.featureIcon}><Sparkles size={18} aria-hidden="true" /></span>
            <h2>{t('项目学习记忆与多模型切换')}</h2>
            <p>{t('按课程项目追踪薄弱知识点与复习进度，支持站点内置多模态模型，也可自由接入个人 API。')}</p>
          </article>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>{t('页边 Pagewise · 独立学习阅读器')}</span>
        <div className={styles.footerLinks}>
          <a href="/login">{t('登录')}</a>
          <a href="/login?mode=register">{t('注册')}</a>
        </div>
      </footer>
    </div>
  );
}
