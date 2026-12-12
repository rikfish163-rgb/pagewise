import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { register } from 'tsx/esm/api';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { handleStudy } from '../server/study-service.ts';
import { applyMigrations } from './sqlite-migrations.mjs';

register();

const { default: PagewiseLogo } = await import('../components/PagewiseLogo.tsx');
const { default: PagewiseThinking } = await import('../components/PagewiseThinking.tsx');
const { default: LocaleProvider } = await import('../components/LocaleProvider.tsx');
const { default: MotionProvider } = await import('../components/MotionProvider.tsx');

function makeDb(t) {
  const sqlite = new DatabaseSync(':memory:');
  applyMigrations(sqlite);
  t.after(() => sqlite.close());
  const stmt = (sql, values = []) => ({
    bind: (...args) => stmt(sql, args),
    run: async () => {
      const result = sqlite.prepare(sql).run(...values);
      return { success: true, meta: { changes: Number(result.changes ?? 0) } };
    },
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  });
  const db = {
    prepare: stmt,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = [];
        for (const s of statements) results.push(await s.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };
  return { sqlite, db };
}

test('PagewiseLogo renders minimal falling-leaf geometry and supports animated breeze mode', () => {
  const staticSvg = renderToStaticMarkup(React.createElement(PagewiseLogo, { size: 20 }));
  assert.match(staticSvg, /class="pw-leaf-logo\s+is-brand"/);
  assert.match(staticSvg, /pw-leaf-blade/);
  assert.match(staticSvg, /pw-leaf-vein/);

  const animatedSvg = renderToStaticMarkup(React.createElement(PagewiseLogo, { size: 19, animated: true }));
  assert.match(animatedSvg, /is-animated/);

  const favicon = fs.readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
  assert.match(favicon, /M25\.6 6\.4C18\.4 5\.7/);
});

test('PagewiseThinking shows falling-leaf logo, Pagewise wordmark, kinetic animation, and stop button', () => {
  const zh = renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: 'zh-CN' },
      React.createElement(
        MotionProvider,
        null,
        React.createElement(PagewiseThinking, { modelLabel: 'PPIO · Qwen4 Max', onStop() {} }),
      ),
    ),
  );
  assert.match(zh, /pw-leaf-logo is-animated/);
  assert.match(zh, />Pagewise</);
  assert.match(zh, /pw-thinking-activity/);
  assert.match(zh, /正在思考/);
  assert.match(zh, /停止/);
  assert.match(zh, /PPIO · Qwen4 Max/);
  assert.doesNotMatch(zh, /正在沿着你的问题思考/);

  const en = renderToStaticMarkup(
    React.createElement(
      LocaleProvider,
      { initialLocale: 'en' },
      React.createElement(
        MotionProvider,
        null,
        React.createElement(PagewiseThinking, { onStop() {} }),
      ),
    ),
  );
  assert.match(en, />Pagewise</);
  assert.match(en, />Stop</);
  assert.doesNotMatch(zh, /class="thinking\b/);

  // Regression: legacy globals.css dot rules must not crush PagewiseThinking spans or box user action bars.
  const globalsCss = fs.readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  assert.doesNotMatch(globalsCss, /\.thinking\s+span\s*\{/);
  assert.doesNotMatch(globalsCss, /\.user-message>div\{/);
});

test('threads/:id/ask and local-answer support replaceFromIndex for clean edit-resend and regenerate', async (t) => {
  const { sqlite, db } = makeDb(t);
  const owner = 'user:edit-test';
  const bucket = {
    async get() { return null; },
    async put() { return { etag: '1' }; },
    async head() { return null; },
    async delete() {},
  };

  // Seed schema via /state first.
  const initRes = await handleStudy(
    new Request('https://pagewise.test/api/study/state'),
    ['state'],
    { db, bucket, owner, answer: async () => 'unused' },
  );
  assert.equal(initRes.status, 200);

  const docId = 'doc-1';
  const threadId = 'thread-1';
  sqlite.prepare(
    'INSERT INTO documents (id, owner, name, kind, course, object_key, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(docId, owner, 'Lecture.pdf', 'pdf', 'Signals', 'docs/doc-1.pdf', Date.now());
  const initialMessages = [
    { role: 'user', content: '第一问' },
    { role: 'assistant', content: '第一答' },
    { role: 'user', content: '第二问（旧）' },
    { role: 'assistant', content: '第二答（旧）' },
  ];
  sqlite.prepare(
    'INSERT INTO threads (id, owner, doc_id, page, selection_text, messages, refs, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(threadId, owner, docId, 1, 'Nyquist theorem', JSON.stringify(initialMessages), '[]', Date.now());

  // 1. Reject invalid negative or out-of-range replaceFromIndex.
  const badNeg = await handleStudy(
    new Request(`https://pagewise.test/api/study/threads/${threadId}/local-answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'q', answer: 'a', previous: 0, replaceFromIndex: -1 }),
    }),
    ['threads', threadId, 'local-answer'],
    { db, bucket, owner, answer: async () => 'unused' },
  );
  assert.equal(badNeg.status, 400);

  const outOfRange = await handleStudy(
    new Request(`https://pagewise.test/api/study/threads/${threadId}/local-answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'q', answer: 'a', previous: 0, replaceFromIndex: 99 }),
    }),
    ['threads', threadId, 'local-answer'],
    { db, bucket, owner, answer: async () => 'unused' },
  );
  assert.equal(outOfRange.status, 409);

  // 2. Replace from index 2 (edit second user turn & regenerate via local-answer).
  const replaceRes = await handleStudy(
    new Request(`https://pagewise.test/api/study/threads/${threadId}/local-answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: '第二问（已修改）',
        answer: '第二答（全新生成）',
        previous: 2,
        replaceFromIndex: 2,
      }),
    }),
    ['threads', threadId, 'local-answer'],
    { db, bucket, owner, answer: async () => 'unused' },
  );
  assert.equal(replaceRes.status, 200);
  const storedAfterLocal = JSON.parse(sqlite.prepare('SELECT messages FROM threads WHERE id = ?').get(threadId).messages);
  assert.equal(storedAfterLocal.length, 4);
  assert.equal(storedAfterLocal[0].content, '第一问');
  assert.equal(storedAfterLocal[1].content, '第一答');
  assert.equal(storedAfterLocal[2].content, '第二问（已修改）');
  assert.equal(storedAfterLocal[3].content, '第二答（全新生成）');

  // 3. Replace from index 0 via /ask (site model) and assert model only sees empty prior history.
  let seenHistory = null;
  const askRes = await handleStudy(
    new Request(`https://pagewise.test/api/study/threads/${threadId}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        question: '全新第一问',
        replaceFromIndex: 0,
        maxCredits: 4,
        model: 'qwen/qwen3.5-plus',
      }),
    }),
    ['threads', threadId, 'ask'],
    {
      db,
      bucket,
      owner,
      key: 'test-site-key',
      baseUrl: 'https://api.ppinfra.com/v3/openai',
      defaultModel: 'qwen/qwen3.5-plus',
      siteUsagePricing: false,
      answer: async (input) => {
        seenHistory = input.history;
        return {
          answer: '全新第一答',
          usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
          processing: { model: 'qwen/qwen3.5-plus', message: '站点兼容模型：qwen/qwen3.5-plus。' },
        };
      },
    },
  );
  assert.equal(askRes.status, 200);
  assert.deepEqual(seenHistory, []);
  const storedAfterAsk = JSON.parse(sqlite.prepare('SELECT messages FROM threads WHERE id = ?').get(threadId).messages);
  assert.equal(storedAfterAsk.length, 2);
  assert.equal(storedAfterAsk[0].content, '全新第一问');
  assert.equal(storedAfterAsk[1].content, '全新第一答');
});
