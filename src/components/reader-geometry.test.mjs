import test from 'node:test';
import assert from 'node:assert/strict';
import { evictCachedDocument, fetchDocumentBytesCached, getCachedDocumentBytes, getCachedDocumentBytesAsync, prefetchDocumentBytes } from '../lib/document-cache.ts';
import { nearestTextRun, normalizedRect, pixelRect, pageWithin, syncReaderPage, selectionMenuPosition } from './reader-geometry.ts';
import { locateAnchor, pageProgressAt, scrollTopFor, scrollTopForProgress } from './reading-position.ts';
import { isSparseText, layoutPdfText } from './reader-text.ts';
import { annotationsVisible, pageRenderState, pageWeakness } from './reader-page-state.ts';

test('crop aligns CSS drag coordinates to backing pixels at any zoom', () => {
  const rect = normalizedRect([250, 150], [150, 100], { left: 100, top: 50, width: 400, height: 200 });
  assert.deepEqual(rect, [0.125, 0.25, 0.25, 0.25]);
  assert.deepEqual(pixelRect(rect, 1600, 800), [200, 200, 400, 200]);
});
test('selection clips to page and ignores clicks', () => {
  assert.deepEqual(normalizedRect([-20, -30], [1000, 1000], {left: 0, top: 0, width: 400, height: 200}), [0, 0, 1, 1]);
  assert.equal(normalizedRect([10, 10], [11, 11], {left: 0, top: 0, width: 400, height: 200}), null);
});
test('text selection in a line margin stays on that line, even when another line is closer horizontally', () => {
  const shortLine = {left: 20, right: 90, top: 40, bottom: 60};
  const longLine = {left: 10, right: 300, top: 64, bottom: 84};
  assert.equal(nearestTextRun([shortLine, longLine], 270, 55), shortLine);
  assert.equal(nearestTextRun([shortLine, longLine], 14, 50), shortLine);
  assert.equal(nearestTextRun([shortLine, longLine], 45, 61), shortLine);
  assert.equal(nearestTextRun([shortLine, longLine], 45, 63), longLine);
});
test('text selection in a gap between runs snaps to the nearer edge on the same line', () => {
  const first = {left: 20, right: 80, top: 40, bottom: 60};
  const second = {left: 100, right: 150, top: 40, bottom: 60};
  assert.equal(nearestTextRun([first, second], 84, 50), first);
  assert.equal(nearestTextRun([first, second], 98, 50), second);
  assert.equal(nearestTextRun([], 10, 10), undefined);
});
test('pages use a one-based bounded contract', () => {
  assert.equal(pageWithin(0, 4), 1);
  assert.equal(pageWithin(99, 4), 4);
  assert.equal(pageWithin(2.8, 4), 2);
});

test('workspace page correction waits for page count and handles deep links, highlights and resume', () => {
  const pages = [];
  const report = page => pages.push(page);
  syncReaderPage(99, 0, 99, report);
  assert.deepEqual(pages, []);
  assert.equal(syncReaderPage(99, 3, 99, report), 3);
  assert.equal(syncReaderPage(3, 3, 3, report), 3);
  assert.equal(syncReaderPage(0, 3, 3, report), 1);
  assert.equal(syncReaderPage(2, 3, 1, report), 2);
  assert.deepEqual(pages, [3, 1, 2]);
});

test('the passage menu sits beside the selected line and flips above the bottom line', () => {
  const viewport = {left: 100, right: 500, top: 100, bottom: 600};
  const menu = {width: 200, height: 64};
  assert.deepEqual(selectionMenuPosition({left: 220, right: 320, top: 310, bottom: 330}, viewport, menu), {left: 170, top: 338});
  assert.deepEqual(selectionMenuPosition({left: 455, right: 495, top: 550, bottom: 570}, viewport, menu), {left: 296, top: 478});
});

test('a wrapped menu stays in the visible reader on a narrow, short screen', () => {
  const viewport = {left: 20, right: 380, top: 200, bottom: 360};
  const menu = {width: 348, height: 92};
  assert.deepEqual(selectionMenuPosition({left: 22, right: 50, top: 262, bottom: 284}, viewport, menu), {left: 24, top: 264});
});

test('live scroll position maps to the page under the viewport top', () => {
  const boxes = [
    { top: 24, height: 1000 },
    { top: 1244, height: 1000 },
    { top: 2464, height: 1000 },
  ];
  assert.deepEqual(locateAnchor(boxes, 24), { anchorPage: 1, fraction: 0 });
  assert.deepEqual(locateAnchor(boxes, 524), { anchorPage: 1, fraction: 0.5 });
  assert.deepEqual(locateAnchor(boxes, 1244), { anchorPage: 2, fraction: 0 });
  assert.deepEqual(locateAnchor(boxes, 2964), { anchorPage: 3, fraction: 0.5 });
});

