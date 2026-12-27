'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle,
  BookOpen,
  Download,
  FileText,
  FolderOpen,
  Globe,
  Keyboard,
  MessageSquareText,
  Monitor,
  Moon,
  Network,
  Newspaper,
  NotebookPen,
  Palette,
  Plug,
  Plus,
  Quote,
  RotateCcw,
  ScanText,
  Search,
  Sigma,
  Sparkles,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import type { BackgroundPreset } from '../lib/appearance';
import { buildAutoPilotFlowPlan, type AutoPilotFlashcardInput } from '../lib/auto-pilot-flow';
import type { StudyNote } from '../lib/notebook-model';
import { parsePageJumpQuery, STUDY_SHORTCUTS, type ShortcutCategory } from '../lib/shortcuts-model';
import { docTitle, searchStudy, type StudySearchResult } from '../lib/study-search';
import type {
  AutoPilotFlowStep,
  FlowLaunchRequest,
  MemoryInsightsResponse,
  TodayReviewItem,
} from '../lib/v4-memory-contract';
import { discussionTitle, latestQuestionTime, type Discussion, type StudyDoc } from '../lib/workspace-model';
import { DEFAULT_BOTTOM_SHEET_SNAP_POINTS, useBottomSheetDrag } from '../hooks/useBottomSheetDrag';
import { useLocale } from './LocaleProvider';
import './command-palette.css';

export type AcademicToolTab = 'formula_ocr' | 'handout_purify' | 'smart_exam' | 'verify' | 'sync';

export type CommandPaletteEntry = {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  keywords?: string;
  shortcut?: string[];
  icon:
    | 'action'
    | 'project'
    | 'doc'
    | 'question'
    | 'answer'
    | 'excerpt'
    | 'note'
    | 'theme'
    | 'system'
    | 'canvas'
    | 'language'
    | 'weakness'
    | 'focus'
    | 'toolbox'
    | 'ocr'
    | 'sparkle'
    | 'digest'
    | 'export'
    | 'graph'
    | 'review'
    | 'shortcuts'
    | 'import'
    | 'model';
  run: () => void;
};

export type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
  controllerRef?: MutableRefObject<{toggle: () => void} | null>;
  docs: readonly StudyDoc[];
  sampleDoc?: StudyDoc;
  threads: readonly Discussion[];
  notes: readonly StudyNote[];
  insights?: MemoryInsightsResponse | null;
  flashcards?: readonly AutoPilotFlashcardInput[];
  activeProject?: string | null;
  reading: boolean;
  currentPage?: number;
  pageCount?: number;
  resolvedTheme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSetTheme?: (theme: 'system' | 'light' | 'dark') => void;
  onSetBackground?: (background: BackgroundPreset) => void;
  onToggleCrop?: () => void;
  onJumpPage?: (page: number) => void;
  onOpenDoc: (doc: StudyDoc, page?: number, threadId?: string) => void;
  onOpenSample?: () => void;
  onOpenWeakness?: (item: TodayReviewItem) => void;
  onLaunchFlow?: (req: FlowLaunchRequest) => void;
  onAskInCurrentDoc?: (prompt: string) => void;
  onOpenNote: (noteId: string) => void;
  onOpenNotebook: () => void;
  onOpenNetwork: () => void;
  onOpenReview: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onOpenShortcuts: () => void;
  onOpenProject?: (project: string) => void;
  onOpenModelSource?: () => void;
  onOpenFocus?: () => void;
  onOpenToolbox?: () => void;
  onOpenToolTab?: (tab: AcademicToolTab) => void;
  onOpenDigest?: () => void;
};

const BUILTIN_SAMPLE_DOC: StudyDoc = {
  id: 'sample',
  name: '采样与混叠.pdf',
  kind: 'pdf',
  course: '信号与系统',
};

const MOBILE_QUERY = '(max-width: 767px)';

function subscribeMobile(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener?.('change', onStoreChange);
  return () => mql.removeEventListener?.('change', onStoreChange);
}

function getMobileSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(MOBILE_QUERY).matches;
}

function subscribePlatform(): () => void {
  return () => {};
}

function getMacSnapshot(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform);
}

function highlightCommandMatches(text: string, query: string): ReactNode {
  const needle = query.trim();
  if (!needle) return text;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(`(${escaped})`, 'gi');
  const normalizedNeedle = needle.toLocaleLowerCase();
  return text.split(matcher).map((part, index) => (
    part.toLocaleLowerCase() === normalizedNeedle
      ? <mark key={`${part}-${index}`} className="cmd-match">{part}</mark>
      : <span key={`${part}-${index}`}>{part}</span>
  ));
}

