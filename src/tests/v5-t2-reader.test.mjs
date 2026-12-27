import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { register } from 'tsx/esm/api';
import { handleStudy } from '../server/study-service.ts';
import { applyMigrations } from './sqlite-migrations.mjs';

register();
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', shortCircuit: true, source: 'export default {};' };
    }
    return nextLoad(url, context);
  },
});

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);

const { default: SelectionMagicBar } = await import('../components/SelectionMagicBar.tsx');
const { default: PagewiseThinking } = await import('../components/PagewiseThinking.tsx');
const { default: MarkdownAnswer } = await import('../components/MarkdownAnswer.tsx');
const { default: MarginPanel, buildTutorVibePatch, TUTOR_VIBE_PRESETS } = await import('../components/MarginPanel.tsx');
const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: MotionProvider } = await import('../components/MotionProvider.tsx');

function setupDb({ to } = {}) {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys = ON');
  applyMigrations(sql, { to });

  const db = {
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
    prepare(query) {
      let values = [];
      return {
        bind(...v) {
          values = v;
          return this;
        },
        async all() {
          return { results: sql.prepare(query).all(...values) };
        },
        async first() {
          return sql.prepare(query).get(...values) ?? null;
        },
        async run() {
          return sql.prepare(query).run(...values);
        },
      };
    },
  };

  const objects = new Map();
  const bucket = {
    async put(key, value) {
      objects.set(key, value instanceof Blob ? await value.arrayBuffer() : value);
      return { etag: 'local' };
    },
    async head(key) {
      const value = objects.get(key);
      return value ? { size: value.byteLength, etag: 'local', httpEtag: '"local"' } : null;
    },
    async get(key) {
      const value = objects.get(key);
      if (!value) return null;
      return {
        size: value.byteLength,
        etag: 'local',
        httpEtag: '"local"',
        body: value,
        async arrayBuffer() {
          return value instanceof ArrayBuffer ? value : value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
        },
      };
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
  };

  const ctx = {
    db,
    bucket,
    probe: async () => false,
    owner: 'alice',
    key: 'test-key',
    async answer() {
      return 'ok';
    },
  };

  const req = async (route, method = 'GET', value) => {
    const init = { method };
    if (value instanceof FormData) init.body = value;
    else if (value !== undefined) {
      init.body = JSON.stringify(value);
      init.headers = { 'content-type': 'application/json' };
    }
    const response = await handleStudy(
      new Request('https://test/api/study/' + route, init),
      route.split('?')[0].split('/'),
      ctx,
    );
    return {
      status: response.status,
      data: response.headers.get('content-type')?.includes('application/json')
        ? await response.json()
        : await response.text(),
    };
  };

  const createDoc = async (course = '线性代数', name = 'linalg.pdf') => {
    const form = new FormData();
    form.set('course', course);
    form.set('file', new File(['%PDF-1.7\ncontent'], name, { type: 'application/pdf' }));
    const res = await req('docs', 'POST', form);
    assert.equal(res.status, 200);
    return res.data.id;
  };

  return { sql, req, createDoc };
}

test('v5 T2: highlight DELETE and PATCH away from coral atomically invalidate memory_signal_events', async (t) => {
  const s = setupDb();
  t.after(() => s.sql.close());

  const docId = await s.createDoc();
  const hCoralId = crypto.randomUUID();
  const hDeleteId = crypto.randomUUID();

  // Create coral highlight -> records active highlight signal (invalidated_at IS NULL)
  const createdCoral = await s.req('highlights', 'POST', {
    id: hCoralId,
    docId,
    page: 2,
    color: 'coral',
    quote: '奇异值分解存在性证明',
    rects: [[0.1, 0.2, 0.5, 0.04]],
  });
  assert.equal(createdCoral.status, 200);

  const beforePatch = s.sql
    .prepare("SELECT invalidated_at FROM memory_signal_events WHERE owner='alice' AND dedupe_key=?")
    .get(`highlight:${hCoralId}`);
  assert.ok(beforePatch);
  assert.equal(beforePatch.invalidated_at, null);

  // PATCH coral -> sage invalidates the friction signal atomically
  const patchedToSage = await s.req(`highlights/${hCoralId}`, 'PATCH', { color: 'sage' });
  assert.equal(patchedToSage.status, 200);
  assert.equal(patchedToSage.data.highlight.color, 'sage');

  const afterPatch = s.sql
    .prepare("SELECT invalidated_at FROM memory_signal_events WHERE owner='alice' AND dedupe_key=?")
    .get(`highlight:${hCoralId}`);
  assert.ok(typeof afterPatch.invalidated_at === 'number' && afterPatch.invalidated_at > 0);

  // PATCH back to coral clears invalidated_at so 1:1 lifecycle stays symmetric
  const patchedBackToCoral = await s.req(`highlights/${hCoralId}`, 'PATCH', { color: 'coral' });
  assert.equal(patchedBackToCoral.status, 200);
  const afterRestore = s.sql
    .prepare("SELECT invalidated_at FROM memory_signal_events WHERE owner='alice' AND dedupe_key=?")
    .get(`highlight:${hCoralId}`);
  assert.equal(afterRestore.invalidated_at, null);

  // Create another highlight and DELETE -> invalidates signal atomically
  const createdDel = await s.req('highlights', 'POST', {
    id: hDeleteId,
    docId,
    page: 4,
    color: 'amber',
    rects: [[0.1, 0.3, 0.4, 0.04]],
  });
  assert.equal(createdDel.status, 200);

  const deleted = await s.req(`highlights/${hDeleteId}`, 'DELETE');
  assert.equal(deleted.status, 200);

  const afterDelete = s.sql
    .prepare("SELECT invalidated_at FROM memory_signal_events WHERE owner='alice' AND dedupe_key=?")
    .get(`highlight:${hDeleteId}`);
  assert.ok(typeof afterDelete.invalidated_at === 'number' && afterDelete.invalidated_at > 0);
});

test('v5 T2: highlight DELETE and PATCH away from coral stay safe on pre-0018 schemas', async (t) => {
  const s = setupDb({ to: 16 });
  t.after(() => s.sql.close());

  const docId = await s.createDoc();
  const id = crypto.randomUUID();
  assert.equal((await s.req('highlights', 'POST', {
    id,
    docId,
    page: 1,
    color: 'coral',
    rects: [[0.1, 0.1, 0.4, 0.05]],
  })).status, 200);

  assert.equal((await s.req(`highlights/${id}`, 'PATCH', { color: 'sky' })).status, 200);
  assert.equal((await s.req(`highlights/${id}`, 'DELETE')).status, 200);
});

test('v5 T2: SelectionMagicBar renders desktop pw-glass-2 capsule with fixed amber orb, formula button, and zero pdf-lib', () => {
  const html = renderToStaticMarkup(
    createElement(
      LocaleProvider,
      { initialLocale: 'zh' },
      createElement(SelectionMagicBar, {
        page: 3,
        selectedText: 'a^2 + b^2 = c^2',
        hasGeometry: true,
        canAppendToCurrent: true,
        canCreateHighlight: true,
        hasFormula: true,
        onHighlightColor: () => {},
        onAsk: () => {},
        onAddToCurrent: () => {},
        onAnnotate: () => {},
        onSaveToNote: () => {},
        onClose: () => {},
      }),
    ),
  );

  assert.match(html, /class="[^"]*reader-magic-bar[^"]*pw-glass-2/);
  assert.match(html, /class="reader-magic-orb"[^>]*data-color="amber"/);
  assert.match(html, /aria-label="验算公式"/);
  assert.match(html, />提问</);
  assert.match(html, /aria-label="批注"/);
  assert.match(html, /aria-label="存入笔记"/);

  // Static checks: no forbidden identifiers, no pdf-lib dependency in SelectionMagicBar
  const src = fs.readFileSync(path.join(ROOT, 'components/SelectionMagicBar.tsx'), 'utf8');
  assert.doesNotMatch(src, /lastHighlightColor|reader-selection-tier-colors/);
  assert.doesNotMatch(src, /pdf-lib/);
});

test('v5 T2: Reader removes nagging reader-hint and static 推荐 badge while keeping progress track', () => {
  const readerSrc = fs.readFileSync(path.join(ROOT, 'components/Reader.tsx'), 'utf8');
  assert.doesNotMatch(readerSrc, /<p className="reader-hint">/);
  assert.doesNotMatch(readerSrc, /<small>\{t\("推荐"\)\}<\/small>/);
  assert.match(readerSrc, /--reader-progress/);
  assert.match(readerSrc, /<SelectionMagicBar/);
});

test('v5 T2: PagewiseThinking renders 2px light-rail and MarkdownAnswer supports staggered reveal', () => {
  const thinkingHtml = renderToStaticMarkup(
    createElement(
      LocaleProvider,
      { initialLocale: 'zh' },
      createElement(
        MotionProvider,
        null,
        createElement(PagewiseThinking, { modelLabel: 'Gemini', onStop: () => {} }),
      ),
    ),
  );
  assert.match(thinkingHtml, /class="pw-thinking-rail"/);
  assert.match(thinkingHtml, /class="pw-thinking-activity"/);
  assert.match(thinkingHtml, />Pagewise</);
  assert.match(thinkingHtml, /正在思考/);

  const revealHtml = renderToStaticMarkup(createElement(MarkdownAnswer, { content: '第一段\n\n第二段', reveal: true }));
  assert.match(revealHtml, /class="markdown-answer is-revealing"/);

  const staticHtml = renderToStaticMarkup(createElement(MarkdownAnswer, { content: '普通段落' }));
  assert.match(staticHtml, /class="markdown-answer"/);
  assert.doesNotMatch(staticHtml, /is-revealing/);
});

test('v5 T2: MarginPanel renders 2-tab companion header, dual bottom capsules, 1-Q check, and partial 4-slot vibe patch', () => {
  // Verify buildTutorVibePatch returns strictly the 4 allowed profile override slots
  for (const preset of TUTOR_VIBE_PRESETS) {
    const patch = buildTutorVibePatch(preset.id);
    assert.deepEqual(
      Object.keys(patch).sort(),
      ['proofVsIntuitionWeight', 'rigorPreference', 'socraticTolerance', 'stepGranularity'],
    );
    assert.equal('crossCourseBlindSpots' in patch, false);
    assert.equal('customPreference' in patch, false);
  }

  const doc = {
    id: 'doc-1',
    name: '微积分.pdf',
    course: '高等数学',
    kind: 'pdf',
    pages: 20,
    size: 1024,
    addedAt: 1,
    updatedAt: 1,
  };
  const thread = {
    id: 'thread-1',
    docId: 'doc-1',
    course: '高等数学',
    page: 5,
    quote: '',
    messages: [
      { role: 'user', content: '什么是中值定理？', page: 5, createdAt: 1 },
      {
        role: 'assistant',
        content: '拉格朗日中值定理刻画了割线与切线斜率的关系。',
        createdAt: 2,
        memorySources: [{ topic: '拉格朗日中值定理', page: 5, threadId: 'thread-1' }],
      },
    ],
    createdAt: 1,
    updatedAt: 2,
  };

  const html = renderToStaticMarkup(
    createElement(
      LocaleProvider,
      { initialLocale: 'zh' },
      createElement(
        MotionProvider,
        null,
        createElement(MarginPanel, {
        discussionOverlay: false,
        mobilePanel: false,
        showPagePrompts: false,
        tab: 'discussions',
        panelTabsGroupId: 'test-tabs',
        reducedMotion: true,
        panelHost: { current: null },
        panelClose: { current: null },
        setNotePanelHost: () => {},
        page: 5,
        doc,
        onSetTab: () => {},
        onOpenMemoryTab: () => {},
        onPreloadNotebook: () => {},
        onOpenMarginNotes: () => {},
        onCloseDiscussion: () => {},
        onDiscussionKeyDown: () => {},
        memoryProps: {
          course: '高等数学',
          docs: [doc],
          threads: [thread],
          onJump: () => {},
          onOpenThread: () => {},
          onPractice: () => {},
        },
        items: [thread],
        threads: [thread],
        thread,
        existing: thread,
        active: thread.id,
        pending: {},
        currentPending: false,
        threadSearch: '',
        onThreadSearchChange: () => {},
        onNewQuestion: () => {},
        onOpenThread: () => {},
        onRequestRemoveThread: () => {},
        hasAnswer: true,
        conversationNotes: [],
        creatingConversationNote: false,
        cropPending: false,
        onSaveDiscussion: () => {},
        onCreateConversationNote: () => {},
        onOpenNotebook: () => {},
        visibleDocDrafts: [],
        needsDraftImages: false,
        croppedImageCount: 0,
        draftLabel: () => '草稿',
        draftBusy: () => false,
        onOpenDraft: () => {},
        onRequestDeleteDraft: () => {},
        onDismissMissingDraftImages: () => {},
        isPracticeDraft: false,
        canReturnToReading: false,
        onReturnToReading: () => {},
        onExitToHome: () => {},
        onConversationScroll: () => {},
        bottom: { current: null },
        unseenReply: false,
        onJumpToLatestReply: () => {},
        primaryTextVisible: false,
        citations: [],
        onLocateSource: () => {},
        onRemovePrimaryImage: () => {},
        ready: true,
        creditBlocked: false,
        onAsk: () => {},
        editingMessage: null,
        onEditingMessageChange: () => {},
        onStartInlineEdit: () => {},
        onSubmitInlineEdit: () => {},
        copiedMsgKey: null,
        onCopyChatText: () => {},
        onSelectAnswerQuote: () => {},
        onLocateCitation: () => {},
        onSaveAnswerToNote: () => {},
        onRegenerateAnswer: () => {},
        onRegenerateFromUserIndex: () => {},
        onOpenMemorySource: () => {},
        formatProcessingLabel: () => 'Model',
        formatProcessingDetails: () => 'Details',
        activeModelLabel: 'Model',
        onStopAsk: () => {},
        replayQuestion: false,
        onBeginEditInComposer: () => {},
        showNoteFeedback: false,
        latestInsertId: null,
        onDismissNoteFeedback: () => {},
        onDraftPageQuestion: () => {},
        composerEdit: null,
        onCancelComposerEdit: () => {},
        handPicked: 0,
        canToggleScopePage: false,
        onSwitchDraftReferencePage: () => {},
        onAddImageAttachments: () => {},
        manualItems: [],
        citationNotice: '',
        onRemoveMaterial: () => {},
        onPreviewImage: () => {},
        quote: null,
        onAddAnswerQuote: () => {},
        hasExcerpts: false,
        onSaveExcerpts: () => {},
        personal: null,
        sourceLabel: '站内模型',
        creditSummary: '',
        priceLabel: '',
        freeQuestion: true,
        automaticMemory: false,
        hasPricing: false,
        automaticPriceLabel: '',
        creditsError: '',
        creditsLoading: false,
        onRefreshCredits: () => {},
        insufficientCredits: false,
        onOpenModelSource: () => {},
        questionInput: { current: null },
        question: '',
        onQuestionChange: () => {},
        onChoosePersonalModel: () => {},
        settings: { model: 'gemini', reasoningEffort: 'medium' },
        onChangeSettings: () => {},
        displayAvailability: {
          models: [],
          status: 'ready',
          rawStatus: 'ready',
          message: '',
          ready: true,
          reload: () => {},
        },
        hasAttachmentReads: false,
      }),
      ),
    ),
  );

  // 2 primary tabs: 伴读 & 笔记; 项目记忆 tab hidden by default
  assert.match(html, />伴读<span>1<\/span>/);
  assert.match(html, />笔记</);
  assert.doesNotMatch(html, />项目记忆</);
  // Dual bottom capsules
  assert.match(html, />参考：第 5 页</);
  assert.match(html, />助教 · 直觉</);
  // Inline 1-Q verification button when memorySources exist
  assert.match(html, />1 题验真</);
  // Zero quick-chips strip when conversation already has messages
  assert.doesNotMatch(html, /class="composer-quick-chips"/);
});
