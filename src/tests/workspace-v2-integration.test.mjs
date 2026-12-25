import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { parseWorkspaceRoute, workspaceRouteUrl } from '../lib/workspace-route.ts';
import { notebookInsertRequest } from '../lib/notebook-model.ts';
import { computeTopicDiagnostics } from '../lib/learning-memory.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: ThemeProvider } = await import('../components/ThemeProvider.tsx');
const { default: StudyHome, StudyResumeCard, prioritizeReviewEntries } = await import('../components/StudyHome.tsx');
const { default: AmbientDustCanvas } = await import('../components/AmbientDustCanvas.tsx');
const {
  default: Workspace,
  noteSaveMode,
  resolveActiveSourceLabel,
  resolveActiveModelLabel,
  buildHighlightNoteText,
  buildNoteInsertFromChoice,
  formatCompactCreditCap,
  buildHighlightAskPrompt,
  findDuplicateHighlight,
  resolveStudyDoc,
} = await import('../components/Workspace.tsx');

function render(element, locale = 'zh-CN', appearance = undefined) {
  const inner = appearance
    ? React.createElement(ThemeProvider, { initialAppearance: appearance }, element)
    : element;
  return renderToStaticMarkup(React.createElement(LocaleProvider, { initialLocale: locale }, inner));
}

test('note saving waits for discovery and skips synthesis only without a usable model', () => {
  assert.equal(noteSaveMode('loading', false), 'pending');
  for (const status of ['empty', 'unconfigured']) {
    assert.equal(noteSaveMode(status, false), 'verbatim');
    assert.equal(noteSaveMode(status, true), 'dialog');
  }
  assert.equal(noteSaveMode('unavailable', false), 'dialog', 'listing permissions do not determine inference access');
  assert.equal(noteSaveMode('ready', false), 'dialog');
  assert.equal(noteSaveMode('loading', true), 'dialog');
});

test('the verifier recognizes formula selections without treating ordinary prose as math', async () => {
  const { containsFormula } = await import('../components/Reader.tsx');
  for (const expression of ['a=b','x^2','∂x','∑n','∫x','√2','\\frac{1}{2}','sin(x)','cos² θ']) {
    assert.equal(containsFormula(expression), true, expression);
  }
  for (const prose of ['A single sentence about costs.', 'Matrix', 'Jacobian']) {
    assert.equal(containsFormula(prose), false, prose);
  }
});

test('workspace route round-trips ?highlight= with document, discussion, and page', () => {
  const url = workspaceRouteUrl(
    { pathname: '/', hash: '#reader' },
    { document: 'doc-1', discussion: 'thread-2', page: 7, highlight: 'hl-abc-123' },
  );
  assert.equal(url, '/?document=doc-1&page=7&thread=thread-2&highlight=hl-abc-123#reader');

  const parsed = parseWorkspaceRoute(url.slice(1));
  assert.deepEqual(parsed, {
    document: 'doc-1',
    discussion: 'thread-2',
    page: 7,
    highlight: 'hl-abc-123',
  });

  assert.deepEqual(parseWorkspaceRoute('?document=doc-1&page=7&discussion=thread-2&highlight=hl-abc-123#reader'), parsed);

  // Hostile highlight IDs are stripped cleanly
  const badUrl = workspaceRouteUrl(
    { pathname: '/', hash: '#reader' },
    { document: 'doc-1', page: 2, highlight: '../evil<script>' },
  );
  assert.equal(badUrl, '/?document=doc-1&page=2#reader');
  assert.equal(parseWorkspaceRoute('?document=doc-1&highlight=bad%20id').highlight, undefined);
});

