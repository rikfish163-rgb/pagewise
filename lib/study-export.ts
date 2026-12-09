import type { CourseTopicCard } from './flashcards-model.ts';
import { HIGHLIGHT_COLOR_LABELS, type StudyHighlight } from './highlights-model.ts';
import { translate, type Locale } from './i18n.ts';
import { bandLabels, computeTopicDiagnostics, type TopicCard } from './learning-memory.ts';
import { noteNumber, type StudyNote } from './notebook-model.ts';
import type { ReviewDocument } from './review-model.ts';
import { docTitle } from './study-search.ts';
import type { StudyDoc } from './workspace-model.ts';

export type StudyGuideSections = {
  weaknesses: boolean;
  qa: boolean;
  notes: boolean;
  highlights: boolean;
};

export type StudyGuideInput = {
  title: string;
  project?: string | null;
  docs: readonly StudyDoc[];
  reviewDocs: readonly ReviewDocument[];
  notes: readonly StudyNote[];
  topicCards?: readonly (TopicCard | CourseTopicCard)[];
  highlights?: readonly StudyHighlight[];
  sections: StudyGuideSections;
  locale?: Locale;
  exportedAt?: number;
};

export type StudyGuideExport = {
  filename: string;
  markdown: string;
  stats: {
    characters: number;
    sectionCount: number;
    weaknessCount: number;
    qaCount: number;
    noteCount: number;
    highlightCount: number;
  };
};

