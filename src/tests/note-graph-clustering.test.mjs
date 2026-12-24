import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildNoteGraph,
  classifyNoteKnowledgeKind,
  computeGraphClusters,
  extractFocusSubgraph,
  layoutNoteGraph,
} from '../lib/note-graph.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: NoteGraphView } = await import('../components/NoteGraphView.tsx');
const { default: FlashcardSession } = await import('../components/FlashcardSession.tsx');
const { CommandPalette, ShortcutHelpDialog } = await import('../components/CommandPalette.tsx');
const { default: ExportGuideDialog } = await import('../components/ExportGuideDialog.tsx');

test('classifyNoteKnowledgeKind categorizes formula, pitfall, application, source, and concept notes', () => {
  assert.equal(classifyNoteKnowledgeKind({ title: 'A worked note', body: 'Consider $x^2$.', tags: [] }), 'formula');
  assert.equal(
    classifyNoteKnowledgeKind({ title: '傅里叶变换定理推导', body: '$$X(\\omega) = \\int x(t) e^{-j\\omega t} dt$$', tags: [] }),
    'formula',
  );
  assert.equal(
    classifyNoteKnowledgeKind({ title: '采样混叠易错点复盘', body: '经常把带宽和最高频率混淆。', tags: ['错题'] }),
    'pitfall',
  );
  assert.equal(
    classifyNoteKnowledgeKind({ title: '巴特沃斯滤波器设计例题', body: '解题步骤如下。', tags: ['例题'] }),
    'application',
  );
  assert.equal(
    classifyNoteKnowledgeKind({
      title: '第 5 页原文摘录',
      body: '> 第一段原文引用\n> 第二段原文引用\n> 第三段原文引用',
      tags: [],
    }),
    'source',
  );
  assert.equal(
    classifyNoteKnowledgeKind({ title: '线性时不变系统总览', body: '满足叠加性与时不变性的核心概念。', tags: [] }),
    'concept',
  );
});

test('distant document links are weak and hidden by default, while nearby pages and threads stay visible', () => {
  const notes = [1, 2, 19, 35].map((page, index) => ({
    id: `note-${page}`, number: index + 1, title: String(page), body: '',
    revision: 1, createdAt: 1, updatedAt: 1,
    sources: [{
      key: `doc-page:${page}:doc`, docId: 'doc', documentName: 'Handout.pdf', page,
      threadId: page === 2 || page === 19 ? 'discussion' : undefined, project: 'Class', available: true,
    }],
  }));
  const graph = buildNoteGraph(notes);
  const strongPairs = graph.edges.filter(edge => edge.relation === 'shared_source' && !edge.weakSource)
    .map(edge => [edge.sourceNoteId, edge.targetNoteId].sort().join(':')).sort();
  assert.deepEqual(strongPairs, ['note-19:note-2', 'note-1:note-2'].sort());
  assert.ok(graph.edges.some(edge => edge.relation === 'shared_source' && edge.weakSource));

  const markup = renderToStaticMarkup(React.createElement(LocaleProvider, { initialLocale: 'en' },
    React.createElement(NoteGraphView, { notes, persistedEdges: [], projects: ['Class'], onSelectNote() {} }),
  ));
  assert.match(markup, /4 notes · 2 links/);
});

test('similarity edges cap the final undirected degree at two in small and large graphs', () => {
  for (const count of [4, 12]) {
    const notes = Array.from({ length: count }, (_, index) => ({
      id: `sim-${index}`, number: index + 1, title: String(index),
      body: index < 4 ? 'Fourier spectrum sampling aliasing' : 'Unrelated',
      revision: 1, createdAt: 1, updatedAt: 1, sources: [],
    }));
    const degree = new Map();
    const similarity = buildNoteGraph(notes).edges.filter(edge => edge.relation === 'concept_similarity');
    assert.ok(similarity.length >= 3);
    for (const edge of similarity) {
      for (const id of [edge.sourceNoteId, edge.targetNoteId]) degree.set(id, (degree.get(id) ?? 0) + 1);
    }
    assert.ok(Math.max(...degree.values()) <= 2);
  }
});

