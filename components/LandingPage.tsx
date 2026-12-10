'use client';

import {
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  GitBranch,
  KeyRound,
  MessageSquare,
  Moon,
  Network,
  NotebookPen,
  Paperclip,
  ScanLine,
} from 'lucide-react';
import Link from 'next/link';
import LanguageSwitcher from './LanguageSwitcher';
import { useLocale } from './LocaleProvider';
import styles from './landing-page.module.css';

// The sample stems and continuous signal share the same coordinates.
const signalY = (x: number) => 72 - 38 * Math.sin((x - 20) * Math.PI / 68);
const waveform = Array.from({ length: 273 }, (_, i) => `${i === 0 ? 'M' : 'L'}${i + 20} ${signalY(i + 20).toFixed(2)}`).join(' ');
const samples = Array.from({ length: 17 }, (_, i) => 20 + i * 17);

export default function LandingPage() {
  const { locale, t } = useLocale();
  const copy = (zh: string, en: string) => (locale === 'en' ? en : zh);
  const steps = [
    { icon: FileText, title: copy('导入资料', 'Bring your course materials'), text: copy('把 PDF 和 PPTX 放进课程项目，开始阅读。', 'Collect PDFs and PPTX slides in a course project.') },
    { icon: ScanLine, title: copy('在原文旁提问', 'Ask beside the source'), text: copy('选中文字、图表或公式，带着原文上下文追问。', 'Select a passage, chart, or formula and ask about it in context.') },
    { icon: Network, title: copy('连起笔记与概念', 'Connect your notes'), text: copy('保存解释、串联概念，复习时从笔记回到原页。', 'Save explanations, connect concepts, and return to the original page as you review.') },
  ];
  const features = [
    { icon: ScanLine, title: copy('图表与公式框选', 'Visual selections'), text: copy('框选一张图或一道公式，直接围绕选区展开讨论。', 'Select a chart or formula and start a discussion with the exact region in view.') },
    { icon: Network, title: copy('知识网络', 'Knowledge Network'), text: copy('把跨页、跨资料的概念连起来，看清一门课的脉络。', 'Link concepts across pages and documents to see how a course fits together.') },
    { icon: NotebookPen, title: copy('可溯源笔记', 'Notes grounded in sources'), text: copy('每条笔记都能保留原文出处，随时跳回对应页面。', 'Keep page references with your notes so you can jump back to the source.') },
    { icon: GitBranch, title: copy('项目记忆与复习', 'Course memory and review'), text: copy('按课程保留讨论与学习记录，复习时回看薄弱点。', 'Keep discussions and learning history by course and revisit weak spots when you review.') },
    { icon: KeyRound, title: copy('模型切换与个人 API', 'Model choice and your own API'), text: copy('按问题切换模型，也可以接入自己的 API。', 'Choose a model for each question or connect your own API.') },
    { icon: Moon, title: copy('明暗阅读主题', 'Light and dark reading'), text: copy('按环境切换明暗主题，专注于眼前的资料。', 'Match the workspace to your surroundings and keep the document in focus.') },
  ];

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link className={styles.brand} href="/" prefetch={false} aria-label={t('页边首页')}>
            <span className={styles.brandMark} aria-hidden="true" />
            <span>{t('页边')}{locale === 'zh-CN' && <span className={styles.brandEnglish}>Pagewise</span>}</span>
          </Link>
          <nav className={styles.nav} aria-label={t('页边导航')}>
            <a className={`${styles.navLink} ${styles.sectionLink}`} href="#workflow">{copy('使用流程', 'Workflow')}</a>
            <a className={`${styles.navLink} ${styles.sectionLink}`} href="#features">{copy('产品能力', 'Features')}</a>
            <LanguageSwitcher compact />
            <a className={styles.navLink} href="/login">{t('登录')}</a>
            <a className={styles.navCta} href="/login?mode=register">{copy('注册', 'Sign up')}</a>
          </nav>
        </div>
      </header>

      <main className={styles.main}>
        <section className={styles.hero} aria-labelledby="landing-title">
          <div className={styles.heroCopy}>
            <h1 id="landing-title">
              <span>{copy('深入阅读。', 'Read closely.')}</span>
              <span>{copy('在页边思考。', 'Think in the margins.')}</span>
            </h1>
            <p className={styles.lead}>
              {copy('阅读课件，在原文旁追问，把读懂的概念连成可回看的笔记。', 'Read your course materials, ask questions beside the source, and connect what you learn in notes you can revisit.')}
            </p>
            <div className={styles.actions}>
              <a className={styles.primaryBtn} href="/login?mode=register">{copy('开始阅读', 'Start reading')}</a>
              <a className={styles.secondaryBtn} href="/login">{copy('打开工作区', 'Open workspace')}</a>
            </div>
          </div>

          <figure className={styles.previewWrap}>
            <div className={styles.previewCard} aria-hidden="true">
              <div className={styles.previewBar}>
                <span className={styles.windowDots}><i /><i /><i /></span>
                <span className={styles.previewDoc}><FileText size={13} /><span>{copy('采样与混叠 · 第 04 讲.pdf', 'Sampling & aliasing · Lecture 04.pdf')}</span></span>
                <span className={styles.pageCount}><ChevronLeft size={13} />1 / 24<ChevronRight size={13} /></span>
              </div>
              <div className={styles.previewSpread}>
                <div className={styles.previewReader}>
                  <div className={styles.previewPage}>
                    <div className={styles.sheetMeta}><span>{copy('信号与系统', 'Signals & systems')}</span><span>{copy('第 04 讲', 'Lecture 04')}</span></div>
                    <h2>{copy('采样与混叠', 'Sampling & aliasing')}</h2>
                    <p className={styles.sheetIntro}>{copy('如何用离散样本还原连续信号？', 'How do discrete samples preserve a continuous signal?')}</p>
                    <div className={styles.cropSelection}>
                      <div className={styles.previewFig}>
                        <svg viewBox="0 0 320 137" fill="none">
                          {[34, 53, 72, 91, 110].map((y) => <path key={y} d={`M20 ${y}H300`} className={styles.plotGrid} />)}
                          {[54, 88, 122, 156, 190, 224, 258, 292].map((x) => <path key={x} d={`M${x} 19V120`} className={styles.plotGrid} />)}
                          <path d="M20 18V120M20 72H300" className={styles.plotAxis} />
                          <path d={waveform} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                          {samples.map((x) => <g key={x} className={styles.plotSample}>
                            <line x1={x} y1="72" x2={x} y2={signalY(x)} stroke="currentColor" strokeWidth="1.2" />
                            <circle cx={x} cy={signalY(x)} r="2.5" fill="currentColor" />
                          </g>)}
                          <text x="8" y="14">x(t)</text>
                          <text x="304" y="76">t</text>
                        </svg>
                      </div>
                      <div className={styles.figureLegend}><span><i />{copy('连续信号', 'Signal')}</span><span><i />{copy('离散采样', 'Samples')}</span></div>
                      <div className={styles.cropToolbar}><span><MessageSquare size={12} />{copy('推导公式', 'Derive formula')}</span><span><NotebookPen size={12} />{copy('存入笔记', 'Save note')}</span></div>
                    </div>
                    <div className={styles.theorem}>
                      <strong>{copy('奈奎斯特采样准则', 'Nyquist criterion')}</strong>
                      <p>{copy('采样频率应至少达到信号最高频率的两倍。', 'Sample at least twice the highest frequency in the signal.')}</p>
                      <span className={styles.formula}>f<sub>s</sub> ≥ 2f<sub>max</sub></span>
                    </div>
                    <div className={styles.sheetFooter}><span>{copy('采样定理', 'Sampling theorem')}</span><span>01</span></div>
                  </div>
                </div>

                <div className={styles.previewMargin}>
                  <div className={styles.marginHeader}>
                    <span><MessageSquare size={13} />{copy('页边讨论', 'Margin discussion')}</span>
                    <span>{copy('第 1 页', 'Page 1')}</span>
                  </div>
                  <div className={styles.marginBody}>
                    <p className={styles.previewQuestion}>{copy('为什么采样频率至少要翻倍？', 'Why sample at least twice as fast?')}</p>
                    <div className={styles.explanation}>
                      <span className={styles.answerLabel}><span className={styles.brandMark} />Pagewise</span>
                      <p><strong>{copy('采样会复制频谱。', 'Sampling repeats the spectrum. ')}</strong>{copy('相邻副本相隔一个采样频率。', 'The copies are spaced by the sampling rate.')}</p>
                      <p>{copy('间隔太小，副本就会重叠，高频会被误读为低频。这就是混叠。', 'When the copies overlap, high frequencies appear as lower ones. That’s aliasing.')}</p>
                    </div>
                    <div className={styles.marginLink}>
                      <span className={styles.marginLinkLabel}><Network size={14} />{t('知识网络')}</span>
                      <div className={styles.linkedConcepts}><span>{copy('傅里叶频谱', 'Fourier spectrum')}</span><span>{copy('奈奎斯特准则', 'Nyquist criterion')}</span></div>
                    </div>
                    <div className={styles.composer}>
                      <span className={styles.composerSource}><ScanLine size={12} />{copy('图表选区 · 第 1 页', 'Chart selection · Page 1')}</span>
                      <p>{copy('继续提问…', 'Ask a follow-up…')}</p>
                      <div className={styles.composerTools}>
                        <Paperclip size={14} />
                        <span className={styles.composerModel}>qwen3-vl-plus <ChevronDown size={12} /></span>
                        <span className={styles.composerSend}><ArrowUp size={16} /></span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <figcaption className={styles.previewCaption}>
              {copy('阅读工作区预览：从第 1 页的采样图发起页边讨论，再把解释存成可回到原页的笔记。', 'Workspace preview. Select the sampling chart on page 1, discuss it in the margin, and save the explanation as a note linked to the source.')}
            </figcaption>
          </figure>
        </section>

        <section id="workflow" className={styles.workflow} aria-labelledby="workflow-title">
          <div className={styles.sectionHeading}>
            <h2 id="workflow-title">{copy('从读到懂，再到复习。', 'From reading to review.')}</h2>
          </div>
          <ol className={styles.steps} role="list">
            {steps.map(({ icon: Icon, title, text }) => (
              <li className={styles.stepCard} key={title}>
                <div className={styles.stepTitleRow}>
                  <Icon size={17} strokeWidth={1.75} aria-hidden="true" className={styles.inlineIcon} />
                  <h3>{title}</h3>
                </div>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className={styles.featureSection} aria-labelledby="features-title">
          <div className={styles.sectionHeading}>
            <h2 id="features-title">{copy('为深入学习而设计。', 'Built for deeper study.')}</h2>
          </div>
          <div className={styles.features}>
            {features.map(({ icon: Icon, title, text }) => (
              <article className={styles.featureCard} key={title}>
                <div className={styles.featureTitleRow}>
                  <Icon size={16} strokeWidth={1.75} aria-hidden="true" className={styles.inlineIcon} />
                  <h3>{title}</h3>
                </div>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.closing} aria-labelledby="closing-title">
          <div>
            <h2 id="closing-title">{copy('从下一页开始。', 'Start with the next page.')}</h2>
            <p className={styles.closingSub}>{copy('导入你的第一份讲义，在原文旁建立持久的理解。', 'Bring your first lecture and build understanding right beside the page.')}</p>
          </div>
          <a className={styles.primaryBtn} href="/login?mode=register">{t('创建账号')}</a>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>{t('页边 Pagewise · 独立学习阅读器')}</span>
        <div className={styles.footerLinks}>
          <a href="#workflow">{copy('学习流程', 'Workflow')}</a>
          <a href="#features">{copy('产品能力', 'Features')}</a>
          <a href="/login">{t('登录')}</a>
          <a href="/login?mode=register">{t('注册')}</a>
        </div>
      </footer>
    </div>
  );
}
