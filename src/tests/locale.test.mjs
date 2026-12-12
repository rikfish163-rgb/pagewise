import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { resolveLocale, translate } from '../lib/i18n.ts';
import { englishMessages } from '../lib/messages-en.ts';
import { searchStudy } from '../lib/study-search.ts';
import { evidencePageLabel } from '../lib/learning-memory.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: LanguageSwitcher } = await import('../components/LanguageSwitcher.tsx');
const { default: StudyHome } = await import('../components/StudyHome.tsx');
const { default: Shelf } = await import('../components/Shelf.tsx');
const { CitationChips } = await import('../components/Workspace.tsx');
const { default: NotebookEditor } = await import('../components/NotebookEditor.tsx');
const { default: StudyAccount } = await import('../components/StudyAccount.tsx');
const { default: AppearanceDialog } = await import('../components/AppearanceDialog.tsx');
const { default: ThemeProvider } = await import('../components/ThemeProvider.tsx');

function render(element, locale = 'en') {
  return renderToStaticMarkup(React.createElement(LocaleProvider, { initialLocale: locale }, element));
}

test('Chinese is the default and stored language values are validated', () => {
  assert.equal(resolveLocale(undefined), 'zh-CN');
  assert.equal(resolveLocale('fr'), 'zh-CN');
  assert.equal(resolveLocale('en'), 'en');
  assert.equal(resolveLocale('zh-CN'), 'zh-CN');
});

test('translated page labels preserve interpolated text and both languages', () => {
  assert.equal(translate('en', '第 {page} 页', { page: 5 }), 'Page 5');
  assert.equal(translate('zh-CN', '第 {page} 页', { page: 5 }), '第 5 页');
  assert.equal(translate('en', '定位第 {0} 页：{1}', { 0: 3, 1: '傅里叶 {page} 定义' }),
    'Go to page 3 — 傅里叶 {page} 定义');
});

test('language controls expose the selected language to assistive technology', () => {
  const english = render(React.createElement(LanguageSwitcher));
  assert.match(english, /role="group" aria-label="Interface language"/);
  assert.match(english, /lang="en"[^>]*aria-pressed="true"/);
  assert.match(english, /lang="zh-CN"[^>]*aria-pressed="false"/);
  const chinese = render(React.createElement(LanguageSwitcher), 'zh-CN');
  assert.match(chinese, /aria-label="界面语言"/);
  assert.match(chinese, /lang="zh-CN"[^>]*aria-pressed="true"/);
});

test('home navigation switches language while saved document and project names retain their text', () => {
  const props = {
    docs: [{ id: 'doc-a', name: '傅里叶变换.pdf', kind: 'pdf', course: '信号与系统', visited: 1 }],
    active: true,
    backgroundPaused: true,
    onCreateProject() {}, onManageProject() {}, onMoveDoc() {}, onPinDoc() {},
    onRemoveDoc() {}, onOpenDoc() {}, onImport() {}, onSample() {}, onOpenNotebook() {},
  };
  const english = render(React.createElement(StudyHome, props));
  assert.match(english, /All projects/);
  assert.match(english, /Notebook/);
  assert.match(english, /Import materials/);
  assert.doesNotMatch(english, /class="sh-example-card"/);
  assert.doesNotMatch(english, /class="sh-resume"/);
  assert.match(english, /傅里叶变换/);
  assert.match(english, /信号与系统/);
  assert.doesNotMatch(english, />全部项目</);
  const chinese = render(React.createElement(StudyHome, props), 'zh-CN');
  assert.match(chinese, /全部项目/);
  assert.match(chinese, /导入资料/);
  assert.doesNotMatch(chinese, /class="sh-example-card"/);
  const withUploadedPptx = render(React.createElement(StudyHome, {
    ...props,
    docs: [{ id: 'doc-ppt', name: 'slides.pptx', kind: 'pptx', course: '信号与系统', visited: 2 }],
  }), 'zh-CN');
  assert.doesNotMatch(withUploadedPptx, /class="sh-example-card"/);
  const emptyEnglish = render(React.createElement(StudyHome, { ...props, docs: [] }));
  assert.match(emptyEnglish, /class="sh-example-card"/);
  assert.match(emptyEnglish, /src="\/lesson-cover\.webp"/);
  assert.match(emptyEnglish, /Open sample document/);
  assert.doesNotMatch(emptyEnglish, /Sampling and aliasing/);
  assert.match(emptyEnglish, /aria-label="Don’t show the sample document again"/);
  const emptyChinese = render(React.createElement(StudyHome, { ...props, docs: [] }), 'zh-CN');
  assert.match(emptyChinese, /class="sh-example-card"/);
  assert.match(emptyChinese, /打开示例讲义/);
  assert.doesNotMatch(emptyChinese, /采样与混叠/);
  assert.match(emptyChinese, /aria-label="不再提示示例讲义"/);
});

