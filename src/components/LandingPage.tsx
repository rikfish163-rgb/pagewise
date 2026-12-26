'use client';

import {
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  FileText,
  GitBranch,
  KeyRound,
  Layers,
  MessageSquare,
  Moon,
  Network,
  NotebookPen,
  RotateCw,
  ScanLine,
  Sparkles,
} from 'lucide-react';
import { AnimatePresence, m, useReducedMotion, useScroll, useSpring } from 'motion/react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { SPRING_GENTLE, SPRING_SNAPPY, resolveMotionTransition } from '../lib/motion-tokens';
import AmbientDustCanvas from './AmbientDustCanvas';
import LanguageSwitcher from './LanguageSwitcher';
import { useLocale } from './LocaleProvider';
import LumenRing from './LumenRing';
import MotionProvider from './MotionProvider';
import PagewiseLogo from './PagewiseLogo';
import PointerSpotlight from './PointerSpotlight';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import styles from './landing-page.module.css';

// The sample stems and continuous signal share the same coordinates.
const signalY = (x: number) => 72 - 38 * Math.sin((x - 20) * Math.PI / 68);
const waveform = Array.from({ length: 273 }, (_, i) => `${i === 0 ? 'M' : 'L'}${i + 20} ${signalY(i + 20).toFixed(2)}`).join(' ');
const samples = Array.from({ length: 17 }, (_, i) => 20 + i * 17);

export type DemoPromptId = 'spectrum' | 'boundary' | 'filter';
export type DemoRegion = 'chart' | 'theorem';

export const LANDING_DEMO_SCENARIOS: ReadonlyArray<{
  id: DemoPromptId;
  region: DemoRegion;
  conceptZh: string;
  conceptEn: string;
  questionZh: string;
  questionEn: string;
  leadZh: string;
  leadEn: string;
  detailZh: string;
  detailEn: string;
  sourceZh: string;
  sourceEn: string;
}> = [
  {
    id: 'spectrum',
    region: 'chart',
    conceptZh: '傅里叶频谱',
    conceptEn: 'Fourier spectrum',
    questionZh: '为什么采样频率至少要翻倍？',
    questionEn: 'Why sample at least twice as fast?',
    leadZh: '采样会周期性复制原信号的频谱。',
    leadEn: 'Sampling repeats the signal spectrum periodically.',
    detailZh: '相邻频谱副本相隔一个采样频率 fs；若间隔小于 2fmax，高频副本就会重叠进低频区，形成不可逆混叠。',
    detailEn: 'Adjacent copies are spaced by fs. If fs drops below 2fmax, copies overlap and high frequencies fold into lower ones.',
    sourceZh: '图表选区 · 第 1 页',
    sourceEn: 'Chart selection · Page 1',
  },
  {
    id: 'boundary',
    region: 'theorem',
    conceptZh: '奈奎斯特准则',
    conceptEn: 'Nyquist criterion',
    questionZh: '刚好等于 2fmax 还会混叠吗？',
    questionEn: 'Can aliasing still happen at exactly 2fmax?',
    leadZh: '一般带限信号要求严格大于 2fmax。',
    leadEn: 'General band-limited signals need strictly greater than 2fmax.',
    detailZh: '例如正弦波在刚好 2fmax 采样时，若采样点全落在过零点，读到的全是 0，无法还原原信号振幅。',
    detailEn: 'At exactly 2fmax, a sinusoid sampled at its zero crossings yields all zeros and loses its original amplitude.',
    sourceZh: '定理定义 · 第 1 页',
    sourceEn: 'Theorem box · Page 1',
  },
  {
    id: 'filter',
    region: 'chart',
    conceptZh: '混叠与低通滤波',
    conceptEn: 'Aliasing & low-pass filter',
    questionZh: '发生混叠后还能用滤波器还原吗？',
    questionEn: 'Can a filter undo aliasing afterwards?',
    leadZh: '一旦混叠发生，事后低通滤波也无法还原。',
    leadEn: 'Once aliasing occurs, post-sampling filtering cannot undo it.',
    detailZh: '折叠进低频区的虚假分量与真实低频已混在一起；必须在采样前先加抗混叠低通滤波器限制最高频率。',
    detailEn: 'Folded frequencies mix permanently with true baseband components; an anti-aliasing filter must run before sampling.',
    sourceZh: '图表选区 · 第 1 页',
    sourceEn: 'Chart selection · Page 1',
  },
];

function matchDemoScenario(input: string): DemoPromptId {
  const lower = input.toLowerCase();
  if (/滤|filter|恢复|还原|undo/.test(lower)) return 'filter';
  if (/等于|刚好|边界|2f|exact|boundary|equal/.test(lower)) return 'boundary';
  return 'spectrum';
}