test('document clusters keep same-name handouts separate and prefer exact over adjacent page evidence', () => {
  const source = (docId, page) => ({
    key: `${docId}:${page}`, docId, documentName: 'Handout.pdf', page, project: 'Class', available: true,
  });
  const graph = buildNoteGraph([[source('a', 1), source('a', 2)], [source('a', 2)], [source('b', 2)]]
    .map((sources, index) => ({
      id: `note-${index}`, number: index + 1, title: String(index), body: '',
      revision: 1, createdAt: 1, updatedAt: 1, sources,
    })));
  assert.equal(graph.edges.length, 1);
  assert.equal(graph.edges[0].weight, 35);
  assert.match(graph.edges[0].evidence[0], /第 2 页/);
  const positions = layoutNoteGraph(graph, { width: 920, height: 580, mode: 'cluster', clusterBy: 'document' });
  const clusters = computeGraphClusters(graph, positions, 'document');
  assert.deepEqual(clusters.map(cluster => cluster.label), ['Handout', 'Handout']);
  assert.deepEqual(clusters.map(cluster => cluster.nodeIds.length), [2, 1]);
});

test('buildNoteGraph prevents same-PDF O(N^2) hairballs, assigns 4 mastery states, and supports cluster layout & 1-hop focus', () => {
  // Create 12 notes all from the SAME PDF on distant pages to verify hairball denoising
  const notes = Array.from({ length: 12 }, (_, idx) => ({
    id: `n-${idx + 1}`,
    number: idx + 1,
    title: idx % 3 === 0 ? `定理推导 ${idx + 1}` : idx % 3 === 1 ? `易错点 ${idx + 1}` : `核心概念 ${idx + 1}`,
    body: idx % 3 === 0
      ? `$$f_${idx}(x) = \\frac{1}{${idx + 1}}$$`
      : idx % 3 === 1
        ? `常见误区复盘，详见 [[#${String(idx).padStart(3, '0')}]]`
        : `关于第 ${idx * 5 + 1} 页独立模块 ${idx} 的概念说明。`,
    revision: 1,
    createdAt: idx + 1,
    updatedAt: idx + 100,
    sources: [{
      key: `doc-page:${idx * 5 + 1}:big-pdf`,
      project: '信号与系统',
      docId: 'big-pdf',
      documentName: '信号与系统全套教材.pdf',
      page: idx * 5 + 1,
      available: true,
    }],
  }));

  const topicCards = [
    {
      key: 't-weak',
      topic: '易错点 2',
      stage: 'review',
      count: 2,
      evidence: [
        { documentId: 'big-pdf', threadId: 'th-1', file: '信号与系统全套教材.pdf', page: 6, question: 'q', askedAt: 10, detail: 'gap', kind: 'gap' },
        { documentId: 'big-pdf', threadId: 'th-1', file: '信号与系统全套教材.pdf', page: 6, question: 'q2', askedAt: 20, detail: 'gap2', kind: 'gap' },
      ],
    },
    {
      key: 't-mastered',
      topic: '定理推导 1',
      stage: 'mastered',
      count: 1,
      evidence: [
        { documentId: 'big-pdf', threadId: 'th-2', file: '信号与系统全套教材.pdf', page: 1, question: 'q', askedAt: 10, detail: 'ok', kind: 'progress' },
      ],
    },
  ];

  const graph = buildNoteGraph(notes, { topicCards });
  // Without denoising, 12 notes in the same PDF would generate C(12,2) = 66 shared_source edges!
  const sourceEdges = graph.edges.filter(e => e.relation === 'shared_source');
  assert.ok(sourceEdges.length <= 14, `expected denoised shared_source edges <= 14, got ${sourceEdges.length}`);

  const node1 = graph.nodes.find(n => n.id === 'n-1');
  const node2 = graph.nodes.find(n => n.id === 'n-2');
  const node3 = graph.nodes.find(n => n.id === 'n-3');
  assert.equal(node1.masteryState, 'mastered');
  assert.equal(node2.masteryState, 'weak');
  assert.equal(node3.masteryState, 'untracked');

  // Cluster layout & bounds computation
  const clusterPos = layoutNoteGraph(graph, { width: 1000, height: 680, mode: 'cluster', clusterBy: 'kind' });
  assert.equal(Object.keys(clusterPos).length, 12);
  const clusters = computeGraphClusters(graph, clusterPos, 'kind');
  assert.ok(clusters.length >= 3, 'expected at least 3 distinct knowledge kind clusters');

  // Cluster bounding boxes must NOT overlap each other
  for (let i = 0; i < clusters.length; i += 1) {
    for (let j = i + 1; j < clusters.length; j += 1) {
      const a = clusters[i].bounds;
      const b = clusters[j].bounds;
      const separated = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      assert.ok(separated, `cluster zones ${clusters[i].id} and ${clusters[j].id} should not overlap`);
    }
  }

  // 1-hop focus subgraph isolation
  const sub = extractFocusSubgraph(graph, 'n-2', 1);
  assert.ok(sub.nodes.some(n => n.id === 'n-2'));
  assert.ok(sub.nodes.length < graph.nodes.length);
});