test('the shelf marks the open document and groups recent visits in descending order', () => {
  const doc = (id, visited, pinned = 0) => ({id, name: id + '.pdf', kind: 'pdf', course: '笔记本', visited, pinned});
  const html = render(React.createElement(Shelf, {
    docs: [doc('older', 1), doc('pinned', 2, 1), doc('current', 3)], current: 'current',
  }));
  assert.match(html, />Pinned<.*pinned\.pdf.*>Recently opened<.*current\.pdf.*older\.pdf/s);
  assert.match(html, /aria-current="page" title="current\.pdf"/);
  assert.equal(html.match(/aria-current="page"/g)?.length, 1);
});

test('English citation controls retain the selected lecture text and source page', () => {
  const html = render(React.createElement(CitationChips, {
    items: [{ page: 3, text: '傅里叶变换的定义', attachmentId: 'a' }],
    onLocate() {}, onRemove() {}, onPreview() {},
  }));
  assert.match(html, /aria-label="Go to page 3 — 傅里叶变换的定义"/);
  assert.match(html, /aria-label="Remove citation — 傅里叶变换的定义"/);
  assert.match(html, />傅里叶变换的定义</);
});

test('formatted notices from the existing API translate while retaining counts and credit precision', () => {
  assert.equal(translate('en', '已添加 2 个引用 · 共 3 个（最多 12 个）'),
    'Added 2 sources · 3 total (up to 12)');
  assert.equal(translate('en', '回答已保存 · 本次扣 0.125 积分'),
    'Answer saved · 0.125 credits charged');
  assert.equal(translate('en', '模型服务商的原始消息'), '模型服务商的原始消息');
});

test('note editing uses English tools while even text matching interface labels is preserved', () => {
  const body = '导入资料\n笔记本\n我的问题';
  const html = render(React.createElement(NotebookEditor, {
    body, title: '学习笔记', number: 1, status: '已同步', blocked: false,
    onChange() {}, onRetry() {}, onReload() {}, reloading: false,
  }));
  assert.match(html, /aria-label="File actions"/);
  assert.match(html, /aria-label="Bold"/);
  assert.match(html, /value="系统黑体"[^>]*>Inter</);
  assert.match(html, /value="Google Sans"[^>]*>Google Sans</);
  assert.match(html, /Saved/);
  assert.match(html, /导入资料\n笔记本\n我的问题/);
});

test('account appearance and language settings use the selected language during the first render', () => {
  const html = render(React.createElement(StudyAccount, { onClose() {}, onOpenAppearance() {} }));
  assert.match(html, /Customize appearance/);
  assert.match(html, /Choose your interface language/);
  assert.match(html, /System · Soft/, 'the account summary names the active theme and canvas in English');
  const sheet = render(React.createElement(ThemeProvider, { initialAppearance: { background: 'black', motion: 'off' } },
    React.createElement(AppearanceDialog, { onClose() {} })));
  for (const label of [
    'System', 'Light', 'Dark', 'Canvas background', 'Soft', 'Pure white', 'Pure black', 'Reset appearance',
  ]) {
    assert.ok(sheet.includes('>' + label + '<'), label);
  }
  assert.match(sheet, /name="background-preset"[^>]*(?:value="black"[^>]*checked|checked[^>]*value="black")/);
});

test('search and memory page labels use English with their original source data', () => {
  const groups = searchStudy({
    docs: [{ id: 'doc-a', name: '傅里叶变换.pdf', kind: 'pdf', course: '信号与系统' }],
    threads: [{ id: 'thread-a', docId: 'doc-a', page: 3,
      messages: [{ role: 'user', content: '傅里叶定义是什么？', page: 3 }] }],
    notes: [], query: '傅里叶', locale: 'en',
  });
  assert.equal(groups.find(group => group.kind === 'question').label, 'Questions');
  assert.equal(groups.find(group => group.kind === 'question').results[0].meta, '傅里叶变换 · Page 3');
  assert.equal(evidencePageLabel({ page: 3 }, 'en'), 'Page 3');
  assert.equal(evidencePageLabel({ page: 3, pages: [3, 5] }, 'en'), 'Pages 3, 5');
});

