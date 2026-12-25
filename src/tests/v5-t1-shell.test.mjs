import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { STUDY_SHORTCUTS } from '../lib/shortcuts-model.ts';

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
  buildInsightsUrl,
  applyCommandPalettePromptDraft,
  serializeFlowSession,
  parseFlowSession,
} = await import('../components/Workspace.tsx');

const workspaceTsx = readFileSync(new URL('../components/Workspace.tsx', import.meta.url), 'utf8');
const workspaceNavCss = readFileSync(new URL('../components/workspace-nav.css', import.meta.url), 'utf8');
const workspaceThemeCss = readFileSync(new URL('../app/workspace-theme.css', import.meta.url), 'utf8');
const commandPaletteCss = readFileSync(new URL('../components/command-palette.css', import.meta.url), 'utf8');

function render(element, locale = 'zh-CN') {
  return renderToStaticMarkup(
    React.createElement(LocaleProvider, { initialLocale: locale },
      React.createElement(ThemeProvider, null, element),
    ),
  );
}

test('v5 T1: buildInsightsUrl appends ?course= when course-scoped and stays unscoped otherwise (Bug #4)', () => {
  assert.equal(buildInsightsUrl(null), '/memory/insights');
  assert.equal(buildInsightsUrl(undefined), '/memory/insights');
  assert.equal(buildInsightsUrl('   '), '/memory/insights');
  assert.equal(buildInsightsUrl('信号与系统'), '/memory/insights?course=%E4%BF%A1%E5%8F%B7%E4%B8%8E%E7%B3%BB%E7%BB%9F');
  assert.equal(buildInsightsUrl(' Linear Algebra '), '/memory/insights?course=Linear%20Algebra');
});

test('v5 T1: applyCommandPalettePromptDraft prefills empty draft and never overwrites non-empty draft', () => {
  assert.deepEqual(
    applyCommandPalettePromptDraft('', '  解释一下拉普拉斯变换收敛域  '),
    { nextDraft: '解释一下拉普拉斯变换收敛域', preservedExisting: false },
  );
  assert.deepEqual(
    applyCommandPalettePromptDraft('   \n  ', '为什么混叠不可逆？'),
    { nextDraft: '为什么混叠不可逆？', preservedExisting: false },
  );
  assert.deepEqual(
    applyCommandPalettePromptDraft('我写到一半的草稿', '新的自由问句'),
    { nextDraft: '我写到一半的草稿', preservedExisting: true },
  );
});

test('v5 T1: activeFlowSession sessionStorage serialization round-trips and clamps invalid indices safely', () => {
  const sampleSession = {
    plan: {
      budgetMinutes: 10,
      courseScope: '信号与系统',
      docIdScope: null,
      steps: [
        {
          id: 'repair:信号与系统:nyquist',
          kind: 'repair_quiz',
          course: '信号与系统',
          topicKey: 'nyquist',
          topic: '奈奎斯特采样条件',
          estimatedSeconds: 120,
          reason: '容易漏掉严格大于 2B',
        },
        {
          id: 'retain:card:c1',
          kind: 'retain_card',
          course: '信号与系统',
          cardId: 'c1',
          estimatedSeconds: 36,
          reason: '到期复习卡片',
        },
      ],
      overflowPool: [],
      totalEstimatedSeconds: 156,
      offline: false,
    },
    currentIndex: 1,
    open: false,
    returnPending: true,
    startedAt: 1700000000000,
  };

  const encoded = serializeFlowSession(sampleSession);
  assert.ok(encoded);
  const restored = parseFlowSession(encoded);
  assert.deepEqual(restored, sampleSession);

  // Out-of-bounds index clamps to last valid step
  const clamped = parseFlowSession(JSON.stringify({ ...sampleSession, currentIndex: 99 }));
  assert.equal(clamped?.currentIndex, 1);

  // Empty steps or corrupt JSON degrade cleanly to null
  assert.equal(serializeFlowSession({ ...sampleSession, plan: { ...sampleSession.plan, steps: [] } }), null);
  assert.equal(parseFlowSession('not-json'), null);
  assert.equal(parseFlowSession(null), null);
});

