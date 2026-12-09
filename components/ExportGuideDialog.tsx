'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileText, Printer, X } from 'lucide-react';
import type { StudyHighlight } from '../lib/highlights-model';
import type { ProjectMemoryView, TopicCard } from '../lib/learning-memory';
import type { StudyNote } from '../lib/notebook-model';
import { buildReview } from '../lib/review-model';
import {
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
};

export default function ExportGuideDialog({
  open,
  onClose,
  projects,
  initialProject = null,
  docs,
  threads,
  notes,
  memoryViews,
  topicCards = [],
  highlights = [],
}: ExportGuideDialogProps) {
  const { t, locale } = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedProject, setSelectedProject] = useState<string>(initialProject ?? '');
  const [sections, setSections] = useState<StudyGuideSections>({
    weaknesses: true,
    highlights: true,
    qa: true,
    notes: true,
  });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Sync scope default when modal opens.
      setSelectedProject(initialProject ?? '');
      setCopied(false);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, initialProject]);

  const projectScope = selectedProject || null;
  const scopedTopicCards = useMemo(() => {
    if (memoryViews) {
      if (projectScope) return memoryViews[projectScope]?.cards ?? [];
      const seen = new Set<string>();
      const merged: TopicCard[] = [];
      for (const view of Object.values(memoryViews)) {
        for (const card of view.cards) {
          if (!seen.has(card.key)) {
            seen.add(card.key);
            merged.push(card);
          }
        }
      }
      return merged;
    }
    return [...topicCards];
  }, [memoryViews, projectScope, topicCards]);

  const reviewModel = useMemo(
    () => buildReview({ docs: [...docs], threads: [...threads], notes: [...notes], project: projectScope }),
    [docs, threads, notes, projectScope],
  );

  const exportTitle = projectScope
    ? t('{0} · 复习讲义', { 0: projectScope })
    : t('页边 Pagewise · 全部课程复习讲义');

  const exported = useMemo(
    () => buildStudyGuideMarkdown({
      title: exportTitle,
      project: projectScope,
      docs,
      reviewDocs: reviewModel.documents,
      notes,
      topicCards: scopedTopicCards,
      highlights,
      sections,
      locale,
    }),
    [exportTitle, projectScope, docs, reviewModel.documents, notes, scopedTopicCards, highlights, sections, locale],
  );

  const hasContent = exported.stats.sectionCount > 0;

  async function copyMarkdown() {
    if (!hasContent) return;
    try {
      await navigator.clipboard.writeText(exported.markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      /* Fallback silently if clipboard permission denied. */
    }
  }

  function downloadMarkdown() {
    if (!hasContent) return;
    const blob = new Blob([exported.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exported.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printStudyGuide() {
    if (!hasContent) return;
    const html = buildPrintableStudyGuideHtml(exportTitle, exported.markdown);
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
      window.setTimeout(() => {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
        window.setTimeout(() => frame.remove(), 1200);
      }, 150);
    } else {
      frame.remove();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="eg-dialog"
      aria-labelledby="export-guide-title"
      onClose={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="eg-sheet">
        <header className="eg-header">
          <h2 id="export-guide-title">
            <FileText size={18} aria-hidden="true" />
            {t('一键导出复习讲义')}
          </h2>
          <button type="button" className="icon-button" aria-label={t('关闭')} onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="eg-body">
          <label className="eg-scope-row">
            <span>{t('导出范围')}</span>
            <select value={selectedProject} onChange={e => setSelectedProject(e.target.value)}>
              <option value="">{t('全部项目')}</option>
              {projects.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>

          <div className="eg-toggle-grid" role="group" aria-label={t('包含章节')}>
            <label className="eg-toggle-item">
              <input
                type="checkbox"
                checked={sections.weaknesses}
                onChange={e => setSections(prev => ({ ...prev, weaknesses: e.target.checked }))}
              />
              <span>{t('薄弱点诊断清单')} ({exported.stats.weaknessCount})</span>
            </label>
            <label className="eg-toggle-item">
              <input
                type="checkbox"
                checked={sections.highlights}
                onChange={e => setSections(prev => ({ ...prev, highlights: e.target.checked }))}
              />
              <span>{t('重点高亮与批注')} ({exported.stats.highlightCount})</span>
            </label>
            <label className="eg-toggle-item">
              <input
                type="checkbox"
                checked={sections.qa}
                onChange={e => setSections(prev => ({ ...prev, qa: e.target.checked }))}
              />
              <span>{t('核心问答复盘')} ({exported.stats.qaCount})</span>
            </label>
            <label className="eg-toggle-item">
              <input
                type="checkbox"
                checked={sections.notes}
                onChange={e => setSections(prev => ({ ...prev, notes: e.target.checked }))}
              />
              <span>{t('精选学习笔记')} ({exported.stats.noteCount})</span>
            </label>
          </div>

          <div className="eg-preview-box">
            <div className="eg-preview-meta">
              <span>{t('Markdown 预览')} · {exported.filename}</span>
              <span>{t('{0} 个章节 · {1} 字', { 0: exported.stats.sectionCount, 1: exported.stats.characters })}</span>
            </div>
            <pre className="eg-preview-code">
              {hasContent
                ? exported.markdown.slice(0, 2400) + (exported.markdown.length > 2400 ? '\n…' : '')
                : t('当前范围暂无可导出的复习内容，请先在讲义中提问、高亮或保存笔记。')}
            </pre>
          </div>
        </div>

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
      </div>
    </dialog>
  );
}
