import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFigureCardNoteContent,
  buildMultimodalPresetPrompt,
  MULTIMODAL_CROP_PRESETS,
} from '../lib/multimodal-presets.ts';
import {
  buildFallbackPageOutline,
  extractPdfOutline,
  filterOutlineEntries,
  findActiveOutlineId,
  flattenOutline,
} from '../lib/pdf-outline.ts';
import {
  buildPrintableStudyGuideHtml,
  buildStudyGuideMarkdown,
  sanitizeExportFilename,
} from '../lib/study-export.ts';
import { parsePageJumpQuery } from '../lib/shortcuts-model.ts';

test('multimodal presets generate localized prompts and figure card markdown', () => {
  assert.equal(MULTIMODAL_CROP_PRESETS.length, 5);
  const quizPrompt = buildMultimodalPresetPrompt('quiz_me', 7, 'zh-CN');
  assert.match(quizPrompt, /第 7 页/);
  const formulaPrompt = buildMultimodalPresetPrompt('derive_formula', 3, 'zh-CN');
  assert.match(formulaPrompt, /公式|定理/);

  const figureCard = buildFigureCardNoteContent({
    docTitle: '采样与混叠',
    page: 5,
    sourceLink: '[查看第 5 页原文](https://pagewise.htsjustin.com/?document=d1&page=5#reader)',
    rect: [0.1, 0.2, 0.5, 0.3],
    locale: 'zh-CN',
  });
  assert.match(figureCard.title, /采样与混叠.*第 5 页图卡/);
  assert.match(figureCard.text, /10%, 20%/);
  assert.ok(figureCard.tags.includes('图卡'));
});

test('pdf outline extractor resolves destinations, flattens, filters, and finds active chapter', async () => {
  const fakePdf = {
    numPages: 24,
    async getOutline() {
      return [
        {
          title: 'Chapter 1: Sampling',
          dest: 'dest-1',
          items: [{ title: '1.1 Nyquist Rate', dest: [{ num: 2 }] }],
        },
        { title: 'Chapter 2: Aliasing', dest: [9] },
      ];
    },
    async getDestination(id) {
      return id === 'dest-1' ? [0] : null;
    },
    async getPageIndex(ref) {
      return ref.num;
    },
  };
  const tree = await extractPdfOutline(fakePdf);
  assert.equal(tree.length, 2);
  assert.equal(tree[0].page, 1);
  assert.equal(tree[0].children[0].page, 3);
  assert.equal(tree[1].page, 10);

  const flat = flattenOutline(tree);
  assert.equal(flat.length, 3);
  assert.equal(findActiveOutlineId(flat, 4), flat[1].id);
  assert.equal(findActiveOutlineId(flat, 15), flat[2].id);
  assert.equal(filterOutlineEntries(flat, 'nyquist').length, 1);

  const fallback = buildFallbackPageOutline(12, 'zh-CN');
  assert.equal(fallback.length, 4);
  assert.equal(fallback[0].page, 1);
  assert.equal(fallback[3].page, 10);
});

