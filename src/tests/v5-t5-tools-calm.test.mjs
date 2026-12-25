import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { register } from 'tsx/esm/api';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));
const source = file => readFileSync(new URL('../components/' + file, import.meta.url), 'utf8');
const { AcademicMcpPanel, FormulaCard } = await import('../components/AcademicMcpPanel.tsx');
const { PersonalApiEditor, SiteDefaultPanel, VaultSync, LatencyPill } = await import('../components/PersonalApi.tsx');

test('OCR keeps three common exports visible and folds formats and verification', () => {
  const html = render(AcademicMcpPanel, { course: '数学', page: 2, onSaveFormulaToNote() {} });
  const [primary, more] = html.split('<details class="pw-formula-more">');
  for (const label of ['复制 LaTeX', '复制图片', '存入本页笔记']) assert.ok(primary.includes(label));
  assert.equal(primary.split('class="pw-export-group"').at(-1).match(/<button/g).length, 3);
  for (const label of ['更多公式操作', 'PNG', 'SVG', '复制 Word 公式', '送去验算']) assert.ok(more.includes(label));
  assert.doesNotMatch(primary, /<fieldset|送去验算|复制 Word 公式/);
  assert.doesNotMatch(source('AcademicMcpPanel.tsx') + source('tools/SyncTool.tsx'), /document\.querySelector/);
});

test('lost OCR responses retain the operation and quote even when the available balance changes', async t => {
  const { useToolRequest } = await import('../components/tools/useToolRequest.ts');
  let send;
  function Harness() {
    send = useToolRequest();
    return null;
  }
  render(Harness);
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/study/tools/formula-ocr');
    sent.push(JSON.parse(options.body));
    if (sent.length === 1) throw new TypeError('lost response');
    return Response.json({ ok: true });
  });
  const input = { image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', maxCredits: 0.5 };
  await assert.rejects(send('formula-ocr', input), /lost response/);
  await send('formula-ocr', { ...input, maxCredits: 0.25 });
  assert.ok(sent[0].requestId);
  assert.deepEqual(sent[1], sent[0]);
  await send('formula-ocr', input);
  assert.notEqual(sent[2].requestId, sent[0].requestId);
});

test('verification details include pseudocode probes without dumping a JSON object', async () => {
  const { verifyFormula } = await import('../server/academic-mcp.ts');
  const result = verifyFormula({ mode: 'pseudocode', expression: 'return n', invariant: 'n>0' });
  const html = render(FormulaCard, { result, en: false });
  assert.match(html.split('<details>')[0], /发现反例/);
  assert.match(html, /查看详细验算记录<\/summary><pre>[^]*n=0 · x=0/);
  assert.doesNotMatch(html, /undefined|&quot;verdict&quot;/);
});

test('the comparison curtain has a native keyboard slider with matching initial proportions', async () => {
  const { PageComparison } = await import('../components/tools/HandoutPurifierTool.tsx');
  const html = render(PageComparison, { en: false, preview: {
    pageNumber: 3, originalDataUrl: 'before.png', purifiedDataUrl: 'after.png',
  } });
  assert.match(html, /<input type="range" min="0" max="100"[^>]*aria-label="对比净化前后"[^>]*value="50"/);
  assert.match(html, /aria-valuetext="原件 50% · 净化后 50%"/);
  assert.match(html, /clip-path:inset\(0 50% 0 0\)/);
});

test('expense rows fold itemized charges without losing links, token counts or USD', async () => {
  const { LedgerRow } = await import('../components/StudyAccount.tsx');
  const html = render(LedgerRow, { timestamp: new Intl.DateTimeFormat('zh-CN'), entry: {
    kind: 'site_answer', credits: -0.25, createdAt: Date.UTC(2026, 0, 1), studyDate: '2026-01-01',
    detail: { documentName: '代数', documentId: 'd', threadId: 't', question: '为什么？', calls: [
      { purpose: 'answer', model: 'm', totalTokens: 412, costUsd: 0.001, meteredCredits: 0.25, chargeable: true },
    ] },
  } });
  const [line, invoice] = html.split('hidden=""');
  assert.match(line, /discussion=t[^>]*>回答 · 代数/);
  assert.match(line, /−0.25/);
  assert.match(line, /aria-expanded="false".*查看用量/);
  assert.doesNotMatch(line, /US\$|Token 用量/);
  assert.match(invoice, /US\$0.001.*Token 用量.*412/);
});