test('cluster layout keeps 12 high-degree 1.1x-scaled cards inside the same cluster strictly non-overlapping', () => {
  const sameKindNotes = Array.from({ length: 12 }, (_, idx) => ({
    id: `c-${idx + 1}`,
    number: idx + 1,
    title: `核心概念节点 ${idx + 1}`,
    body: `基础定义与直观解释 ${idx + 1}`,
    revision: 1,
    createdAt: idx + 1,
    updatedAt: idx + 100,
    sources: [{ key: 'project:信号与系统', project: '信号与系统', available: true }],
  }));
  const graph = buildNoteGraph(sameKindNotes);
  // Simulate maximum degree (1.1x scaled card size: 208 * 1.1 = 228.8, 72 * 1.1 = 79.2)
  const scaledW = 208 * 1.1;
  const scaledH = 72 * 1.1;
  const pos = layoutNoteGraph(graph, { width: 1100, height: 740, mode: 'cluster', clusterBy: 'kind' });
  const ids = Object.keys(pos);
  assert.equal(ids.length, 12);
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      const a = pos[ids[i]];
      const b = pos[ids[j]];
      const dx = Math.abs(a.x - b.x);
      const dy = Math.abs(a.y - b.y);
      assert.ok(
        dx >= scaledW || dy >= scaledH,
        `expected 0 overlap between ${ids[i]} and ${ids[j]} at 1.1x scale, got dx=${dx}, dy=${dy}`,
      );
    }
  }
});