test('study guide export builds structured markdown and XSS-safe printable HTML', () => {
  assert.equal(sanitizeExportFilename('信号/系统: 复习*?'), '信号-系统-复习.md');
  const exported = buildStudyGuideMarkdown({
    title: '信号与系统 期末复习讲义',
    project: '信号与系统',
    docs: [{ id: 'd1', name: '采样与混叠.pdf', kind: 'pdf', course: '信号与系统' }],
    reviewDocs: [{
      doc: { id: 'd1', name: '采样与混叠.pdf', kind: 'pdf', course: '信号与系统' },
      noteIds: [],
      entries: [{
        key: 'r1', docId: 'd1', threadId: 't1', page: 4, threadStart: false,
        question: '混叠条件是什么？', answer: '当 $f_s < 2f_m$ 时发生混叠。', sourcePages: [4], noteIds: [],
      }],
    }],
    notes: [{
      id: 'n1', number: 1, title: '采样总结', body: '注意抗混叠滤波器。', revision: 1,
      createdAt: 1, updatedAt: 2, tags: ['核心'],
      sources: [{ key: 'doc:d1', project: '信号与系统', docId: 'd1', page: 4, available: true }],
    }],
    topicCards: [{
      key: 'alias', topic: '频谱混叠', stage: 'review', count: 2,
      evidence: [{ threadId: 't1', file: '采样与混叠.pdf', page: 4, question: 'q', askedAt: 1, detail: '易错', kind: 'gap' }],
    }],
    highlights: [{
      id: 'h1', docId: 'd1', page: 4, kind: 'text', color: 'amber',
      quote: 'Nyquist theorem <script>alert(1)</script>', annotation: '必考',
      rects: [[0.1, 0.1, 0.4, 0.05]], createdAt: 1, updatedAt: 1,
    }],
    sections: { weaknesses: true, qa: true, notes: true, highlights: true },
  });
  assert.equal(exported.stats.sectionCount, 4);
  assert.equal(exported.stats.weaknessCount, 1);
  assert.equal(exported.stats.highlightCount, 1);
  assert.match(exported.markdown, /# 信号与系统 期末复习讲义/);
  assert.match(exported.markdown, /\[P4 · 核心概念\]/);

  const html = buildPrintableStudyGuideHtml(exported.filename, exported.markdown, 'en');
  assert.match(html, /<html lang="en">/);
  assert.match(buildPrintableStudyGuideHtml(exported.filename, exported.markdown), /<html lang="zh-CN">/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('study guide export strictly isolates cross-project weakness topics when exporting a single project', () => {
  const exported = buildStudyGuideMarkdown({
    title: '信号与系统 · 复习讲义',
    project: '信号与系统',
    docs: [
      { id: 'd-sig', name: '采样与混叠.pdf', kind: 'pdf', course: '信号与系统' },
      { id: 'd-lin', name: '特征值分解.pdf', kind: 'pdf', course: '线性代数' },
    ],
    reviewDocs: [],
    notes: [],
    topicCards: [
      {
        key: 'sig-alias', topic: '频谱混叠', stage: 'review', count: 2,
        evidence: [{ documentId: 'd-sig', threadId: 't1', file: '采样与混叠.pdf', page: 4, question: 'q', askedAt: 1, detail: 'sig gap', kind: 'gap' }],
      },
      {
        key: 'lin-eigen', topic: '正交对角化', stage: 'review', count: 2,
        evidence: [{ documentId: 'd-lin', threadId: 't2', file: '特征值分解.pdf', page: 8, question: 'q2', askedAt: 2, detail: 'lin gap', kind: 'gap' }],
      },
    ],
    highlights: [],
    sections: { weaknesses: true, qa: true, notes: true, highlights: true },
  });
  assert.equal(exported.stats.weaknessCount, 1);
  assert.match(exported.markdown, /频谱混叠/);
  assert.doesNotMatch(exported.markdown, /正交对角化/);
});

test('all-project export keeps same-key weaknesses from separate courses', () => {
  const card = { key: 'shared', topic: 'Sampling', stage: 'review', count: 1, evidence: [] };
  const signals = { course: 'Signals', card };
  const algebra = { course: 'Algebra', card: { ...card } };
  const input = {
    title: 'Study guide',
    docs: [],
    reviewDocs: [],
    notes: [],
    topicCards: [signals, { ...signals }, algebra],
    sections: { weaknesses: true, qa: false, notes: false, highlights: false },
    locale: 'en',
  };
  const allProjects = buildStudyGuideMarkdown(input);
  assert.equal(allProjects.stats.weaknessCount, 2);
  assert.match(allProjects.markdown, /Sampling.*Signals/);
  assert.match(allProjects.markdown, /Sampling.*Algebra/);
  const scoped = buildStudyGuideMarkdown({ ...input, project: 'Signals' });
  assert.equal(scoped.stats.weaknessCount, 1);
  assert.doesNotMatch(scoped.markdown, /Algebra/);
});

test('parsePageJumpQuery parses Chinese and English page jump commands safely', () => {
  assert.equal(parsePageJumpQuery('p12', 30), 12);
  assert.equal(parsePageJumpQuery('Page 5', 30), 5);
  assert.equal(parsePageJumpQuery('第 8 页', 30), 8);
  assert.equal(parsePageJumpQuery('p99', 30), null);
  assert.equal(parsePageJumpQuery('hello', 30), null);
});

test('study guide export strips localhost URLs, renders KaTeX HTML, resolves wiki-links and :: flashcards, deduplicates note highlights, and cleans filenames', () => {
  assert.equal(sanitizeExportFilename('信号与系统期末 · 复习讲义'), '信号与系统期末-复习讲义.md');
  assert.equal(sanitizeExportFilename('页边 Pagewise · 全部课程复习讲义'), '页边-Pagewise-全部课程复习讲义.md');

  const docs = [{ id: 'doc-1', name: '信号与系统.pdf', kind: 'pdf', course: '信号与系统' }];
  const exported = buildStudyGuideMarkdown({
    title: '信号与系统期末 · 复习讲义',
    project: '信号与系统',
    docs,
    reviewDocs: [{
      doc: docs[0],
      noteIds: ['n1'],
      entries: [{
        key: 'r1', docId: 'doc-1', threadId: 't1', page: 1, threadStart: false,
        question: '奈奎斯特条件是什么？',
        answer: '要求 $f_s > 2f_{\\max}$，见 [查看第 1 页原文](http://127.0.0.1:5173/?document=doc-1&page=1#reader) 以及 http://localhost:5173/?document=doc-1&page=2#reader。',
        sourcePages: [1], noteIds: ['n1'],
      }],
    }],
    notes: [
      {
        id: 'n1', number: 1, title: '奈奎斯特采样定理',
        body: [
          '满足 $f_s > 2f_{\\max}$，详见 [[#002]]。',
          '',
          '什么是频谱混叠 :: 当采样率低于两倍最高频率时频谱周期延拓重叠',
          '',
          '![第 1 页图卡](/api/study/threads/12345678-1234-4123-8123-123456789abc/image)',
          '',
          '[查看第 1 页原文](http://127.0.0.1:5173/?document=doc-1&page=1&thread=t1#reader)',
        ].join('\n'),
        revision: 1, createdAt: 1, updatedAt: 2, tags: ['采样定理'],
        sources: [{ key: 'doc:doc-1', project: '信号与系统', docId: 'doc-1', documentName: '信号与系统.pdf', page: 1, available: true }],
      },
      {
        id: 'n2', number: 2, title: '抗混叠滤波器',
        body: '前置低通滤波。',
        revision: 1, createdAt: 2, updatedAt: 3, tags: ['滤波'],
        sources: [{ key: 'doc:doc-1:p2', project: '信号与系统', docId: 'doc-1', documentName: '信号与系统.pdf', page: 2, available: true }],
      },
    ],
    highlights: [
      {
        id: 'h-linked', docId: 'doc-1', page: 1, kind: 'text', color: 'amber',
        quote: '已存入笔记的高亮', annotation: '重要高亮批注不可丢失', noteId: 'n1',
        rects: [[0.1, 0.1, 0.4, 0.05]], createdAt: 1, updatedAt: 1,
      },
      {
        id: 'h-standalone', docId: 'doc-1', page: 3, kind: 'text', color: 'sky',
        quote: '独立保留的高亮', annotation: '独立批注',
        rects: [[0.1, 0.2, 0.4, 0.05]], createdAt: 2, updatedAt: 2,
      },
    ],
    sections: { weaknesses: false, qa: true, notes: true, highlights: true },
  });

  assert.equal(exported.filename, '信号与系统期末-复习讲义.md');
  assert.doesNotMatch(exported.markdown, /127\.0\.0\.1|localhost/i);
  assert.match(exported.markdown, /来源：《信号与系统》第 1 页/);
  assert.doesNotMatch(exported.markdown, /\[\[#002\]\]/);
  assert.match(exported.markdown, /#002 抗混叠滤波器/);
  assert.doesNotMatch(exported.markdown, /什么是频谱混叠\s*::/);
  assert.match(exported.markdown, /\*\*问：\*\* 什么是频谱混叠/);
  assert.match(exported.markdown, /\*\*答：\*\* 当采样率低于两倍最高频率时频谱周期延拓重叠/);
  // Highlight linked to exported note n1 is deduplicated from highlights section while its annotation is preserved
  assert.equal(exported.stats.highlightCount, 1);
  assert.match(exported.markdown, /独立保留的高亮/);
  assert.match(exported.markdown, /重要高亮批注不可丢失/);

  const html = buildPrintableStudyGuideHtml('信号与系统期末 · 复习讲义', exported.markdown, 'zh-CN');
  assert.doesNotMatch(html, /127\.0\.0\.1|localhost/i);
  assert.match(html, /class="katex"/);
  assert.match(html, /\.katex-mathml\s*\{[^}]*position:\s*absolute/);
  assert.doesNotMatch(html, /\$f_s > 2f/);
  assert.match(html, /class="markdown-study-image"/);
  assert.match(html, /#002 抗混叠滤波器/);
  assert.doesNotMatch(html, /\[\[#002\]\]/);
});