function ScrollProgressHairline({ visible }: { visible: boolean }) {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 300,
    damping: 34,
    restDelta: 0.001,
  });

  return (
    <m.span
      className={styles.scrollProgress}
      aria-hidden="true"
      data-visible={visible ? 'true' : 'false'}
      style={{ scaleX, transformOrigin: '0% 50%' }}
    />
  );
}

function LandingPageContent() {
  const { locale, t } = useLocale();
  const copy = (zh: string, en: string) => (locale === 'en' ? en : zh);
  const reduced = Boolean(useReducedMotion());
  const [scrolled, setScrolled] = useState(false);
  const [heroVideoReady, setHeroVideoReady] = useState(false);
  const [allowMotion, setAllowMotion] = useState(false);
  const [activePromptId, setActivePromptId] = useState<DemoPromptId>('spectrum');
  const [customQuestion, setCustomQuestion] = useState('');
  const [submittedCustomQuestion, setSubmittedCustomQuestion] = useState('');
  const [demoNoteSaved, setDemoNoteSaved] = useState(false);
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [flashcardRating, setFlashcardRating] = useState<'forgot' | 'recalled' | null>(null);
  const lensGroupId = useId();
  const heroRef = useRef<HTMLElement>(null);
  const theaterRef = useRef<HTMLButtonElement>(null);
  const activeScenario = LANDING_DEMO_SCENARIOS.find(item => item.id === activePromptId) ?? LANDING_DEMO_SCENARIOS[0];
  const activeRegion = activeScenario.region;
  const gallerySpring = resolveMotionTransition(SPRING_GENTLE, reduced);
  const answerSpring = resolveMotionTransition(SPRING_SNAPPY, reduced);
  const sectionLiftProps = {
    initial: { opacity: 0, y: 34, scale: 0.982 },
    whileInView: { opacity: 1, y: 0, scale: 1 },
    viewport: { once: true, amount: 0.14 },
    transition: gallerySpring,
  };

  const handleTheaterMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!allowMotion || reduced || event.pointerType !== 'mouse') return;
    const node = theaterRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (event.clientX - rect.left) / rect.width;
    const ny = (event.clientY - rect.top) / rect.height;
    node.style.setProperty('--tilt-x', `${(-(ny - 0.5) * 14).toFixed(2)}deg`);
    node.style.setProperty('--tilt-y', `${((nx - 0.5) * 15).toFixed(2)}deg`);
    node.style.setProperty('--sheen-x', `${(nx * 100).toFixed(1)}%`);
    node.style.setProperty('--sheen-y', `${(ny * 100).toFixed(1)}%`);
    node.style.setProperty('--sheen-opacity', '1');
  };

  const handleTheaterLeave = () => {
    const node = theaterRef.current;
    if (!node) return;
    node.style.setProperty('--tilt-x', '0deg');
    node.style.setProperty('--tilt-y', '0deg');
    node.style.setProperty('--sheen-opacity', '0');
  };

  const scrollToPreview = () => {
    const target = document.getElementById('preview');
    if (target) {
      target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => setAllowMotion(!media.matches);
    syncMotion();
    media.addEventListener('change', syncMotion);

    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 28);
      if (heroRef.current && !media.matches) {
        const clamped = Math.min(y, 900);
        heroRef.current.style.setProperty('--scroll-shift', `${(clamped * 0.08).toFixed(1)}px`);
      }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      media.removeEventListener('change', syncMotion);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    if (!allowMotion) return;
    const fine = window.matchMedia('(pointer: fine)');
    if (!fine.matches) return;
    const hero = heroRef.current;
    if (!hero) return;
    let raf = 0;
    let targetX = 0;
    let targetY = 0;
    const apply = () => {
      raf = 0;
      hero.style.setProperty('--px', `${targetX.toFixed(2)}px`);
      hero.style.setProperty('--py', `${targetY.toFixed(2)}px`);
    };
    const onMove = (event: PointerEvent) => {
      const rect = hero.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;
      targetX = nx * -16;
      targetY = ny * -10;
      if (!raf) raf = window.requestAnimationFrame(apply);
    };
    const onLeave = () => {
      targetX = 0;
      targetY = 0;
      if (!raf) raf = window.requestAnimationFrame(apply);
    };
    hero.addEventListener('pointermove', onMove, { passive: true });
    hero.addEventListener('pointerleave', onLeave, { passive: true });
    return () => {
      hero.removeEventListener('pointermove', onMove);
      hero.removeEventListener('pointerleave', onLeave);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [allowMotion]);

  const steps = [
    { icon: FileText, title: copy('导入资料', 'Bring your course materials'), text: copy('把 PDF 和 PPTX 放进课程项目，拖入即开，无需等待。', 'Collect PDFs and PPTX slides in a course project and open them immediately.') },
    { icon: ScanLine, title: copy('在原文旁提问', 'Ask beside the source'), text: copy('选中文字、图表或公式，带着原文上下文就地追问。', 'Select a passage, chart, or formula and ask about it in context.') },
    { icon: Network, title: copy('连起笔记与概念', 'Connect your notes'), text: copy('保存解释、串联概念，复习时从笔记一键回到原页。', 'Save explanations, connect concepts, and return to the original page as you review.') },
  ];

  const features = [
    { icon: ScanLine, title: copy('图表与公式框选', 'Visual selections'), text: copy('框选一张图或一道公式，直接围绕选区展开讨论。', 'Select a chart or formula and start a discussion with the exact region in view.') },
    { icon: Network, title: copy('知识网络', 'Knowledge Network'), text: copy('把跨页、跨资料的概念连起来，看清一门课的脉络。', 'Link concepts across pages and documents to see how a course fits together.') },
    { icon: NotebookPen, title: copy('可溯源笔记', 'Notes grounded in sources'), text: copy('每条笔记都能保留原文出处，随时跳回对应页面。', 'Keep page references with your notes so you can jump back to the source.') },
    { icon: GitBranch, title: copy('项目记忆与复习', 'Course memory and review'), text: copy('按课程保留讨论与学习记录，复习时回看薄弱点。', 'Keep discussions and learning history by course and revisit weak spots when you review.') },
    { icon: KeyRound, title: copy('模型切换与个人 API', 'Model choice and your own API'), text: copy('按问题切换模型，也可以接入自己的 API。', 'Choose a model for each question or connect your own API.') },
    { icon: Moon, title: copy('明暗阅读主题', 'Light and dark reading'), text: copy('支持柔和石膏、纯白与纯黑 OLED 画布，专注眼前资料。', 'Choose soft gallery stone, pure white, or pure black OLED to keep every page clear.') },
  ];

  return (
    <div className={styles.shell}>
      <header className={styles.header} data-scrolled={scrolled ? 'true' : 'false'}>
        <div className={styles.headerInner}>
          <Link className={styles.brand} href="/" prefetch={false} aria-label={t('页边首页')}>
            <span className={styles.brandMark} aria-hidden="true"><PagewiseLogo size={18} /></span>
            <span>{t('页边')}{locale === 'zh-CN' && <span className={styles.brandEnglish}>Pagewise</span>}</span>
          </Link>
          <nav className={styles.nav} aria-label={t('页边导航')}>
            <a className={`${styles.navLink} ${styles.sectionLink}`} href="#preview">{copy('工作区', 'Workspace')}</a>
            <a className={`${styles.navLink} ${styles.sectionLink}`} href="#workflow">{copy('使用流程', 'Workflow')}</a>
            <a className={`${styles.navLink} ${styles.sectionLink}`} href="#features">{copy('产品能力', 'Features')}</a>
            <LanguageSwitcher compact />
            <a className={styles.navLink} href="/login">{t('登录')}</a>
            <a className={styles.navCta} href="/login?mode=register">{copy('注册', 'Sign up')}</a>
          </nav>
        </div>
        {allowMotion && !reduced && <ScrollProgressHairline visible={scrolled} />}
      </header>

      <main className={styles.main}>
        <section ref={heroRef} className={styles.heroStage} aria-labelledby="landing-title">
          <div className={styles.heroMedia} aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element -- Static full-bleed art-directed poster */}
            <img
              className={styles.heroStill}
              src="/art/hero-gallery.webp"
              width={1920}
              height={1080}
              alt=""
              fetchPriority="high"
            />
            {allowMotion && (
              <video
                className={`${styles.heroVideo} ${heroVideoReady ? styles.heroVideoReady : ''}`}
                src="/art/hero-study-loop.mp4"
                poster="/art/hero-gallery.webp"
                autoPlay
                loop
                muted
                playsInline
                preload="metadata"
                onCanPlay={() => setHeroVideoReady(true)}
                onError={() => setHeroVideoReady(false)}
              />
            )}
            <div className={styles.heroVeil} />
            <div className={styles.heroLumenHaze}>
              <span className={styles.heroHazeWarm} />
              <span className={styles.heroHazeCool} />
              <span className={styles.heroHazeAurora} />
            </div>
            <div className={styles.heroOpticalGrid} />
          </div>

          <div className={styles.heroInner}>
            <div className={styles.heroCopy}>
              <span className={styles.heroEyebrow}>
                <Sparkles size={13} aria-hidden="true" />
                <span>{copy('微光书斋 · 原文旁追问与无感记忆', 'Luminous Atelier · Margin thinking & effortless recall')}</span>
              </span>
              <h1 id="landing-title">
                <span>{copy('深入阅读。', 'Read closely.')}</span>
                <span>{copy('在页边思考。', 'Think in the margins.')}</span>
              </h1>
              <p className={styles.lead}>
                {copy('把讲义放进来，在原文旁追问，遗忘节奏与复习排期交给系统全接管。', 'Drop in your course materials, ask beside the source, and let Pagewise take over memory and review.')}
              </p>
              <div className={styles.actions}>
                <a className={styles.primaryBtn} href="/login?mode=register">
                  <span>{copy('开始阅读', 'Start reading')}</span>
                  <ArrowRight size={15} className={styles.ctaArrow} aria-hidden="true" />
                </a>
                <a className={styles.secondaryBtn} href="/login">{copy('打开工作区', 'Open workspace')}</a>
              </div>
            </div>

            <button
              ref={theaterRef}
              type="button"
              className={styles.heroLiveStage}
              data-hero-stage="live-theater"
              aria-label={copy('预览页边工作区并滚动至 30 秒互动体验', 'Preview Pagewise workspace and jump to interactive demo')}
              onClick={scrollToPreview}
              onPointerMove={handleTheaterMove}
              onPointerLeave={handleTheaterLeave}
            >
              <div className={styles.heroTheaterWindow}>
                <span className={styles.heroTheaterSheen} aria-hidden="true" />
                <div className={styles.heroTheaterBar}>
                  <span className={styles.heroTheaterDoc}>
                    <FileText size={12} aria-hidden="true" />
                    <span>{copy('采样与混叠 · 第 04 讲.pdf', 'Sampling & aliasing · Lecture 04.pdf')}</span>
                  </span>
                  <span className={styles.heroTheaterLivePill}>P.01</span>
                </div>
                <div className={styles.heroTheaterBody}>
                  <div className={styles.heroMiniPaper}>
                    <div className={styles.heroMiniPaperMeta}>
                      <span>{copy('信号与系统', 'Signals')}</span>
                      <span>04</span>
                    </div>
                    <div className={styles.heroMiniFormulaRow}>
                      <span className={styles.heroHighlightSweep}>
                        f<sub>s</sub> &gt; 2f<sub>max</sub>
                      </span>
                    </div>
                    <svg className={styles.heroMiniWave} viewBox="0 0 180 46" fill="none" aria-hidden="true">
                      <path d="M8 24 H172" stroke="#dce4f0" strokeWidth="1" />
                      <path d="M10 24 Q 32 4, 54 24 T 98 24 T 142 24 T 170 18" stroke="#141416" strokeWidth="1.5" strokeLinecap="round" />
                      {[20, 42, 64, 86, 108, 130, 152].map((x, idx) => (
                        <m.circle
                          key={x}
                          cx={x}
                          cy={Number((24 - Math.sin((x - 10) * Math.PI / 44) * 14).toFixed(2))}
                          r="2.2"
                          fill="#1c54b2"
                          animate={allowMotion && !reduced ? { r: [2.1, 3.4, 2.1], opacity: [0.7, 1, 0.7] } : undefined}
                          transition={allowMotion && !reduced ? { duration: 2.4, delay: idx * 0.22, repeat: Infinity, ease: 'easeInOut' } : undefined}
                        />
                      ))}
                    </svg>
                  </div>
                  <div className={styles.heroMiniMargin}>
                    <span className={`pw-light-rail ${styles.heroMiniRail}`} aria-hidden="true" />
                    <div className={styles.heroMiniMarginText}>
                      <span className={styles.heroMiniMarginTag}>
                        <PagewiseLogo size={13} />
                        <span>Pagewise</span>
                      </span>
                      <p>{copy('采样频率须严格高于最高频率两倍，频谱副本才不会混叠。', 'Sample strictly above 2fmax so spectral copies never overlap.')}</p>
                      <span className={styles.heroMiniSourceChip}>{copy('溯源 · 第 1 页', 'Source · P.01')}</span>
                    </div>
                  </div>
                </div>
              </div>

              <m.div
                className={`${styles.heroReviewBadge} pw-glass-2`}
                animate={allowMotion && !reduced ? { y: [0, -6, 0] } : undefined}
                transition={allowMotion && !reduced ? { duration: 4.2, repeat: Infinity, ease: 'easeInOut' } : undefined}
              >
                <LumenRing
                  size={36}
                  state="due_retain"
                  progress={0.74}
                  label="3m"
                  ariaLabel={copy('今日心流 3 分钟', '3-minute flow')}
                />
                <div className={styles.heroReviewMeta}>
                  <strong>{copy('3 天后自动复测', 'Auto-retest in 3d')}</strong>
                  <span>{copy('点击体验 30 秒互动工作区', 'Try 30s interactive preview')}</span>
                </div>
              </m.div>
            </button>
          </div>
        </section>

        <section className={styles.editorialBand} aria-labelledby="editorial-margin-title">
          <m.div className={styles.editorialGrid} {...sectionLiftProps}>
            <m.figure
              className={styles.artFrame}
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.995 }}
              transition={gallerySpring}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- Pre-sized editorial WebP */}
              <img src="/art/editorial-macro.webp" width={1600} height={900} alt="" />
            </m.figure>
            <div className={styles.editorialCopy}>
              <h2 id="editorial-margin-title">{copy('在原文旁追问，而不是离开页面。', 'Ask beside the page, never away from it.')}</h2>
              <p>{copy('翻看复杂的推导与波形图时，不必来回切换聊天窗口。直接划选一段定义或框选一张图表，讨论就留在这一页的页边。', 'Complex proofs and diagrams lose meaning once copied out of context. Select a passage or crop a figure directly on the sheet and keep the answer anchored to that exact page.')}</p>
              <a className={styles.editorialLink} href="#preview">{copy('查看阅读工作区', 'Inspect the reading workspace')}</a>
            </div>
          </m.div>
        </section>

        <section id="preview" className={styles.showcaseBand} aria-labelledby="showcase-title">
          <m.div className={styles.showcaseInner} {...sectionLiftProps}>
            <div className={styles.showcaseHeading}>
              <h2 id="showcase-title">{copy('一面讲义，一面思考。', 'The source on the left. Understanding on the right.')}</h2>
              <p>{copy('30 秒互动试玩：点击左侧图表或定理、切换下方预设追问，并翻转一张示例闪卡体验复习闭环。', '30-second interactive preview: click a figure or theorem on the left, switch follow-up prompts, and flip a sample recall card.')}</p>
            </div>

            <figure className={styles.previewWrap}>
              <div
                className={styles.previewCard}
                role="region"
                aria-label={copy('30 秒交互式学习微演示', '30-second interactive study demo')}
                data-demo-isolated="true"
              >
                <PointerSpotlight />
                <div className={styles.previewBar}>
                  <span className={styles.previewDoc}>
                    <FileText size={13} aria-hidden="true" />
                    <span>{copy('采样与混叠 · 第 04 讲.pdf', 'Sampling & aliasing · Lecture 04.pdf')}</span>
                  </span>
                  <span className={styles.demoIsolationBadge}>
                    {copy('演示数据 · 与真实记忆隔离', 'Demo data · Isolated from real memory')}
                  </span>
                </div>
                <div className={styles.previewSpread}>
                  <div className={styles.previewReader}>
                    <div className={styles.previewPage}>
                      <div className={styles.sheetMeta}><span>{copy('信号与系统', 'Signals & systems')}</span><span>{copy('第 04 讲', 'Lecture 04')}</span></div>
                      <h3>{copy('采样与混叠', 'Sampling & aliasing')}</h3>
                      <p className={styles.sheetIntro}>{copy('点击下方图表或定理区域，查看页边联动讲解。', 'Click the waveform or theorem below to link with margin explanations.')}</p>
                      <div className={styles.cropSelection} data-highlighted={activeRegion === 'chart' ? 'true' : 'false'}>
                        <button
                          type="button"
                          className={styles.demoHotspot}
                          aria-pressed={activeRegion === 'chart'}
                          aria-label={copy('聚焦波形采样图并查看频谱解释', 'Focus sampling figure and view spectrum explanation')}
                          onClick={() => {
                            setSubmittedCustomQuestion('');
                            setActivePromptId('spectrum');
                          }}
                        >
                          <div className={styles.previewFig}>
                            <svg viewBox="0 0 320 137" fill="none" aria-hidden="true">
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
                        </button>
                        <div className={styles.cropToolbar}>
                          <button
                            type="button"
                            className={styles.cropToolbarBtn}
                            onClick={() => {
                              setSubmittedCustomQuestion('');
                              setActivePromptId('spectrum');
                            }}
                          >
                            <MessageSquare size={12} aria-hidden="true" />
                            {copy('解释频谱', 'Explain spectrum')}
                          </button>
                          <button
                            type="button"
                            className={styles.cropToolbarBtn}
                            aria-pressed={demoNoteSaved}
                            onClick={() => setDemoNoteSaved(value => !value)}
                          >
                            <NotebookPen size={12} aria-hidden="true" />
                            {demoNoteSaved ? copy('已模拟存入演示笔记', 'Saved in demo') : copy('存入笔记', 'Save note')}
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={styles.theoremButton}
                        data-highlighted={activeRegion === 'theorem' ? 'true' : 'false'}
                        aria-pressed={activeRegion === 'theorem'}
                        onClick={() => {
                          setSubmittedCustomQuestion('');
                          setActivePromptId('boundary');
                        }}
                      >
                        <span className={styles.theorem}>
                          <strong>{copy('奈奎斯特采样准则', 'Nyquist criterion')}</strong>
                          <span>{copy('采样频率应严格高于信号最高频率的两倍。', 'Sample strictly above twice the highest frequency in the signal.')}</span>
                          <span className={styles.formula}>f<sub>s</sub> &gt; 2f<sub>max</sub></span>
                        </span>
                      </button>
                      {demoNoteSaved && (
                        <p className={styles.demoNoteToast} role="status">
                          <CheckCircle2 size={13} aria-hidden="true" />
                          {copy('已锚定第 1 页来源', 'Anchored to page 1')}
                        </p>
                      )}
                      <div className={styles.sheetFooter}><span>{copy('采样定理', 'Sampling theorem')}</span><span>01</span></div>
                    </div>
                  </div>

                  <div className={styles.previewMargin}>
                    <div className={styles.marginHeader}>
                      <span><MessageSquare size={13} aria-hidden="true" />{copy('页边讨论 · 互动体验', 'Margin discussion · Interactive')}</span>
                      <span>{copy('第 1 页', 'Page 1')}</span>
                    </div>
                    <div className={styles.marginBody}>
                      <SpringLayoutGroup id={lensGroupId}>
                        <div className={styles.conceptLensRail} role="group" aria-label={copy('概念透镜与预设追问', 'Concept lens and sample prompts')}>
                          {LANDING_DEMO_SCENARIOS.map(scenario => {
                            const selected = activePromptId === scenario.id && !submittedCustomQuestion;
                            return (
                              <button
                                key={scenario.id}
                                type="button"
                                className={styles.conceptLensBtn}
                                aria-pressed={selected}
                                onClick={() => {
                                  setSubmittedCustomQuestion('');
                                  setActivePromptId(scenario.id);
                                }}
                              >
                                {selected && <SpringPill layoutId={`${lensGroupId}-pill`} className={styles.conceptLensPill} />}
                                <span className={styles.conceptLensInner}>
                                  <strong>{copy(scenario.conceptZh, scenario.conceptEn)}</strong>
                                  <span className={styles.conceptLensQuestion}>{copy(scenario.questionZh, scenario.questionEn)}</span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </SpringLayoutGroup>

                      <p className={styles.previewQuestion}>
                        {submittedCustomQuestion || copy(activeScenario.questionZh, activeScenario.questionEn)}
                      </p>
                      <div className={styles.explanationWrap} aria-live="polite">
                        <AnimatePresence initial={false} mode="wait">
                          <m.div
                            key={submittedCustomQuestion ? `custom-${activeScenario.id}-${submittedCustomQuestion}` : activeScenario.id}
                            className={styles.explanation}
                            initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                            transition={answerSpring}
                          >
                            <div className={styles.explanationHeader}>
                              <span className={styles.answerLabel}><PagewiseLogo size={16} />Pagewise</span>
                              <span className={styles.explanationSourceChip}>
                                [P.01] · {copy(activeScenario.sourceZh, activeScenario.sourceEn)}
                              </span>
                            </div>
                            <p>
                              <strong>{copy(activeScenario.leadZh, activeScenario.leadEn)}</strong>{' '}
                              {copy(activeScenario.detailZh, activeScenario.detailEn)}
                            </p>
                          </m.div>
                        </AnimatePresence>
                      </div>

                      <div className={styles.demoFlashcard} data-flipped={flashcardFlipped ? 'true' : 'false'}>
                        <div className={styles.demoFlashcardHead}>
                          <span className={styles.demoFlashcardTitle}>
                            <Layers size={13} aria-hidden="true" />
                            {copy('示例主动回忆闪卡', 'Sample recall flashcard')}
                          </span>
                          <button
                            type="button"
                            className={styles.demoFlipBtn}
                            aria-pressed={flashcardFlipped}
                            onClick={() => setFlashcardFlipped(value => !value)}
                          >
                            <RotateCw size={12} aria-hidden="true" />
                            {flashcardFlipped ? copy('看题面', 'Show prompt') : copy('翻转看解析', 'Flip card')}
                          </button>
                        </div>
                        <div className={styles.demoFlipStage}>
                          <div className={styles.demoFlipInner} data-flipped={flashcardFlipped ? 'true' : 'false'}>
                            <div className={styles.demoFlipFace} aria-hidden={flashcardFlipped}>
                              <p className={styles.demoFlashcardBody}>
                                {copy('若信号最高频率为 4 kHz，以 6 kHz 采样会出现什么现象？', 'If a signal peaks at 4 kHz and is sampled at 6 kHz, what happens?')}
                              </p>
                            </div>
                            <div className={`${styles.demoFlipFace} ${styles.demoFlipBack}`} aria-hidden={!flashcardFlipped}>
                              <div className={styles.demoFlashcardAnswer}>
                                <p>
                                  {copy('会发生频谱混叠：4 kHz 会折叠成 |6 − 4| = 2 kHz 的虚假低频，且无法靠事后低通滤波恢复。（依据：第 1 页 · 奈奎斯特准则）', 'Aliasing occurs: 4 kHz folds into a false |6 − 4| = 2 kHz tone that post-filtering cannot remove. (Source: Page 1 · Nyquist criterion)')}
                                </p>
                                <div className={styles.demoRatingRow}>
                                  <button
                                    type="button"
                                    className={styles.demoRatingBtn}
                                    aria-pressed={flashcardRating === 'forgot'}
                                    tabIndex={flashcardFlipped ? 0 : -1}
                                    onClick={() => setFlashcardRating('forgot')}
                                  >
                                    {copy('还没稳', 'Still shaky')}
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.demoRatingBtn}
                                    aria-pressed={flashcardRating === 'recalled'}
                                    tabIndex={flashcardFlipped ? 0 : -1}
                                    onClick={() => setFlashcardRating('recalled')}
                                  >
                                    {copy('拿下了', 'Got it')}
                                  </button>
                                </div>
                                {flashcardRating && (
                                  <div
                                    className={styles.demoRatingNote}
                                    data-rating={flashcardRating}
                                    role="status"
                                  >
                                    <div className={styles.demoScheduleTrack} aria-hidden="true">
                                      <span className={styles.demoScheduleNode}>{copy('今日', 'Today')}</span>
                                      <span className={styles.demoScheduleLine}>
                                        <span className={styles.demoScheduleBeam} />
                                      </span>
                                      <span className={styles.demoScheduleTarget}>
                                        {flashcardRating === 'forgot'
                                          ? copy('10 分钟后复测', '10m retry')
                                          : copy('3 天后自动复测', '3d auto-retest')}
                                      </span>
                                    </div>
                                    <p>
                                      {flashcardRating === 'forgot'
                                        ? copy('已排入 10 分钟后复测', 'Scheduled for a 10-minute retry')
                                        : copy('已掌握 · 3 天后自动复测', 'Mastered · Auto-retest in 3 days')}
                                    </p>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>

                      <form
                        className={styles.composer}
                        onSubmit={event => {
                          event.preventDefault();
                          const trimmed = customQuestion.trim();
                          if (!trimmed) return;
                          setSubmittedCustomQuestion(trimmed);
                          setActivePromptId(matchDemoScenario(trimmed));
                          setCustomQuestion('');
                        }}
                      >
                        <span className={styles.composerSource}>
                          <ScanLine size={12} aria-hidden="true" />
                          {copy(activeScenario.sourceZh, activeScenario.sourceEn)}
                        </span>
                        <div className={styles.composerInputRow}>
                          <input
                            type="text"
                            className={styles.composerInput}
                            value={customQuestion}
                            onChange={event => setCustomQuestion(event.target.value)}
                            placeholder={copy('试试问：刚好等于 2fmax 会混叠吗？', 'Try asking: does aliasing happen at 2fmax?')}
                            aria-label={copy('在演示讲义旁输入问题', 'Ask a demo question beside the slide')}
                          />
                          <button
                            type="submit"
                            className={styles.composerSend}
                            aria-label={copy('发送演示问题', 'Send demo question')}
                          >
                            <ArrowUp size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                </div>
              </div>
            </figure>
          </m.div>
        </section>

        <section className={styles.editorialBand} aria-labelledby="editorial-network-title">
          <m.div className={`${styles.editorialGrid} ${styles.editorialReversed}`} {...sectionLiftProps}>
            <div className={styles.editorialCopy}>
              <h2 id="editorial-network-title">{copy('把散落各页的理解，折射成知识网络。', 'Refract scattered pages into one connected network.')}</h2>
              <p>{copy('一门课的概念从不只出现在一页讲义里。页边按课程自动汇总卡点、串联笔记关联，并用主动回忆闪卡帮你把薄弱概念真正读透。', 'Key ideas rarely live on a single slide. Pagewise links notes across lectures, tracks recurring misconceptions by course, and surfaces active-recall cards before exams.')}</p>
              <a className={styles.editorialLink} href="/login?mode=register">{copy('建立你的第一门课', 'Create your first course')}</a>
            </div>
            <m.figure
              className={styles.artFrame}
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.995 }}
              transition={gallerySpring}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- Pre-sized editorial WebP */}
              <img src="/art/editorial-prisms.webp" width={1600} height={900} alt="" />
            </m.figure>
          </m.div>
        </section>

        <div className={styles.structuredBand}>
          <section id="workflow" className={styles.workflow} aria-labelledby="workflow-title">
            <m.div className={styles.sectionHeading} {...sectionLiftProps}>
              <h2 id="workflow-title">{copy('从读到懂，再到复习。', 'From reading to review.')}</h2>
            </m.div>
            <ol className={styles.steps} role="list">
              {steps.map(({ icon: Icon, title, text }, idx) => (
                <m.li
                  className={styles.stepCard}
                  key={title}
                  initial={{ opacity: 0, y: 26 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.18 }}
                  transition={{ ...gallerySpring, delay: idx * 0.09 }}
                  whileHover={allowMotion && !reduced ? { y: -4 } : undefined}
                >
                  <div className={styles.stepTitleRow}>
                    <Icon size={17} strokeWidth={1.75} aria-hidden="true" className={styles.inlineIcon} />
                    <h3>{title}</h3>
                  </div>
                  <p>{text}</p>
                </m.li>
              ))}
            </ol>
          </section>

          <section id="features" className={styles.featureSection} aria-labelledby="features-title">
            <m.div className={styles.sectionHeading} {...sectionLiftProps}>
              <h2 id="features-title">{copy('为深入学习而设计。', 'Built for deeper study.')}</h2>
            </m.div>
            <div className={styles.features}>
              {features.map(({ icon: Icon, title, text }, idx) => (
                <m.article
                  className={styles.featureCard}
                  key={title}
                  initial={{ opacity: 0, y: 28, scale: 0.975 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={{ once: true, amount: 0.14 }}
                  transition={{ ...gallerySpring, delay: (idx % 3) * 0.08 }}
                  whileHover={allowMotion && !reduced ? { y: -5, scale: 1.012 } : undefined}
                >
                  <PointerSpotlight />
                  <div className={styles.featureTitleRow}>
                    <span className={styles.featureIconPedestal} aria-hidden="true">
                      <Icon size={16} strokeWidth={1.75} className={styles.inlineIcon} />
                    </span>
                    <h3>{title}</h3>
                  </div>
                  <p>{text}</p>
                </m.article>
              ))}
            </div>
          </section>

          <section className={styles.closing} aria-labelledby="closing-title">
            <AmbientDustCanvas seed={42} count={44} />
            <div className={styles.closingContent}>
              <h2 id="closing-title">{copy('从下一页开始。', 'Start with the next page.')}</h2>
              <p className={styles.closingSub}>{copy('导入你的第一份讲义，在原文旁建立持久的理解。', 'Bring your first lecture and build understanding right beside the page.')}</p>
              <div className={styles.closingActions}>
                <a className={styles.primaryBtn} href="/login?mode=register">{t('创建账号')}</a>
              </div>
            </div>
            <figure className={styles.closingArt} aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element -- Pre-sized closing gallery vignette */}
              <img src="/art/study-empty.webp" width={1200} height={900} alt="" />
            </figure>
          </section>
        </div>
      </main>

      <footer className={styles.footer}>
        <span>{t('页边 Pagewise · 独立学习阅读器')}</span>
        <div className={styles.footerLinks}>
          <a href="#preview">{copy('工作区', 'Workspace')}</a>
          <a href="#workflow">{copy('学习流程', 'Workflow')}</a>
          <a href="#features">{copy('产品能力', 'Features')}</a>
          <a href="/login">{t('登录')}</a>
          <a href="/login?mode=register">{t('注册')}</a>
        </div>
      </footer>
    </div>
  );
}

export default function LandingPage() {
  return (
    <MotionProvider>
      <LandingPageContent />
    </MotionProvider>
  );
}
