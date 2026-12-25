import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  notebookHashForMode,
  parseNotebookHash,
  shouldAllowSampleRoute,
  workspaceRouteUrl,
} from '../lib/workspace-route.ts';
import { emptyDraftBook, migrateDraftsDocId, saveDraft, draftsForDoc } from '../lib/workspace-drafts.ts';
import {
  STUDY_SHORTCUTS,
  isSingleKeyShortcutsDisabled,
  setSingleKeyShortcutsDisabled,
} from '../lib/shortcuts-model.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: ThemeProvider } = await import('../components/ThemeProvider.tsx');
const { CommandPalette, ShortcutHelpDialog } = await import('../components/CommandPalette.tsx');
const { default: AppearanceDialog } = await import('../components/AppearanceDialog.tsx');
const {
  default: Workspace,
  buildNoteInsertFromChoice,
  friendlySiteModelLabel,
  resolveActiveModelLabel,
  saveNoteInsertDirect,
} = await import('../components/Workspace.tsx');

const workspaceNavCss = readFileSync(new URL('../components/workspace-nav.css', import.meta.url), 'utf8');
const appearanceCss = readFileSync(new URL('../components/appearance.css', import.meta.url), 'utf8');

function render(element, locale = 'zh-CN') {
  return renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: locale },
      React.createElement(ThemeProvider, null, element),
    ),
  );
}

test('deep link routing: explicit ?document=sample opens directly and #notebook?tab=graph preserves knowledge network view', () => {
  // Direct link /?document=sample&page=2#reader must never redirect back to home even without history.state.sampleOwner
  assert.equal(shouldAllowSampleRoute('sample', 'sample', undefined, 'user-a'), true);
  assert.equal(shouldAllowSampleRoute('sample', 'sample', 'other-user', 'user-a'), true);
  // Implicit recent fallback still guards ownership
  assert.equal(shouldAllowSampleRoute(undefined, 'sample', undefined, 'user-a'), false);
  assert.equal(shouldAllowSampleRoute(undefined, 'sample', 'user-a', 'user-a'), true);
  assert.equal(shouldAllowSampleRoute(undefined, 'doc-123', undefined, 'user-a'), true);

  // Notebook hash sub-views round-trip cleanly and strip stale reader query params
  assert.deepEqual(parseNotebookHash('#notebook'), { isNotebook: true });
  assert.deepEqual(parseNotebookHash('#notebook?tab=graph'), { isNotebook: true, mode: 'graph' });
  assert.deepEqual(parseNotebookHash('#notebook?tab=split'), { isNotebook: true, mode: 'split' });
  assert.deepEqual(parseNotebookHash('#graph'), { isNotebook: true, mode: 'graph' });
  assert.deepEqual(parseNotebookHash('#reader'), { isNotebook: false });

  assert.equal(notebookHashForMode('graph'), '#notebook?tab=graph');
  assert.equal(notebookHashForMode('split'), '#notebook?tab=split');
  assert.equal(notebookHashForMode('document'), '#notebook');
  assert.equal(notebookHashForMode(undefined), '#notebook');

  const route = { document: 'doc-1', page: 4, discussion: 'thread-9' };
  assert.equal(workspaceRouteUrl({ pathname: '/', hash: '#notebook?tab=graph' }, route), '/#notebook?tab=graph');
  assert.equal(workspaceRouteUrl({ pathname: '/', hash: '#notebook' }, route), '/#notebook');
  assert.equal(workspaceRouteUrl({ pathname: '/', hash: '#home' }, route), '/#home');
});

test('migrateDraftsDocId moves unsent drafts from temp upload ID to real cloud doc ID', () => {
  let book = emptyDraftBook();
  book = saveDraft(book, {
    docId: 'local-upload-1',
    threadId: 'draft-a',
    text: '正在上传时写下的问题',
    citations: [],
    omitPrimary: false,
    omitImage: false,
    imageLost: false,
    updatedAt: 100,
  });
  book = saveDraft(book, {
    docId: 'doc-other',
    threadId: 'draft-b',
    text: '另一份讲义的问题',
    citations: [],
    omitPrimary: false,
    omitImage: false,
    imageLost: false,
    updatedAt: 200,
  });

  const migrated = migrateDraftsDocId(book, 'local-upload-1', 'doc-cloud-42');
  assert.equal(draftsForDoc(migrated, 'local-upload-1').length, 0);
  assert.equal(draftsForDoc(migrated, 'doc-cloud-42').length, 1);
  assert.equal(draftsForDoc(migrated, 'doc-cloud-42')[0].text, '正在上传时写下的问题');
  assert.equal(draftsForDoc(migrated, 'doc-other').length, 1);
  assert.equal(migrateDraftsDocId(migrated, 'missing-id', 'doc-cloud-99'), migrated);
});