function EntryIcon({ kind, resolvedTheme }: { kind: CommandPaletteEntry['icon']; resolvedTheme: 'light' | 'dark' }) {
  switch (kind) {
    case 'project': return <FolderOpen size={16} aria-hidden="true" />;
    case 'doc': return <FileText size={16} aria-hidden="true" />;
    case 'question': return <MessageSquareText size={16} aria-hidden="true" />;
    case 'answer': return <BookOpen size={16} aria-hidden="true" />;
    case 'excerpt': return <Quote size={16} aria-hidden="true" />;
    case 'note': return <NotebookPen size={16} aria-hidden="true" />;
    case 'theme': return resolvedTheme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />;
    case 'system': return <Monitor size={16} aria-hidden="true" />;
    case 'canvas': return <Palette size={16} aria-hidden="true" />;
    case 'language': return <Globe size={16} aria-hidden="true" />;
    case 'weakness': return <AlertTriangle size={16} aria-hidden="true" />;
    case 'focus': return <Timer size={16} aria-hidden="true" />;
    case 'toolbox': return <Sigma size={16} aria-hidden="true" />;
    case 'ocr': return <ScanText size={16} aria-hidden="true" />;
    case 'sparkle': return <Sparkles size={16} aria-hidden="true" />;
    case 'digest': return <Newspaper size={16} aria-hidden="true" />;
    case 'export': return <Download size={16} aria-hidden="true" />;
    case 'graph': return <Network size={16} aria-hidden="true" />;
    case 'review': return <RotateCcw size={16} aria-hidden="true" />;
    case 'shortcuts': return <Keyboard size={16} aria-hidden="true" />;
    case 'import': return <Plus size={16} aria-hidden="true" />;
    case 'model': return <Plug size={16} aria-hidden="true" />;
    default: return <BookOpen size={16} aria-hidden="true" />;
  }
}

