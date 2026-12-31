'use client';

import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Cpu,
  FileText,
  Layers,
  MessageSquare,
  NotebookPen,
  RotateCw,
  ScanLine,
} from 'lucide-react';
import { AnimatePresence, m, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { EASE_GALLERY, SPRING_GENTLE, resolveMotionTransition } from '../lib/motion-tokens';
import LanguageSwitcher from './LanguageSwitcher';
import { useLocale } from './LocaleProvider';
import LumenRing from './LumenRing';
import MotionProvider from './MotionProvider';
import PagewiseLogo from './PagewiseLogo';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import styles from './landing-page.module.css';

// The sample stems and continuous signal share the same coordinates.
const signalY = (x: number) => 72 - 38 * Math.sin((x - 20) * Math.PI / 68);
const waveform = Array.from({ length: 273 }, (_, i) => `${i === 0 ? 'M' : 'L'}${i + 20} ${signalY(i + 20).toFixed(2)}`).join(' ');
const samples = Array.from({ length: 17 }, (_, i) => 20 + i * 17);

const heroSampleY = (x: number) => 25 - 14 * Math.sin((x - 8) * Math.PI / 44);
const heroWavePath = Array.from(
  { length: 159 },
  (_, i) => `${i === 0 ? 'M' : 'L'}${i + 8} ${heroSampleY(i + 8).toFixed(2)}`,
).join(' ');

const EASE_EXIT = [0.4, 0, 1, 1] as const;

type LandingChapter = 'preview' | 'workflow' | 'features';
const LANDING_CHAPTERS: readonly LandingChapter[] = ['preview', 'workflow', 'features'];

function handleRovingKeyDown<T extends string>(
  event: React.KeyboardEvent<HTMLButtonElement>,
  items: readonly T[],
  current: T,
  onSelect: (next: T) => void,
) {
  const idx = items.indexOf(current);
  if (idx < 0) return;
  let nextIdx = idx;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    nextIdx = (idx + 1) % items.length;
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    nextIdx = (idx - 1 + items.length) % items.length;
  } else if (event.key === 'Home') {
    nextIdx = 0;
  } else if (event.key === 'End') {
    nextIdx = items.length - 1;
  } else {
    return;
  }
  event.preventDefault();
  onSelect(items[nextIdx]);
  const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"],[role="radio"]');
  buttons?.[nextIdx]?.focus();
}

export type DemoPromptId = 'spectrum' | 'boundary' | 'filter';
export type DemoRegion = 'chart' | 'theorem';

type HeroSpecimenMode = 'margin' | 'recall' | 'graph';
type BentoGraphNodeId = 'spectrum' | 'nyquist' | 'filter';
type BentoModelId = 'gpt' | 'gemini' | 'claude' | 'byok';
type BentoSurfaceTheme = 'stone' | 'white' | 'dark' | 'oled';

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

const HERO_SAMPLE_X = [18, 40, 62, 84, 106, 128, 150];

function matchDemoScenario(input: string): DemoPromptId | null {
  const lower = input.toLowerCase();
  if (/滤|filter|恢复|还原|undo/.test(lower)) return 'filter';
  if (/等于|刚好|边界|2f|exact|boundary|equal/.test(lower)) return 'boundary';
  if (/频谱|混叠|复制|采样|奈奎斯特|波形|信号|alias|spectrum|nyquist|sample|sampling|signal|fs\b/.test(lower)) return 'spectrum';
  return null;
}

const FLUID_SCROLL_SPRING = {
  stiffness: 110,
  damping: 26,
  mass: 0.38,
  restDelta: 0.001,
} as const;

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

function FluidScrollSurface({
  enabled,
  children,
  className,
  lift = 42,
  scaleFrom = 0.965,
  tiltFrom = 0,
  opacityFrom = 0.78,
}: {
  enabled: boolean;
  children: React.ReactNode;
  className?: string;
  lift?: number;
  scaleFrom?: number;
  tiltFrom?: number;
  opacityFrom?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start 0.96', 'start 0.34'],
  });
  const smooth = useSpring(scrollYProgress, FLUID_SCROLL_SPRING);
  const y = useTransform(smooth, [0, 1], [lift, 0]);
  const scale = useTransform(smooth, [0, 1], [scaleFrom, 1]);
  const rotateX = useTransform(smooth, [0, 1], [tiltFrom, 0]);
  const opacity = useTransform(smooth, [0, 1], [opacityFrom, 1]);

  return (
    <div ref={containerRef} className={tiltFrom ? styles.fluidPerspective : undefined}>
      <m.div
        className={className}
        style={enabled ? { y, scale, rotateX: tiltFrom ? rotateX : undefined, opacity, transformOrigin: '50% 0%' } : undefined}
      >
        {children}
      </m.div>
    </div>
  );
}