test('saveNoteInsertDirect persists directly via /api/study/notes and rewrites temp doc IDs without Notebook mount', async () => {
  const intent = {
    kind: 'selection',
    title: '上传中摘录',
    text: '[第 2 页](/?document=local-tmp-1&page=2#reader)\n\n> 公式推导',
    sources: [{ project: '微积分', docId: 'local-tmp-1', page: 2 }],
  };
  const insert = buildNoteInsertFromChoice(intent, { mode: 'create' }, 1, 'doc-cloud-77', 'local-tmp-1');
  assert.match(insert.text, /document=doc-cloud-77/);
  assert.equal(insert.sources[0].docId, 'doc-cloud-77');

  const calls = [];
  const saved = await saveNoteInsertDirect(insert, async (url, init) => {
    calls.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({
      note: {
        id: insert.noteId,
        number: 7,
        title: insert.title,
        body: insert.text,
        revision: 1,
        createdAt: 1000,
        updatedAt: 1000,
        sources: [],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/study/notes');
  assert.equal(calls[0].method, 'POST');
  assert.equal(saved.number, 7);

  // Server failure rejects cleanly so saveBusy is never locked
  await assert.rejects(
    saveNoteInsertDirect(insert, async () => new Response(JSON.stringify({ error: '数据库繁忙' }), { status: 503 })),
    /数据库繁忙/,
  );
});

test('friendlySiteModelLabel hides pagewise-local-test-tutor behind a student-friendly label', () => {
  assert.equal(friendlySiteModelLabel('pagewise-local-test-tutor', 'zh-CN'), '站点默认助教');
  assert.equal(friendlySiteModelLabel('pagewise-local-test-tutor', 'en'), 'Site Default Tutor');
  assert.equal(
    resolveActiveModelLabel(null, undefined, 'pagewise-local-test-tutor', 'zh-CN'),
    '站点模型 · 站点默认助教',
  );
  assert.equal(
    resolveActiveModelLabel(null, undefined, 'pagewise-local-test-tutor', 'en'),
    'Site models · Site Default Tutor',
  );
});

test('STUDY_SHORTCUTS aligns flashcard ratings to 4 grades and supports disabling single-key shortcuts', () => {
  const fcRate = STUDY_SHORTCUTS.find(item => item.id === 'fc-rate');
  assert.ok(fcRate);
  assert.deepEqual([...fcRate.keys], ['1', '2', '3', '4']);
  assert.match(fcRate.label, /1 忘记.*2 吃力.*3 良好.*4 轻松/);

  setSingleKeyShortcutsDisabled(true);
  assert.equal(isSingleKeyShortcutsDisabled(), true);
  setSingleKeyShortcutsDisabled(false);
  assert.equal(isSingleKeyShortcutsDisabled(), false);
});

test('CommandPalette exposes combobox/aria-live/dialog semantics, sample lecture, recent Q&A, weaknesses, and theme/language commands', () => {
  const insights = {
    generatedAt: 1000,
    course: null,
    summary: {
      dueTodayCount: 1,
      dueFlashcardsCount: 1,
      allCaughtUp: false,
      urgentTopicsCount: 1,
      estimatedMinutes: 3,
      overallMasteryPct: 60,
      pendingSignalsCount: 0,
    },
    todayQueue: [{
      topicKey: 'nyquist-rate',
      topic: '奈奎斯特采样条件',
      course: '信号与系统',
      taskKind: 'repair',
      urgencyScore: 0.9,
      masteryPct: 45,
      retrievabilityPct: 50,
      confidence: 0.8,
      band: 'weak',
      humanSummary: '容易漏掉严格大于 2B 条件',
      estimatedMinutes: 3,
      recommendedAction: 'drill',
      evidenceBadges: ['闪卡忘记 2 次'],
      actions: { drillPrompt: '请考考我奈奎斯特采样条件' },
    }],
    extraRecommended: [],
    pageHighlights: [],
  };

  const html = render(
    React.createElement(CommandPalette, {
      open: true,
      onClose() {},
      docs: [],
      threads: [{
        id: 't-1',
        docId: 'sample',
        page: 2,
        text: '采样定理',
        createdAt: 1000,
        messages: [{ role: 'user', content: '为什么会发生频谱混叠？', page: 2, createdAt: 1000 }],
      }],
      notes: [],
      insights,
      reading: false,
      resolvedTheme: 'light',
      onToggleTheme() {},
      onSetTheme() {},
      onSetBackground() {},
      onOpenDoc() {},
      onOpenNote() {},
      onOpenNotebook() {},
      onOpenNetwork() {},
      onOpenReview() {},
      onOpenImport() {},
      onOpenExport() {},
      onOpenShortcuts() {},
    }),
    'zh-CN',
  );

  assert.match(html, /role="dialog"[^>]*aria-modal="true"/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /aria-controls="[^"]+"/);
  assert.match(html, /aria-autocomplete="list"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /采样与混叠/);
  assert.match(html, /奈奎斯特采样条件/);
  assert.match(html, /为什么会发生频谱混叠？/);
  assert.match(html, /画布底色：OLED 纯黑/);
  assert.match(html, /切换界面语言：English/);

  const kbdHtml = render(React.createElement(ShortcutHelpDialog, { open: true, onClose() {} }), 'zh-CN');
  assert.match(kbdHtml, /role="dialog"[^>]*aria-modal="true"/);
  assert.match(kbdHtml, /<kbd[^>]*>4<\/kbd>/);
});

test('AppearanceDialog exposes dialog semantics, radio aria-labels, Sync & Integrations entry, single-key toggle, and scroll room', () => {
  const html = render(React.createElement(AppearanceDialog, { onClose() {}, onOpenSync() {} }), 'en');
  assert.match(html, /role="dialog"[^>]*aria-modal="true"/);

  const radios = [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map(m => m[0]);
  assert.ok(radios.length >= 8, 'expected at least 8 radio inputs in AppearanceDialog');
  for (const radio of radios) {
    assert.match(radio, /aria-label="[^"]+"/, `missing aria-label on radio: ${radio}`);
  }

  assert.match(html, /Sync &amp; integrations/);
  assert.match(html, /Disable single-key shortcuts/);
  assert.match(appearanceCss, /\.appearance-content\s*\{[^}]*overflow-y:\s*auto;[^}]*padding:\s*14px 18px 28px;/);
});

test('Workspace shell renders v5 5-anchor 48px single-row masthead without bar-more-menu and avoids leaking closed CommandPalette text', () => {
  const zhHtml = render(React.createElement(Workspace, { accountKey: 'shell-v4-test' }), 'zh-CN');
  assert.doesNotMatch(zhHtml, /class="bar-more-menu"/);
  assert.match(zhHtml, /class="bar-wordmark"/);
  assert.match(zhHtml, /class="bar-control bar-notes-graph"/);
  assert.match(zhHtml, /class="bar-control bar-command-trigger"/);
  assert.match(zhHtml, /class="bar-control bar-focus"/);
  assert.match(zhHtml, /class="bar-avatar-menu"/);
  assert.match(zhHtml, /class="bar-menu-item bar-menu-item--theme"/);
  assert.match(zhHtml, /笔记与星图/);
  // Closed CommandPalette must not render hidden <strong>切换为深色模式</strong> nodes into the page
  assert.doesNotMatch(zhHtml, /<strong>切换为深色模式<\/strong>/);

  // 1024px breakpoint keeps a single-row 48px masthead without wrapping
  assert.match(workspaceNavCss, /@media\s*\(min-width:\s*521px\)\s*and\s*\(max-width:\s*1120px\)\s*\{[\s\S]*?--masthead-h:\s*48px;[\s\S]*?flex-wrap:\s*nowrap;/);
});
