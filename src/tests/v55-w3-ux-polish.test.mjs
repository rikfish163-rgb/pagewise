import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { register } from 'tsx/esm/api';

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

const { default: StudyHome } = await import('../components/StudyHome.tsx');
const { shouldRenderJumpSpotlight } = await import('../components/Reader.tsx');
const { default: PagewiseThinking } = await import('../components/PagewiseThinking.tsx');
const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: MotionProvider } = await import('../components/MotionProvider.tsx');
const { default: ThemeProvider } = await import('../components/ThemeProvider.tsx');

test('v5.5 W3: StudyHome removes duplicate search trigger & workspace sidebar utilities and demotes Continue Reading', () => {
  const now = Date.now();
  const docs = [
    { id: 'doc-1', name: '信号与系统.pdf', kind: 'pdf', course: '信号处理', visited: now },
    { id: 'doc-2', name: '线性代数.pdf', kind: 'pdf', course: '线性代数', visited: now - 1000 },
  ];

  const html = renderToStaticMarkup(
    createElement(
      LocaleProvider,
      { initialLocale: 'zh-CN' },
      createElement(
        ThemeProvider,
        null,
        createElement(StudyHome, {
          docs,
          active: true,
          backgroundPaused: false,
          onCreateProject: async (name) => name,
          onManageProject: async () => {},
          onMoveDoc: () => {},
          onPinDoc: () => {},
          onRemoveDoc: () => {},
          onOpenDoc: () => {},
          onImport: () => {},
          onOpenNotebook: () => {},
          onOpenNetwork: () => {},
          onLaunchFlow: () => {},
          onOpenReviewList: () => {},
        }),
      ),
    ),
  );

  // No duplicate Search ⌘K button inside StudyHome header
  assert.doesNotMatch(html, /class="sh-search-trigger"/);
  assert.doesNotMatch(html, /aria-label="搜索资料库"/);
  // No duplicate Notebook / Knowledge Network sidebar links when hosted inside Workspace shell
  assert.doesNotMatch(html, /class="sh-sidebar-utilities"/);
  // First 6 document cards carry stagger attribute for gentle arrival
  assert.match(html, /data-stagger="0"/);
  assert.match(html, /data-stagger="1"/);

  // StudyHome TSX + CSS keep .sh-resume-button distinct from dark .sh-primary with secondary arrow cue
  const homeSrc = fs.readFileSync(path.join(ROOT, 'components/StudyHome.tsx'), 'utf8');
  assert.match(homeSrc, /className="sh-resume-button"/);
  assert.match(homeSrc, /className="sh-resume-arrow"/);
  const css = fs.readFileSync(path.join(ROOT, 'components/study-home.css'), 'utf8');
  assert.doesNotMatch(css, /:is\(\.sh-primary,\s*\.sh-resume-button\)/);
  assert.match(css, /\.study-home \.sh-resume-button\s*\{/);
});

test('v5.5 W3: Reader suppresses giant full-page blue box on plain document open while keeping targeted spotlights', () => {
  // Plain document open (no rect, no highlightId, spotlight false/undefined) -> NO blue ring
  assert.equal(shouldRenderJumpSpotlight(null), false);
  assert.equal(shouldRenderJumpSpotlight({}), false);
  assert.equal(shouldRenderJumpSpotlight({ spotlight: false }), false);
  // Full-sheet fallback rect [0, 0, 1, 1] -> NO blue ring
  assert.equal(shouldRenderJumpSpotlight({ rect: [0, 0, 1, 1] }), false);
  // Sub-region citation rect -> SHOW blue ring
  assert.equal(shouldRenderJumpSpotlight({ rect: [0.12, 0.24, 0.55, 0.06] }), true);
  // Explicit highlight jump -> SHOW blue ring
  assert.equal(shouldRenderJumpSpotlight({ highlightId: 'hl-123' }), true);
  // Explicit citation navigation spotlight -> SHOW blue ring
  assert.equal(shouldRenderJumpSpotlight({ spotlight: true }), true);

  const readerSrc = fs.readFileSync(path.join(ROOT, 'components/Reader.tsx'), 'utf8');
  assert.doesNotMatch(readerSrc, /scroll\.current\?\.focus\(/);
});

test('v5.5 W3: MarginPanel replaces engineering billing jargon and PagewiseThinking runs strictly one light-rail animation', () => {
  const marginSrc = fs.readFileSync(path.join(ROOT, 'components/MarginPanel.tsx'), 'utf8');
  assert.doesNotMatch(marginSrc, /复用本次请求编号/);
  assert.doesNotMatch(marginSrc, /站内扣分为 0/);
  assert.doesNotMatch(marginSrc, /不会自动发送|本次报价|processing-receipt|question-receipt/);
  assert.match(marginSrc, /已暂停生成/);
  assert.match(marginSrc, /学习额度不足，整理笔记可领取额度或切换个人线路/);

  // PagewiseThinking must be SSR-safe (no reducedMotion ternary in initial prop)
  const thinkingSrc = fs.readFileSync(path.join(ROOT, 'components/PagewiseThinking.tsx'), 'utf8');
  assert.doesNotMatch(thinkingSrc, /initial=\{reducedMotion/);

  const html = renderToStaticMarkup(
    createElement(
      LocaleProvider,
      { initialLocale: 'zh-CN' },
      createElement(
        MotionProvider,
        null,
        createElement(PagewiseThinking, { modelLabel: 'Gemini', onStop: () => {} }),
      ),
    ),
  );
  assert.match(html, /class="pw-thinking-rail"/);
  assert.match(html, /class="pw-thinking-activity"/);
  assert.match(html, /pw-leaf-logo is-animated/);

  // study-desk.css must only attach pw-light-rail infinite animation ONCE inside pw-thinking
  const deskCss = fs.readFileSync(path.join(ROOT, 'components/study-desk.css'), 'utf8');
  const railMatches = deskCss.match(/animation:\s*pw-light-rail\b/g) ?? [];
  assert.equal(railMatches.length, 1);
});