test('active source and model labels resolve cleanly for site and personal profiles', () => {
  // Site model
  assert.equal(resolveActiveSourceLabel(null, 'zh-CN'), '站点模型');
  assert.equal(resolveActiveSourceLabel(null, 'en'), 'Site models');
  assert.match(resolveActiveModelLabel(null, undefined, 'gpt-5.4-mini', 'zh-CN'), /^站点模型 · /);

  // Saved Cloud API profile with custom name vs hostname fallback
  const namedProfile = {
    name: 'DeepSeek V3',
    base: 'https://api.deepseek.com/v1',
    protocol: 'chat',
    model: 'deepseek-chat',
    models: ['deepseek-chat'],
    vision: false,
    visionModels: [],
    revision: 'rev-1',
  };
  assert.equal(resolveActiveSourceLabel(namedProfile, 'zh-CN'), 'DeepSeek V3');
  assert.equal(
    resolveActiveModelLabel(namedProfile, 'deepseek-chat', 'gpt-5.4-mini', 'en'),
    'DeepSeek V3 · deepseek-chat',
  );

  const unnamedProfile = { ...namedProfile, name: '' };
  assert.equal(resolveActiveSourceLabel(unnamedProfile, 'zh-CN'), 'api.deepseek.com');

  const remote = {...namedProfile, name:'CC-Switch',model:'claude-sonnet-4-6'};
  assert.equal(resolveActiveModelLabel(remote,remote.model,'gpt-5.4-mini','zh-CN'),'CC-Switch · claude-sonnet-4-6');
});

test('buildNoteInsertFromChoice forwards refined origin/summary/tags and rewrites sample doc IDs', () => {
  const intent = {
    kind: 'discussion',
    title: '采样与混叠 · 讨论笔记',
    text: '[查看第 4 页原文](https://example.com/?document=sample&page=4#reader)\n\n原文内容',
    sources: [{ project: '信号与系统', docId: 'sample', page: 4 }],
  };

  const refinedInsert = buildNoteInsertFromChoice(
    intent,
    {
      mode: 'create',
      refined: {
        title: '奈奎斯特采样定理精要',
        text: '## 核心要点\n[查看第 4 页原文](https://example.com/?document=sample&page=4#reader)',
        summary: '总结采样频率边界与混叠条件',
        tags: ['采样定理', '混叠'],
        origin: 'auto_refined',
      },
    },
    1,
    'doc-real-99',
  );

  assert.equal(refinedInsert.title, '奈奎斯特采样定理精要');
  assert.equal(refinedInsert.origin, 'auto_refined');
  assert.equal(refinedInsert.summary, '总结采样频率边界与混叠条件');
  assert.deepEqual(refinedInsert.tags, ['采样定理', '混叠']);
  assert.match(refinedInsert.text, /document=doc-real-99/);
  assert.equal(refinedInsert.sources[0].docId, 'doc-real-99');

  const apiReq = notebookInsertRequest(refinedInsert);
  assert.equal(apiReq.path, '');
  assert.equal(apiReq.body.origin, 'auto_refined');
  assert.equal(apiReq.body.summary, '总结采样频率边界与混叠条件');
  assert.deepEqual(apiReq.body.tags, ['采样定理', '混叠']);

  // Standard save omits v2 fields cleanly
  const plainInsert = buildNoteInsertFromChoice(intent, { mode: 'create' }, 2, 'doc-real-99');
  assert.equal(plainInsert.origin, undefined);
  assert.equal(plainInsert.summary, undefined);
  assert.equal(plainInsert.tags, undefined);

  // Append mode preserves target noteId
  const appendInsert = buildNoteInsertFromChoice(
    intent,
    { mode: 'append', noteId: 'note-existing-1' },
    3,
    'doc-real-99',
  );
  assert.equal(appendInsert.mode, 'append');
  assert.equal(appendInsert.noteId, 'note-existing-1');
});

