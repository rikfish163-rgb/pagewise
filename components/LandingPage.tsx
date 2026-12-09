'use client';

import { ArrowDown, ArrowRight, BookOpen, Check, FileText, Focus, GitBranch, KeyRound, MessageSquare, Moon, Network, NotebookPen, ScanLine } from 'lucide-react';
import Link from 'next/link';
import LanguageSwitcher from './LanguageSwitcher';
import { useLocale } from './LocaleProvider';
import styles from './landing-page.module.css';

// The sample stems and continuous signal share the same coordinates.
const signalY = (x: number) => 64 - 32 * Math.sin((x - 20) * Math.PI / 60);
const waveform = Array.from({ length: 241 }, (_, i) => `${i === 0 ? 'M' : 'L'}${i + 20} ${signalY(i + 20).toFixed(2)}`).join(' ');
const samples = Array.from({ length: 17 }, (_, i) => 20 + i * 15);

export default function LandingPage() {
  const { locale, t } = useLocale();
  const copy = (zh: string, en: string) => (locale === 'en' ? en : zh);
  const steps = [
    { icon: FileText, title: copy('导入课件，沉浸精读', 'Bring your reading into focus'), text: copy('把 PDF 与 PPTX 收进课程项目，在安静的纸面上，读懂每一页。', 'Collect PDFs and PPTX slides in a course project. Settle into a quiet space for close reading.') },
    { icon: ScanLine, title: copy('划词框图，页边追问', 'Ask right where you read'), text: copy('选中不懂的段落、图表或公式，带着原文上下文，把问题问透。', 'Select a passage, diagram, or formula. Work through your questions with the source in view.') },
    { icon: Network, title: copy('笔记溯源，连线复习', 'Connect what you understand'), text: copy('将解释存为笔记，沿知识蛛网串起概念；复习时，随时回到原页。', 'Keep explanations as notes and connect concepts in your knowledge web. Return to the source as you review.') },
  ];
  const features = [
    { icon: ScanLine, title: copy('原文框选与多模态问答', 'Questions grounded in the page'), text: copy('不只读文字。框选图表、公式与段落，让页边讨论始终有据可依。', 'Go beyond text. Select diagrams, formulas, and passages to give every discussion its original context.') },
    { icon: NotebookPen, title: copy('可溯源结构化笔记本', 'Notes with a way back'), text: copy('把有用的解释整理成笔记，保留原文出处。从一个结论，回到它诞生的那一页。', 'Turn useful explanations into structured notes with source references. Trace an idea back to the page it came from.') },
    { icon: Network, title: copy('多维知识蛛网', 'See how ideas connect'), text: copy('让概念跨越页码与资料彼此连接，从单个知识点，看见整门课的脉络。', 'Connect concepts across pages and documents. See how individual ideas fit into the wider course.') },
    { icon: GitBranch, title: copy('项目记忆与薄弱点复习', 'Pick up the thread'), text: copy('按课程沉淀讨论与学习记忆，找到尚未掌握的地方，让下一次复习更有方向。', 'Keep discussions and learning memory together by course. Revisit weak spots with a clearer direction.') },
    { icon: KeyRound, title: copy('多模型切换与个人 API', 'Your models, your choice'), text: copy('按问题选择合适的模型，也能接入个人 API。阅读方式，由你决定。', 'Choose a model to suit the question, or connect your own API. Keep your reading workflow yours.') },
    { icon: Moon, title: copy('安静纸面与明暗主题', 'A quieter place to think'), text: copy('清晰的文档、克制的界面与舒适的明暗主题，让注意力留给内容。', 'Clear documents, considered controls, and comfortable light and dark themes keep the focus on your reading.') },
  ];

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/" prefetch={false} aria-label={t('页边首页')}>
          <span className={styles.brandMark}><BookOpen size={19} aria-hidden="true" /></span>
          <span>{t('页边')}<span className={styles.brandEnglish}>{locale === 'en' ? '' : 'Pagewise'}</span></span>
        </Link>
        <nav className={styles.nav} aria-label={t('页边导航')}>
          <a className={`${styles.navLink} ${styles.sectionLink}`} href="#workflow">{copy('如何使用', 'Workflow')}</a>
          <a className={`${styles.navLink} ${styles.sectionLink}`} href="#features">{copy('产品能力', 'Features')}</a>
          <LanguageSwitcher compact />
          <a className={styles.navLink} href="/login">{t('登录')}</a>
          <a className={styles.navCta} href="/login?mode=register">{t('创建账号')}</a>
        </nav>
      </header>

      <main className={styles.main}>
        <section className={styles.hero} aria-labelledby="landing-title">
          <div className={styles.heroCopy}>
            <span className={styles.kicker}>
              <span className={styles.kickerDot} aria-hidden="true" />
              {t('深度阅读与页边笔记')}
            </span>
            <h1 id="landing-title">{copy('把疑问留在页边，\n把理解连成知识。', 'Stay with the page.\nConnect the ideas.')}</h1>
            <p className={styles.lead}>
              {copy('读课件、问公式、理清概念。在原文旁展开讨论，把每一次读懂，留成有出处、可复习的笔记。', 'Read your course materials. Work through a formula. Follow an idea. Keep the discussion beside the source, and turn understanding into notes you can revisit.')}
            </p>
            <div className={styles.actions}>
              <a className={styles.primaryBtn} href="/login?mode=register">{copy('创建账号，开始阅读', 'Create your reading space')}<ArrowRight size={16} aria-hidden="true" /></a>
              <a className={styles.secondaryBtn} href="/login">{t('进入阅读工作区')}</a>
            </div>
            <ul className={styles.capabilities} aria-label={copy('支持的阅读能力', 'Reading capabilities')}>
              <li><FileText size={14} aria-hidden="true" />PDF &amp; PPTX</li>
              <li><ScanLine size={14} aria-hidden="true" />{copy('图表公式框选', 'Visual selections')}</li>
              <li><Network size={14} aria-hidden="true" />{t('知识蛛网')}</li>
              <li><KeyRound size={14} aria-hidden="true" />{copy('个人 API', 'Your own API')}</li>
            </ul>
          </div>

          <figure className={styles.previewWrap}>
            <div className={styles.previewCard} aria-hidden="true">
              <div className={styles.previewBar}>
                <span className={styles.previewDoc}>
                  <span className={styles.previewBadge}>PDF</span>
                  <span>{copy('采样与混叠 · 第 04 讲.pdf', 'Sampling & aliasing · Lecture 04.pdf')}</span>
                </span>
                <span className={styles.pageCount}>1 / 24</span>
                <span className={styles.modePill}><Focus size={12} />{copy('精读', 'Focus')}</span>
              </div>
              <div className={styles.previewSpread}>
                <div className={styles.previewPage}>
                  <div className={styles.sheetMeta}><span>{copy('信号与系统', 'Signals & systems')}</span><span>{copy('第 04 讲', 'Lecture 04')}</span></div>
                  <h2>{copy('采样与混叠', 'Sampling & aliasing')}</h2>
                  <p className={styles.sheetIntro}>{copy('从连续信号到离散序列，如何保留原始信息？', 'How do we preserve a continuous signal in discrete samples?')}</p>
                  <div className={styles.cropSelection}>
                    <div className={styles.previewFig}>
                      <svg viewBox="0 0 280 128" fill="none" xmlns="http://www.w3.org/2000/svg">
                        {[32, 64, 96].map((y) => <line key={y} x1="20" y1={y} x2="260" y2={y} className={styles.plotGrid} />)}
                        <path d="M20 16V108M20 64H268" stroke="currentColor" strokeWidth="1" />
                        <path d={waveform} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                        {samples.map((x) => <g key={x} className={styles.plotSample}>
                          <line x1={x} y1="64" x2={x} y2={signalY(x)} stroke="currentColor" strokeWidth="1.2" />
                          <circle cx={x} cy={signalY(x)} r="2.5" fill="currentColor" />
                        </g>)}
                      </svg>
                    </div>
                    <div className={styles.figureLegend}><span><i />{copy('连续信号', 'Signal')}</span><span><i />{copy('离散采样', 'Samples')}</span></div>
                    <div className={styles.cropToolbar}><span><MessageSquare size={12} />{copy('推导公式', 'Explain')}</span><span><NotebookPen size={12} />{copy('存入笔记', 'Save note')}</span></div>
                  </div>
                  <div className={styles.theorem}>
                    <strong>{copy('奈奎斯特采样准则', 'Nyquist criterion')}</strong>
                    <p>{copy('采样频率应至少达到信号最高频率的两倍。', 'Sample at least twice the highest frequency in the signal.')}</p>
                    <code>f_s &gt;= 2 f_max</code>
                  </div>
                  <div className={styles.previewLines}>
                    <span className={styles.textLine} />
                    <span className={`${styles.textLine} ${styles.textLineAccent}`} />
                    <span className={styles.textLine} />
                  </div>
                  <div className={styles.sheetFooter}><span>{copy('采样定理', 'Sampling theorem')}</span><span>01</span></div>
                </div>
                <div className={styles.previewMargin}>
                  <div className={styles.marginHeader}><span><MessageSquare size={14} />{copy('页边讨论', 'In the margin')}</span><span>01</span></div>
                  <div className={styles.marginNote}>
                    <span className={styles.marginLabel}>{copy('原文 · 第 1 页', 'Source · Page 1')}</span>
                    <span className={styles.marginText}>{copy('“采样频率应至少达到信号最高频率的两倍。”', '“Sample at least twice the highest frequency in the signal.”')}</span>
                  </div>
                  <p className={styles.previewQuestion}>{copy('为什么至少需要两倍？', 'Why at least twice?')}</p>
                  <div className={styles.explanation}>
                    <span className={styles.answerLabel}><BookOpen size={14} />{copy('页边解释', 'Pagewise explains')}</span>
                    <p>{copy('可以从频谱的角度理解：', 'Think of it in the frequency domain:')}</p>
                    <p><strong>{copy('采样会复制频谱。', 'Sampling repeats the spectrum. ')}</strong>{copy('相邻副本间隔恰好为 f_s。', 'Copies sit spaced by f_s.')}</p>
                    <p><strong>{copy('间隔太小会重叠。', 'Too close, and they overlap. ')}</strong>{copy('高频折叠进低频，产生混叠。', 'High frequencies fold into low ones.')}</p>
                    <code>f_s &gt;= 2 f_max</code>
                    <p className={styles.mathNote}>{copy('这是理论下限；实际采样通常留出余量。', 'This is the theoretical limit; in practice, leave some headroom.')}</p>
                  </div>
                  <div className={styles.marginLink}>
                    <span className={styles.marginLinkLabel}><Network size={14} />{t('知识蛛网')}</span>
                    <div className={styles.linkedConcepts}><span>{copy('傅里叶频谱', 'Fourier spectrum')}</span><span className={styles.conceptConnector} /><span>{copy('奈奎斯特准则', 'Nyquist criterion')}</span></div>
                  </div>
                  <div className={styles.savedNote}><Check size={12} />{copy('笔记保留原页出处', 'Notes keep their source')}</div>
                </div>
              </div>
            </div>
            <figcaption className={styles.previewCaption}>{copy('阅读工作区示意。框选第 1 页的采样图，在页边提问为什么采样频率至少要达到信号最高频率的两倍。解释说明频谱重叠会导致混叠，并存为保留原页链接的笔记。', 'Workspace preview. A reader selects the sampling chart on page 1 and asks in the margin why the sampling rate must be at least twice the highest signal frequency. The answer explains how overlapping spectra cause aliasing and is saved as a note linked to page 1.')}</figcaption>
          </figure>
        </section>

        <section id="workflow" className={styles.workflow} aria-labelledby="workflow-title">
          <div className={styles.sectionHeading}>
            <div><p className={styles.sectionEyebrow}>{copy('从读到懂，再到记住', 'Read. Understand. Revisit.')}</p><h2 id="workflow-title">{copy('让每一次阅读，都有下文。', 'Give every reading a next step.')}</h2></div>
            <p>{copy('一条连贯的学习路径，让资料、疑问与笔记不再散落各处。', 'One continuous learning loop, with your sources, questions, and notes in reach.')}</p>
          </div>
          <ol className={styles.steps}>
            {steps.map(({ icon: Icon, title, text }, index) => (
              <li className={styles.stepCard} key={title}>
                <div className={styles.stepTop}><span className={styles.stepNumber}>0{index + 1}</span><Icon size={20} aria-hidden="true" />{index < 2 && <ArrowRight className={styles.stepArrow} size={16} aria-hidden="true" />}</div>
                <h3>{title}</h3><p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className={styles.featureSection} aria-label={t('核心功能')} aria-labelledby="features-title">
          <div className={styles.sectionHeading}>
            <div><p className={styles.sectionEyebrow}>{copy('为深入学习而设计', 'Made for deeper study')}</p><h2 id="features-title">{copy('每一处细节，都围绕理解。', 'Room for the work of understanding.')}</h2></div>
            <a className={styles.sectionAction} href="/login?mode=register">{copy('开始你的第一篇阅读', 'Start your first reading')}<ArrowRight size={16} aria-hidden="true" /></a>
          </div>
          <div className={styles.features}>
            {features.map(({ icon: Icon, title, text }) => (
              <article className={styles.featureCard} key={title}>
                <span className={styles.featureIcon}><Icon size={20} aria-hidden="true" /></span>
                <h3>{title}</h3><p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.closing} aria-labelledby="closing-title">
          <span className={styles.closingMark}><BookOpen size={24} aria-hidden="true" /></span>
          <div><h2 id="closing-title">{copy('下一页，从一个好问题开始。', 'The next page starts with a good question.')}</h2><p>{copy('带上你的课件，把思考留在页边。', 'Bring your course materials. Make room for your thoughts.')}</p></div>
          <a className={styles.primaryBtn} href="/login?mode=register">{t('创建账号')}<ArrowRight size={16} aria-hidden="true" /></a>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>{t('页边 Pagewise · 独立学习阅读器')}</span>
        <div className={styles.footerLinks}>
          <a href="#workflow">{copy('学习流程', 'Learning workflow')}<ArrowDown size={12} aria-hidden="true" /></a>
          <a href="/login">{t('登录')}</a>
          <a href="/login?mode=register">{t('注册')}</a>
        </div>
      </footer>
    </div>
  );
}