test('anchor position clamps at the document edges and is not stale progress', () => {
  const boxes = [
    { top: 0, height: 800 },
    { top: 800, height: 800 },
  ];
  assert.deepEqual(locateAnchor(boxes, -50), { anchorPage: 1, fraction: 0 });
  assert.deepEqual(locateAnchor(boxes, 5000), { anchorPage: 2, fraction: 1 });
  assert.equal(scrollTopFor(boxes, 2, 0), 800);
  assert.equal(scrollTopFor(boxes, 2, 0.25), 1000);
  assert.equal(scrollTopFor(boxes, 9, 0.5), 1200);
  assert.equal(scrollTopFor([], 3, 0.5), 0);
});

test('reading progress advances within pages and through leading and inter-page gaps', () => {
  const boxes = [
    { top: 24, height: 1000 },
    { top: 1244, height: 600 },
    { top: 2064, height: 1200 },
  ];
  assert.equal(pageProgressAt(boxes, 0), 0);
  assert.equal(pageProgressAt(boxes, 12), 12 / 1244);
  assert.equal(pageProgressAt(boxes, 524), 524 / 1244);
  assert.ok(pageProgressAt(boxes, 548) > pageProgressAt(boxes, 524));
  assert.ok(pageProgressAt(boxes, 1200) > pageProgressAt(boxes, 1100));
  assert.ok(pageProgressAt(boxes, 1243) < 1);
  assert.equal(pageProgressAt(boxes, 1244), 1);
  assert.equal(pageProgressAt(boxes, 1654), 1.5);
  assert.equal(pageProgressAt(boxes, 2064), 2);
  assert.equal(pageProgressAt(boxes, 2664), 2.5);
});

test('fractional progress maps back to the same height with different page sizes', () => {
  const boxes = [
    { top: 24, height: 1000 },
    { top: 1244, height: 600 },
    { top: 2064, height: 1200 },
  ];
  for (const top of [0, 12, 524, 1100, 1200, 1243, 1244, 1654, 2064, 2664, 3264]) {
    assert.ok(Math.abs(scrollTopForProgress(boxes, pageProgressAt(boxes, top)) - top) < 0.000001);
  }
  assert.equal(scrollTopForProgress(boxes, 1.5), 1654);
  assert.equal(scrollTopForProgress(boxes, 2.25), 2364);
});

test('reading progress uses the reachable end even when the last page is already visible', () => {
  const boxes = [
    { top: 24, height: 1000 },
    { top: 1244, height: 600 },
    { top: 2064, height: 1200 },
  ];
  const scrollEnd = 2500;
  const maximum = pageProgressAt(boxes, scrollEnd);
  assert.ok(maximum > 2 && maximum < 3);
  assert.equal(scrollTopForProgress(boxes, maximum), scrollEnd);
  assert.ok(pageProgressAt(boxes, scrollEnd - 24) < maximum);
});

test('scrollable one-page documents support fractional progress and resized page geometry', () => {
  const original = [{ top: 24, height: 1600 }];
  const resized = [{ top: 24, height: 2400 }];
  const value = pageProgressAt(original, 524);
  assert.equal(value, 524 / 1624);
  assert.equal(scrollTopForProgress(original, value), 524);
  assert.equal(scrollTopForProgress(resized, value), value * 2424);
  assert.equal(pageProgressAt(original, 0), 0);
});

test('reading progress bounds empty documents and values outside the document', () => {
  const boxes = [{ top: 24, height: 800 }, { top: 844, height: 1200 }];
  assert.equal(pageProgressAt([], 50), 0);
  assert.equal(scrollTopForProgress([], 1.5), 0);
  assert.equal(pageProgressAt(boxes, -50), 0);
  assert.equal(pageProgressAt(boxes, 5000), 2);
  assert.equal(pageProgressAt(boxes, NaN), 0);
  assert.equal(scrollTopForProgress(boxes, -1), 0);
  assert.equal(scrollTopForProgress(boxes, 5), 2044);
  assert.equal(scrollTopForProgress(boxes, NaN), 0);
});

const item = (str, y, x = 0, size = 12) => ({ str, transform: [size, 0, 0, size, x, y], width: str.length * size * 0.5 });

test('pdf text items group into readable lines without inventing content', () => {
  const items = [
    item('第一行', 700, 50),
    item('继续', 700, 120),
    item('第二行', 680, 50),
    item('尾部', 640, 50),
  ];
  assert.equal(layoutPdfText(items), '第一行继续\n第二行\n\n尾部');
});

test('pdf text keeps latin word gaps and drops empty runs', () => {
  const items = [
    item('Hello', 700, 50),
    item('world', 700, 100),
    item('  ', 700, 160),
    item('Next', 686, 50),
  ];
  assert.equal(layoutPdfText(items), 'Hello world\nNext');
  assert.equal(layoutPdfText([]), '');
});