function LandingPageContent() {
  const { locale, t } = useLocale();
  const copy = (zh: string, en: string) => (locale === 'en' ? en : zh);
  const reduced = Boolean(useReducedMotion());

  const [scrolled, setScrolled] = useState(false);
  const [activeChapter, setActiveChapter] = useState<LandingChapter | null>(null);
  const [heroVideoReady, setHeroVideoReady] = useState(false);
  const [allowMotion, setAllowMotion] = useState(false);
  const [allowVideo, setAllowVideo] = useState(false);
  const [heroMode, setHeroMode] = useState<HeroSpecimenMode>('margin');

  const [activePromptId, setActivePromptId] = useState<DemoPromptId>('spectrum');
  const [customQuestion, setCustomQuestion] = useState('');
  const [submittedCustomQuestion, setSubmittedCustomQuestion] = useState('');
  const [customUnmatched, setCustomUnmatched] = useState(false);
  const [demoNoteSaved, setDemoNoteSaved] = useState(false);
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [flashcardRating, setFlashcardRating] = useState<'forgot' | 'recalled' | null>(null);

  // Interactive Bento specimen states
  const [activeGraphNode, setActiveGraphNode] = useState<BentoGraphNodeId>('nyquist');
  const [activeModel, setActiveModel] = useState<BentoModelId>('claude');
  const [activeSurface, setActiveSurface] = useState<BentoSurfaceTheme>('stone');

  const heroTabGroupId = useId();
  const lensGroupId = useId();
  const modelGroupId = useId();
  const heroRef = useRef<HTMLElement>(null);
  const theaterRef = useRef<HTMLDivElement>(null);
  const theaterRafRef = useRef<number>(0);
  const theaterPointRef = useRef<{ nx: number; ny: number } | null>(null);
  const chartHotspotRef = useRef<HTMLButtonElement>(null);
  const theoremHotspotRef = useRef<HTMLButtonElement>(null);

  const fluidEnabled = allowMotion && !reduced;
  const { scrollYProgress: heroScrollProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const heroScrollSmooth = useSpring(heroScrollProgress, FLUID_SCROLL_SPRING);
  const heroHazeY = useTransform(heroScrollSmooth, [0, 1], [0, 96]);
  const heroHazeScale = useTransform(heroScrollSmooth, [0, 1], [1, 1.09]);
  const heroGridY = useTransform(heroScrollSmooth, [0, 1], [0, 56]);
  const heroCopyY = useTransform(heroScrollSmooth, [0, 1], [0, -48]);
  const heroCopyOpacity = useTransform(heroScrollSmooth, [0, 0.85], [1, 0.36]);
  const heroCopyScale = useTransform(heroScrollSmooth, [0, 1], [1, 0.985]);
  const heroStageY = useTransform(heroScrollSmooth, [0, 1], [0, 38]);
  const heroStageScale = useTransform(heroScrollSmooth, [0, 1], [1, 0.95]);
  const heroStageOpacity = useTransform(heroScrollSmooth, [0, 0.9], [1, 0.52]);
  const heroCueOpacity = useTransform(heroScrollSmooth, [0, 0.14], [1, 0]);
  const heroCueY = useTransform(heroScrollSmooth, [0, 0.14], [0, 12]);

  const activeScenario = LANDING_DEMO_SCENARIOS.find(item => item.id === activePromptId) ?? LANDING_DEMO_SCENARIOS[0];
  const activeRegion = activeScenario.region;

  const gallerySpring = resolveMotionTransition(SPRING_GENTLE, reduced);
  const fastSwapTransition = reduced
    ? { duration: 0 }
    : { duration: 0.16, ease: EASE_GALLERY };
  const previewSwapTransition = reduced
    ? { duration: 0 }
    : { duration: 0.18, ease: EASE_GALLERY };

  const sectionLiftProps = {
    initial: { opacity: 1, y: 0 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, amount: 'some' as const },
    transition: gallerySpring,
  };

  const applyTheaterTilt = useCallback(() => {
    theaterRafRef.current = 0;
    const node = theaterRef.current;
    const point = theaterPointRef.current;
    if (!node || !point) return;
    node.dataset.tilting = 'true';
    node.style.setProperty('--tilt-x', `${(-(point.ny - 0.5) * 13).toFixed(2)}deg`);
    node.style.setProperty('--tilt-y', `${((point.nx - 0.5) * 15).toFixed(2)}deg`);
    node.style.setProperty('--sheen-x', `${(point.nx * 100).toFixed(1)}%`);
    node.style.setProperty('--sheen-y', `${(point.ny * 100).toFixed(1)}%`);
    node.style.setProperty('--sheen-opacity', '1');
  }, []);

  const handleTheaterLeave = useCallback(() => {
    if (theaterRafRef.current) {
      window.cancelAnimationFrame(theaterRafRef.current);
      theaterRafRef.current = 0;
    }
    theaterPointRef.current = null;
    const node = theaterRef.current;
    if (!node) return;
    node.dataset.tilting = 'false';
    node.style.setProperty('--tilt-x', '0deg');
    node.style.setProperty('--tilt-y', '0deg');
    node.style.setProperty('--sheen-x', '50%');
    node.style.setProperty('--sheen-y', '50%');
    node.style.setProperty('--sheen-opacity', '0');
  }, []);

  const handleTheaterMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!allowMotion || reduced || event.pointerType !== 'mouse') return;
    const node = theaterRef.current;
    if (!node) return;
    if ((event.target as Element).closest('[role="tab"]')) {
      handleTheaterLeave();
      return;
    }
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    theaterPointRef.current = { nx, ny };
    if (!theaterRafRef.current) {
      theaterRafRef.current = window.requestAnimationFrame(applyTheaterTilt);
    }
  }, [allowMotion, reduced, applyTheaterTilt, handleTheaterLeave]);

  const scrollToPreview = () => {
    const target = document.getElementById('preview');
    if (target) {
      target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const focusActiveSource = () => {
    const target = activeRegion === 'chart' ? chartHotspotRef.current : theoremHotspotRef.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
  };

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => {
      const enabled = !media.matches;
      setAllowMotion(enabled);
      const saveData = Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData);
      setAllowVideo(enabled && !saveData);
    };
    syncMotion();
    media.addEventListener('change', syncMotion);

    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      if (heroRef.current && !media.matches) {
        const clamped = Math.min(y, 900);
        heroRef.current.style.setProperty('--scroll-shift', `${(clamped * 0.06).toFixed(1)}px`);
      }
      let nextChapter: LandingChapter | null = null;
      const offset = 120;
      for (const id of LANDING_CHAPTERS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= offset) {
          nextChapter = id;
        }
      }
      setActiveChapter(prev => (prev === nextChapter ? prev : nextChapter));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      media.removeEventListener('change', syncMotion);
      window.removeEventListener('scroll', onScroll);
      if (theaterRafRef.current) {
        window.cancelAnimationFrame(theaterRafRef.current);
        theaterRafRef.current = 0;
      }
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
      targetX = nx * -12;
      targetY = ny * -8;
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

  const heroModes: ReadonlyArray<{ id: HeroSpecimenMode; label: string; pageTag: string }> = [
    { id: 'margin', label: copy('划词即解', 'Margin Q&A'), pageTag: 'P.01' },
    { id: 'recall', label: copy('静默复测', 'Silent recall'), pageTag: '3m' },
    { id: 'graph', label: copy('星图溯源', 'Concept map'), pageTag: '3 NODES' },
  ];

  const activeHeroMeta = heroModes.find(item => item.id === heroMode) ?? heroModes[0];

  const workflowSteps = [
    {
      index: '01',
      kicker: copy('零配置入架', 'Instant intake'),
      title: copy('导入资料', 'Bring your course materials'),
      text: copy('把 PDF 和 PPTX 拖进课程项目，原版排版与矢量公式即刻展开，无需转换等待。', 'Drop PDFs and PPTX slides into a course project—crisp typography and vector formulas open immediately.'),
    },
    {
      index: '02',
      kicker: copy('上下文锚定', 'Anchored context'),
      title: copy('在原文旁提问', 'Ask beside the source'),
      text: copy('选中文字、框选波形图或公式区域，围绕原页就地追问，再也不用切屏复制截图。', 'Highlight text or box-select a chart or formula and ask in place—no tab-switching or pasted screenshots.'),
    },
    {
      index: '03',
      kicker: copy('记忆全接管', 'Effortless retention'),
      title: copy('连起笔记与概念', 'Connect notes & recall'),
      text: copy('自动沉淀跨页概念网络与遗忘排期，复习时从任意笔记或闪卡一键跳回原页。', 'Automatically weave cross-page concepts and silent retest intervals, with one-click jumps back to the source.'),
    },
  ];

  const graphNodes: Record<BentoGraphNodeId, {
    label: string;
    page: string;
    caption: string;
    edges: readonly string[];
  }> = {
    spectrum: {
      label: copy('傅里叶频谱', 'Fourier spectrum'),
      page: 'P.01',
      caption: copy('已关联 2 个节点 · 周期延拓决定采样下限', '2 linked nodes · Periodic copies govern the sampling bound'),
      edges: ['spectrum-nyquist', 'spectrum-filter'],
    },
    nyquist: {
      label: copy('奈奎斯特准则', 'Nyquist criterion'),
      page: 'P.01',
      caption: copy('核心枢纽 · 串联频谱复制与抗混叠前置条件', 'Core hub · Bridges spectral repetition and pre-filtering'),
      edges: ['spectrum-nyquist', 'nyquist-filter'],
    },
    filter: {
      label: copy('抗混叠滤波', 'Anti-aliasing filter'),
      page: 'P.04',
      caption: copy('已跨页关联 P.01 → P.04 · 须在采样前截断高频', 'Cross-page P.01 → P.04 · Must band-limit prior to sampling'),
      edges: ['nyquist-filter', 'spectrum-filter'],
    },
  };

  const modelSpecs: ReadonlyArray<{
    id: BentoModelId;
    label: string;
    tag: string;
    route: string;
    detail: string;
  }> = [
    {
      id: 'gpt',
      label: 'GPT',
      tag: copy('长文推演', 'Deep reasoning'),
      route: copy('内置直连 · 按量计费', 'Managed · Pay-as-you-go'),
      detail: copy('适合复杂证明拆解与跨章节综合问答。', 'Ideal for multi-step proofs and cross-lecture synthesis.'),
    },
    {
      id: 'gemini',
      label: 'Gemini',
      tag: copy('图表视觉', 'Visual diagrams'),
      route: copy('内置直连 · 极速响应', 'Managed · Low latency'),
      detail: copy('精准读懂框选波形图、电路图与整页幻灯片。', 'Reads cropped waveforms, circuits, and dense slides cleanly.'),
    },
    {
      id: 'claude',
      label: 'Claude',
      tag: copy('严密推导', 'Rigorous proofs'),
      route: copy('内置直连 · 清晰排版', 'Managed · Structured'),
      detail: copy('一步一步校验边界条件，解释清晰克制。', 'Checks boundary conditions step by step with crisp clarity.'),
    },
    {
      id: 'byok',
      label: 'BYOK',
      tag: copy('自有密钥', 'Personal API'),
      route: copy('本地直连 · 零中转加价', 'Direct key · Zero markup'),
      detail: copy('填入你的 OpenAI / Gemini / Claude 密钥，直接按原价调用。', 'Bring your own API key and call providers directly at cost.'),
    },
  ];

  const activeModelSpec = modelSpecs.find(item => item.id === activeModel) ?? modelSpecs[0];

  const surfaceOptions: ReadonlyArray<{ id: BentoSurfaceTheme; label: string; meta: string }> = [
    { id: 'stone', label: copy('柔和石膏', 'Soft stone'), meta: '#F6F5F2' },
    { id: 'white', label: copy('纯白', 'Pure white'), meta: '#FFFFFF' },
    { id: 'dark', label: copy('暗夜墨石', 'Dark ink'), meta: '#131316' },
    { id: 'oled', label: copy('纯黑 OLED', 'Pure OLED'), meta: '#000000' },
  ];

  const heroModeIds = heroModes.map(mode => mode.id);
  const modelIds = modelSpecs.map(spec => spec.id);
  const surfaceIds = surfaceOptions.map(surface => surface.id);

  return (
    <div id="landing-top" className={styles.shell}>
      <header className={styles.header} data-scrolled={scrolled ? 'true' : 'false'}>
        <div className={styles.headerInner}>
          <Link className={styles.brand} href="/" prefetch={false} aria-label={t('页边首页')}>
            <span className={styles.brandMark} aria-hidden="true">
              <PagewiseLogo size={16} />
            </span>
            <span className={styles.brandWordmark}>
              {t('页边')}
              {locale === 'zh-CN' && <span className={styles.brandEnglish}>Pagewise</span>}
            </span>
          </Link>
          <nav className={styles.nav} aria-label={t('页边导航')}>
            <a
              className={`${styles.navLink} ${styles.sectionLink}`}
              href="#preview"
              aria-current={activeChapter === 'preview' ? 'location' : undefined}
            >
              {copy('工作区', 'Workspace')}
            </a>
            <a
              className={`${styles.navLink} ${styles.sectionLink}`}
              href="#workflow"
              aria-current={activeChapter === 'workflow' ? 'location' : undefined}
            >
              {copy('使用流程', 'Workflow')}
            </a>
            <a
              className={`${styles.navLink} ${styles.sectionLink}`}
              href="#features"
              aria-current={activeChapter === 'features' ? 'location' : undefined}
            >
              {copy('产品能力', 'Features')}
            </a>
            <span className={styles.navDivider} aria-hidden="true" />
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
            {allowVideo && (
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
            <m.div
              className={styles.heroLumenHaze}
              style={fluidEnabled ? { y: heroHazeY, scale: heroHazeScale } : undefined}
            >
              <span className={styles.heroHazeWarm} />
              <span className={styles.heroHazeCool} />
              <span className={styles.heroHazeAurora} />
            </m.div>
            <m.div
              className={styles.heroOpticalGrid}
              style={fluidEnabled ? { y: heroGridY } : undefined}
            />
          </div>

          <div className={styles.heroInner}>
            <m.div
              className={styles.heroCopy}
              style={fluidEnabled ? { y: heroCopyY, opacity: heroCopyOpacity, scale: heroCopyScale } : undefined}
            >
              <div className={styles.heroEyebrow}>
                <span className={styles.eyebrowDot} aria-hidden="true" />
                <span>{copy('原文旁追问与无感记忆', 'Margin inquiry & effortless recall')}</span>
              </div>
              <h1 id="landing-title">
                <span>{copy('深入阅读。', 'Read closely.')}</span>
                <span>{copy('在页边思考。', 'Think in the margins.')}</span>
              </h1>
              <p className={styles.lead}>
                {copy(
                  '把 PDF 与 PPTX 讲义放进来，在公式与图表旁直接追问；遗忘节奏、跨页关联与每日复测交给系统静默接管。',
                  'Drop in your PDF and PPTX lectures, ask right beside equations and figures, and let Pagewise quietly run review intervals and cross-page links.',
                )}
              </p>
              <div className={styles.actions}>
                <a className={styles.primaryBtn} href="/login?mode=register">
                  <span>{copy('开始阅读', 'Start reading')}</span>
                  <ArrowRight size={15} className={styles.ctaArrow} aria-hidden="true" />
                </a>
                <a className={styles.secondaryBtn} href="#preview">
                  {copy('30 秒交互演示', 'Try 30s demo')}
                </a>
              </div>
              <div className={styles.heroProofRail}>
                <span>PDF · PPTX</span>
                <span className={styles.proofDot} aria-hidden="true">·</span>
                <span>{copy('公式框选溯源', 'Formula crop anchors')}</span>
                <span className={styles.proofDot} aria-hidden="true">·</span>
                <span>{copy('支持自带 API', 'BYOK ready')}</span>
              </div>
            </m.div>

            <m.div
              ref={theaterRef}
              className={styles.heroLiveStage}
              style={fluidEnabled ? { y: heroStageY, scale: heroStageScale, opacity: heroStageOpacity } : undefined}
              data-hero-stage="live-theater"
              data-tilting="false"
              role="region"
              aria-label={copy('页边实时工作区标本', 'Pagewise live workspace specimen')}
              onPointerMove={handleTheaterMove}
              onPointerLeave={handleTheaterLeave}
              onPointerCancel={handleTheaterLeave}
            >
              <div className={styles.heroTheaterWindow}>
                <span className={styles.heroTheaterSheen} aria-hidden="true" />
                <div className={styles.heroTheaterBar}>
                  <span className={styles.heroTheaterDoc}>
                    <FileText size={12} aria-hidden="true" />
                    <span>{copy('采样与混叠 · 第 04 讲.pdf', 'Sampling & aliasing · Lecture 04.pdf')}</span>
                  </span>
                  <span className={styles.heroTheaterIndex}>{activeHeroMeta.pageTag}</span>
                </div>

                <SpringLayoutGroup id={heroTabGroupId}>
                  <div
                    className={styles.heroModeBar}
                    role="tablist"
                    aria-label={copy('切换工作区标本视图', 'Switch workspace specimen mode')}
                  >
                    {heroModes.map((mode) => {
                      const selected = heroMode === mode.id;
                      return (
                        <button
                          key={mode.id}
                          id={`${heroTabGroupId}-tab-${mode.id}`}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          aria-controls={`${heroTabGroupId}-panel`}
                          tabIndex={selected ? 0 : -1}
                          className={styles.heroModeTab}
                          onClick={(event) => {
                            event.stopPropagation();
                            setHeroMode(mode.id);
                          }}
                          onKeyDown={(event) => handleRovingKeyDown(event, heroModeIds, heroMode, setHeroMode)}
                        >
                          {selected && (
                            <SpringPill layoutId={`${heroTabGroupId}-pill`} className={styles.heroModePill} />
                          )}
                          <span className={styles.heroModeLabel}>{mode.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </SpringLayoutGroup>

                <div
                  role="tabpanel"
                  id={`${heroTabGroupId}-panel`}
                  aria-labelledby={`${heroTabGroupId}-tab-${heroMode}`}
                >
                  <button
                    type="button"
                    className={styles.heroTheaterSurface}
                    aria-label={copy('前往 30 秒互动工作区体验', 'Jump to 30-second interactive workspace demo')}
                    onClick={scrollToPreview}
                  >
                  <AnimatePresence initial={false} mode="wait">
                    {heroMode === 'margin' && (
                      <m.div
                        key="margin"
                        className={styles.heroTheaterBody}
                        initial={reduced ? { opacity: 1 } : { opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3, transition: { duration: 0.12, ease: EASE_EXIT } }}
                        transition={fastSwapTransition}
                      >
                        <div className={styles.heroMiniPaper}>
                          <div className={styles.heroMiniPaperMeta}>
                            <span>{copy('信号与系统', 'Signals')}</span>
                            <span className={styles.monoNum}>04</span>
                          </div>
                          <div className={styles.heroMiniFormulaRow}>
                            <span className={styles.heroHighlightSweep}>
                              f<sub>s</sub> &gt; 2f<sub>max</sub>
                            </span>
                          </div>
                          <svg className={styles.heroMiniWave} viewBox="0 0 172 48" fill="none" aria-hidden="true">
                            <path d="M6 25 H166" className={styles.heroMiniWaveAxis} />
                            <path
                              d={heroWavePath}
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                            />
                            {HERO_SAMPLE_X.map((x, idx) => {
                              const cy = Number(heroSampleY(x).toFixed(2));
                              return (
                                <g key={x}>
                                  <line x1={x} y1="25" x2={x} y2={cy} className={styles.heroMiniWaveStem} />
                                  <m.circle
                                    cx={x}
                                    cy={cy}
                                    r="2.4"
                                    className={styles.heroMiniWaveDot}
                                    initial={allowMotion && !reduced ? { opacity: 0, scale: 0.6 } : false}
                                    animate={{ opacity: 1, scale: 1 }}
                                    transition={allowMotion && !reduced ? { duration: 0.28, delay: 0.22 + idx * 0.045, ease: EASE_GALLERY } : { duration: 0 }}
                                  />
                                </g>
                              );
                            })}
                          </svg>
                        </div>
                        <div className={styles.heroMiniMargin}>
                          <span className={`pw-light-rail ${styles.heroMiniRail}`} aria-hidden="true" />
                          <div className={styles.heroMiniMarginText}>
                            <span className={styles.heroMiniMarginTag}>
                              <PagewiseLogo size={13} />
                              <span>Pagewise</span>
                            </span>
                            <p>
                              {copy(
                                '采样频率须严格高于最高频率两倍，频谱副本才不会混叠。',
                                'Sample strictly above 2fmax so spectral copies never overlap.',
                              )}
                            </p>
                            <span className={styles.heroMiniSourceChip}>{copy('P.01 · 定理选区', 'P.01 · Theorem')}</span>
                          </div>
                        </div>
                      </m.div>
                    )}

                    {heroMode === 'recall' && (
                      <m.div
                        key="recall"
                        className={styles.heroTheaterBody}
                        initial={reduced ? { opacity: 1 } : { opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3, transition: { duration: 0.12, ease: EASE_EXIT } }}
                        transition={fastSwapTransition}
                      >
                        <div className={styles.heroRecallChart}>
                          <div className={styles.heroRecallHead}>
                            <span>{copy('记忆稳固曲线', 'Stability trajectory')}</span>
                            <span className={styles.heroRecallStatus}>{copy('已排期', 'Scheduled')}</span>
                          </div>
                          <svg className={styles.heroCurveSvg} viewBox="0 0 184 82" fill="none" aria-hidden="true">
                            <line x1="8" y1="68" x2="176" y2="68" className={styles.heroSvgHairline} />
                            <line x1="8" y1="36" x2="176" y2="36" className={styles.heroSvgDashed} strokeDasharray="3 3" />
                            <path
                              d="M12 20 Q 40 44, 62 49 L 62 18 Q 98 31, 122 35 L 122 14 Q 150 20, 174 22"
                              className={styles.heroCurvePath}
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <circle cx="62" cy="18" r="3" className={styles.heroCurveNodeCool} />
                            <circle cx="122" cy="14" r="3" className={styles.heroCurveNodeAurora} />
                          </svg>
                          <div className={styles.heroCurveAxis}>
                            <span>{copy('今日', 'Today')}</span>
                            <span>+3d</span>
                            <span>+14d</span>
                          </div>
                        </div>
                        <div className={styles.heroMiniMargin}>
                          <span className={styles.heroMiniRailAurora} aria-hidden="true" />
                          <div className={styles.heroMiniMarginText}>
                            <span className={styles.heroMiniMarginTag}>
                              <span>{copy('静默复测排期', 'Silent cadence')}</span>
                            </span>
                            <div className={styles.heroScheduleList}>
                              <div className={styles.heroScheduleRow}>
                                <span className={styles.scheduleDotWarm} />
                                <span>{copy('今日 · 3 分钟修补', 'Today · 3m repair')}</span>
                              </div>
                              <div className={styles.heroScheduleRow}>
                                <span className={styles.scheduleDotCool} />
                                <span>{copy('3 天后 · 自动复测', 'In 3d · Auto-retest')}</span>
                              </div>
                              <div className={styles.heroScheduleRow}>
                                <span className={styles.scheduleDotAurora} />
                                <span>{copy('14 天 · 长期稳固', 'In 14d · Consolidated')}</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </m.div>
                    )}

                    {heroMode === 'graph' && (
                      <m.div
                        key="graph"
                        className={styles.heroTheaterBody}
                        initial={reduced ? { opacity: 1 } : { opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3, transition: { duration: 0.12, ease: EASE_EXIT } }}
                        transition={fastSwapTransition}
                      >
                        <div className={styles.heroConstellationStage}>
                          <div className={styles.heroRecallHead}>
                            <span>{copy('课程概念星图', 'Course constellation')}</span>
                            <span className={styles.monoNum}>P.01 ↔ P.04</span>
                          </div>
                          <svg className={styles.heroConstellationSvg} viewBox="0 0 190 96" fill="none" aria-hidden="true">
                            <line x1="42" y1="28" x2="104" y2="54" className={styles.heroGraphEdgeCool} strokeWidth="1.4" />
                            <line x1="104" y1="54" x2="156" y2="26" className={styles.heroGraphEdgeAurora} strokeWidth="1.4" />
                            <line x1="42" y1="28" x2="156" y2="26" className={styles.heroSvgDashed} strokeDasharray="3 3" />
                            <circle cx="42" cy="28" r="5" className={styles.heroCurveNodeCool} />
                            <circle cx="104" cy="54" r="6" className={styles.heroCurveNodePrimary} />
                            <circle cx="156" cy="26" r="5" className={styles.heroCurveNodeAurora} />
                            <text x="16" y="16" className={styles.heroSvgLabel}>{copy('傅里叶频谱', 'Spectrum')}</text>
                            <text x="68" y="76" className={styles.heroSvgLabelStrong}>{copy('奈奎斯特准则', 'Nyquist bound')}</text>
                            <text x="122" y="16" className={styles.heroSvgLabel}>{copy('抗混叠滤波', 'Pre-filter')}</text>
                          </svg>
                        </div>
                        <div className={styles.heroMiniMargin}>
                          <span className={`pw-light-rail ${styles.heroMiniRail}`} aria-hidden="true" />
                          <div className={styles.heroMiniMarginText}>
                            <span className={styles.heroMiniMarginTag}>
                              <span>{copy('跨页双向溯源', 'Cross-page trace')}</span>
                            </span>
                            <p>
                              {copy(
                                '自动串联第 1 页定理与第 4 页滤波器设计，点击任一节点直达原页。',
                                'Connects page 1 theory with page 4 filter design—click any node to jump back.',
                              )}
                            </p>
                            <span className={styles.heroMiniSourceChip}>{copy('3 节点 · 2 讲义', '3 nodes · 2 lectures')}</span>
                          </div>
                        </div>
                      </m.div>
                    )}
                  </AnimatePresence>
                  <span className={styles.heroSurfaceHint} aria-hidden="true">
                    {copy('体验互动工作区', 'Try live demo')}
                    <ArrowRight size={11} />
                  </span>
                </button>
                </div>

                <button
                  type="button"
                  className={styles.heroReviewBadge}
                  onClick={scrollToPreview}
                  aria-label={copy('3 天后自动复测，点击体验 30 秒互动工作区', 'Auto-retest in 3d, jump to 30s interactive demo')}
                >
                  <LumenRing
                    quiet
                    size={36}
                    state="due_retain"
                    progress={0.74}
                    label="3m"
                    ariaLabel={copy('今日心流 3 分钟', '3-minute flow')}
                  />
                  <div className={styles.heroReviewMeta}>
                    <strong>{copy('3 天后自动复测', 'Auto-retest in 3d')}</strong>
                    <span>{copy('点击纸面体验 30 秒工作区', 'Click specimen for 30s demo')}</span>
                  </div>
                  <ArrowRight size={14} className={styles.heroReviewArrow} aria-hidden="true" />
                </button>
              </div>
            </m.div>
          </div>
          <m.a
            href="#preview"
            className={styles.heroScrollCue}
            aria-label={copy('向下滑动体验交互工作区', 'Scroll down to interactive workspace')}
            style={fluidEnabled ? { opacity: heroCueOpacity, y: heroCueY } : undefined}
          >
            <span>{copy('向下滑动体验交互工作区', 'Scroll to explore workspace')}</span>
            <ChevronDown size={14} className={styles.heroScrollCueIcon} aria-hidden="true" />
          </m.a>
        </section>

        <section id="preview" className={styles.showcaseBand} aria-labelledby="showcase-title">
          <m.div className={styles.showcaseInner} {...sectionLiftProps}>
            <FluidScrollSurface enabled={fluidEnabled} lift={28} scaleFrom={0.985} opacityFrom={0.82}>
            <div className={styles.sectionHeader}>
              <span className={styles.sectionIndex}>
                {copy('01 / 交互式阅读工作区', '01 / INTERACTIVE READING WORKSPACE')}
              </span>
              <h2 id="showcase-title">
                {copy('一面讲义，一面思考。', 'The source on the left. Understanding on the right.')}
              </h2>
              <p>
                {copy(
                  '30 秒互动试玩：点击左侧波形图或定理、切换页边预设追问，并翻转一张示例闪卡体验静默复习闭环。',
                  '30-second interactive preview: click the waveform or theorem on the left, switch prompts, and flip a recall card.',
                )}
              </p>
            </div>
            </FluidScrollSurface>

            <FluidScrollSurface enabled={fluidEnabled} lift={56} scaleFrom={0.945} tiltFrom={5.5} opacityFrom={0.76}>
            <figure className={styles.previewWrap}>
              <div
                className={styles.previewCard}
                role="region"
                aria-label={copy('30 秒交互式学习微演示', '30-second interactive study demo')}
                data-demo-isolated="true"
              >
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
                      <div className={styles.sheetMeta}>
                        <span>{copy('信号与系统', 'Signals & systems')}</span>
                        <span className={styles.monoNum}>{copy('第 04 讲', 'Lecture 04')}</span>
                      </div>
                      <h3>{copy('采样与混叠', 'Sampling & aliasing')}</h3>
                      <p className={styles.sheetIntro}>
                        {copy('点击下方图表或定理区域，查看页边联动讲解。', 'Click the waveform or theorem below to link with margin explanations.')}
                      </p>
                      <div className={styles.cropSelection} data-highlighted={activeRegion === 'chart' ? 'true' : 'false'}>
                        <button
                          ref={chartHotspotRef}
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
                              {samples.map((x) => (
                                <g key={x} className={styles.plotSample}>
                                  <line x1={x} y1="72" x2={x} y2={signalY(x)} stroke="currentColor" strokeWidth="1.2" />
                                  <circle cx={x} cy={signalY(x)} r="2.5" fill="currentColor" />
                                </g>
                              ))}
                              <text x="8" y="14">x(t)</text>
                              <text x="304" y="76">t</text>
                            </svg>
                          </div>
                          <div className={styles.figureLegend}>
                            <span><i />{copy('连续信号', 'Signal')}</span>
                            <span><i />{copy('离散采样', 'Samples')}</span>
                          </div>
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
                        ref={theoremHotspotRef}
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
                      <div className={styles.demoNoteSlot} role="status" aria-live="polite">
                        <AnimatePresence initial={false}>
                          {demoNoteSaved && (
                            <m.p
                              key="demo-note-toast"
                              className={styles.demoNoteToast}
                              initial={reduced ? false : { opacity: 0, y: 3 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -2, transition: { duration: 0.12, ease: EASE_EXIT } }}
                              transition={{ duration: 0.16, ease: EASE_GALLERY }}
                            >
                              <CheckCircle2 size={13} aria-hidden="true" />
                              {copy('已锚定第 1 页来源', 'Anchored to page 1')}
                            </m.p>
                          )}
                        </AnimatePresence>
                      </div>
                      <div className={styles.sheetFooter}>
                        <span>{copy('采样定理', 'Sampling theorem')}</span>
                        <span className={styles.monoNum}>01</span>
                      </div>
                    </div>
                  </div>

                  <div className={styles.previewMargin}>
                    <div className={styles.marginHeader}>
                      <span>
                        <MessageSquare size={13} aria-hidden="true" />
                        {copy('页边讨论 · 互动体验', 'Margin discussion · Interactive')}
                      </span>
                      <span className={styles.monoNum}>{copy('第 1 页', 'Page 1')}</span>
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
                                  setCustomUnmatched(false);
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
                            initial={reduced ? { opacity: 1 } : { opacity: 0, y: 5 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3, transition: { duration: 0.12, ease: EASE_EXIT } }}
                            transition={previewSwapTransition}
                          >
                            <div className={styles.explanationHeader}>
                              <span className={styles.answerLabel}><PagewiseLogo size={15} />Pagewise</span>
                              {!customUnmatched && (
                                <button
                                  type="button"
                                  className={styles.explanationSourceChip}
                                  onClick={focusActiveSource}
                                >
                                  [P.01] · {copy(activeScenario.sourceZh, activeScenario.sourceEn)}
                                </button>
                              )}
                            </div>
                            {customUnmatched ? (
                              <p>
                                <strong>{copy('当前为离线交互示例，仅预设了「采样与混叠」相关的 3 组示范问答。', 'This offline demo only includes 3 preset Q&As on Sampling & Aliasing.')}</strong>{' '}
                                {copy('注册登录后即可上传任意课程讲义，对着任意一页自由提问。', 'Sign up to upload any lecture PDF or PPTX and ask freely about any page.')}{' '}
                                <a href="/login?mode=register">{copy('免费注册体验 →', 'Sign up free →')}</a>
                              </p>
                            ) : (
                              <p>
                                <strong>{copy(activeScenario.leadZh, activeScenario.leadEn)}</strong>{' '}
                                {copy(activeScenario.detailZh, activeScenario.detailEn)}
                              </p>
                            )}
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
                              <div className={styles.demoFaceMeta}>
                                <span>Q / 01</span>
                                <span>{copy('主动回忆', 'Active recall')}</span>
                              </div>
                              <p className={styles.demoFlashcardBody}>
                                {copy('若信号最高频率为 4 kHz，以 6 kHz 采样会出现什么现象？', 'If a signal peaks at 4 kHz and is sampled at 6 kHz, what happens?')}
                              </p>
                              <span className={styles.demoFaceCue}>
                                {copy('点击右上角翻转核对解析', 'Flip to check the explanation')}
                              </span>
                            </div>
                            <div className={`${styles.demoFlipFace} ${styles.demoFlipBack}`} aria-hidden={!flashcardFlipped}>
                              <div className={styles.demoFaceMeta}>
                                <span>A / P.01</span>
                                <span>{copy('奈奎斯特准则', 'Nyquist criterion')}</span>
                              </div>
                              <div className={styles.demoFlashcardAnswer}>
                                <p>
                                  {copy(
                                    '会发生频谱混叠：4 kHz 会折叠成 |6 − 4| = 2 kHz 的虚假低频，且无法靠事后低通滤波恢复。（依据：第 1 页 · 奈奎斯特准则）',
                                    'Aliasing occurs: 4 kHz folds into a false |6 − 4| = 2 kHz tone that post-filtering cannot remove. (Source: Page 1 · Nyquist criterion)',
                                  )}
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
                                <AnimatePresence initial={false} mode="wait">
                                  {flashcardRating && (
                                    <m.div
                                      key={flashcardRating}
                                      className={styles.demoRatingNote}
                                      data-rating={flashcardRating}
                                      role="status"
                                      initial={reduced ? false : { opacity: 0, y: 4 }}
                                      animate={{ opacity: 1, y: 0 }}
                                      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -2, transition: { duration: 0.12, ease: EASE_EXIT } }}
                                      transition={{ duration: 0.16, ease: EASE_GALLERY }}
                                    >
                                      <div className={styles.demoScheduleTrack} aria-hidden="true">
                                        <span className={styles.demoScheduleNode}>{copy('今日', 'Today')}</span>
                                        <span className={styles.demoScheduleLine}>
                                          <span key={flashcardRating} className={styles.demoScheduleBeam} />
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
                                    </m.div>
                                  )}
                                </AnimatePresence>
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
                          const matched = matchDemoScenario(trimmed);
                          if (matched) {
                            setCustomUnmatched(false);
                            setActivePromptId(matched);
                          } else {
                            setCustomUnmatched(true);
                          }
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
                            disabled={!customQuestion.trim()}
                            aria-label={copy('发送演示问题', 'Send demo question')}
                          >
                            <ArrowUp size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                </div>
              </div>
            </figure>
            </FluidScrollSurface>
          </m.div>
        </section>

        <div className={styles.structuredBand}>
          <section id="workflow" className={styles.workflow} aria-labelledby="workflow-title">
            <FluidScrollSurface enabled={fluidEnabled} lift={26} scaleFrom={0.985} opacityFrom={0.82}>
            <m.div className={styles.sectionHeader} {...sectionLiftProps}>
              <span className={styles.sectionIndex}>
                {copy('02 / 三步闭环', '02 / THREE-STEP LOOP')}
              </span>
              <h2 id="workflow-title">{copy('从读到懂，再到复习。', 'From reading to review.')}</h2>
            </m.div>
            </FluidScrollSurface>
            <ol className={styles.steps} role="list">
              {workflowSteps.map((step, idx) => {
                const stepAnchorIds = ['step-import', 'step-ask', 'step-review'] as const;
                return (
                <m.li
                  id={stepAnchorIds[idx]}
                  className={styles.stepCard}
                  key={step.index}
                  initial={fluidEnabled ? { opacity: 0.78, y: 28 + idx * 10, scale: 0.975 } : { opacity: 1, y: 0, scale: 1 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={{ once: true, amount: 0.14 }}
                  transition={{ ...gallerySpring, delay: idx * 0.07 }}
                >
                  <div className={styles.stepTopMeta}>
                    <span className={styles.stepNumeral}>{step.index}</span>
                    <span className={styles.stepKicker}>{step.kicker}</span>
                  </div>

                  <div className={styles.stepDiagram} aria-hidden="true">
                    {idx === 0 && (
                      <svg viewBox="0 0 260 112" fill="none" className={styles.workflowSvg}>
                        <rect x="14" y="14" width="232" height="84" rx="6" className={styles.wfSlot} strokeDasharray="4 4" />
                        <rect x="44" y="28" width="76" height="56" rx="4" className={styles.wfSheetBack} />
                        <rect x="70" y="22" width="84" height="64" rx="4" className={styles.wfSheetFront} />
                        <line x1="82" y1="36" x2="128" y2="36" className={styles.wfInkLine} />
                        <line x1="82" y1="45" x2="140" y2="45" className={styles.wfMutedLine} />
                        <line x1="82" y1="53" x2="120" y2="53" className={styles.wfMutedLine} />
                        <rect x="82" y="64" width="28" height="12" rx="2" className={styles.wfBadgeCool} />
                        <text x="87" y="73" className={styles.wfBadgeTextCool}>PDF</text>
                        <rect x="166" y="34" width="54" height="44" rx="4" className={styles.wfSheetFront} />
                        <line x1="175" y1="46" x2="210" y2="46" className={styles.wfMutedLine} />
                        <rect x="175" y="56" width="32" height="12" rx="2" className={styles.wfBadgeWarm} />
                        <text x="179" y="65" className={styles.wfBadgeTextWarm}>PPTX</text>
                      </svg>
                    )}
                    {idx === 1 && (
                      <svg viewBox="0 0 260 112" fill="none" className={styles.workflowSvg}>
                        <rect x="14" y="14" width="128" height="84" rx="5" className={styles.wfSheetFront} />
                        <line x1="26" y1="28" x2="88" y2="28" className={styles.wfInkLine} />
                        <rect x="24" y="38" width="106" height="44" rx="3" className={styles.wfCropBox} strokeDasharray="3 3" />
                        <rect x="21" y="35" width="5" height="5" className={styles.wfCropHandle} />
                        <rect x="128" y="79" width="5" height="5" className={styles.wfCropHandle} />
                        <text x="36" y="65" className={styles.wfFormulaText}>fs &gt; 2fmax</text>
                        <path d="M133 60 H156" className={styles.wfCalloutLine} />
                        <circle cx="156" cy="60" r="2.5" className={styles.wfDotCool} />
                        <rect x="158" y="24" width="88" height="64" rx="5" className={styles.wfMarginPanel} />
                        <line x1="166" y1="34" x2="166" y2="78" className={styles.wfRailCool} />
                        <line x1="174" y1="40" x2="232" y2="40" className={styles.wfInkLine} />
                        <line x1="174" y1="50" x2="226" y2="50" className={styles.wfMutedLine} />
                        <line x1="174" y1="59" x2="214" y2="59" className={styles.wfMutedLine} />
                        <rect x="174" y="68" width="32" height="11" rx="2" className={styles.wfBadgeCool} />
                        <text x="179" y="76" className={styles.wfBadgeTextCool}>P.01</text>
                      </svg>
                    )}
                    {idx === 2 && (
                      <svg viewBox="0 0 260 112" fill="none" className={styles.workflowSvg}>
                        <path d="M52 72 L130 34 L208 68" className={styles.wfEdgeCool} />
                        <path d="M52 72 Q 130 96, 208 68" className={styles.wfEdgeAurora} strokeDasharray="3 3" />
                        <rect x="26" y="60" width="52" height="24" rx="4" className={styles.wfSheetFront} />
                        <text x="37" y="75" className={styles.wfNodeLabel}>P.01</text>
                        <rect x="102" y="20" width="56" height="26" rx="4" className={styles.wfNodeCenter} />
                        <text x="115" y="36" className={styles.wfNodeLabelStrong}>P.04</text>
                        <rect x="182" y="56" width="52" height="24" rx="4" className={styles.wfSheetFront} />
                        <text x="193" y="71" className={styles.wfNodeLabel}>P.09</text>
                        <circle cx="130" cy="78" r="10" className={styles.wfRingTrack} />
                        <path d="M130 68 A 10 10 0 1 1 121 83" className={styles.wfRingArc} />
                      </svg>
                    )}
                  </div>

                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </m.li>
                );
              })}
            </ol>
          </section>

          <section id="features" className={styles.featureSection} aria-labelledby="features-title">
            <FluidScrollSurface enabled={fluidEnabled} lift={26} scaleFrom={0.985} opacityFrom={0.82}>
            <m.div className={styles.sectionHeader} {...sectionLiftProps}>
              <span className={styles.sectionIndex}>
                {copy('03 / 核心能力', '03 / CORE CAPABILITIES')}
              </span>
              <h2 id="features-title">{copy('为深入学习而设计。', 'Built for deeper study.')}</h2>
              <p>
                {copy(
                  '六块真实能力切片：点击节点、切换模型与画布主题，直接检验工作台细节。',
                  'Six live product specimens—click nodes, switch models, and test reading surfaces right here.',
                )}
              </p>
            </m.div>
            </FluidScrollSurface>

            <FluidScrollSurface enabled={fluidEnabled} lift={44} scaleFrom={0.97} opacityFrom={0.82}>
            <div className={styles.features}>
              {/* Bento 1 (Span 7): 图表与公式框选 */}
              <m.article
                id="feature-crop"
                className={`${styles.featureCard} ${styles.bentoSpan7}`}
                initial={{ opacity: 1, y: 0 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.14 }}
                transition={gallerySpring}
              >
                <div className={styles.bentoSpecimen}>
                  <div className={styles.bentoCropLayout}>
                    <div className={styles.bentoCropPaper}>
                      <div className={styles.bentoCropTop}>
                        <span>{copy('第 04 讲 · 频域推导', 'Lecture 04 · Frequency proof')}</span>
                        <span className={styles.monoNum}>P.01</span>
                      </div>
                      <div className={styles.bentoCropFrame}>
                        <span className={styles.bentoCornerTL} aria-hidden="true" />
                        <span className={styles.bentoCornerBR} aria-hidden="true" />
                        <div className={styles.bentoFormulaDisplay}>
                          <span>X<sub>s</sub>(jω) = (1/T<sub>s</sub>) Σ X(j(ω − kω<sub>s</sub>))</span>
                        </div>
                        <svg viewBox="0 0 210 42" fill="none" className={styles.bentoMiniSpectrum} aria-hidden="true">
                          <line x1="6" y1="34" x2="204" y2="34" className={styles.bentoSpecAxis} />
                          <path d="M22 34 L46 10 L70 34" className={styles.bentoSpecCopy} />
                          <path d="M82 34 L106 8 L130 34" className={styles.bentoSpecMain} />
                          <path d="M142 34 L166 10 L190 34" className={styles.bentoSpecCopy} />
                          <text x="100" y="41" className={styles.bentoSpecLabel}>0</text>
                          <text x="159" y="41" className={styles.bentoSpecLabel}>+ωs</text>
                          <text x="36" y="41" className={styles.bentoSpecLabel}>−ωs</text>
                        </svg>
                      </div>
                    </div>
                    <div className={styles.bentoCropCallout}>
                      <div className={styles.bentoCalloutHead}>
                        <PagewiseLogo size={13} />
                        <span>Pagewise</span>
                        <span className={styles.bentoMicroTag}>[P.01]</span>
                      </div>
                      <p>
                        {copy(
                          '时域等距采样对应频域以 ωs 周期搬移；只要间隔大于 2ωmax，相邻三角谱就不会重叠。',
                          'Uniform time sampling shifts copies every ωs; spacing above 2ωmax keeps adjacent spectral triangles separate.',
                        )}
                      </p>
                    </div>
                  </div>
                </div>
                <div className={styles.bentoCopy}>
                  <span className={styles.bentoMeta}>
                    <span className={styles.featureIconPedestal} aria-hidden="true">
                      <ScanLine size={12} strokeWidth={1.75} />
                    </span>
                    <span>01 · {copy('视觉框选', 'VISUAL CROP')}</span>
                  </span>
                  <h3>{copy('图表与公式框选', 'Visual selections')}</h3>
                  <p>
                    {copy(
                      '直接框选讲义中的公式、电路图或波形坐标，保留精确选区图像与上下文展开追问。',
                      'Box-select equations, circuits, or plots on the page and discuss them with full visual context anchored.',
                    )}
                  </p>
                </div>
              </m.article>

              {/* Bento 2 (Span 5): 知识网络 (Interactive 3-node graph) */}
              <m.article
                id="feature-graph"
                className={`${styles.featureCard} ${styles.bentoSpan5}`}
                initial={{ opacity: 1, y: 0 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.14 }}
                transition={{ ...gallerySpring, delay: 0.06 }}
              >
                <div className={styles.bentoSpecimen}>
                  <div className={styles.bentoGraphStage}>
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      fill="none"
                      className={styles.bentoGraphSvg}
                      aria-hidden="true"
                    >
                      <line
                        x1="23"
                        y1="28"
                        x2="50"
                        y2="70"
                        vectorEffect="non-scaling-stroke"
                        className={styles.bentoEdge}
                        data-active={graphNodes[activeGraphNode].edges.includes('spectrum-nyquist') ? 'cool' : 'idle'}
                      />
                      <line
                        x1="50"
                        y1="70"
                        x2="77"
                        y2="28"
                        vectorEffect="non-scaling-stroke"
                        className={styles.bentoEdge}
                        data-active={graphNodes[activeGraphNode].edges.includes('nyquist-filter') ? 'aurora' : 'idle'}
                      />
                      <line
                        x1="23"
                        y1="28"
                        x2="77"
                        y2="28"
                        vectorEffect="non-scaling-stroke"
                        className={styles.bentoEdge}
                        strokeDasharray="4 4"
                        data-active={graphNodes[activeGraphNode].edges.includes('spectrum-filter') ? 'cool' : 'idle'}
                      />
                    </svg>
                    <button
                      type="button"
                      className={`${styles.bentoGraphNode} ${styles.graphNodeLeft}`}
                      aria-pressed={activeGraphNode === 'spectrum'}
                      onClick={() => setActiveGraphNode('spectrum')}
                    >
                      <span className={styles.graphNodeDot} />
                      <span>{graphNodes.spectrum.label}</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.bentoGraphNode} ${styles.graphNodeCenter}`}
                      aria-pressed={activeGraphNode === 'nyquist'}
                      onClick={() => setActiveGraphNode('nyquist')}
                    >
                      <span className={styles.graphNodeDot} />
                      <span>{graphNodes.nyquist.label}</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.bentoGraphNode} ${styles.graphNodeRight}`}
                      aria-pressed={activeGraphNode === 'filter'}
                      onClick={() => setActiveGraphNode('filter')}
                    >
                      <span className={styles.graphNodeDot} />
                      <span>{graphNodes.filter.label}</span>
                    </button>
                  </div>
                  <div className={styles.bentoGraphCaption} aria-live="polite">
                    <span className={styles.bentoMicroTag}>{graphNodes[activeGraphNode].page}</span>
                    <span>{graphNodes[activeGraphNode].caption}</span>
                  </div>
                </div>
                <div className={styles.bentoCopy}>
                  <span className={styles.bentoMeta}>02 · {copy('跨页联结', 'GRAPH MEMORY')}</span>
                  <h3>{copy('知识网络', 'Knowledge Network')}</h3>
                  <p>
                    {copy(
                      '点击上方节点查看关联脉络，把散落在不同章节与讲义里的先修概念连成一张清晰星图。',
                      'Click any node above to trace links across lectures and see how prerequisite concepts connect.',
                    )}
                  </p>
                </div>
              </m.article>

              {/* Bento 3 (Span 5): 可溯源笔记 */}
              <m.article
                id="feature-notes"
                className={`${styles.featureCard} ${styles.bentoSpan5}`}
                initial={{ opacity: 1, y: 0 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.14 }}
                transition={gallerySpring}
              >
                <div className={styles.bentoSpecimen}>
                  <div className={styles.bentoTraceStack}>
                    <div className={styles.bentoNoteExcerpt}>
                      <div className={styles.bentoNoteMeta}>
                        <span>{copy('我的笔记 · 边界陷阱', 'Note · Edge case')}</span>
                        <span className={styles.bentoCiteChip}>
                          [P.04]
                          <ArrowUpRight size={11} aria-hidden="true" />
                        </span>
                      </div>
                      <p className={styles.bentoNoteSerif}>
                        {copy(
                          '「事后低通滤波无法消除已经折叠进基带的虚假低频，抗混叠必须前置在采样器之前。」',
                          '“Post-sampling low-pass filters cannot separate folded aliases; anti-aliasing must happen before sampling.”',
                        )}
                      </p>
                    </div>
                    <div className={styles.bentoTraceTether} aria-hidden="true">
                      <span className={styles.bentoTraceLine} />
                      <span className={styles.bentoTraceLabel}>{copy('原页锚点', 'Source anchor')}</span>
                    </div>
                    <div className={styles.bentoSourceRow}>
                      <FileText size={13} aria-hidden="true" />
                      <span className={styles.bentoSourceName}>{copy('采样与混叠 · 第 04 讲.pdf', 'Sampling & aliasing · Lec 04.pdf')}</span>
                      <span className={styles.monoNum}>P.04</span>
                    </div>
                  </div>
                </div>
                <div className={styles.bentoCopy}>
                  <span className={styles.bentoMeta}>03 · {copy('原文回跳', 'BACKLINKS')}</span>
                  <h3>{copy('可溯源笔记', 'Notes grounded in sources')}</h3>
                  <p>
                    {copy(
                      '每条笔记天然携带精确页码锚点，复习时一键回到讲义原始段落与上下文。',
                      'Every saved note carries its exact page citation so reviewing takes you straight back to the source.',
                    )}
                  </p>
                </div>
              </m.article>

              {/* Bento 4 (Span 7): 项目记忆与复习 */}
              <m.article
                id="feature-review"
                className={`${styles.featureCard} ${styles.bentoSpan7}`}
                initial={{ opacity: 1, y: 0 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.14 }}
                transition={{ ...gallerySpring, delay: 0.06 }}
              >
                <div className={styles.bentoSpecimen}>
                  <div className={styles.bentoMemoryLayout}>
                    <div className={styles.bentoMemoryChartWrap}>
                      <div className={styles.bentoMemoryChartHead}>
                        <span>{copy('记忆保持率走势', 'Retention stability')}</span>
                        <span className={styles.bentoMemoryTag}>{copy('系统自动接管', 'Auto-scheduled')}</span>
                      </div>
                      <svg viewBox="0 0 320 90" fill="none" className={styles.bentoMemorySvg} aria-hidden="true">
                        <line x1="12" y1="74" x2="308" y2="74" className={styles.bentoSpecAxis} />
                        <line x1="12" y1="42" x2="308" y2="42" className={styles.heroSvgDashed} strokeDasharray="4 4" />
                        <path
                          d="M16 20 Q 52 54, 92 60"
                          className={styles.bentoDecayGhost}
                          strokeDasharray="3 3"
                        />
                        <path
                          d="M16 20 Q 56 46, 98 48 L 98 18 Q 146 30, 198 33 L 198 13 Q 254 18, 304 20"
                          className={styles.bentoStabilityCurve}
                        />
                        <circle cx="16" cy="20" r="3.5" className={styles.bentoCurveDotWarm} />
                        <circle cx="98" cy="18" r="3.5" className={styles.bentoCurveDotCool} />
                        <circle cx="198" cy="13" r="3.5" className={styles.bentoCurveDotAurora} />
                      </svg>
                    </div>
                    <div className={styles.bentoTimelineRail}>
                      <div className={styles.bentoTimelineItem}>
                        <div className={styles.bentoTimelineTitle}>
                          <span className={styles.scheduleDotWarm} />
                          <strong>{copy('今日 3m', 'Today 3m')}</strong>
                        </div>
                        <span>{copy('修补卡点', 'Repair gap')}</span>
                      </div>
                      <span className={styles.bentoTimelineArrow} aria-hidden="true">→</span>
                      <div className={styles.bentoTimelineItem}>
                        <div className={styles.bentoTimelineTitle}>
                          <span className={styles.scheduleDotCool} />
                          <strong>{copy('3 天后复测', '3d retest')}</strong>
                        </div>
                        <span>{copy('无感唤醒', 'Quiet recall')}</span>
                      </div>
                      <span className={styles.bentoTimelineArrow} aria-hidden="true">→</span>
                      <div className={styles.bentoTimelineItem}>
                        <div className={styles.bentoTimelineTitle}>
                          <span className={styles.scheduleDotAurora} />
                          <strong>{copy('14 天稳固', '14d solid')}</strong>
                        </div>
                        <span>{copy('考前省心', 'Exam ready')}</span>
                      </div>
                    </div>
                  </div>
                </div>
                <div className={styles.bentoCopy}>
                  <span className={styles.bentoMeta}>04 · {copy('静默排期', 'SILENT REVIEW')}</span>
                  <h3>{copy('项目记忆与复习', 'Course memory and review')}</h3>
                  <p>
                    {copy(
                      '按课程记录你的真实疑问与卡点，在快要遗忘前推送 3 分钟心流复测，不用手动建卡片。',
                      'Tracks real stumbling points per course and schedules 3-minute recall nudges right before memory fades.',
                    )}
                  </p>
                </div>
              </m.article>

              {/* Bento 5 (Span 6): 模型切换与个人 API (Interactive segmented switcher) */}
              <m.article
                id="feature-model"
                className={`${styles.featureCard} ${styles.bentoSpan6}`}
                initial={{ opacity: 1, y: 0 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.14 }}
                transition={gallerySpring}
              >
                <div className={styles.bentoSpecimen}>
                  <div className={styles.bentoModelBox}>
                    <SpringLayoutGroup id={modelGroupId}>
                      <div
                        className={styles.bentoSegmented}
                        role="tablist"
                        aria-label={copy('切换示例模型', 'Switch sample model')}
                      >
                        {modelSpecs.map((item) => {
                          const selected = activeModel === item.id;
                          return (
                            <button
                              key={item.id}
                              id={`${modelGroupId}-tab-${item.id}`}
                              type="button"
                              role="tab"
                              aria-selected={selected}
                              aria-controls={`${modelGroupId}-panel`}
                              tabIndex={selected ? 0 : -1}
                              className={styles.bentoSegBtn}
                              onClick={() => setActiveModel(item.id)}
                              onKeyDown={(event) => handleRovingKeyDown(event, modelIds, activeModel, setActiveModel)}
                            >
                              {selected && (
                                <SpringPill layoutId={`${modelGroupId}-pill`} className={styles.bentoSegPill} />
                              )}
                              <span className={styles.bentoSegLabel}>{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </SpringLayoutGroup>
                    <div
                      id={`${modelGroupId}-panel`}
                      role="tabpanel"
                      aria-labelledby={`${modelGroupId}-tab-${activeModel}`}
                      className={styles.bentoModelStatus}
                      aria-live="polite"
                    >
                      <div className={styles.bentoModelStatusTop}>
                        <span className={styles.bentoModelBadge}>
                          <Cpu size={12} aria-hidden="true" />
                          <strong>{activeModelSpec.label}</strong>
                          <span className={styles.bentoModelSlash}>/</span>
                          <span>{activeModelSpec.tag}</span>
                        </span>
                        <span className={styles.bentoModelRoute}>{activeModelSpec.route}</span>
                      </div>
                      <p className={styles.bentoModelDesc}>{activeModelSpec.detail}</p>
                    </div>
                  </div>
                </div>
                <div className={styles.bentoCopy}>
                  <span className={styles.bentoMeta}>05 · {copy('模型自由', 'MODEL ROUTING')}</span>
                  <h3>{copy('模型切换与个人 API', 'Model choice and your own API')}</h3>
                  <p>
                    {copy(
                      '不同学科按需切换模型；既可即开即用，也支持随时填入个人 API Key 直连调用。',
                      'Switch models per question on the fly, or plug in your personal API key whenever you prefer.',
                    )}
                  </p>
                </div>
              </m.article>

              {/* Bento 6 (Span 6): 明暗阅读主题 (LIVE Interactive 4-Surface Switcher) */}
              <m.article
                id="feature-themes"
                className={`${styles.featureCard} ${styles.bentoSpan6}`}
                initial={{ opacity: 1, y: 0 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.14 }}
                transition={{ ...gallerySpring, delay: 0.06 }}
              >
                <div className={styles.bentoSpecimen}>
                  <div className={styles.bentoThemeLab}>
                    <div
                      className={styles.bentoSwatchRow}
                      role="radiogroup"
                      aria-label={copy('预览阅读画布主题', 'Preview reading canvas theme')}
                    >
                      {surfaceOptions.map((surface) => {
                        const selected = activeSurface === surface.id;
                        return (
                          <button
                            key={surface.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            tabIndex={selected ? 0 : -1}
                            className={styles.bentoSwatchBtn}
                            onClick={() => setActiveSurface(surface.id)}
                            onKeyDown={(event) => handleRovingKeyDown(event, surfaceIds, activeSurface, setActiveSurface)}
                          >
                            <span
                              className={styles.bentoSwatchDot}
                              data-swatch={surface.id}
                              aria-hidden="true"
                            />
                            <span>{surface.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div
                      className={styles.bentoMiniReader}
                      data-specimen-theme={activeSurface}
                    >
                      <div className={styles.bentoMiniReaderBar}>
                        <span>{copy('信号与系统 · 第 04 讲', 'Signals · Lecture 04')}</span>
                        <span className={styles.monoNum}>
                          {surfaceOptions.find(s => s.id === activeSurface)?.meta}
                        </span>
                      </div>
                      <div className={styles.bentoMiniReaderSheet}>
                        <strong>{copy('奈奎斯特采样准则', 'Nyquist criterion')}</strong>
                        <p>
                          {copy(
                            '当采样率严格大于 2fmax 时，信号可由理想低通滤波器无失真重建。',
                            'When sampling stays strictly above 2fmax, an ideal low-pass filter reconstructs the signal cleanly.',
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
                <div className={styles.bentoCopy}>
                  <span className={styles.bentoMeta}>06 · {copy('四阶画布', 'FOUR SURFACES')}</span>
                  <h3>{copy('明暗阅读主题', 'Light and dark reading')}</h3>
                  <p>
                    {copy(
                      '点击切换 4 种护眼表面：柔和石膏、纯白纸面、暗夜墨石与纯黑 OLED，长时间精读不刺眼。',
                      'Click any swatch to preview all four surfaces—soft stone, pure white, dark obsidian, and pure OLED.',
                    )}
                  </p>
                </div>
              </m.article>
            </div>
            </FluidScrollSurface>
          </section>

          <section className={styles.closing} aria-labelledby="closing-title">
            <div className={styles.closingOpticalGrid} aria-hidden="true" />
            <FluidScrollSurface enabled={fluidEnabled} lift={36} scaleFrom={0.975} opacityFrom={0.8}>
            <div className={styles.closingGrid}>
              <div className={styles.closingContent}>
                <span className={styles.sectionIndex}>
                  {copy('04 / 从下一页开始', '04 / START WITH THE NEXT PAGE')}
                </span>
                <h2 id="closing-title">{copy('从下一页开始。', 'Start with the next page.')}</h2>
                <p className={styles.closingSub}>
                  {copy(
                    '导入你的第一份讲义，在原文旁建立真正经得起遗忘考验的理解。',
                    'Bring your first lecture and build understanding beside the page that actually lasts.',
                  )}
                </p>
              </div>
              <div className={styles.closingActionCol}>
                <div className={styles.closingActions}>
                  <a className={styles.primaryBtn} href="/login?mode=register">
                    <span>{t('创建账号')}</span>
                    <ArrowRight size={15} className={styles.ctaArrow} aria-hidden="true" />
                  </a>
                  <a className={styles.closingTextLink} href="/login">
                    {copy('已有账号？打开工作区', 'Already have an account? Open workspace')}
                  </a>
                </div>
                <p className={styles.closingFootnote}>
                  {copy('PDF · PPTX 原版排版 · 支持自有 API Key', 'Native PDF & PPTX · BYOK supported')}
                </p>
              </div>
            </div>
            </FluidScrollSurface>
          </section>
        </div>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerGrid}>
            <div className={styles.footerBrandCol}>
              <a href="#landing-top" className={styles.footerBrandLockup}>
                <span className={styles.brandMark} aria-hidden="true">
                  <PagewiseLogo size={15} />
                </span>
                <strong>{copy('页边 Pagewise', 'Pagewise')}</strong>
              </a>
              <p className={styles.footerStatement}>
                {copy(
                  '面向深度学习者的沉浸式讲义阅读器：原文旁追问，静默接管遗忘排期与跨页知识星图。',
                  'An attentive study reader for deep comprehension: ask in the margins while memory and links run quietly.',
                )}
              </p>
              <span className={styles.footerCopyNote}>{t('页边 Pagewise · 独立学习阅读器')}</span>
            </div>

            <div className={styles.footerCol}>
              <span className={styles.footerColTitle}>{copy('产品能力', 'Features')}</span>
              <ul className={styles.footerLinkList}>
                <li><a href="#feature-crop">{copy('图表与公式框选', 'Visual selections')}</a></li>
                <li><a href="#feature-graph">{copy('知识网络', 'Knowledge Network')}</a></li>
                <li><a href="#feature-notes">{copy('可溯源笔记', 'Source-anchored notes')}</a></li>
                <li><a href="#feature-themes">{copy('明暗阅读主题', 'Reading themes')}</a></li>
              </ul>
            </div>

            <div className={styles.footerCol}>
              <span className={styles.footerColTitle}>{copy('使用流程', 'Workflow')}</span>
              <ul className={styles.footerLinkList}>
                <li><a href="#preview">{copy('30 秒工作区试玩', '30s interactive demo')}</a></li>
                <li><a href="#step-import">{copy('导入讲义资料', 'Import lectures')}</a></li>
                <li><a href="#step-ask">{copy('在原文旁提问', 'Ask beside the source')}</a></li>
                <li><a href="#step-review">{copy('连起笔记与复习', 'Connect & review')}</a></li>
              </ul>
            </div>

            <div className={styles.footerCol}>
              <span className={styles.footerColTitle}>{copy('开始使用', 'Get started')}</span>
              <ul className={styles.footerLinkList}>
                <li><a href="/login">{t('登录')}</a></li>
                <li><a href="/login?mode=register">{t('注册')}</a></li>
                <li><a href="#preview">{copy('查看示例讲义', 'Inspect sample slide')}</a></li>
              </ul>
            </div>
          </div>

          <div className={styles.footerColophon}>
            <span className={styles.footerColophonMeta}>
              <span className={styles.colophonDot} aria-hidden="true" />
              <span className={styles.monoNum}>EDITORIAL ATELIER</span>
              <span aria-hidden="true">·</span>
              <span>{copy('浅色石膏 · 纯白 · 暗夜墨石 · 纯黑 OLED', 'Stone · White · Obsidian · OLED')}</span>
            </span>
            <a className={styles.footerTopLink} href="#landing-top">
              {copy('回到顶部', 'Back to top')}
              <ArrowUp size={12} aria-hidden="true" />
            </a>
          </div>

          <div className={styles.footerWatermark} aria-hidden="true">
            PAGEWISE
          </div>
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