test('every explicitly localized interface message has an English translation', () => {
  const missing = new Set();
  for (const directory of ['app', 'components', 'lib']) {
    for (const name of readdirSync(directory, { recursive: true }).filter(name => /\.tsx?$/.test(name))) {
      const file = `${directory}/${name}`;
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      function visit(node) {
        if (ts.isCallExpression(node)) {
          const callee = node.expression.getText(source);
          const argument = node.arguments[callee === 'translate' ? 1 : 0];
          if (['t', 'translate'].includes(callee) && argument && ts.isStringLiteral(argument)
            && !Object.hasOwn(englishMessages, argument.text)) missing.add(argument.text);
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
  assert.deepEqual([...missing], []);
});

test('all selectable site model tooltips are translated', async () => {
  const { TUTOR_MODELS, PPIO_FALLBACK_MODELS, compatTutorModel } = await import('../lib/tutor-models.ts');
  for (const model of [...TUTOR_MODELS, ...PPIO_FALLBACK_MODELS, compatTutorModel('custom')]) {
    assert.doesNotMatch(translate('en', model.description), /[\u3400-\u9fff]/);
  }
});

test('coordinated cross-stream i18n contract keys exist in English with zero leaks or duplicate keys', async () => {
  const contractEntries = [
    ['火山引擎 / 豆包', 'Volcengine / Doubao'],
    ['本地加密后同步，服务器无法查看明文 (AES-256-GCM)', 'Encrypted locally before sync — the server never sees plaintext (AES-256-GCM)'],
    ['按时间倒序（本地时间）', 'Newest first (local time)'],
    ['返回首页', 'Back to home'],
    ['配置模型来源', 'Configure model source'],
    ['模型来源', 'Model source'],
    ['当前环境未配置站点默认模型，建议在“我的模型”中添加个人 API 供应商。', 'No site default model is configured in this environment. Add a personal API provider under "My models".'],
    ['前往配置我的模型', 'Configure my models'],
    ['首次学习', 'New card'],
    ['仅按实数标量数值抽样；若符号代表矩阵或算符，乘法一般不满足交换律 (AB ≠ BA)。', 'Checked with real scalar sampling only; for matrices or operators, multiplication is generally non-commutative (AB ≠ BA).'],
    ['请先导入资料或创建笔记后再生成薄弱点自测。', 'Import a document or save a note first to generate a weak-spot quiz.'],
    ['请先导入资料或创建笔记后再查询概念溯源。', 'Import a document or save a note first to trace concept provenance.'],
    ['高级导出与规则状态', 'Advanced export & rule status'],
    ['复习该概念的定义、适用前提与典型反例。', 'Review this concept’s definition, validity conditions, and counterexamples.'],
    ['已离开（分钟）', 'Away (minutes)'],
    ['导出本地提醒邮件 (.eml)', 'Export local digest email (.eml)'],
    ['深色护眼页', 'Dark eye-care pages'],
    ['退出深色护眼页', 'Original page colors'],
  ];

  for (const [zh, en] of contractEntries) {
    assert.equal(Object.hasOwn(englishMessages, zh), true, `missing contract key: ${zh}`);
    assert.equal(englishMessages[zh], en, `mismatched translation for: ${zh}`);
    assert.doesNotMatch(englishMessages[zh], /[\u3400-\u9fff（），。：；【】《》、]/, `CJK leak in translation for: ${zh}`);
  }

  // Zero duplicate keys in lib/messages-en.ts
  const sourceText = readFileSync(new URL('../lib/messages-en.ts', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('lib/messages-en.ts', sourceText, ts.ScriptTarget.Latest, true);
  const seen = new Set();
  const duplicates = [];
  function visitKeys(node) {
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop) && (ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name))) {
          const key = prop.name.text;
          if (seen.has(key)) duplicates.push(key);
          else seen.add(key);
        }
      }
    }
    ts.forEachChild(node, visitKeys);
  }
  visitKeys(sf);
  assert.deepEqual(duplicates, []);

  // Zero MiB leaks in English translations and VaultSync uses ASCII parentheses in English
  for (const [key, val] of Object.entries(englishMessages)) {
    assert.doesNotMatch(val, /\bMiB\b/, `MiB unit leaked in English translation for: ${key}`);
  }
  const { VaultSync } = await import('../components/PersonalApi.tsx');
  const vaultEn = render(React.createElement(VaultSync, { profiles: [], disabled: false, onBusyChange() {}, onActivate() {} }), 'en');
  assert.match(vaultEn, /\(AES-256-GCM\)/);
  assert.doesNotMatch(vaultEn, /（AES-256-GCM）/);
});
