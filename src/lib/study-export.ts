import type { CourseTopicCard } from './flashcards-model.ts';
import { HIGHLIGHT_COLOR_LABELS, type StudyHighlight } from './highlights-model.ts';
import { translate, type Locale } from './i18n.ts';
import { bandLabels, computeTopicDiagnostics, type TopicCard } from './learning-memory.ts';
import { renderMarkdown } from './markdown.ts';
import { noteNumber, type StudyNote } from './notebook-model.ts';
import type { ReviewDocument } from './review-model.ts';
import { docTitle } from './study-search.ts';
import { buildStudyDeepLink, type StudyDeepLinkTarget } from './v3-contract.ts';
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
  frontmatter?: boolean;
  deepLinks?: boolean;
  origin?: string;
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

export function availableGuideSections(stats: Pick<StudyGuideExport['stats'], 'weaknessCount' | 'qaCount' | 'noteCount' | 'highlightCount'>): StudyGuideSections {
  return {
    weaknesses: stats.weaknessCount > 0, qa: stats.qaCount > 0,
    notes: stats.noteCount > 0, highlights: stats.highlightCount > 0,
  };
}

export function sanitizeExportFilename(title: string): string {
  const clean = title
    .replace(/[\\/:*?"<>|·•—–]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/, '');
  return `${clean || 'pagewise-study-guide'}.md`;
}

function normalizeWikiTitleKey(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}]+/gu, '');
}

type ExportFormatContext = {
  docNameById: Map<string, string>;
  noteByNumber: Map<number, StudyNote>;
  noteByTitle: Map<string, StudyNote>;
  fallbackDocName?: string;
  locale: Locale;
};

function parseReaderCitationFromUrl(rawUrl: string): { docId?: string; page?: number; isReaderOrLocal: boolean } {
  const isLocal = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$|\?|#)/i.test(rawUrl);
  const isReader = /(?:^|\/)\?[^)\s]*document=/i.test(rawUrl);
  if (!isLocal && !isReader) return { isReaderOrLocal: false };
  try {
    const parsed = new URL(rawUrl, 'https://pagewise.local');
    const docId = parsed.searchParams.get('document') || undefined;
    const rawPage = parsed.searchParams.get('page');
    const parsedPage = rawPage && /^\d+$/.test(rawPage) ? Number(rawPage) : undefined;
    return {
      docId,
      page: parsedPage && parsedPage > 0 ? parsedPage : undefined,
      isReaderOrLocal: true,
    };
  } catch {
    return { isReaderOrLocal: isLocal || isReader };
  }
}

function formatHumanCitation(
  docName: string | undefined,
  page: number | undefined,
  label: string | undefined,
  locale: Locale,
): string {
  let resolvedDoc = docName?.trim();
  let resolvedPage = page;
  if (label) {
    if (!resolvedPage) {
      const pageMatch = label.match(/第\s*(\d+)\s*页|p\.\s*(\d+)|page\s*(\d+)/i);
      const found = pageMatch?.[1] || pageMatch?.[2] || pageMatch?.[3];
      if (found) resolvedPage = Number(found);
    }
    if (!resolvedDoc) {
      const quoted = label.match(/《([^》]+)》/);
      if (quoted?.[1]) resolvedDoc = quoted[1].trim();
      else if (label.includes('·')) {
        const prefix = label.split('·')[0].trim();
        if (prefix && !/^(查看|打开|第\s*\d+\s*页)/.test(prefix)) resolvedDoc = prefix;
      }
    }
  }
  if (resolvedDoc && resolvedPage) {
    return locale === 'en'
      ? `Source: "${resolvedDoc}", p. ${resolvedPage}`
      : `来源：《${resolvedDoc}》第 ${resolvedPage} 页`;
  }
  if (resolvedDoc) {
    return locale === 'en' ? `Source: "${resolvedDoc}"` : `来源：《${resolvedDoc}》`;
  }
  if (resolvedPage) {
    return locale === 'en' ? `Source: p. ${resolvedPage}` : `来源：第 ${resolvedPage} 页`;
  }
  if (label && !/^https?:\/\//i.test(label.trim())) {
    return label.trim();
  }
  return '';
}