test('upgraded feature components render cleanly via SSR in both zh-CN and en without browser globals', () => {
  const sampleNotes = [{
    id: 'n1', number: 1, title: '奈奎斯特采样定理推导', body: '$$f_s \\ge 2f_m$$',
    revision: 1, createdAt: 1, updatedAt: 10, tags: ['公式'],
    sources: [{ key: 'p:sig', project: '信号与系统', docId: 'd1', documentName: '采样.pdf', page: 2, available: true }],
  }];
  const sampleDocs = [{ id: 'd1', name: '采样.pdf', kind: 'pdf', course: '信号与系统' }];

  const graphHtml = renderToStaticMarkup(React.createElement(
    LocaleProvider,
    { initialLocale: 'en' },
    React.createElement(NoteGraphView, {
      notes: sampleNotes,
      persistedEdges: [],
      projects: ['信号与系统'],
      initialProject: '信号与系统',
      onSelectNote() {},
    }),
  ));
  assert.match(graphHtml, /aria-label="Knowledge network for notes"/);
  const filterToggle = graphHtml.match(/<button[^>]*class="ng-chip-btn ng-filter-toggle"[^>]*aria-controls="([^"]+)"[^>]*aria-expanded="false"[^>]*>(.*?)<\/button>/);
  assert.ok(filterToggle, 'Mobile filters start collapsed');
  assert.match(filterToggle[2], /Filters<span class="ng-filter-count">1<\/span>/);
  assert.ok(graphHtml.includes(`id="${filterToggle[1]}" class="ng-toolbar-filters"`));
  assert.match(graphHtml, /Cluster by Knowledge type/);
  assert.match(graphHtml, /Review view/);
  assert.match(graphHtml, /Legend/);

  // 0-note empty state renders primary CTAs and disabled AI link discovery tooltip
  const emptyGraphHtml = renderToStaticMarkup(React.createElement(
    LocaleProvider,
    { initialLocale: 'zh-CN' },
    React.createElement(NoteGraphView, {
      notes: [],
      persistedEdges: [],
      projects: [],
      onSelectNote() {},
      onCreateNote() {},
      onDiscoverLinks: async () => {},
    }),
  ));
  assert.match(emptyGraphHtml, /\+ 新建第一条笔记/);
  assert.match(emptyGraphHtml, /打开示例讲义/);
  assert.match(emptyGraphHtml, /至少需要 2 条笔记/);

  const fcHtml = renderToStaticMarkup(React.createElement(
    LocaleProvider,
    { initialLocale: 'zh-CN' },
    React.createElement(FlashcardSession, {
      docs: sampleDocs,
      reviewDocs: [{
        doc: sampleDocs[0],
        noteIds: [],
        entries: [{
          key: 'r1', docId: 'd1', threadId: 't1', page: 2, threadStart: false,
          question: '采样定理的条件是什么？', answer: '采样率大于两倍最高频率。', sourcePages: [2], noteIds: [],
        }],
      }],
      notes: sampleNotes,
    }),
  ));
  assert.match(fcHtml, /今日复习进度/);
  assert.match(fcHtml, /翻面查看答案/);

  const paletteProps = {
    open: false,
    onClose() {},
    docs: sampleDocs,
    threads: [],
    notes: sampleNotes,
    reading: true,
    pageCount: 10,
    resolvedTheme: 'light',
    onToggleTheme() {},
    onOpenDoc() {},
    onOpenNote() {},
    onOpenNotebook() {},
    onOpenNetwork() {},
    onOpenReview() {},
    onOpenImport() {},
    onOpenExport() {},
    onOpenShortcuts() {},
  };
  const renderPalette = (initialLocale, overrides) => renderToStaticMarkup(React.createElement(
    LocaleProvider,
    { initialLocale },
    React.createElement(CommandPalette, { ...paletteProps, ...overrides }),
  ));
  const cmdHtml = renderPalette('en', {});
  assert.match(cmdHtml, /Global command palette and search/);
  assert.doesNotMatch(cmdHtml, /Crop figure or formula/);
  assert.match(renderPalette('en', { onToggleCrop() {} }), /Crop figure or formula.*<kbd[^>]*>C<\/kbd>/);
  assert.match(renderPalette('zh-CN', { onToggleCrop() {} }), /框选图表\/公式/);
  assert.doesNotMatch(renderPalette('en', { reading: false, onToggleCrop() {} }), /Crop figure or formula/);

  const kbdHtml = renderToStaticMarkup(React.createElement(
    LocaleProvider,
    { initialLocale: 'zh-CN' },
    React.createElement(ShortcutHelpDialog, { open: false, onClose() {} }),
  ));
  assert.match(kbdHtml, /学习快捷键速查/);

  const exportHtml = renderToStaticMarkup(React.createElement(
    LocaleProvider,
    { initialLocale: 'zh-CN' },
    React.createElement(ExportGuideDialog, {
      open: false,
      onClose() {},
      projects: ['信号与系统'],
      docs: sampleDocs,
      threads: [],
      notes: sampleNotes,
    }),
  ));
  assert.match(exportHtml, /一键导出复习讲义/);
});