export function CommandPalette({
  open,
  onClose: onClosed,
  controllerRef,
  docs,
  sampleDoc = BUILTIN_SAMPLE_DOC,
  threads,
  notes,
  insights = null,
  flashcards = [],
  activeProject = null,
  reading,
  currentPage = 1,
  pageCount = 0,
  resolvedTheme,
  onToggleTheme,
  onSetTheme,
  onSetBackground,
  onToggleCrop,
  onJumpPage,
  onOpenDoc,
  onOpenSample,
  onOpenWeakness,
  onLaunchFlow,
  onAskInCurrentDoc,
  onOpenNote,
  onOpenNotebook,
  onOpenNetwork,
  onOpenReview,
  onOpenImport,
  onOpenExport,
  onOpenShortcuts,
  onOpenProject,
  onOpenModelSource,
  onOpenFocus,
  onOpenToolbox,
  onOpenToolTab,
  onOpenDigest,
}: CommandPaletteProps) {
  const { t, locale, setLocale } = useLocale();
  const isMobile = useSyncExternalStore(subscribeMobile, getMobileSnapshot, () => false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [keyboardNavSeq, setKeyboardNavSeq] = useState(0);
  const lastScrolledSeqRef = useRef(0);
  const openerRef = useRef<HTMLElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closingRef = useRef(false);
  const [closing, setClosing] = useState(false);
  const [listScrolled, setListScrolled] = useState(false);
  const isMac = useSyncExternalStore(subscribePlatform, getMacSnapshot, () => false);
  const [inputMode, setInputMode] = useState<'keyboard' | 'pointer'>('keyboard');
  const pointerRef = useRef<{x: number; y: number} | null>(null);
  const onClose = useCallback((mode: 'handoff' | 'cancel' = 'handoff') => {
    if (closingRef.current && mode === 'cancel') return;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    const finish = () => {
      closeTimerRef.current = null;
      dialogRef.current?.close();
      if (mode === 'handoff') flushSync(onClosed);
      else {
        onClosed();
        requestAnimationFrame(() => {
          const opener = openerRef.current;
          if (opener?.isConnected && !document.querySelector('dialog[open]')
            && (document.activeElement === document.body || document.activeElement === opener)) opener.focus();
        });
      }
    };
    if (mode === 'handoff') {
      finish();
      return;
    }
    closingRef.current = true;
    setClosing(true);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeTimerRef.current = setTimeout(finish, reduced ? 0 : 120);
  }, [onClosed]);
  useEffect(() => {
    if (controllerRef) controllerRef.current = {toggle: () => {
      if (closingRef.current) {
        if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
        closingRef.current = false;
        setClosing(false);
        inputRef.current?.focus();
      } else onClose('cancel');
    }};
    return () => {
      if (controllerRef) controllerRef.current = null;
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, [controllerRef, onClose]);

  const drag = useBottomSheetDrag({
    snapPoints: DEFAULT_BOTTOM_SHEET_SNAP_POINTS,
    onClose: () => onClose('cancel'),
    enabled: open && isMobile,
    sheetRef: dialogRef,
    scrollRef: listRef,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
      closingRef.current = false;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear stale exit state before a rapid reopen.
      setClosing(false);
      setQuery('');
      setActiveIndex(0);
      setListScrolled(false);
      if (!dialog.open) {
        openerRef.current = document.activeElement as HTMLElement | null;
        dialog.showModal();
      }
      if (listRef.current) listRef.current.scrollTop = 0;
      const frame = requestAnimationFrame(() => {
        if (listRef.current) listRef.current.scrollTop = 0;
        inputRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }
    if (dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const updateScrollState = () => setListScrolled(list.scrollTop > 0);
    updateScrollState();
    list.addEventListener('scroll', updateScrollState, { passive: true });
    return () => list.removeEventListener('scroll', updateScrollState);
  }, [open]);

  const indexedDocs = useMemo<StudyDoc[]>(() => {
    const hasSample = docs.some(
      d => d.id === sampleDoc.id || (d.name === sampleDoc.name && d.kind === sampleDoc.kind && d.course === sampleDoc.course),
    );
    return hasSample ? [...docs] : [...docs, sampleDoc];
  }, [docs, sampleDoc]);

  const weaknessItems = useMemo<TodayReviewItem[]>(() => {
    if (!insights) return [];
    const seen = new Set<string>();
    const combined: TodayReviewItem[] = [];
    for (const item of [...insights.todayQueue, ...insights.extraRecommended]) {
      const key = `${item.course}::${item.topicKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(item);
    }
    return combined;
  }, [insights]);

  const topAutoPilotSteps = useMemo<readonly AutoPilotFlowStep[]>(() => {
    const plan = buildAutoPilotFlowPlan({
      insights,
      flashcards,
      docs: indexedDocs,
      courseScope: reading ? activeProject : null,
      budgetMinutes: 'all',
    });
    return plan.steps.slice(0, 3);
  }, [insights, flashcards, indexedDocs, reading, activeProject]);

  const entries = useMemo<Array<CommandPaletteEntry & { closeMode?: 'handoff' | 'cancel' }>>(() => {
    const list: Array<CommandPaletteEntry & { closeMode?: 'handoff' | 'cancel' }> = [];
    const trimmed = query.trim();
    const lower = trimmed.toLocaleLowerCase();

    const openTool = (tab: AcademicToolTab) => {
      if (onOpenToolTab) onOpenToolTab(tab);
      else if (onOpenToolbox) onOpenToolbox();
    };

    const openWeakness = (item: TodayReviewItem) => {
      if (onOpenWeakness) onOpenWeakness(item);
      else if (onLaunchFlow) {
        onLaunchFlow({
          course: item.course,
          topicKeys: [item.topicKey],
        });
      } else {
        onOpenReview();
      }
    };

    const runFlowStep = (step: AutoPilotFlowStep) => {
      if (onLaunchFlow) {
        onLaunchFlow({
          course: step.course,
          docId: step.docId ?? null,
          ...(step.topicKey ? { topicKeys: [step.topicKey] } : {}),
          entryStepId: step.id,
        });
        return;
      }
      const matchedWeakness = step.topicKey
        ? weaknessItems.find(item => item.course === step.course && item.topicKey === step.topicKey)
        : undefined;
      if (matchedWeakness && onOpenWeakness) {
        onOpenWeakness(matchedWeakness);
        return;
      }
      onOpenReview();
    };

    // Direct page jump when reading (e.g. "p12" or "第12页")
    if (reading && pageCount > 0 && onJumpPage) {
      const targetPage = parsePageJumpQuery(trimmed, pageCount);
      if (targetPage !== null) {
        list.push({
          id: `jump-${targetPage}`,
          group: t('快速跳转'),
          title: t('跳转到第 {0} 页', { 0: targetPage }),
          subtitle: t('当前第 {0} / {1} 页', { 0: currentPage, 1: pageCount }),
          icon: 'action',
          closeMode: 'cancel',
          run: () => { onJumpPage(targetPage); },
        });
      }
    }

    const baseActions: Array<CommandPaletteEntry & { closeMode?: 'handoff' | 'cancel' }> = [
      {
        id: 'act-review',
        group: t('常用命令'),
        title: t('进入主动回忆闪卡复习'),
        subtitle: t('按薄弱优先与间隔曲线刷复习卡片'),
        keywords: 'review flashcard fsrs flow 心流 闪卡 复习 薄弱点',
        icon: 'review',
        run: () => {
          if (onLaunchFlow) {
            onLaunchFlow({ course: reading ? activeProject : null });
          } else {
            onOpenReview();
          }
        },
      },
      {
        id: 'act-network',
        group: t('常用命令'),
        title: t('打开知识网络'),
        subtitle: t('按知识类型与掌握度聚类查看关联'),
        keywords: 'graph network knowledge constellation 星图 知识网络 图谱',
        icon: 'graph',
        run: () => { onOpenNetwork(); },
      },
      {
        id: 'act-notebook',
        group: t('常用命令'),
        title: locale === 'en' ? 'Open notebook' : '打开笔记本',
        subtitle: t('整理与检索所有学习笔记'),
        keywords: 'notebook notes 笔记 笔记本',
        icon: 'note',
        run: () => { onOpenNotebook(); },
      },
      {
        id: 'act-export',
        group: t('常用命令'),
        title: t('一键导出复习讲义'),
        subtitle: t('导出结构化 Markdown 或打印版复习提纲'),
        keywords: 'export markdown 导出 讲义',
        icon: 'export',
        run: () => { onOpenExport(); },
      },
      {
        id: 'act-import',
        group: t('常用命令'),
        title: t('导入新讲义'),
        subtitle: t('上传 PDF 或 PPTX 课程课件'),
        keywords: 'import upload pdf pptx 上传 导入 讲义',
        icon: 'import',
        run: () => { onOpenImport(); },
      },
      {
        id: 'act-model-source',
        group: t('常用命令'),
        title: t('模型来源'),
        subtitle: t('配置站点默认、个人 API 或订阅账号'),
        keywords: 'model api provider key byok 模型 来源',
        icon: 'model',
        run: () => {
          if (onOpenModelSource) onOpenModelSource();
          else if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('pagewise:open-model-source'));
          }
        },
      },
      {
        id: 'act-shortcuts',
        group: t('常用命令'),
        title: t('查看快捷键速查表'),
        subtitle: t('阅读翻页、高亮标色与闪卡键盘操作'),
        keywords: 'shortcuts keyboard 快捷键',
        shortcut: ['?'],
        icon: 'shortcuts',
        run: () => { onOpenShortcuts(); },
      },
    ];

    if (onOpenFocus) {
      baseActions.push({
        id: 'act-focus',
        group: t('常用命令'),
        title: t('专注模式'),
        subtitle: t('开启或收起沉浸专注计时'),
        keywords: 'focus pomodoro timer 专注 结界 番茄钟',
        icon: 'focus',
        run: () => { onOpenFocus(); },
      });
    }
    if (onOpenDigest) {
      baseActions.push({
        id: 'act-digest',
        group: t('常用命令'),
        title: t('学习日报'),
        subtitle: t('查看今日学习与薄弱点日报'),
        keywords: 'digest daily report constellation 日报 星图',
        icon: 'digest',
        run: () => { onOpenDigest(); },
      });
    }

    const toolActions: Array<CommandPaletteEntry & { closeMode?: 'handoff' | 'cancel' }> = (onOpenToolTab || onOpenToolbox) ? [
      {
        id: 'act-tool-verify',
        group: t('学术工具'),
        title: t('公式验算'),
        subtitle: t('检验推导步骤、矩阵与边界条件'),
        keywords: 'toolbox mcp verify formula math 工具箱 公式 验算 推导',
        icon: 'toolbox',
        run: () => openTool('verify'),
      },
      {
        id: 'act-tool-ocr',
        group: t('学术工具'),
        title: t('公式 OCR 识别'),
        subtitle: t('识别截图或页面公式并转为 LaTeX'),
        keywords: 'toolbox mcp ocr latex formula 工具箱 识别 公式',
        icon: 'ocr',
        run: () => openTool('formula_ocr'),
      },
      {
        id: 'act-tool-purify',
        group: t('学术工具'),
        title: t('讲义去水印与净化'),
        subtitle: t('去除讲义水印、批注底纹并重排 PDF'),
        keywords: 'toolbox mcp purify watermark pdf 工具箱 去水印 净化 讲义',
        icon: 'sparkle',
        run: () => openTool('handout_purify'),
      },
      {
        id: 'act-tool-exam',
        group: t('学术工具'),
        title: t('智能组卷与刷题'),
        subtitle: t('按薄弱点生成模拟试卷与解析'),
        keywords: 'toolbox mcp exam quiz paper 工具箱 组卷 刷题 模拟卷',
        icon: 'action',
        run: () => openTool('smart_exam'),
      },
      {
        id: 'act-tool-sync',
        group: t('学术工具'),
        title: t('笔记同步（Obsidian / Notion）'),
        subtitle: t('连接本地 Obsidian 或 Notion 双向同步'),
        keywords: 'toolbox mcp sync obsidian notion vault 工具箱 同步 笔记',
        icon: 'export',
        run: () => openTool('sync'),
      },
    ] : [];

    if (reading && onToggleCrop) {
      baseActions.push({
        id: 'act-crop',
        group: t('讲义阅读器'),
        title: locale === 'en' ? 'Crop figure or formula' : '框选图表/公式',
        keywords: 'crop figure formula screenshot 框选 截图 公式',
        shortcut: ['C'],
        icon: 'action',
        closeMode: 'cancel',
        run: () => { onToggleCrop(); },
      });
    }

    const appearanceActions: Array<CommandPaletteEntry & { closeMode?: 'handoff' | 'cancel' }> = [
      {
        id: 'act-theme',
        group: t('外观与语言'),
        title: resolvedTheme === 'dark' ? t('切换为浅色模式') : t('切换为深色模式'),
        subtitle: t('护眼阅读主题即时切换'),
        keywords: 'theme dark light toggle mode 主题 浅色 深色 暗色 护眼',
        icon: 'theme',
        closeMode: 'cancel',
        run: () => { onToggleTheme(); },
      },
      ...(onSetTheme ? [{
        id: 'act-theme-system',
        group: t('外观与语言'),
        title: t('主题：跟随系统'),
        subtitle: t('自动跟随操作系统明暗外观'),
        keywords: 'theme system auto 主题 跟随系统',
        icon: 'system' as const,
        closeMode: 'cancel' as const,
        run: () => { onSetTheme('system'); },
      }] : []),
      ...(onSetBackground ? [
        {
          id: 'act-bg-paper',
          group: t('外观与语言'),
          title: t('画布底色：柔和'),
          subtitle: t('护眼纸感底色，随明暗主题适配'),
          keywords: 'canvas background paper soft 底色 柔和 纸感',
          icon: 'canvas' as const,
          closeMode: 'cancel' as const,
          run: () => { onSetBackground('paper'); },
        },
        {
          id: 'act-bg-white',
          group: t('外观与语言'),
          title: t('画布底色：纯白'),
          subtitle: t('高亮度纯白底色（自动切浅色）'),
          keywords: 'canvas background white pure 底色 纯白',
          icon: 'canvas' as const,
          closeMode: 'cancel' as const,
          run: () => { onSetBackground('white'); },
        },
        {
          id: 'act-bg-black',
          group: t('外观与语言'),
          title: t('画布底色：OLED 纯黑'),
          subtitle: t('OLED 纯黑底色（自动切深色）'),
          keywords: 'canvas background black oled dark 底色 纯黑',
          icon: 'canvas' as const,
          closeMode: 'cancel' as const,
          run: () => { onSetBackground('black'); },
        },
      ] : []),
      {
        id: 'act-language',
        group: t('外观与语言'),
        title: locale === 'en' ? t('切换界面语言：简体中文') : t('切换界面语言：English'),
        subtitle: locale === 'en' ? t('即时切换界面为简体中文') : t('即时切换界面为英文'),
        keywords: 'language locale english chinese zh en 语言 英文 中文 切换',
        icon: 'language',
        closeMode: 'cancel',
        run: () => { setLocale(locale === 'en' ? 'zh-CN' : 'en'); },
      },
    ];

    const allActions = [...baseActions, ...toolActions, ...appearanceActions];

    if (trimmed) {
      const matchedWeaknesses = weaknessItems
        .filter(item =>
          `${item.topic} ${item.course} ${item.humanSummary} ${item.latestMisconception ?? ''}`
            .toLocaleLowerCase()
            .includes(lower),
        )
        .slice(0, 5);
      for (const item of matchedWeaknesses) {
        list.push({
          id: `weakness:${item.course}:${item.topicKey}`,
          group: t('今日薄弱点'),
          title: item.topic,
          subtitle: `${item.course} · ${item.humanSummary}`,
          icon: 'weakness',
          run: () => openWeakness(item),
        });
      }

      const searchGroups = searchStudy({
        docs: indexedDocs,
        threads: [...threads],
        notes: [...notes],
        query: trimmed,
        project: '',
        locale,
      });
      const openHit = (result: StudySearchResult) => {
        if (result.kind === 'project') {
          onOpenProject?.(result.title);
          return;
        }
        if (result.kind === 'note' && result.noteId) {
          onOpenNote(result.noteId);
          return;
        }
        const doc = indexedDocs.find(d => d.id === result.docId);
        if (doc) onOpenDoc(doc, result.page, result.threadId);
      };
      for (const group of searchGroups) {
        for (const result of group.results.slice(0, 5)) {
          list.push({
            id: result.key,
            group: group.label,
            title: result.title,
            subtitle: result.snippet ? `${result.meta} · ${result.snippet}` : result.meta,
            icon: result.kind,
            run: () => openHit(result),
          });
        }
      }

      const matchedActions = allActions.filter(item =>
        `${item.title} ${item.subtitle ?? ''} ${item.keywords ?? ''}`.toLocaleLowerCase().includes(lower));
      list.push(...matchedActions);
    } else {
      // Empty query: top 3 Auto-Pilot priorities first, then recent Q&A, recent docs, tools & commands
      if (topAutoPilotSteps.length > 0) {
        for (const step of topAutoPilotSteps) {
          list.push({
            id: `autopilot:${step.id}`,
            group: t('此刻最该做的 3 件事'),
            title: step.topic ?? step.reason,
            subtitle: `${step.course} · ${step.reason}`,
            icon: step.kind === 'repair_quiz' || step.kind === 'prereq_warmup' ? 'weakness' : 'review',
            run: () => runFlowStep(step),
          });
        }
      } else {
        for (const item of weaknessItems.slice(0, 3)) {
          list.push({
            id: `weakness:${item.course}:${item.topicKey}`,
            group: t('今日薄弱点'),
            title: item.topic,
            subtitle: `${item.course} · ${item.humanSummary}`,
            icon: 'weakness',
            run: () => openWeakness(item),
          });
        }
      }

      const docMap = new Map(indexedDocs.map(d => [d.id, d]));
      const recentThreads = [...threads]
        .filter(item => !item.id.startsWith('draft-') && item.messages.some(m => m.role === 'user') && docMap.has(item.docId))
        .sort((a, b) => latestQuestionTime(b) - latestQuestionTime(a))
        .slice(0, 4);
      for (const item of recentThreads) {
        const doc = docMap.get(item.docId)!;
        list.push({
          id: `recent-qa:${item.id}`,
          group: t('历史问答'),
          title: discussionTitle(item, locale),
          subtitle: `${docTitle(doc)} · ${t('第 {page} 页', { page: item.page })}`,
          icon: 'question',
          run: () => { onOpenDoc(doc, item.page, item.id); },
        });
      }

      const recentDocs = [...indexedDocs]
        .sort((a, b) => (b.visited || 0) - (a.visited || 0))
        .slice(0, 4);
      for (const doc of recentDocs) {
        list.push({
          id: `recent:${doc.id}`,
          group: t('最近讲义'),
          title: docTitle(doc),
          subtitle: doc.id === 'sample'
            ? `${doc.course} · ${t('示例讲义')}`
            : `${doc.course} · ${doc.kind.toUpperCase()}`,
          icon: 'doc',
          run: () => { onOpenDoc(doc); },
        });
      }

      list.push(...allActions);
    }

    return list;
  }, [
    query, reading, pageCount, onJumpPage, currentPage, resolvedTheme, t, locale, setLocale,
    indexedDocs, threads, notes, weaknessItems, topAutoPilotSteps, activeProject,
    onOpenReview, onOpenNetwork, onOpenNotebook, onOpenExport, onOpenImport, onOpenModelSource,
    onToggleTheme, onSetTheme, onSetBackground, onToggleCrop, onOpenShortcuts, onOpenProject,
    onOpenNote, onOpenDoc, onOpenWeakness, onLaunchFlow, onOpenFocus, onOpenToolbox, onOpenToolTab,
    onOpenDigest,
  ]);

  const clampedIndex = entries.length > 0 ? Math.min(activeIndex, entries.length - 1) : 0;
  const activeOptionId = entries[clampedIndex] ? `${listboxId}-opt-${clampedIndex}` : undefined;

  useEffect(() => {
    if (!open) {
      lastScrolledSeqRef.current = keyboardNavSeq;
      return;
    }
    if (keyboardNavSeq === 0 || keyboardNavSeq === lastScrolledSeqRef.current) return;
    lastScrolledSeqRef.current = keyboardNavSeq;
    const activeEl = listRef.current?.querySelector<HTMLElement>('.cmd-item.is-active');
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [open, clampedIndex, keyboardNavSeq]);

  const grouped = useMemo(() => {
    const map = new Map<string, Array<{ entry: (typeof entries)[number]; index: number }>>();
    entries.forEach((entry, index) => {
      const bucket = map.get(entry.group) ?? [];
      bucket.push({ entry, index });
      map.set(entry.group, bucket);
    });
    return [...map.entries()];
  }, [entries]);

  const trimmedQuery = query.trim();
  const liveAnnouncement = trimmedQuery
    ? (entries.length > 0 ? t('找到 {count} 条结果', { count: entries.length }) : t('没有找到匹配结果'))
    : '';

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      className={isMobile ? 'cmd-dialog cmd-dialog--sheet' : 'cmd-dialog pw-glass-3'}
      style={isMobile ? drag.sheetStyle : undefined}
      aria-label={t('全局命令与搜索面板')}
      data-closing={closing ? 'true' : undefined}
      data-input-mode={inputMode}
      onCancel={event => {event.preventDefault(); onClose('cancel');}}
      onClick={e => { if (e.target === e.currentTarget) onClose('cancel'); }}
    >
      <div className="cmd-sheet">
        {isMobile && (
          <div className="cmd-drag-handle" aria-hidden="true" {...drag.handleProps}>
            <span className="cmd-drag-bar" />
          </div>
        )}
        <div className="cmd-input-row">
          <Search size={17} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            value={query}
            placeholder={
              activeProject && !reading
                ? t('搜索项目「{0}」及全库资料、笔记或命令…', { 0: activeProject })
                : t('搜索讲义、笔记、历史问答、薄弱点或命令…')
            }
            aria-label={t('输入搜索关键词或命令')}
            onChange={e => {
              setQuery(e.target.value);
              setActiveIndex(0);
              if (listRef.current) {
                listRef.current.scrollTop = 0;
                setListScrolled(false);
              }
            }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.key === 'Process') return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setInputMode('keyboard');
                setActiveIndex(entries.length ? (clampedIndex + 1) % entries.length : 0);
                setKeyboardNavSeq(seq => seq + 1);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setInputMode('keyboard');
                setActiveIndex(entries.length ? (clampedIndex - 1 + entries.length) % entries.length : 0);
                setKeyboardNavSeq(seq => seq + 1);
              } else if (e.key === 'Home' || e.key === 'End') {
                e.preventDefault();
                setInputMode('keyboard');
                setActiveIndex(e.key === 'Home' ? 0 : Math.max(0, entries.length - 1));
                setKeyboardNavSeq(seq => seq + 1);
              } else if (e.key === 'Enter') {
                if (entries[clampedIndex]) {
                  e.preventDefault();
                  const selected = entries[clampedIndex];
                  if (selected.closeMode === 'cancel') {
                    selected.run();
                    onClose('cancel');
                  } else {
                    onClose();
                    selected.run();
                  }
                } else if (reading && trimmedQuery && onAskInCurrentDoc) {
                  // Free-form question: prefill margin composer only (never overwrite non-empty draft or auto-send)
                  e.preventDefault();
                  onClose();
                  onAskInCurrentDoc(trimmedQuery);
                }
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose('cancel');
              }
            }}
          />
          <button type="button" className="icon-button" aria-label={t('关闭')} onClick={() => onClose('cancel')}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </div>

        <div
          ref={listRef}
          id={listboxId}
          className="cmd-list"
          data-scrolled={listScrolled ? 'true' : undefined}
          role="listbox"
          aria-label={t('匹配结果与命令')}
          onClick={event => {
            const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-cmd-index]');
            if (!btn) return;
            const idx = Number(btn.dataset.cmdIndex);
            const selected = Number.isInteger(idx) ? entries[idx] : undefined;
            if (!selected) return;
            if (selected.closeMode === 'cancel') {
              selected.run();
              onClose('cancel');
            } else {
              onClose();
              selected.run();
            }
          }}
          {...(isMobile ? drag.bodyProps : undefined)}
        >
          {grouped.length === 0 ? (
            <div className="cmd-empty-wrap">
              <p className="cmd-empty" role="status">{t('没有找到匹配的讲义、笔记、历史问答或命令。')}</p>
              <div className="cmd-empty-actions">
                {reading && trimmedQuery && onAskInCurrentDoc && (
                  <button
                    type="button"
                    className="cmd-empty-btn is-primary"
                    onClick={() => { onClose(); onAskInCurrentDoc(trimmedQuery); }}
                  >
                    <MessageSquareText size={14} aria-hidden="true" />
                    <span>{t('预填到页边提问「{0}」', { 0: trimmedQuery })}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="cmd-empty-btn"
                  onClick={() => { onClose(); onOpenImport(); }}
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>{t('导入新讲义')}</span>
                </button>
                <button
                  type="button"
                  className="cmd-empty-btn"
                  onClick={() => {
                    onClose();
                    if (onOpenSample) onOpenSample();
                    else onOpenDoc(sampleDoc, 1);
                  }}
                >
                  <BookOpen size={14} aria-hidden="true" />
                  <span>{t('打开示例讲义')}</span>
                </button>
              </div>
            </div>
          ) : grouped.map(([groupTitle, items]) => (
            <section key={groupTitle} className="cmd-group">
              <h3 className="cmd-group-title">{groupTitle}</h3>
              {items.map(({ entry, index }) => (
                <button
                  key={entry.id}
                  id={`${listboxId}-opt-${index}`}
                  data-cmd-index={index}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === clampedIndex}
                  className={`cmd-item ${index === clampedIndex ? 'is-active' : ''}`}
                  onMouseMove={event => {
                    const point = {x: event.clientX, y: event.clientY};
                    if (pointerRef.current?.x === point.x && pointerRef.current.y === point.y) return;
                    pointerRef.current = point;
                    setInputMode('pointer');
                    setActiveIndex(index);
                  }}
                  onMouseDown={event => event.preventDefault()}
                >
                  <EntryIcon kind={entry.icon} resolvedTheme={resolvedTheme} />
                  <span className="cmd-item-copy">
                    <strong>{highlightCommandMatches(entry.title, trimmedQuery)}</strong>
                    {entry.subtitle && <small>{highlightCommandMatches(entry.subtitle, trimmedQuery)}</small>}
                  </span>
                  {entry.shortcut && (
                    <span className="cmd-item-kbd" aria-hidden="true">
                      {entry.shortcut.map(key => <kbd key={key} className="cmd-kbd">{key}</kbd>)}
                    </span>
                  )}
                  {!entry.shortcut && index === clampedIndex && <kbd className="cmd-kbd cmd-enter-hint" aria-hidden="true">↵</kbd>}
                </button>
              ))}
            </section>
          ))}
        </div>

        <footer className="cmd-footer">
          <div className="cmd-footer-hints">
            <span><kbd className="cmd-kbd">↑</kbd><kbd className="cmd-kbd">↓</kbd> {t('选择')}</span>
            <span><kbd className="cmd-kbd">↵</kbd> {t('执行')}</span>
            <span><kbd className="cmd-kbd">Esc</kbd> {t('关闭')}</span>
          </div>
          <span>
            {(reading ? t('输入 p12 可直接跳页 · ⌘K / Ctrl+K') : t('任意页面按 ⌘K / Ctrl+K 呼出'))
              .replace('⌘K / Ctrl+K', isMac ? '⌘K' : 'Ctrl K')}
          </span>
        </footer>
      </div>
    </dialog>
  );
}

const CATEGORY_LABELS: Record<ShortcutCategory, string> = {
  global: '全局导航',
  reader: '讲义阅读器',
  flashcard: '主动回忆闪卡',
};

export function ShortcutHelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const categories: ShortcutCategory[] = ['global', 'reader', 'flashcard'];

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      className="cmd-kbd-dialog pw-glass-3"
      aria-labelledby="shortcut-help-title"
      onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="cmd-sheet">
        <header className="cmd-kbd-header">
          <h2 id="shortcut-help-title">
            <Keyboard size={18} aria-hidden="true" />
            {t('学习快捷键速查')}
          </h2>
          <button type="button" className="icon-button" aria-label={t('关闭')} onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="cmd-shortcut-body">
          {categories.map(cat => (
            <section key={cat} className="cmd-shortcut-section">
              <h3>{t(CATEGORY_LABELS[cat])}</h3>
              <ul className="cmd-shortcut-list">
                {STUDY_SHORTCUTS.filter(item => item.category === cat).map(item => (
                  <li key={item.id} className="cmd-shortcut-row">
                    <span>{t(item.label)}</span>
                    <span className="cmd-shortcut-keys">
                      {item.keys.map(key => <kbd key={key} className="cmd-kbd">{key}</kbd>)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