test('presets fold endpoint, protocol and authentication together while leaving the key accessible', () => {
  const profile = { name: 'OpenAI', presetId: 'openai', base: 'https://api.openai.com/v1',
    protocol: 'responses', model: 'model-a', models: ['model-a'], revision: 'r1' };
  const html = render(PersonalApiEditor, { profile });
  const [before, rest] = html.split('<details class="personal-connection">');
  assert.match(before, /id="personal-key"/);
  const parameters = rest.split('</details>')[0];
  for (const text of ['自定义连接参数', 'personal-base', 'personal-protocol-label', 'personal-auth-style-label']) {
    assert.ok(parameters.includes(text));
  }
  const custom = render(PersonalApiEditor, { profile: { ...profile, presetId: 'custom', base: 'https://example.org/v1' } });
  assert.match(custom, /<details class="personal-connection" open=""/);
});

test('billing multipliers and backup boundaries remain inspectable, with a four-bar strength indicator', () => {
  const site = render(SiteDefaultPanel, { siteModelStatus: 'ready' });
  assert.match(site, /<details class="personal-ratios"><summary>倍率明细.*4\.55×.*13\.89×.*没有固定扣分倍率.*<\/details>/);
  const vault = render(VaultSync, { profiles: [], disabled: false });
  assert.match(vault, /class="personal-trust".*\(AES-256-GCM\)/);
  assert.equal(vault.split('personal-strength-bars')[1].split('</div>')[0].match(/<span/g).length, 4);
  assert.match(vault, /口令.*无法找回/);
});

test('latency badges distinguish slow and failed requests from a fast first token', () => {
  const sample = { model: 'm', ok: true, ttftMs: 420, totalMs: 1800, message: 'ok' };
  assert.match(render(LatencyPill, { sample }), /is-success">快 · 420ms/);
  assert.match(render(LatencyPill, { sample: { ...sample, ttftMs: 1500 } }), /is-warning">较慢 · 1500ms/);
  assert.match(render(LatencyPill, { sample: '测速超时，请重试。' }), /is-error">失败 · 测速超时/);
});

test('all three tutoring styles override exactly four slots and preserve learned and written preferences', async () => {
  const { tutoringStyles } = await import('../components/LearnerProfilePanel.tsx');
  const { applyLearnerProfileOverride, createLearnerProfileState } = await import('../lib/learner-profile.ts');
  const original = createLearnerProfileState('learner');
  const untouched = { crossCourseBlindSpots: ['边界条件'], customPreference: '举一个例子', errorTypeCounts: { boundary: 3 } };
  Object.assign(original.slots, untouched);
  assert.deepEqual(tutoringStyles.map(style => style.zh), ['直觉', '严谨', '引导']);
  for (const { slots } of tutoringStyles) {
    assert.deepEqual(Object.keys(slots).sort(), ['proofVsIntuitionWeight', 'rigorPreference', 'socraticTolerance', 'stepGranularity']);
    const next = applyLearnerProfileOverride(original, slots);
    for (const key of Object.keys(untouched)) assert.deepEqual(next.slots[key], untouched[key]);
  }
});

test('course discipline options are tucked inside a closed manual switcher', async () => {
  const { CourseSkillPanel } = await import('../components/CourseSkillPanel.tsx');
  const html = render(CourseSkillPanel, { course: '线性代数' });
  const [before, switcher] = html.split('<details class="skill-mode-picker"><summary>手动切换学科</summary>');
  assert.doesNotMatch(before, /skill-mode-grid/);
  assert.equal(switcher.split('</details>')[0].match(/aria-pressed=/g).length, 6);
  assert.doesNotMatch(source('course-skill-panel.css'), /:is\(header, form, div\)/);
});

test('T5 uses shared progress rails, semantic surfaces and reduced-motion fallbacks', () => {
  for (const name of ['AcademicMcpPanel', 'tools/FormulaOcrTool', 'PersonalApi']) {
    assert.match(source(name + '.tsx'), /className="pw-light-rail"/);
  }
  for (const name of ['academic-mcp', 'export-guide']) assert.doesNotMatch(source(name + '.css'), /#[a-f0-9]{3,8}\b/i);
  for (const name of ['course-skill-panel', 'learner-profile-panel', 'composer-model-picker', 'personal-api']) {
    assert.match(source(name + '.css'), /prefers-reduced-motion/);
  }
});