test('buildHighlightNoteText formats quote, margin annotation, and source link cleanly', () => {
  const highlight = {
    id: 'hl-1',
    docId: 'doc-1',
    page: 6,
    kind: 'text',
    color: 'coral',
    quote: '第一行定义\n第二行推论',
    annotation: '注意这里需要大于等于 2 倍最高频率',
    rects: [[0.1, 0.2, 0.5, 0.04]],
    createdAt: 1,
    updatedAt: 1,
  };
  const output = buildHighlightNoteText(highlight, '[查看第 6 页原文](https://app.test/?document=doc-1&page=6&highlight=hl-1#reader)');
  assert.match(output, /highlight=hl-1#reader/);
  assert.match(output, /> 第一行定义\n> 第二行推论/);
  assert.match(output, /注意这里需要大于等于 2 倍最高频率/);
});

test('StudyHome surfaces Weakness Quick-Banner, Knowledge Network shortcut, and motion-off coherence', () => {
  const now = Date.now();
  const weakEvidence = [
    {
      documentId: 'doc-1',
      threadId: 'thread-1',
      file: '采样与混叠.pdf',
      page: 6,
      question: '为什么会发生频谱混叠？',
      askedAt: now - 3 * 24 * 60 * 60 * 1000,
      detail: '混淆采样角频率与截止频率边界',
      misconception: '把采样频率下限误记为 1 倍最高频率',
      errorType: 'boundary',
      kind: 'gap',
    },
    {
      documentId: 'doc-1',
      threadId: 'thread-2',
      file: '采样与混叠.pdf',
      page: 8,
      question: '低通滤波器截止频率怎么取？',
      askedAt: now - 2 * 24 * 60 * 60 * 1000,
      detail: '恢复滤波器边界条件遗漏',
      errorType: 'boundary',
      kind: 'gap',
    },
  ];
  const weakCard = {
    key: 'nyquist-aliasing',
    topic: '奈奎斯特采样与混叠',
    stage: 'review',
    count: 2,
    evidence: weakEvidence,
    diagnostics: computeTopicDiagnostics(weakEvidence, false, now),
  };

  const baseProps = {
    docs: [{ id: 'doc-1', name: '采样与混叠.pdf', kind: 'pdf', course: '信号与系统', visited: now }],
    active: true,
    backgroundPaused: false,
    memoryViews: {
      '信号与系统': { cards: [weakCard], remaining: 0, indexed: 2 },
    },
    onCreateProject: async (n) => n,
    onManageProject: async () => {},
    onMoveDoc() {},
    onPinDoc() {},
    onRemoveDoc() {},
    onOpenDoc() {},
    onImport() {},
    onOpenNotebook() {},
    onOpenNetwork() {},
    onDrillWeakness() {},
  };

  const zhHtml = render(React.createElement(StudyHome, baseProps), 'zh-CN', { font: 'sans', accent: 'clay', motion: 'off' });
  assert.match(zhHtml, /class="sh-weakness-banner"/);
  assert.match(zhHtml, /奈奎斯特采样与混叠/);
  assert.match(zhHtml, /把采样频率下限误记为 1 倍最高频率/);
  assert.match(zhHtml, /针对性巩固/);

  const enHtml = render(React.createElement(StudyHome, baseProps), 'en', { font: 'sans', accent: 'amber', background: 'linen', surface: 'frosted', motion: 'off' });
  assert.match(enHtml, /Weakness diagnosis/);
  assert.match(enHtml, /Drill weakness/);
  // StudyHome must never duplicate Knowledge Network buttons (top masthead owns Notes & Graph)
  assert.ok((zhHtml.match(/知识网络/g) ?? []).length <= 1);
  assert.ok((enHtml.match(/Knowledge Network/g) ?? []).length <= 1);
  const wsZhHtml = render(React.createElement(Workspace, { accountKey: 'nav-single-entry' }), 'zh-CN');
  assert.match(wsZhHtml, /笔记与星图/);
  const wsEnHtml = render(React.createElement(Workspace, { accountKey: 'nav-single-entry' }), 'en');
  assert.match(wsEnHtml, /Notes &amp; Graph/);
});

test('Stage 2E helpers: compact credit cap, highlight ask prompt, duplicate detection, and sample doc reuse', () => {
  assert.equal(formatCompactCreditCap(4), '4');
  assert.equal(formatCompactCreditCap(4.0), '4');
  assert.equal(formatCompactCreditCap(0.125), '0.125');
  assert.equal(formatCompactCreditCap(0), '0');

  const hlWithNote = {
    id: 'hl-1',
    docId: 'doc-1',
    page: 1,
    kind: 'text',
    color: 'coral',
    quote: '采样不是描一遍曲线',
    annotation: '奈奎斯特条件容易漏掉严格大于 > 2B',
    rects: [[0.1, 0.2, 0.5, 0.04]],
    createdAt: 1,
    updatedAt: 1,
  };
  assert.equal(
    buildHighlightAskPrompt(hlWithNote, 'zh-CN'),
    '结合我的批注「奈奎斯特条件容易漏掉严格大于 > 2B」，请帮我进一步解释这段内容。',
  );
  assert.equal(
    buildHighlightAskPrompt(hlWithNote, 'en'),
    'Based on my margin note “奈奎斯特条件容易漏掉严格大于 > 2B”, please explain this passage further.',
  );
  assert.equal(buildHighlightAskPrompt({ ...hlWithNote, annotation: '   ' }, 'zh-CN'), '');

  // Duplicate highlight detection catches same-page overlapping highlight, ignores different page/passage
  assert.equal(
    findDuplicateHighlight([hlWithNote], {
      docId: 'doc-1',
      page: 1,
      kind: 'text',
      color: 'amber',
      quote: '采样不是描一遍曲线',
      rects: [[0.102, 0.201, 0.495, 0.04]],
    })?.id,
    'hl-1',
  );
  assert.equal(
    findDuplicateHighlight([hlWithNote], {
      docId: 'doc-1',
      page: 2,
      kind: 'text',
      color: 'amber',
      quote: '采样不是描一遍曲线',
      rects: [[0.1, 0.2, 0.5, 0.04]],
    }),
    undefined,
  );
  assert.equal(
    findDuplicateHighlight([hlWithNote], {
      docId: 'doc-1',
      page: 1,
      kind: 'text',
      color: 'sky',
      quote: '另一句完全不同的话',
      rects: [[0.1, 0.6, 0.4, 0.04]],
    }),
    undefined,
  );

  // Sample reuse resolves ?document=sample to persisted 采样与混叠.pdf when present
  const persistedSample = { id: 'doc-real-sample', name: '采样与混叠.pdf', kind: 'pdf', course: '信号与系统' };
  assert.equal(resolveStudyDoc('sample', [persistedSample])?.id, 'doc-real-sample');
  assert.equal(resolveStudyDoc('sample', [])?.id, 'sample');
});

test('prioritizeReviewEntries ranks weak topics ahead of unlinked items and separates mastered entries', () => {
  const now = Date.now();
  const doc = { id: 'doc-1', name: '采样与混叠.pdf', kind: 'pdf', course: '信号与系统' };
  const masteredCard = {
    key: 'topic-mastered',
    topic: '周期冲激串频域卷积',
    stage: 'mastered',
    count: 1,
    evidence: [{ documentId: 'doc-1', threadId: 't-mastered', file: doc.name, page: 1, question: '我明白了卷积', askedAt: now, detail: '已理解', kind: 'progress' }],
  };
  const weakEvidence = [
    { documentId: 'doc-1', threadId: 't-weak', file: doc.name, page: 3, question: '为什么 fs = 2B 还会混叠？', askedAt: now, detail: '边界遗漏', errorType: 'boundary', kind: 'gap' },
    { documentId: 'doc-1', threadId: 't-weak', file: doc.name, page: 3, question: '再问一次', askedAt: now, detail: '反复混淆', errorType: 'boundary', kind: 'gap' },
  ];
  const weakCard = {
    key: 'topic-weak',
    topic: '奈奎斯特采样边界条件',
    stage: 'review',
    count: 2,
    evidence: weakEvidence,
    diagnostics: computeTopicDiagnostics(weakEvidence, false, now),
  };
  const reviewDocs = [{
    doc,
    entries: [
      { key: 'e1', threadId: 't-mastered', page: 1, threadStart: true, question: '我明白了卷积', answer: '很好', sourcePages: [1], noteIds: [] },
      { key: 'e2', threadId: 't-unlinked', page: 2, threadStart: true, question: '普通问题', answer: '解答', sourcePages: [2], noteIds: [] },
      { key: 'e3', threadId: 't-weak', page: 3, threadStart: true, question: '为什么 fs = 2B 还会混叠？', answer: '解析', sourcePages: [3], noteIds: [] },
    ],
  }];

  const result = prioritizeReviewEntries(reviewDocs, [masteredCard, weakCard]);
  assert.deepEqual(result.active.map(item => item.entry.threadId), ['t-weak', 't-unlinked']);
  assert.equal(result.active[0].diagnostics?.band, 'weak');
  assert.deepEqual(result.mastered.map(item => item.entry.threadId), ['t-mastered']);
});

test('lib/messages-en.ts contains zero duplicate property keys', () => {
  const sourceText = readFileSync(new URL('../lib/messages-en.ts', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('lib/messages-en.ts', sourceText, ts.ScriptTarget.Latest, true);
  const seen = new Set();
  const duplicates = [];

  function visit(node) {
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop) && (ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name))) {
          const key = prop.name.text;
          if (seen.has(key)) duplicates.push(key);
          else seen.add(key);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.deepEqual(duplicates, []);
});

test('Workspace renders cleanly under direct renderToStaticMarkup SSR', () => {
  const zhHtml = render(
    React.createElement(Workspace, { accountKey: 'ssr-test-user', showAdmin: false }),
    'zh-CN',
    { background: 'paper', motion: 'on' },
  );
  assert.match(zhHtml, /class="workspace"/);
  assert.match(zhHtml, /class="masthead [^"]*is-home/);
  assert.match(zhHtml, /class="home-surface"/);
  assert.match(zhHtml, /class="desk"/);

  const enHtml = render(
    React.createElement(Workspace, { accountKey: 'ssr-test-user', showAdmin: false }),
    'en',
    { background: 'white', motion: 'off' },
  );
  assert.match(enHtml, /class="workspace"/);
  assert.match(enHtml, /Settings/);
  assert.doesNotMatch(enHtml, /role="timer"/);
  assert.match(render(React.createElement(Workspace), 'en', { background: 'black' }), /aria-label="Switch to light mode"/);
  for (const label of ['Focus mode','Course tutoring','Study habits','Toolkit','Daily digest']) {
    assert.ok(enHtml.includes('aria-label="'+label+'"'));
  }
});

test('Phase 1 motion & atmosphere pilots render cleanly under Node SSR with LazyMotion strict', () => {
  const now = Date.now();
  const doc = { id: 'doc-pilot', name: '采样与混叠.pdf', kind: 'pdf', course: '信号与系统', visited: now };
  const studyHtml = render(
    React.createElement(StudyHome, {
      docs: [doc],
      active: true,
      backgroundPaused: false,
      onCreateProject: async (n) => n,
      onManageProject: async () => {},
      onMoveDoc() {},
      onPinDoc() {},
      onRemoveDoc() {},
      onOpenDoc() {},
      onImport() {},
    }),
    'zh-CN',
    { background: 'paper', motion: 'on' },
  );

  // Pilot 1: shared spring pill renders active pill inside pressed .sh-views button immediately in SSR
  assert.match(studyHtml, /class="sh-views"/);
  assert.match(studyHtml, /aria-pressed="true"[^>]*><span[^>]*class="sh-view-pill"[^>]*><\/span><span class="sh-view-label">/);
  assert.match(studyHtml, /<span[^>]*aria-hidden="true"[^>]*class="sh-view-pill"|<span[^>]*class="sh-view-pill"[^>]*aria-hidden="true"/);
  assert.equal((studyHtml.match(/class="sh-view-pill"/g) ?? []).length, 1);

  // Pilot 3: StudyResumeCard mounts PointerSpotlight layer alongside foreground body & CTA
  const resumeHtml = render(
    React.createElement(StudyResumeCard, {
      doc,
      page: 4,
      showCourse: true,
      onWarm() {},
      onOpen() {},
    }),
    'zh-CN',
    { background: 'paper', motion: 'on' },
  );
  assert.match(resumeHtml, /class="sh-resume"/);
  assert.match(resumeHtml, /<span class="spotlight-layer" aria-hidden="true"><\/span>/);
  assert.match(resumeHtml, /class="sh-resume-body"/);
  assert.match(resumeHtml, /class="sh-resume-button"/);

  // Pilot 2: AmbientDustCanvas renders bounded decorative canvas cleanly in SSR
  const dustHtml = renderToStaticMarkup(React.createElement(AmbientDustCanvas, { seed: 42, count: 44 }));
  assert.match(dustHtml, /<canvas[^>]*class="ambient-dust-canvas"[^>]*aria-hidden="true"[^>]*data-dust-state="idle"/);
});
