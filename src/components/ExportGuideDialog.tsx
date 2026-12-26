'use client';

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileText, Printer, X } from 'lucide-react';
import { triggerBlobDownload } from '../lib/blob-download';
import type { StudyHighlight } from '../lib/highlights-model';
import type { ProjectMemoryView, TopicCard } from '../lib/learning-memory';
import type { StudyNote } from '../lib/notebook-model';
import { buildReview } from '../lib/review-model';
import {
  availableGuideSections,
  buildPrintableStudyGuideHtml,
  buildStudyGuideMarkdown,
  type StudyGuideSections,
} from '../lib/study-export';
import type { Discussion, StudyDoc } from '../lib/workspace-model';
import { useLocale } from './LocaleProvider';
import './export-guide.css';

export type ExportGuideDialogProps = {
  open: boolean;
  onClose: () => void;
  projects: readonly string[];
  initialProject?: string | null;
  docs: readonly StudyDoc[];
  threads: readonly Discussion[];
  notes: readonly StudyNote[];
  memoryViews?: Record<string, ProjectMemoryView>;
  topicCards?: readonly TopicCard[];
  highlights?: readonly StudyHighlight[];
  highlightsByDoc?: Readonly<Record<string, readonly StudyHighlight[]>>;
  hasLoadedHighlights?: (docId: string) => boolean;
  loadHighlights?: (docId: string) => Promise<void>;
  loadMemory?: (course: string) => Promise<ProjectMemoryView>;
};

