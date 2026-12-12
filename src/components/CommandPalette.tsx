'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  FileText,
  FolderOpen,
  Keyboard,
  MessageSquareText,
  Moon,
  Network,
  NotebookPen,
  Plug,
  Plus,
  Quote,
  RotateCcw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import type { StudyNote } from '../lib/notebook-model';
import { parsePageJumpQuery, STUDY_SHORTCUTS, type ShortcutCategory } from '../lib/shortcuts-model';
import { searchStudy, type StudySearchResult } from '../lib/study-search';
import type { Discussion, StudyDoc } from '../lib/workspace-model';
import { useLocale } from './LocaleProvider';
import './command-palette.css';

export type CommandPaletteEntry = {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  shortcut?: string[];
  icon: 'action' | 'project' | 'doc' | 'question' | 'answer' | 'excerpt' | 'note' | 'theme' | 'export' | 'graph' | 'review' | 'shortcuts' | 'import' | 'model';
  run: () => void;
};

export type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
  docs: readonly StudyDoc[];
  threads: readonly Discussion[];
  notes: readonly StudyNote[];
  activeProject?: string | null;
  reading: boolean;
  currentPage?: number;
  pageCount?: number;
  resolvedTheme: 'light' | 'dark';
  onToggleTheme: () => void;
  onToggleCrop?: () => void;
  onJumpPage?: (page: number) => void;
  onOpenDoc: (doc: StudyDoc, page?: number, threadId?: string) => void;
  onOpenNote: (noteId: string) => void;
  onOpenNotebook: () => void;
  onOpenNetwork: () => void;
  onOpenReview: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onOpenShortcuts: () => void;
  onOpenProject?: (project: string) => void;
  onOpenModelSource?: () => void;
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
  threads,
  notes,
  activeProject = null,
  reading,
  currentPage = 1,
  pageCount = 0,
  resolvedTheme,
  onToggleTheme,
  onToggleCrop,
  onJumpPage,
  onOpenDoc,
  onOpenNote,
  onOpenNotebook,
  onOpenNetwork,
  onOpenReview,
  onOpenImport,
  onOpenExport,
  onOpenShortcuts,
  onOpenProject,
  onOpenModelSource,
}: CommandPaletteProps) {
  const { t, locale } = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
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
        icon: 'review',
        run: () => { onClose(); onOpenReview(); },
      },
      {
        id: 'act-network',
        group: t('常用命令'),
        title: t('打开知识网络'),
        subtitle: t('按知识类型与掌握度聚类查看关联'),
        icon: 'graph',
        run: () => { onClose(); onOpenNetwork(); },
      },
      {
        id: 'act-notebook',
        group: t('常用命令'),
        title: t('打开学习笔记本'),
        subtitle: t('整理与检索所有学习笔记'),
        icon: 'note',
        run: () => { onClose(); onOpenNotebook(); },
      },
      {
        id: 'act-export',
        group: t('常用命令'),
        title: t('一键导出复习讲义'),
        subtitle: t('导出结构化 Markdown 或打印版复习提纲'),
        icon: 'export',
        run: () => { onClose(); onOpenExport(); },
      },
      {
        id: 'act-import',
        group: t('常用命令'),
        title: t('导入新讲义'),
        subtitle: t('上传 PDF 或 PPTX 课程课件'),
        icon: 'import',
        run: () => { onClose(); onOpenImport(); },
      },
      {
        id: 'act-model-source',
        group: t('常用命令'),
        title: t('模型来源'),
        subtitle: t('配置站点默认、个人 API 或订阅账号'),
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
        id: 'act-theme',
        group: t('常用命令'),
        title: resolvedTheme === 'dark' ? t('切换为浅色模式') : t('切换为深色模式'),
        subtitle: t('护眼阅读主题即时切换'),
        icon: 'theme',
        run: () => { onToggleTheme(); onClose(); },
      },
      {
        id: 'act-shortcuts',
        group: t('常用命令'),
        title: t('查看快捷键速查表'),
        subtitle: t('阅读翻页、高亮标色与闪卡键盘操作'),
        shortcut: ['?'],
        icon: 'shortcuts',
        run: () => { onClose(); onOpenShortcuts(); },
      },
    ];

    if (reading && onToggleCrop) {
      baseActions.push({
        id: 'act-crop',
        group: t('讲义阅读器'),
        title: locale === 'en' ? 'Crop figure or formula' : '框选图表/公式',
        shortcut: ['C'],
        icon: 'action',
        run: () => { onClose(); onToggleCrop(); },
      });
    }

    const matchedActions = trimmed
      ? baseActions.filter(item =>
          `${item.title} ${item.subtitle ?? ''}`.toLocaleLowerCase().includes(lower))
      : baseActions;
    list.push(...matchedActions);

    if (trimmed) {
      const searchGroups = searchStudy({
        docs: [...docs],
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
        const doc = docs.find(d => d.id === result.docId);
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
    } else if (docs.length > 0) {
      const recentDocs = [...docs]
        .sort((a, b) => (b.visited || 0) - (a.visited || 0))
        .slice(0, 4);
      for (const doc of recentDocs) {
        list.push({
          id: `recent:${doc.id}`,
          group: t('最近讲义'),
          title: doc.name.replace(/\.(pdf|pptx)$/i, ''),
          subtitle: `${doc.course} · ${doc.kind.toUpperCase()}`,
          icon: 'doc',
          run: () => { onClose(); onOpenDoc(doc); },
        });
      }
    }

    return list;
  }, [
    query, reading, pageCount, onJumpPage, currentPage, resolvedTheme, t, locale,
    docs, threads, notes, onClose, onOpenReview, onOpenNetwork, onOpenNotebook,
    onOpenExport, onOpenImport, onOpenModelSource, onToggleTheme, onToggleCrop, onOpenShortcuts, onOpenProject, onOpenNote, onOpenDoc,
  ]);

  const clampedIndex = entries.length > 0 ? Math.min(activeIndex, entries.length - 1) : 0;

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

  return (
    <dialog
      ref={dialogRef}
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
            value={query}
            placeholder={
              reading
                ? t('搜索讲义、笔记、命令，或输入 p12 跳页…')
                : activeProject
                  ? t('搜索项目「{0}」及全库资料、笔记或命令…', { 0: activeProject })
                  : t('搜索资料、笔记、问答或执行命令…')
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

        <div ref={listRef} className="cmd-list" role="listbox" aria-label={t('匹配结果与命令')}>
          {grouped.length === 0 ? (
            <p className="cmd-empty" role="status">{t('没有找到匹配的命令、讲义或笔记。')}</p>
          ) : grouped.map(([groupTitle, items]) => (
            <section key={groupTitle} className="cmd-group">
              <h3 className="cmd-group-title">{groupTitle}</h3>
              {items.map(({ entry, index }) => (
                <button
                  key={entry.id}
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
          <span>{t('任意页面按 ⌘K / Ctrl+K 呼出')}</span>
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