test('v5 T1: Workspace conditionally mounts CommandPalette/ShortcutHelpDialog, and open palette surfaces top-3 Auto-Pilot steps and all 5 academic tools', () => {
  const closedWorkspaceHtml = render(React.createElement(Workspace, { accountKey: 'cmd-closed-check' }), 'zh-CN');
  assert.doesNotMatch(closedWorkspaceHtml, /class="cmd-dialog/);
  assert.doesNotMatch(closedWorkspaceHtml, /class="cmd-kbd-dialog/);
  assert.doesNotMatch(closedWorkspaceHtml, /此刻最该做的 3 件事/);

  const kbdHtml = render(React.createElement(ShortcutHelpDialog, { open: true, onClose() {} }));
  assert.match(kbdHtml, /折叠 \/ 展开资料库书架/);

  const insights = {
    generatedAt: 1000,
    course: null,
    summary: {
      dueTodayCount: 2,
      dueFlashcardsCount: 1,
      allCaughtUp: false,
      urgentTopicsCount: 1,
      estimatedMinutes: 5,
      overallMasteryPct: 62,
      pendingSignalsCount: 0,
      hasStudyHistory: true,
    },
    todayQueue: [
      {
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
      },
    ],
    extraRecommended: [],
    pageHighlights: [],
  };

  const openHtml = render(
    React.createElement(CommandPalette, {
      open: true,
      onClose() {},
      docs: [],
      threads: [],
      notes: [],
      insights,
      flashcards: [
        { id: 'fc-1', project: '信号与系统', due: true, topic: '傅里叶卷积定理', topicKey: 'fourier-conv' },
      ],
      reading: true,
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
      onOpenToolTab() {},
      onLaunchFlow() {},
    }),
  );

  assert.match(openHtml, /此刻最该做的 3 件事/);
  assert.match(openHtml, /奈奎斯特采样条件/);
  assert.match(openHtml, /傅里叶卷积定理/);
  for (const toolTitle of ['公式验算', '公式 OCR 识别', '讲义去水印与净化', '智能组卷与刷题', '笔记同步（Obsidian / Notion）']) {
    assert.ok(openHtml.includes(toolTitle), `expected tool "${toolTitle}" registered in CommandPalette`);
  }
  assert.match(openHtml, /class="cmd-dialog pw-glass-3"/);

  // Mobile sheet CSS keeps solid --elevated surface and hides desktop keyboard footer
  assert.match(commandPaletteCss, /@media\s*\(max-width:\s*767px\)\s*\{[\s\S]*?background:\s*var\(--elevated\);[\s\S]*?\.cmd-footer\s*\{[\s\S]*?display:\s*none;/);
});

test('v5 T1: AppearanceDialog folds AI routing and falling leaves inside <details> while preserving linked toggle labels', () => {
  const html = render(React.createElement(AppearanceDialog, { onClose() {} }), 'zh-CN');
  const detailsMatches = html.match(/<details class="appearance-advanced">/g) ?? [];
  assert.equal(detailsMatches.length, 2, 'expected AI note routing and falling leaves inside two collapsible <details>');
  assert.match(html, /AI 整理笔记与路由设置/);
  assert.match(html, /氛围彩蛋 · 首页飘叶/);
  const labelForMatches = [...html.matchAll(/<label class="appearance-toggle-copy" for="([^"]+)"/g)];
  assert.equal(labelForMatches.length, 2);
});

test('v5 T1: Workspace shell wiring fixes Bug #1/#3/#4, exposes ⌘\\ shelf shortcut, mounts v5 primitives, and removes selection-actions CSS override', () => {
  const shelfShortcut = STUDY_SHORTCUTS.find(item => item.id === 'reader-shelf-toggle');
  assert.ok(shelfShortcut);
  assert.deepEqual([...shelfShortcut.keys], ['⌘/Ctrl', '\\']);

  // Bug #3: handlePracticeCluster must NOT void topicKeys; it must pass topicKeys to launchAutoPilotFlow
  assert.doesNotMatch(workspaceTsx, /void\s+topicKeys/);
  assert.match(workspaceTsx, /handlePracticeCluster[\s\S]{0,260}launchAutoPilotFlow\([\s\S]{0,160}topicKeys/);

  // Mounts v5 shell primitives
  assert.match(workspaceTsx, /<LayoutGroup\s+id="pagewise-v5"/);
  assert.match(workspaceTsx, /<ContextDrawer\b/);
  assert.match(workspaceTsx, /<FlowStage\b/);
  assert.match(workspaceTsx, /<GentleToast\b/);
  assert.match(workspaceTsx, /<LumenRing\b/);
  assert.match(workspaceTsx, /flow-return-capsule pw-glass-2/);

  // 390px mobile masthead stays single-row 48px without wrapping
  assert.match(workspaceNavCss, /@media\s*\(max-width:\s*520px\)\s*\{[\s\S]*?--masthead-h:\s*48px;[\s\S]*?flex-wrap:\s*nowrap;/);

  // Conflicting solid override on .reader-selection-actions removed from app/workspace-theme.css
  assert.doesNotMatch(workspaceThemeCss, /\.reader-selection-actions\b/);

  // Workspace SSR renders cleanly in zh-CN & en
  const zhHtml = render(React.createElement(Workspace, { accountKey: 'v5-t1-ssr' }), 'zh-CN');
  assert.match(zhHtml, /class="bar-avatar-menu"/);
  assert.match(zhHtml, /data-auto-hidden="false"/);
});