test('pdf text separates CJK headers and footers from distant right-edge labels', () => {
  const items = [
    { str: '信号与系统/采样与混叠', transform: [10, 0, 0, 10, 40, 780], width: 110 },
    { str: 'LECTURE / 03', transform: [10, 0, 0, 10, 460, 780], width: 70 },
    { str: '页边 / 示例讲义', transform: [10, 0, 0, 10, 40, 40], width: 80 },
    { str: '3 / 3', transform: [10, 0, 0, 10, 510, 40], width: 25 },
  ];
  assert.equal(layoutPdfText(items), '信号与系统/采样与混叠 LECTURE / 03\n\n页边 / 示例讲义 3 / 3');
});

test('sparse text is reported instead of pretending the page has a text layer', () => {
  assert.equal(isSparseText(''), true);
  assert.equal(isSparseText('图 1'), true);
  assert.equal(isSparseText('这一页有足够长的可读正文，学生可以直接在手机上阅读。'), false);
});

test('page render state gates annotations and visible feedback', () => {
  assert.equal(pageRenderState({ busy: true, error: '', hasText: false }), 'loading');
  assert.equal(pageRenderState({ busy: false, error: '读取失败', hasText: false }), 'error');
  assert.equal(pageRenderState({ busy: false, error: '', hasText: false }), 'empty-text');
  assert.equal(pageRenderState({ busy: false, error: '', hasText: true }), 'ready');
  assert.equal(annotationsVisible('ready'), true);
  assert.equal(annotationsVisible('empty-text'), true);
  assert.equal(annotationsVisible('loading'), false);
  assert.equal(annotationsVisible('error'), false);
});

test('deletion during coalesced hover prefetch prevents late cache writes', async t => {
  const url = '/api/study/docs/deleted/file';
  const started = Promise.withResolvers();
  const download = Promise.withResolvers();
  const fetchMock = t.mock.method(globalThis, 'fetch', () => {
    started.resolve();
    return download.promise;
  });
  prefetchDocumentBytes(url);
  await started.promise;
  const pending = fetchDocumentBytesCached(url);
  evictCachedDocument(url);
  download.resolve(new Response('old bytes'));
  await pending;
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(getCachedDocumentBytes(url), null);
  assert.equal(await getCachedDocumentBytesAsync(url), null);
});

test('page badge picks the least retrievable weakness on this page of this document', () => {
  const weak = { docId: 'a', page: 3, band: 'weak', retrievabilityPct: 20 };
  const other = { ...weak, retrievabilityPct: 10 };
  const badges = [
    { ...other, docId: 'b' }, { ...other, page: 2 }, { ...other, band: 'solid' },
    { ...weak, band: 'shaky', retrievabilityPct: 40 }, weak,
  ];
  assert.equal(pageWeakness(badges, 'a', 3), weak);
  assert.equal(pageWeakness(badges, 'a', 1), undefined);
  assert.equal(pageWeakness(undefined, 'a', 3), undefined);
});

test('PDF reader renders a single-input jump form and keeps navigation outside the tools menu', async t => {
  const { registerHooks } = await import('node:module');
  const { register } = await import('tsx/esm/api');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const css = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
      return next(specifier, context);
    },
  });
  t.after(() => css.deregister());
  const unregister = register();
  t.after(unregister);
  const { default: Reader } = await import('./Reader.tsx');
  const { default: ThemeProvider } = await import('./ThemeProvider.tsx');
  const html = renderToStaticMarkup(createElement(ThemeProvider, { initialAppearance: { background: 'black' } },
    createElement(Reader, {
      documentId: 'sample', kind: 'pdf', url: '/lesson.pdf', page: 1,
      lookup: { current: null }, navigation: { resume: false, revision: 0 },
    })));
  const jump = html.match(/<form class="reader-jump".*?<\/form>/s)[0];
  assert.equal(jump.match(/<input /g).length, 1);
  assert.match(jump, /enterKeyHint="go"/i);
  assert.doesNotMatch(jump, /<button/);
  for (const input of html.match(/<input[^>]*>/g)) assert.match(input, /aria-label="[^"]+"/);
  const start = html.indexOf('<details class="reader-tools"');
  const end = html.lastIndexOf('</details>');
  assert.ok(start > 0 && end > start);
  const primary = html.slice(0, start) + html.slice(end);
  for (const name of ['上一页', '下一页', '缩小', '放大']) assert.ok(primary.includes('aria-label="' + name + '"'));
  assert.match(primary, /100%/);
  assert.match(html.slice(start, end), /aria-label="缩放比例"/);
  assert.match(html, /data-paper="soft"/);
  assert.match(html, /aria-label="深色护眼页"/);
});
