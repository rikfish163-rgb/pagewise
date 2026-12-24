'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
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
  Search,
  Sigma,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import type { BackgroundPreset } from '../lib/appearance';
import type { StudyNote } from '../lib/notebook-model';
import { parsePageJumpQuery, STUDY_SHORTCUTS, type ShortcutCategory } from '../lib/shortcuts-model';
import { docTitle, searchStudy, type StudySearchResult } from '../lib/study-search';
import type { MemoryInsightsResponse, TodayReviewItem } from '../lib/v4-memory-contract';
import { discussionTitle, latestQuestionTime, type Discussion, type StudyDoc } from '../lib/workspace-model';
import { useLocale } from './LocaleProvider';
import './command-palette.css';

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
  docs: readonly StudyDoc[];
  sampleDoc?: StudyDoc;
  threads: readonly Discussion[];
  notes: readonly StudyNote[];
  insights?: MemoryInsightsResponse | null;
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
  onOpenDigest?: () => void;
};

const BUILTIN_SAMPLE_DOC: StudyDoc = {
  id: 'sample',
  name: '采样与混叠.pdf',
  kind: 'pdf',
  course: '信号与系统',
};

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
  onClose,
  docs,
  sampleDoc = BUILTIN_SAMPLE_DOC,
  threads,
  notes,
  insights = null,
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
  onOpenDigest,
}: CommandPaletteProps) {
  const { t, locale, setLocale } = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [keyboardNavSeq, setKeyboardNavSeq] = useState(0);
  const lastScrolledSeqRef = useRef(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset query & cursor each time the modal opens.
      setQuery('');
      setActiveIndex(0);
      if (!dialog.open) dialog.showModal();
      if (listRef.current) listRef.current.scrollTop = 0;
      requestAnimationFrame(() => {
        if (listRef.current) listRef.current.scrollTop = 0;
        inputRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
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

  const entries = useMemo<CommandPaletteEntry[]>(() => {
    const list: CommandPaletteEntry[] = [];
    const trimmed = query.trim();
    const lower = trimmed.toLocaleLowerCase();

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
          run: () => { onClose(); onJumpPage(targetPage); },
        });
      }
    }

    const baseActions: CommandPaletteEntry[] = [
      {
        id: 'act-review',
        group: t('常用命令'),
        title: t('进入主动回忆闪卡复习'),
        subtitle: t('按薄弱优先与间隔曲线刷复习卡片'),
        keywords: 'review flashcard fsrs 闪卡 复习 薄弱点',
        icon: 'review',
        run: () => { onClose(); onOpenReview(); },
      },
      {
        id: 'act-network',
        group: t('常用命令'),
        title: t('打开知识网络'),
        subtitle: t('按知识类型与掌握度聚类查看关联'),
        keywords: 'graph network knowledge 知识网络 图谱',
        icon: 'graph',
        run: () => { onClose(); onOpenNetwork(); },
      },
      {
        id: 'act-notebook',
        group: t('常用命令'),
        title: t('打开学习笔记本'),
        subtitle: t('整理与检索所有学习笔记'),
        keywords: 'notebook notes 笔记',
        icon: 'note',
        run: () => { onClose(); onOpenNotebook(); },
      },
      {
        id: 'act-export',
        group: t('常用命令'),
        title: t('一键导出复习讲义'),
        subtitle: t('导出结构化 Markdown 或打印版复习提纲'),
        keywords: 'export markdown 导出 讲义',
        icon: 'export',
        run: () => { onClose(); onOpenExport(); },
      },
      {
        id: 'act-import',
        group: t('常用命令'),
        title: t('导入新讲义'),
        subtitle: t('上传 PDF 或 PPTX 课程课件'),
        keywords: 'import upload pdf pptx 上传 导入 讲义',
        icon: 'import',
        run: () => { onClose(); onOpenImport(); },
      },
      {
        id: 'act-model-source',
        group: t('常用命令'),
        title: t('模型来源'),
        subtitle: t('配置站点默认、个人 API 或订阅账号'),
        keywords: 'model api provider key 模型 来源',
        icon: 'model',
        run: () => {
          onClose();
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
        run: () => { onClose(); onOpenShortcuts(); },
      },
    ];

    if (onOpenFocus) {
      baseActions.push({
        id: 'act-focus',
        group: t('常用命令'),
        title: t('专注模式'),
        subtitle: t('开启或收起沉浸专注计时'),
        keywords: 'focus pomodoro timer 专注 番茄钟',
        icon: 'focus',
        run: () => { onClose(); onOpenFocus(); },
      });
    }
    if (onOpenToolbox) {
      baseActions.push({
        id: 'act-toolbox',
        group: t('常用命令'),
        title: t('工具箱'),
        subtitle: t('打开学术工具箱（公式验算、OCR、组卷、同步）'),
        keywords: 'toolbox mcp formula ocr exam sync 工具箱 公式 验算 组卷 同步 obsidian notion',
        icon: 'toolbox',
        run: () => { onClose(); onOpenToolbox(); },
      });
    }
    if (onOpenDigest) {
      baseActions.push({
        id: 'act-digest',
        group: t('常用命令'),
        title: t('学习日报'),
        subtitle: t('查看今日学习与薄弱点日报'),
        keywords: 'digest daily report 日报',
        icon: 'digest',
        run: () => { onClose(); onOpenDigest(); },
      });
    }

    if (reading && onToggleCrop) {
      baseActions.push({
        id: 'act-crop',
        group: t('讲义阅读器'),
        title: locale === 'en' ? 'Crop figure or formula' : '框选图表/公式',
        keywords: 'crop figure formula screenshot 框选 截图 公式',
        shortcut: ['C'],
        icon: 'action',
        run: () => { onClose(); onToggleCrop(); },
      });
    }

    const appearanceActions: CommandPaletteEntry[] = [
      {
        id: 'act-theme',
        group: t('外观与语言'),
        title: resolvedTheme === 'dark' ? t('切换为浅色模式') : t('切换为深色模式'),
        subtitle: t('护眼阅读主题即时切换'),
        keywords: 'theme dark light toggle mode 主题 浅色 深色 暗色 护眼',
        icon: 'theme',
        run: () => { onToggleTheme(); onClose(); },
      },
      ...(onSetTheme ? [{
        id: 'act-theme-system',
        group: t('外观与语言'),
        title: t('主题：跟随系统'),
        subtitle: t('自动跟随操作系统明暗外观'),
        keywords: 'theme system auto 主题 跟随系统',
        icon: 'system' as const,
        run: () => { onSetTheme('system'); onClose(); },
      }] : []),
      ...(onSetBackground ? [
        {
          id: 'act-bg-paper',
          group: t('外观与语言'),
          title: t('画布底色：柔和'),
          subtitle: t('护眼纸感底色，随明暗主题适配'),
          keywords: 'canvas background paper soft 底色 柔和 纸感',
          icon: 'canvas' as const,
          run: () => { onSetBackground('paper'); onClose(); },
        },
        {
          id: 'act-bg-white',
          group: t('外观与语言'),
          title: t('画布底色：纯白'),
          subtitle: t('高亮度纯白底色（自动切浅色）'),
          keywords: 'canvas background white pure 底色 纯白',
          icon: 'canvas' as const,
          run: () => { onSetBackground('white'); onClose(); },
        },
        {
          id: 'act-bg-black',
          group: t('外观与语言'),
          title: t('画布底色：OLED 纯黑'),
          subtitle: t('OLED 纯黑底色（自动切深色）'),
          keywords: 'canvas background black oled dark 底色 纯黑',
          icon: 'canvas' as const,
          run: () => { onSetBackground('black'); onClose(); },
        },
      ] : []),
      {
        id: 'act-language',
        group: t('外观与语言'),
        title: locale === 'en' ? t('切换界面语言：简体中文') : t('切换界面语言：English'),
        subtitle: locale === 'en' ? t('即时切换界面为简体中文') : t('即时切换界面为英文'),
        keywords: 'language locale english chinese zh en 语言 英文 中文 切换',
        icon: 'language',
        run: () => { setLocale(locale === 'en' ? 'zh-CN' : 'en'); onClose(); },
      },
    ];

    const allActions = [...baseActions, ...appearanceActions];

    const openWeakness = (item: TodayReviewItem) => {
      onClose();
      if (onOpenWeakness) onOpenWeakness(item);
      else onOpenReview();
    };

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
        onClose();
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
      // Empty query: surface weak spots, recent Q&A, recent docs (including sample), then commands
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
          run: () => { onClose(); onOpenDoc(doc, item.page, item.id); },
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
          run: () => { onClose(); onOpenDoc(doc); },
        });
      }

      list.push(...allActions);
    }

    return list;
  }, [
    query, reading, pageCount, onJumpPage, currentPage, resolvedTheme, t, locale, setLocale,
    indexedDocs, threads, notes, weaknessItems, onClose, onOpenReview, onOpenNetwork, onOpenNotebook,
    onOpenExport, onOpenImport, onOpenModelSource, onToggleTheme, onSetTheme, onSetBackground,
    onToggleCrop, onOpenShortcuts, onOpenProject, onOpenNote, onOpenDoc, onOpenWeakness,
    onOpenFocus, onOpenToolbox, onOpenDigest,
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
    const map = new Map<string, Array<{ entry: CommandPaletteEntry; index: number }>>();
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
      className="cmd-dialog"
      aria-label={t('全局命令与搜索面板')}
      onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="cmd-sheet">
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
              if (listRef.current) listRef.current.scrollTop = 0;
            }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.key === 'Process') return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex(entries.length ? (clampedIndex + 1) % entries.length : 0);
                setKeyboardNavSeq(seq => seq + 1);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex(entries.length ? (clampedIndex - 1 + entries.length) % entries.length : 0);
                setKeyboardNavSeq(seq => seq + 1);
              } else if (e.key === 'Enter' && entries[clampedIndex]) {
                e.preventDefault();
                entries[clampedIndex].run();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <button type="button" className="icon-button" aria-label={t('关闭')} onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {liveAnnouncement}
        </div>

        <div ref={listRef} id={listboxId} className="cmd-list" role="listbox" aria-label={t('匹配结果与命令')}>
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
                    <span>{t('在当前讲义中提问「{0}」', { 0: trimmedQuery })}</span>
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
                  type="button"
                  role="option"
                  aria-selected={index === clampedIndex}
                  className={`cmd-item ${index === clampedIndex ? 'is-active' : ''}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={entry.run}
                >
                  <EntryIcon kind={entry.icon} resolvedTheme={resolvedTheme} />
                  <span className="cmd-item-copy">
                    <strong>{entry.title}</strong>
                    {entry.subtitle && <small>{entry.subtitle}</small>}
                  </span>
                  {entry.shortcut && (
                    <span className="cmd-item-kbd" aria-hidden="true">
                      {entry.shortcut.map(key => <kbd key={key} className="cmd-kbd">{key}</kbd>)}
                    </span>
                  )}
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
          <span>{reading ? t('输入 p12 可直接跳页 · ⌘K / Ctrl+K') : t('任意页面按 ⌘K / Ctrl+K 呼出')}</span>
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
      className="cmd-kbd-dialog"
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