export default function ExportGuideDialog(props: ExportGuideDialogProps) {
  const { open, onClose } = props;
  const { t } = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [sections, setSections] = useState<StudyGuideSections>({
    weaknesses: true,
    highlights: true,
    qa: true,
    notes: true,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="eg-dialog"
      aria-labelledby="export-guide-title"
      onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div ref={sheetRef} className="eg-sheet">
        <header className="eg-header">
          <h2 id="export-guide-title">
            <FileText size={18} aria-hidden="true" />
            {t('一键导出复习讲义')}
          </h2>
          <button type="button" className="icon-button" aria-label={t('关闭')} onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        {open && <ExportGuideContent key={props.initialProject ?? ''} {...props} sheetRef={sheetRef} sections={sections} setSections={setSections} />}
      </div>
    </dialog>
  );
}

function ExportGuideContent({
  onClose,
  projects,
  initialProject = null,
  docs,
  threads,
  notes,
  memoryViews,
  topicCards,
  highlights,
  highlightsByDoc,
  hasLoadedHighlights,
  loadHighlights,
  loadMemory,
  sheetRef,
  sections,
  setSections,
}: ExportGuideDialogProps & {
  sheetRef: React.RefObject<HTMLDivElement | null>;
  sections: StudyGuideSections;
  setSections: React.Dispatch<React.SetStateAction<StudyGuideSections>>;
}) {
  const { t, locale } = useLocale();
  const [selectedProject, setSelectedProject] = useState(initialProject ?? '');
  const [frontmatter, setFrontmatter] = useState(false);
  const [deepLinks, setDeepLinks] = useState(true);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [failedLoad, setFailedLoad] = useState<{ scope: string; retry: number } | null>(null);

  const projectScope = selectedProject || null;
  const scopedDocs = useMemo(
    () => docs.filter(doc => !projectScope || doc.course === projectScope),
    [docs, projectScope],
  );
  const scopedCourses = useMemo(() => projectScope
    ? [projectScope]
    : [...new Set([...projects, ...scopedDocs.map(doc => doc.course)])],
    [projects, projectScope, scopedDocs],
  );
  const missingHighlights = loadHighlights
    ? scopedDocs.filter(doc => doc.id !== 'sample'
      && !(hasLoadedHighlights ? hasLoadedHighlights(doc.id) : Object.hasOwn(highlightsByDoc ?? {}, doc.id)))
    : [];
  const missingCourses = loadMemory
    ? scopedCourses.filter(course => !Object.hasOwn(memoryViews ?? {}, course))
    : [];
  const needsData = missingHighlights.length > 0 || missingCourses.length > 0;
  const loadFailed = needsData && failedLoad?.scope === selectedProject && failedLoad.retry === retry;
  const exportLoading = needsData && !loadFailed;

  const loadMissing = useEffectEvent(async (isCurrent: () => boolean) => {
    const tasks = [
      ...missingHighlights.map(doc => () => loadHighlights!(doc.id)),
      ...missingCourses.map(course => () => loadMemory!(course)),
    ];
    let failed = false;
    // Limit simultaneous requests for a cold export of a large library.
    for (let start = 0; start < tasks.length && isCurrent(); start += 8) {
      const results = await Promise.allSettled(tasks.slice(start, start + 8).map(run => run()));
      failed = failed || results.some(result => result.status === 'rejected');
    }
    return failed;
  });

  useEffect(() => {
    if (!needsData) return;
    let current = true;
    void loadMissing(() => current).then(failed => {
      if (!current) return;
      if (failed) setFailedLoad({ scope: selectedProject, retry });
      else setRetry(value => value + 1);
    });
    return () => { current = false; };
  }, [needsData, selectedProject, retry]);

  const exportTitle = projectScope
    ? t('{0} · 复习讲义', { 0: projectScope })
    : t('页边 Pagewise · 全部课程复习讲义');

  const exportPayload = useMemo(() => {
    if (needsData) return null;
    const review = buildReview({ docs: [...scopedDocs], threads: [...threads], notes: [...notes], project: projectScope });
    const resolvedTopics = memoryViews
      ? scopedCourses.flatMap(course => (memoryViews[course]?.cards ?? []).map(card => ({ course, card })))
      : topicCards;
    const resolvedHighlights = highlightsByDoc
      ? scopedDocs.flatMap(doc => highlightsByDoc[doc.id] ?? [])
      : highlights;
    const baseInput = {
      title: exportTitle,
      frontmatter, deepLinks, origin: typeof window === 'undefined' ? '' : window.location.origin,
      project: projectScope,
      docs: scopedDocs,
      reviewDocs: review.documents,
      notes,
      topicCards: resolvedTopics,
      highlights: resolvedHighlights,
      locale,
    };
    const current = buildStudyGuideMarkdown({ ...baseInput, sections });
    // Compute available counts independently of section checkboxes so unchecking a section
    // never misleads the user by turning its item count to (0).
    const allEnabled = buildStudyGuideMarkdown({
      ...baseInput,
      sections: { weaknesses: true, highlights: true, qa: true, notes: true },
    });
    const availableHighlights = sections.notes
      ? allEnabled.stats.highlightCount
      : buildStudyGuideMarkdown({
        ...baseInput,
        sections: { weaknesses: false, highlights: true, qa: false, notes: false },
      }).stats.highlightCount;
    return {
      exported: current,
      available: {
        weaknessCount: allEnabled.stats.weaknessCount,
        highlightCount: availableHighlights,
        qaCount: allEnabled.stats.qaCount,
        noteCount: allEnabled.stats.noteCount,
      },
    };
  }, [needsData, exportTitle, projectScope, scopedDocs, scopedCourses, threads, notes, memoryViews, topicCards, highlightsByDoc, highlights, sections, locale, frontmatter, deepLinks]);

  const exported = exportPayload?.exported ?? null;
  const availableCounts = exportPayload?.available ?? null;

  const enabled = availableCounts && availableGuideSections(availableCounts);
  const hasContent = !!exported?.stats.sectionCount;

  async function copyMarkdown() {
    if (!hasContent || !exported) return;
    setCopied(false);
    setCopyError(false);
    let ok = false;
    try {
      await navigator.clipboard.writeText(exported.markdown);
      ok = true;
    } catch {
      const container = sheetRef.current ?? document.body;
      const ta = document.createElement('textarea');
      ta.value = exported.markdown;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      ta.style.opacity = '0';
      container.appendChild(ta);
      try {
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      } finally {
        ta.remove();
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } else {
      setCopyError(true);
    }
  }

  function downloadMarkdown() {
    if (!hasContent || !exported) return;
    const blob = new Blob([exported.markdown], { type: 'text/markdown;charset=utf-8' });
    triggerBlobDownload(blob, exported.filename, blob.type);
  }

  function printStudyGuide() {
    if (!hasContent || !exported) return;
    const html = buildPrintableStudyGuideHtml(exportTitle, exported.markdown, locale);
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      // Mirror active KaTeX stylesheets/webfonts into the print iframe when available
      try {
        for (const el of document.querySelectorAll('link[rel="stylesheet"], style')) {
          if (el.tagName === 'LINK') {
            const href = (el as HTMLLinkElement).href;
            if (href && /katex/i.test(href)) {
              const link = doc.createElement('link');
              link.rel = 'stylesheet';
              link.href = href;
              doc.head.appendChild(link);
            }
          } else if (el.textContent && el.textContent.includes('.katex')) {
            const style = doc.createElement('style');
            style.textContent = el.textContent;
            doc.head.appendChild(style);
          }
        }
      } catch {
        /* Inline KaTeX print CSS in buildPrintableStudyGuideHtml remains active. */
      }
      window.setTimeout(() => {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
        window.setTimeout(() => frame.remove(), 1200);
      }, 220);
    } else {
      frame.remove();
    }
  }

  return (
    <>
      <div className="eg-body">
        <label className="eg-scope-row">
          <span>{t('导出范围')}</span>
          <select value={selectedProject} onChange={e => {
            setSelectedProject(e.target.value);
            setFailedLoad(null);
            setCopied(false);
            setCopyError(false);
          }}>
            <option value="">{t('全部项目')}</option>
            {projects.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>

        <div className="eg-toggle-grid" role="group" aria-label={t('包含章节')}>
          <label className="eg-toggle-item">
            <input
              type="checkbox"
              disabled={!enabled?.weaknesses}
              checked={!!enabled?.weaknesses && sections.weaknesses}
              onChange={e => setSections(prev => ({ ...prev, weaknesses: e.target.checked }))}
            />
            <span>
              {t('薄弱点诊断清单')}
              {availableCounts && <span className={`eg-toggle-count${enabled?.weaknesses && sections.weaknesses ? '' : ' is-unchecked'}`}>{` (${availableCounts.weaknessCount})`}</span>}
            </span>
          </label>
          <label className="eg-toggle-item">
            <input
              type="checkbox"
              disabled={!enabled?.highlights}
              checked={!!enabled?.highlights && sections.highlights}
              onChange={e => setSections(prev => ({ ...prev, highlights: e.target.checked }))}
            />
            <span>
              {t('重点高亮与批注')}
              {availableCounts && <span className={`eg-toggle-count${enabled?.highlights && sections.highlights ? '' : ' is-unchecked'}`}>{` (${availableCounts.highlightCount})`}</span>}
            </span>
          </label>
          <label className="eg-toggle-item">
            <input
              type="checkbox"
              disabled={!enabled?.qa}
              checked={!!enabled?.qa && sections.qa}
              onChange={e => setSections(prev => ({ ...prev, qa: e.target.checked }))}
            />
            <span>
              {t('核心问答复盘')}
              {availableCounts && <span className={`eg-toggle-count${enabled?.qa && sections.qa ? '' : ' is-unchecked'}`}>{` (${availableCounts.qaCount})`}</span>}
            </span>
          </label>
          <label className="eg-toggle-item">
            <input
              type="checkbox"
              disabled={!enabled?.notes}
              checked={!!enabled?.notes && sections.notes}
              onChange={e => setSections(prev => ({ ...prev, notes: e.target.checked }))}
            />
            <span>
              {t('精选学习笔记')}
              {availableCounts && <span className={`eg-toggle-count${enabled?.notes && sections.notes ? '' : ' is-unchecked'}`}>{` (${availableCounts.noteCount})`}</span>}
            </span>
          </label>
        </div>

        <div className="eg-toggle-grid">
          <label className="eg-toggle-item">
            <input type="checkbox" checked={frontmatter} onChange={e => setFrontmatter(e.target.checked)} />
            <span>
              {locale === 'en' ? 'Include course, date, and tag information' : '附带课程、日期和标签信息'}
              <small>
                {locale === 'en'
                  ? 'Works with Obsidian, Notion, and similar tools (YAML frontmatter)'
                  : '兼容 Obsidian、Notion 等工具（YAML Frontmatter）'}
              </small>
            </span>
          </label>
          <label className="eg-toggle-item">
            <input type="checkbox" checked={deepLinks} onChange={e => setDeepLinks(e.target.checked)} />
            {t('附上原页回跳链接')}
          </label>
        </div>
        {exportLoading && <p role="status">{t('正在同步资料…')}</p>}
        {loadFailed && <div role="alert">
          <p>{t('同步失败，请重试')}</p>
          <button type="button" className="eg-btn" onClick={() => setRetry(value => value + 1)}>{t('重试')}</button>
        </div>}
        {exported && <div className="eg-preview-box">
          <div className="eg-preview-meta">
            <span>{t('Markdown 预览')} · {exported.filename}</span>
            <span>{t('{0} 个章节 · {1} 字', { 0: exported.stats.sectionCount, 1: exported.stats.characters })}</span>
          </div>
          <pre className="eg-preview-code">
            {hasContent
              ? exported.markdown.slice(0, 2400) + (exported.markdown.length > 2400 ? '\n…' : '')
              : t('当前范围暂无可导出的复习内容，请先在讲义中提问、高亮或保存笔记。')}
          </pre>
        </div>}
      </div>

      {copied && (
        <p className="eg-copy-feedback is-success" role="status">
          {t('已复制 Markdown')}
        </p>
      )}
      {copyError && (
        <p className="eg-copy-feedback is-error" role="alert">
          {t('无法复制，请允许浏览器访问剪贴板后重试')}
        </p>
      )}

      <footer className="eg-actions">
        <button type="button" className="eg-btn" onClick={onClose}>{t('取消')}</button>
        <button type="button" className="eg-btn" disabled={!hasContent} onClick={() => { void copyMarkdown(); }}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? t('已复制 Markdown') : t('复制 Markdown')}
        </button>
        <button type="button" className="eg-btn" disabled={!hasContent} onClick={printStudyGuide}>
          <Printer size={14} aria-hidden="true" />
          {t('打印 / 导出 PDF')}
        </button>
        <button type="button" className="eg-btn is-primary" disabled={!hasContent} onClick={downloadMarkdown}>
          <Download size={14} aria-hidden="true" />
          {t('下载 .md')}
        </button>
      </footer>
    </>
  );
}