export function sanitizeExportFilename(title: string): string {
  const clean = title
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${clean || 'pagewise-study-guide'}.md`;
}

export function buildStudyGuideMarkdown({
  title,
  project = null,
  docs,
  reviewDocs,
  notes,
  topicCards = [],
  highlights = [],
  sections,
  locale = 'zh-CN',
  exportedAt = Date.now(),
}: StudyGuideInput): StudyGuideExport {
  const t = (msg: string, values?: Record<string, string | number>) => translate(locale, msg, values);
  const dateStr = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(exportedAt);
  const docNameById = new Map(docs.map(d => [d.id, docTitle(d)]));

  const scopedReviewDocs = project
    ? reviewDocs.filter(item => item.doc.course === project)
    : [...reviewDocs];
  const scopedNotes = (project
    ? notes.filter(note => note.sources.some(src => src.project === project))
    : [...notes]
  ).sort((a, b) => a.number - b.number);
  const scopedDocIds = new Set(docs.filter(d => !project || d.course === project).map(d => d.id));
  const scopedDocNames = new Set(docs.filter(d => !project || d.course === project).map(d => d.name));
  const scopedHighlights = highlights
    .filter(h => scopedDocIds.has(h.docId))
    .sort((a, b) => a.docId.localeCompare(b.docId) || a.page - b.page);
  const seenTopics = new Set<string>();
  const scopedTopicCards: Array<{ card: TopicCard; course?: string }> = [];
  for (const topic of topicCards) {
    if ('course' in topic) {
      if (project && topic.course !== project) continue;
      const key = `${topic.course}::${topic.card.key}`;
      if (seenTopics.has(key)) continue;
      seenTopics.add(key);
      scopedTopicCards.push(topic);
    } else if (!project || !topic.evidence.some(ev => ev.documentId || ev.file) || topic.evidence.some(ev =>
      ev.documentId ? scopedDocIds.has(ev.documentId) : scopedDocNames.has(ev.file),
    )) {
      scopedTopicCards.push({ card: topic });
    }
  }

  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(`> ${t('由页边 Pagewise 导出')} · ${dateStr}${project ? ` · ${project}` : ''}`);
  lines.push('');

  let sectionCount = 0;
  let weaknessCount = 0;
  let qaCount = 0;
  let noteCount = 0;
  let highlightCount = 0;

  // 1. Weakness diagnosis checklist
  if (sections.weaknesses && scopedTopicCards.length > 0) {
    const sortedTopics = [...scopedTopicCards].sort(({ card: a }, { card: b }) => {
      const da = a.diagnostics ?? computeTopicDiagnostics(a.evidence, a.stage === 'mastered', exportedAt);
      const db = b.diagnostics ?? computeTopicDiagnostics(b.evidence, b.stage === 'mastered', exportedAt);
      return db.weaknessScore - da.weaknessScore;
    });
    sectionCount += 1;
    lines.push(`## ${t('一、薄弱点与掌握状态清单')}`);
    lines.push('');
    for (const { course, card } of sortedTopics) {
      const diag = card.diagnostics ?? computeTopicDiagnostics(card.evidence, card.stage === 'mastered', exportedAt);
      const checked = diag.band === 'mastered' ? 'x' : ' ';
      const detail = diag.latestMisconception || card.evidence[0]?.detail || '';
      const courseLabel = !project && course ? ` · ${course}` : '';
      lines.push(`- [${checked}] **${card.topic}**（${t(bandLabels[diag.band])}${courseLabel}）${detail ? ` — ${detail}` : ''}`);
      weaknessCount += 1;
    }
    lines.push('');
  }

  // 2. Key Highlights grouped by document
  if (sections.highlights && scopedHighlights.length > 0) {
    sectionCount += 1;
    lines.push(`## ${t('重点标注与批注摘录')}`);
    lines.push('');
    const byDoc = new Map<string, StudyHighlight[]>();
    for (const h of scopedHighlights) {
      const bucket = byDoc.get(h.docId) ?? [];
      bucket.push(h);
      byDoc.set(h.docId, bucket);
    }
    for (const [docId, items] of byDoc.entries()) {
      lines.push(`### ${docNameById.get(docId) ?? docId}`);
      lines.push('');
      for (const h of items) {
        const label = t(HIGHLIGHT_COLOR_LABELS[h.color]);
        lines.push(`- **[P${h.page} · ${label}]** ${h.quote?.trim() || t('区域高亮')}`);
        if (h.annotation?.trim()) {
          lines.push(`  - ${t('批注')}：${h.annotation.trim()}`);
        }
        highlightCount += 1;
      }
      lines.push('');
    }
  }

  // 3. Curated Q&A rounds
  if (sections.qa && scopedReviewDocs.length > 0) {
    sectionCount += 1;
    lines.push(`## ${t('核心问答复盘')}`);
    lines.push('');
    for (const { doc, entries } of scopedReviewDocs) {
      lines.push(`### ${docTitle(doc)}`);
      lines.push('');
      for (const entry of entries) {
        lines.push(`#### Q（${t('第 {0} 页', { 0: entry.page })}）：${entry.question.trim()}`);
        lines.push('');
        if (entry.answer?.trim()) {
          lines.push(entry.answer.trim());
          lines.push('');
        }
        qaCount += 1;
      }
    }
  }

  // 4. Saved study notes
  if (sections.notes && scopedNotes.length > 0) {
    sectionCount += 1;
    lines.push(`## ${t('精选学习笔记')}`);
    lines.push('');
    for (const note of scopedNotes) {
      const tags = note.tags?.length ? ` · ${note.tags.map(tag => `\`${tag}\``).join(' ')}` : '';
      lines.push(`### ${noteNumber(note.number)} ${note.title || t('未命名笔记')}${tags}`);
      lines.push('');
      if (note.body.trim()) {
        lines.push(note.body.trim());
        lines.push('');
      }
      noteCount += 1;
    }
  }

  const markdown = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  return {
    filename: sanitizeExportFilename(title),
    markdown,
    stats: {
      characters: markdown.length,
      sectionCount,
      weaknessCount,
      qaCount,
      noteCount,
      highlightCount,
    },
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInlineMarkdownSafe(line: string): string {
  let out = escapeHtml(line);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return out;
}

/**
 * Builds a clean, XSS-safe, print-ready HTML document for exam review sheets (`window.print()`).
 */
export function buildPrintableStudyGuideHtml(title: string, markdown: string, locale: Locale = 'zh-CN'): string {
  const htmlParts: string[] = [];
  const lines = markdown.split(/\r?\n/);
  let inList = false;
  const closeList = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      closeList();
      continue;
    }
    if (line.startsWith('#### ')) {
      closeList();
      htmlParts.push(`<h4>${renderInlineMarkdownSafe(line.slice(5))}</h4>`);
    } else if (line.startsWith('### ')) {
      closeList();
      htmlParts.push(`<h3>${renderInlineMarkdownSafe(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ')) {
      closeList();
      htmlParts.push(`<h2>${renderInlineMarkdownSafe(line.slice(3))}</h2>`);
    } else if (line.startsWith('# ')) {
      closeList();
      htmlParts.push(`<h1>${renderInlineMarkdownSafe(line.slice(2))}</h1>`);
    } else if (line.startsWith('> ')) {
      closeList();
      htmlParts.push(`<blockquote>${renderInlineMarkdownSafe(line.slice(2))}</blockquote>`);
    } else if (/^\s*[-*]\s+/.test(line)) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      const item = line.replace(/^\s*[-*]\s+/, '').replace(/^\[x\]\s*/i, '☑ ').replace(/^\[ \]\s*/, '☐ ');
      htmlParts.push(`<li>${renderInlineMarkdownSafe(item)}</li>`);
    } else {
      closeList();
      htmlParts.push(`<p>${renderInlineMarkdownSafe(line)}</p>`);
    }
  }
  closeList();

  return `<!doctype html>
<html lang="${locale === 'en' ? 'en' : 'zh-CN'}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { margin: 18mm 16mm; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", "Segoe UI", sans-serif;
      color: #171714;
      line-height: 1.72;
      font-size: 13.5px;
      max-width: 780px;
      margin: 0 auto;
      padding: 24px 16px;
    }
    h1 { font-size: 24px; margin: 0 0 8px; border-bottom: 2px solid #171714; padding-bottom: 8px; }
    h2 { font-size: 17px; margin: 24px 0 10px; color: #2b2b25; border-bottom: 1px solid #e0ddd6; padding-bottom: 4px; page-break-after: avoid; }
    h3 { font-size: 15px; margin: 16px 0 8px; color: #171714; page-break-after: avoid; }
    h4 { font-size: 14px; margin: 12px 0 6px; color: #2b2b25; page-break-after: avoid; }
    blockquote { margin: 8px 0 14px; padding: 8px 12px; border-left: 3px solid #b44936; background: #f6f3ed; color: #4a4942; }
    ul { margin: 6px 0 12px; padding-left: 20px; }
    li { margin: 4px 0; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: #eeeee9; padding: 1px 4px; border-radius: 3px; }
    p { margin: 6px 0 10px; }
  </style>
</head>
<body>${htmlParts.join('\n')}</body>
</html>`;
}
