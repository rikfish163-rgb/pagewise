/**
 * v5.5 W4 Verification Suite:
 * - Midnight Astrolabe GrowthConstellationHero (quiet guiding star & active constellation)
 * - DailyDigestModal zero empty `暂无记录` blocks + SSR-safe Count-Up values
 * - Notebook full-mode header/CTA deduplication
 * - NoteGraphView 24px dot-grid texture & static constellation empty emblem
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: GrowthConstellationHero } = await import('../components/GrowthConstellationHero.tsx');
const { default: NoteGraphView } = await import('../components/NoteGraphView.tsx');
const { default: Notebook } = await import('../components/Notebook.tsx');

test('GrowthConstellationHero renders Midnight Astrolabe with Guiding Star on quiet days and aurora conquered stars on active days', () => {
  const quietHtml = renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: 'zh-CN' },
      React.createElement(GrowthConstellationHero, {
        focusByCourse: [],
        pagesReadCount: 0,
        validFocusMinutes: 0,
        conqueredWeakSpots: [],
        newTraceableNotes: [],
        weakSpots: [],
      }),
    ),
  );
  assert.match(quietHtml, /digest-constellation-svg/);
  assert.match(quietHtml, /digest-guiding-star/);
  assert.match(quietHtml, /今日启明星/);
  assert.match(quietHtml, /digest-sky-dust/);

  const activeHtml = renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: 'zh-CN' },
      React.createElement(GrowthConstellationHero, {
        focusByCourse: [{ course: '信号与系统', activeSeconds: 1800 }],
        pagesReadCount: 8,
        validFocusMinutes: 30,
        conqueredWeakSpots: [
          {
            id: 'c1',
            title: '奈奎斯特采样定理',
            detail: '已掌握',
            course: '信号与系统',
            docId: 'doc-1',
            page: 4,
            deepLink: '/?document=doc-1&page=4#reader',
          },
        ],
        newTraceableNotes: [],
        weakSpots: [
          {
            id: 'w1',
            title: '拉普拉斯收敛域',
            detail: '极点位置边界',
            course: '信号与系统',
            docId: 'doc-1',
            page: 7,
            deepLink: '/?document=doc-1&page=7#reader',
          },
        ],
      }),
    ),
  );
  assert.match(activeHtml, /digest-star--course/);
  assert.match(activeHtml, /digest-star--conquered/);
  assert.match(activeHtml, /digest-star-spark/);
  assert.match(activeHtml, /digest-star--weak/);
  assert.doesNotMatch(activeHtml, /digest-guiding-star/);
});

test('DailyDigestModal filters empty sections (zero 暂无记录 blocks) and keeps SSR-safe Count-Up & Midnight Astrolabe CSS', () => {
  const modalSource = fs.readFileSync(path.join(ROOT, 'components/DailyDigestModal.tsx'), 'utf8');
  assert.doesNotMatch(modalSource, /暂无记录/, 'DailyDigestModal must not render empty 暂无记录 walls');
  assert.match(modalSource, /nonEmptySections/);
  assert.match(modalSource, /digest-quiet-card/);
  assert.match(modalSource, /CountUpValue/);
  assert.match(modalSource, /开始 3 分钟热身/);
  assert.match(modalSource, /回到讲义/);

  const digestCss = fs.readFileSync(path.join(ROOT, 'components/daily-digest.css'), 'utf8');
  const digestCssNoComments = digestCss.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(digestCssNoComments, /#111626/, 'Midnight Astrolabe dark sky backdrop must be styled');
  assert.doesNotMatch(digestCssNoComments, /\binfinite\b/i, 'DailyDigest CSS must remain zero infinite animations');
});

test('Notebook full mode deduplicates header brand and duplicate 新建笔记 CTA while preserving focus telemetry classes', () => {
  const fullHtml = renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: 'zh-CN' },
      React.createElement(Notebook, {
        visible: true,
        full: true,
        docs: [],
        threads: [],
        projects: [],
        view: { project: '', mode: 'document' },
        inserts: [],
        onInsertResult() {},
        onClose() {},
        onExpand() {},
        onOpenSource() {},
        onNotesChange() {},
      }),
    ),
  );
  assert.doesNotMatch(fullHtml, /class="nl-header-brand"/, 'Full-mode Notebook must not duplicate masthead title');
  const createCount = (fullHtml.match(/新建笔记/g) ?? []).length;
  assert.equal(createCount, 1, `Expected strictly 1 新建笔记 CTA in full Notebook header, found ${createCount}`);

  // Compact mode keeps brand header gated behind `!full` and preserves split-editor focus telemetry hook
  const notebookSource = fs.readFileSync(path.join(ROOT, 'components/Notebook.tsx'), 'utf8');
  assert.match(notebookSource, /!full && <div className="nl-header-brand">/);
  assert.match(notebookSource, /nl-split-editor/);
});

test('NoteGraphView renders static constellation guide on empty state and applies 24px paper dot-grid with zero high-contrast texture', () => {
  const emptyGraphHtml = renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: 'zh-CN' },
      React.createElement(NoteGraphView, {
        notes: [],
        persistedEdges: [],
        projects: [],
        onSelectNote() {},
        onCreateNote() {},
      }),
    ),
  );
  assert.match(emptyGraphHtml, /ng-empty-constellation/);
  assert.match(emptyGraphHtml, /新建第一条笔记/);
  assert.match(emptyGraphHtml, /打开示例讲义/);

  const graphCss = fs.readFileSync(path.join(ROOT, 'components/note-graph.css'), 'utf8');
  assert.match(graphCss, /24px 24px/, 'paper/dark NoteGraph canvas must include 24px architectural dot-grid');
  assert.match(
    graphCss,
    /:root:is\(\[data-background="white"\],\s*\[data-background="black"\]\)\s*\.ng-shell\s*\{[^}]*background-image:\s*none/s,
    'white/black high-contrast modes must keep zero canvas texture',
  );
});