function findFlashcardSeparator(line: string): number {
  let inCode = false;
  let inMath = false;
  for (let i = 0; i < line.length - 1; i += 1) {
    const ch = line[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '`' && !inMath) {
      inCode = !inCode;
      continue;
    }
    if (ch === '$' && !inCode) {
      inMath = !inMath;
      continue;
    }
    if (!inCode && !inMath && ch === ':' && line[i + 1] === ':') {
      // Ignore protocol patterns like http:// or triple colons
      if (line[i + 2] === '/' || line[i - 1] === ':' || line[i + 2] === ':') continue;
      // Avoid splitting C++/Rust namespace identifiers like std::vector unless spaced or non-identifier adjacent
      const prev = line[i - 1] ?? '';
      const next = line[i + 2] ?? '';
      const isIdentifierJoin = /[A-Za-z0-9_]/.test(prev) && /[A-Za-z0-9_]/.test(next);
      if (isIdentifierJoin) continue;
      if (i >= 2 && i < line.length - 3) return i;
    }
  }
  return -1;
}

function replaceOutsideCodeAndMath(line: string, replacer: (segment: string) => string): string {
  return line
    .split(/(`[^`\n]+`|\$(?!\s)[^$\n]+?(?<!\s)\$)/g)
    .map((segment, idx) => (idx % 2 === 1 ? segment : replacer(segment)))
    .join('');
}

function cleanLineForExport(line: string, ctx: ExportFormatContext): string {
  // 1. Replace markdown links to localhost or internal reader deep links (preserving ![alt](img))
  let out = replaceOutsideCodeAndMath(line, segment => {
    let s = segment.replace(/(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g, (full, label: string, url: string) => {
      const info = parseReaderCitationFromUrl(url);
      if (!info.isReaderOrLocal) return full;
      const docName = (info.docId ? ctx.docNameById.get(info.docId) : undefined) || ctx.fallbackDocName;
      return formatHumanCitation(docName, info.page, label, ctx.locale);
    });
    // 2. Replace any bare localhost / 127.0.0.1 / [::1] URLs
    s = s.replace(/https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?[^\s<>"）)]*/gi, rawUrl => {
      const info = parseReaderCitationFromUrl(rawUrl);
      const docName = (info.docId ? ctx.docNameById.get(info.docId) : undefined) || ctx.fallbackDocName;
      return formatHumanCitation(docName, info.page, undefined, ctx.locale);
    });
    // 3. Resolve [[#001]] and [[Note Title]] wiki-links cleanly
    s = s.replace(/\[\[([^\[\]\n]{1,120})\]\]/g, (_full, raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return '';
      const numMatch = trimmed.match(/^#?0*(\d{1,9})$/);
      if (numMatch) {
        const num = Number(numMatch[1]);
        const target = ctx.noteByNumber.get(num);
        if (target) {
          const titleText = target.title?.trim() || translate(ctx.locale, '未命名笔记');
          return `${noteNumber(target.number)} ${titleText}`;
        }
        return noteNumber(num);
      }
      const target = ctx.noteByTitle.get(normalizeWikiTitleKey(trimmed));
      if (target) {
        const titleText = target.title?.trim() || translate(ctx.locale, '未命名笔记');
        return `${noteNumber(target.number)} ${titleText}`;
      }
      return trimmed;
    });
    return s;
  });

  // 4. Format inline `Question :: Answer` flashcard syntax into clean Q&A
  const trimmed = out.trim();
  if (trimmed && !/^#{1,6}\s+/.test(trimmed) && !/^>/.test(trimmed)) {
    const bulletMatch = out.match(/^(\s*[-*+]\s+)?(.*)$/);
    const content = bulletMatch?.[2] ?? out;
    const sep = findFlashcardSeparator(content);
    if (sep > 0) {
      const front = content.slice(0, sep).trim();
      const back = content.slice(sep + 2).trim();
      if (front.length >= 2 && back.length >= 2) {
        out = ctx.locale === 'en'
          ? `- **Q:** ${front}\n  **A:** ${back}`
          : `- **问：** ${front}\n  **答：** ${back}`;
      }
    }
  }

  return out;
}

function formatExportContent(body: string, ctx: ExportFormatContext): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = '';
  const seenCitations = new Set<string>();

  for (const rawLine of lines) {
    const fence = rawLine.trimStart().match(/^(`{3,}|~{3,})/)?.[0];
    if (fence) {
      if (!inFence) inFence = fence[0].repeat(fence.length);
      else if (rawLine.trimStart().startsWith(inFence)) inFence = '';
      out.push(rawLine);
      continue;
    }
    if (inFence) {
      out.push(rawLine);
      continue;
    }
    const cleaned = cleanLineForExport(rawLine, ctx);
    const trimmed = cleaned.trim();
    // Drop empty bullet lines left after stripping bare links
    if (/^[-*+]\s*$/.test(trimmed)) continue;
    // Deduplicate consecutive or repeated identical source citation lines within the same block
    if (/^(?:[-*+]\s+)?(?:来源：|Source:\s)/.test(trimmed)) {
      const norm = trimmed.replace(/^[-*+]\s+/, '');
      if (seenCitations.has(norm)) continue;
      seenCitations.add(norm);
    }
    out.push(cleaned);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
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
  frontmatter = false,
  deepLinks = false,
  origin = '',
}: StudyGuideInput): StudyGuideExport {
  const t = (msg: string, values?: Record<string, string | number>) => translate(locale, msg, values);
  const dateStr = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(exportedAt);
  const docNameById = new Map(docs.map(d => [d.id, docTitle(d)]));

  const scopedReviewDocs = (project
    ? reviewDocs.filter(item => item.doc.course === project)
    : reviewDocs).filter(item => item.entries.length);
  const scopedNotes = (project
    ? notes.filter(note => note.sources.some(src => src.project === project))
    : [...notes]
  ).sort((a, b) => a.number - b.number);
  const scopedDocIds = new Set(docs.filter(d => !project || d.course === project).map(d => d.id));
  const scopedDocNames = new Set(docs.filter(d => !project || d.course === project).map(d => d.name));
  const allScopedHighlights = highlights
    .filter(h => scopedDocIds.has(h.docId))
    .sort((a, b) => a.docId.localeCompare(b.docId) || a.page - b.page);

  const noteByNumber = new Map<number, StudyNote>();
  const noteByTitle = new Map<string, StudyNote>();
  for (const note of notes) {
    noteByNumber.set(note.number, note);
    const titleKey = normalizeWikiTitleKey(note.title || '');
    if (titleKey && !noteByTitle.has(titleKey)) noteByTitle.set(titleKey, note);
  }

  // Deduplicate highlights already embedded in exported notes, while preserving
  // any highlight annotation that isn't already inside the linked note body.
  const exportedNoteById = new Map(scopedNotes.map(note => [note.id, note]));
  const sourceLink = (target: StudyDeepLinkTarget) => deepLinks && scopedDocIds.has(target.docId)
    ? ' [' + (locale === 'en' ? 'Open p. ' : '回跳原页 P') + target.page + '](' + buildStudyDeepLink(target, origin) + ')'
    : '';
  const linkedHighlights = new Map<string, StudyHighlight[]>();
  const extraAnnotationsByNoteId = new Map<string, string[]>();
  const scopedHighlights = sections.notes
    ? allScopedHighlights.filter(h => {
      let linkedNote: StudyNote | undefined = h.noteId ? exportedNoteById.get(h.noteId) : undefined;
      if (!linkedNote && h.quote && h.quote.trim().length >= 16) {
        const quote = h.quote.trim();
        linkedNote = scopedNotes.find(n =>
          n.body.includes(quote)
          && n.sources.some(src => src.docId === h.docId && (src.page === undefined || src.page === h.page)),
        );
      }
      if (!linkedNote) return true;
      const linked = linkedHighlights.get(linkedNote.id) ?? [];
      linked.push(h);
      linkedHighlights.set(linkedNote.id, linked);
      const annotation = h.annotation?.trim();
      if (annotation && !linkedNote.body.includes(annotation)) {
        const list = extraAnnotationsByNoteId.get(linkedNote.id) ?? [];
        if (!list.includes(annotation)) list.push(annotation);
        extraAnnotationsByNoteId.set(linkedNote.id, list);
      }
      return false;
    })
    : allScopedHighlights;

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

  const baseCtx: ExportFormatContext = {
    docNameById,
    noteByNumber,
    noteByTitle,
    locale,
  };

  const lines: string[] = [];
  if (frontmatter) {
    const tags = sections.notes ? [...new Set(scopedNotes.flatMap(note => note.tags ?? []))] : [];
    lines.push('---', 'title: ' + JSON.stringify(title), 'course: ' + JSON.stringify(project),
      'exported_at: ' + JSON.stringify(new Date(exportedAt).toISOString()), 'tags: ' + JSON.stringify(tags), '---', '');
  }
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
      const rawDetail = diag.latestMisconception || card.evidence[0]?.detail || '';
      const detail = rawDetail ? formatExportContent(rawDetail, baseCtx).replace(/\n+/g, ' ') : '';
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
      const docName = docNameById.get(docId) ?? docId;
      const docCtx: ExportFormatContext = { ...baseCtx, fallbackDocName: docName };
      lines.push(`### ${docName}`);
      lines.push('');
      for (const h of items) {
        const label = t(HIGHLIGHT_COLOR_LABELS[h.color]);
        const quote = h.quote?.trim() ? formatExportContent(h.quote.trim(), docCtx).replace(/\n+/g, ' ') : t('区域高亮');
        lines.push(`- **[P${h.page} · ${label}]** ${quote}` + sourceLink({docId, page: h.page, highlightId: h.id}));
        if (h.annotation?.trim()) {
          const ann = formatExportContent(h.annotation.trim(), docCtx).replace(/\n+/g, ' ');
          lines.push(`  - ${t('批注')}：${ann}`);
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
      const currentDocTitle = docTitle(doc);
      const docCtx: ExportFormatContext = { ...baseCtx, fallbackDocName: currentDocTitle };
      lines.push(`### ${currentDocTitle}`);
      lines.push('');
      for (const entry of entries) {
        const qText = formatExportContent(entry.question.trim(), docCtx).replace(/\n+/g, ' ');
        lines.push(`#### Q（${t('第 {0} 页', { 0: entry.page })}）：${qText}` + sourceLink({docId: doc.id, page: entry.page, threadId: entry.threadId}));
        lines.push('');
        if (entry.answer?.trim()) {
          const aText = formatExportContent(entry.answer.trim(), docCtx);
          if (aText) {
            lines.push(aText);
            lines.push('');
          }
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
      if (deepLinks) {
        const links = new Set<string>();
        for (const src of note.sources) {
          if (src.docId && src.page && src.available)
            links.add(sourceLink({docId: src.docId, page: src.page, threadId: src.threadId}));
        }
        for (const h of linkedHighlights.get(note.id) ?? [])
          links.add(sourceLink({docId: h.docId, page: h.page, highlightId: h.id}));
        links.delete('');
        if (links.size) lines.push([...links].join(' · ').trim(), '');
      }
      const primarySource = note.sources.find(src => src.docId || src.documentName);
      const fallbackDocName = (primarySource?.docId ? docNameById.get(primarySource.docId) : undefined)
        || primarySource?.documentName?.replace(/\.(pdf|pptx)$/i, '');
      const noteCtx: ExportFormatContext = { ...baseCtx, fallbackDocName };
      if (note.body.trim()) {
        const formatted = formatExportContent(note.body, noteCtx);
        if (formatted) {
          lines.push(formatted);
          lines.push('');
        }
      }
      const extraAnnotations = extraAnnotationsByNoteId.get(note.id);
      if (extraAnnotations?.length) {
        for (const ann of extraAnnotations) {
          lines.push(`- ${t('批注')}：${formatExportContent(ann, noteCtx).replace(/\n+/g, ' ')}`);
        }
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

function prepareMarkdownForPrint(markdown: string, locale: Locale): string {
  const emptyCtx: ExportFormatContext = {
    docNameById: new Map(),
    noteByNumber: new Map(),
    noteByTitle: new Map(),
    locale,
  };
  const lines = markdown.replace(/\r\n/g, '\n').replace(/^---\ntitle: [\s\S]*?\n---\n/, '').split('\n');
  let inFence = '';
  return lines
    .map(rawLine => {
      const fence = rawLine.trimStart().match(/^(`{3,}|~{3,})/)?.[0];
      if (fence) {
        if (!inFence) inFence = fence[0].repeat(fence.length);
        else if (rawLine.trimStart().startsWith(inFence)) inFence = '';
        return rawLine;
      }
      if (inFence) return rawLine;
      const withChecks = rawLine
        .replace(/^(\s*[-*]\s+)\[x\]\s+/i, '$1☑ ')
        .replace(/^(\s*[-*]\s+)\[ \]\s+/, '$1☐ ');
      return cleanLineForExport(withChecks, emptyCtx);
    })
    .join('\n');
}

const PRINT_KATEX_CSS = `
    .katex { font: normal 1.12em KaTeX_Main, "Times New Roman", Georgia, serif; line-height: 1.2; text-indent: 0; text-rendering: auto; }
    .katex * { border-color: currentColor; }
    .katex .katex-mathml { position: absolute; clip: rect(1px, 1px, 1px, 1px); -webkit-clip-path: inset(50%); clip-path: inset(50%); padding: 0; border: 0; height: 1px; width: 1px; overflow: hidden; }
    .katex .katex-html > .katex-newline { display: block; }
    .katex .base { position: relative; display: inline-block; white-space: nowrap; width: min-content; }
    .katex .strut { display: inline-block; }
    .katex .mathnormal { font-style: italic; }
    .katex .mathbf, .katex .textbf { font-weight: 700; }
    .katex .textit { font-style: italic; }
    .katex .vlist-t { border-collapse: collapse; display: inline-table; table-layout: fixed; }
    .katex .vlist-r { display: table-row; }
    .katex .vlist { display: table-cell; position: relative; vertical-align: bottom; }
    .katex .vlist > span { display: block; height: 0; position: relative; }
    .katex .vlist > span > span { display: inline-block; }
    .katex .vlist > span > .pstrut { overflow: hidden; width: 0; }
    .katex .vlist-t2 { margin-right: -2px; }
    .katex .vlist-s { display: table-cell; font-size: 1px; min-width: 2px; vertical-align: bottom; width: 2px; }
    .katex .msupsub { text-align: left; }
    .katex .mfrac > span > span { text-align: center; }
    .katex .mfrac .frac-line { display: inline-block; width: 100%; border-bottom-style: solid; }
    .katex .mfrac .frac-line, .katex .overline .overline-line, .katex .underline .underline-line, .katex .hline { min-height: 1px; }
    .katex .mspace { display: inline-block; }
    .katex .mbin { margin: 0 0.22em; }
    .katex .mrel { margin: 0 0.27em; }
    .katex .mpunct { margin-right: 0.16em; }
    .katex .sqrt > .root { margin-left: 0.27777778em; margin-right: -0.55555556em; }
    .katex .sizing, .katex .fontsize-ensurer { display: inline-block; }
    .katex-display { display: block; margin: 12px 0; text-align: center; overflow-x: auto; page-break-inside: avoid; }
    .katex-display > .katex { display: block; text-align: center; white-space: nowrap; }
    .katex-error { color: #b44936; }
`;

/**
 * Builds a clean, XSS-safe, print-ready HTML document with full Markdown + KaTeX rendering (`window.print()`).
 */
export function buildPrintableStudyGuideHtml(title: string, markdown: string, locale: Locale = 'zh-CN'): string {
  const prepared = prepareMarkdownForPrint(markdown, locale);
  const bodyHtml = renderMarkdown(prepared);

  return `<!doctype html>
<html lang="${locale === 'en' ? 'en' : 'zh-CN'}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { margin: 18mm 16mm; }
    body {
      font-family: "Noto Serif SC Variable", "Noto Serif SC", "Source Han Serif SC", "Source Han Serif CN", "Noto Serif CJK SC", "Songti SC", SimSun, serif;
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
    ul, ol { margin: 6px 0 12px; padding-left: 20px; }
    li { margin: 4px 0; }
    li > ul, li > ol { margin: 4px 0 4px 6px; padding-left: 18px; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: #eeeee9; padding: 1px 4px; border-radius: 3px; }
    pre { margin: 10px 0; padding: 10px 12px; background: #f4f3ef; border-radius: 6px; overflow-x: auto; page-break-inside: avoid; }
    pre code { background: none; padding: 0; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 12.5px; page-break-inside: avoid; }
    th, td { border: 1px solid #ddd9d0; padding: 6px 8px; text-align: left; }
    th { background: #f6f3ed; font-weight: 600; }
    p { margin: 6px 0 10px; }
    a { color: #234f48; text-decoration: none; }
    mark { background: #fef08a; padding: 0 2px; border-radius: 2px; }
    .markdown-study-image { display: block; max-width: 100%; max-height: 360px; width: auto; height: auto; margin: 10px 0; border: 1px solid #e0ddd6; border-radius: 8px; page-break-inside: avoid; }
${PRINT_KATEX_CSS}
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
}
