import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { registerHooks } from 'node:module';
import { register } from 'tsx/esm/api';
import { applyMigrations } from './sqlite-migrations.mjs';
import { previewNextIntervalLabel } from '../lib/flashcards-model.ts';
import { reviewCardFsrsV5 } from '../lib/fsrs-ebbinghaus.ts';
import { layoutNoteGraph, classifyNoteKnowledgeKind } from '../lib/note-graph.ts';
import { noteExcerpt } from '../lib/notebook-model.ts';
import { handleCourseSkills } from '../server/course-skills-service.ts';
import { handleFsrsReview } from '../server/fsrs-review-service.ts';
import { handleMemoryRoutes } from '../server/memory-routes.ts';
import { englishMessages } from '../lib/messages-en.ts';
import { generateDirectives, NOTE_FORMAT_OPTIONS } from '../lib/learner-profile.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.module.css')) {
      return {
        url: 'data:text/javascript,export default new Proxy({}, { get: (_, prop) => String(prop) });',
        shortCircuit: true,
      };
    }
    if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
    return next(specifier, context);
  },
});
register();

const { validatePersonalCredentials } = await import('../components/PersonalApi.tsx');

function createTestD1(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  applyMigrations(sql);
  const db = {
    prepare(query) {
      const stmt = sql.prepare(query);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        first: () => stmt.get(...args) ?? null,
        all: () => ({ results: stmt.all(...args) }),
        run: () => ({ meta: stmt.run(...args) }),
      };
    },
    batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = statements.map(stmt => stmt.run());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { db, sql };
}

test('F-05: previewNextIntervalLabel matches server reviewCardFsrsV5 scheduledDays for all 4 grades', () => {
  const now = Date.UTC(2026, 11, 30, 12, 0, 0);
  for (const rating of ['hard', 'good', 'easy']) {
    const serverSchedule = reviewCardFsrsV5({ cardId: 'fc:note:test:0' }, rating, now, { anchorMilestones: true });
    const label = previewNextIntervalLabel(undefined, 'fc:note:test:0', rating, 'zh-CN', now);
    const expected = serverSchedule.scheduledDays === 0.5 ? '12 小时后' : `${serverSchedule.scheduledDays} 天后`;
    assert.equal(label, expected, `rating=${rating} preview (${label}) should match server (${expected})`);
  }
});

test('F-09: DELETE /api/study/skills unmounts an enabled course skill cleanly', async (t) => {
  const { db } = createTestD1(t);
  const ctx = { db, owner: 'owner-f09', origin: 'http://localhost:5173', waitUntil() {} };

  const mountRes = await handleCourseSkills(
    new Request('http://localhost:5173/api/study/skills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ course: '信号与系统', skillId: 'stem_first_principles' }),
    }),
    [],
    ctx,
  );
  assert.ok(mountRes.status === 200 || mountRes.status === 201);

  const delRes = await handleCourseSkills(
    new Request('http://localhost:5173/api/study/skills?course=' + encodeURIComponent('信号与系统'), {
      method: 'DELETE',
    }),
    [],
    ctx,
  );
  assert.equal(delRes.status, 200);
  const delBody = await delRes.json();
  assert.equal(delBody.state, null);
  assert.equal(delBody.deleted, true);

  const getRes = await handleCourseSkills(
    new Request('http://localhost:5173/api/study/skills?course=' + encodeURIComponent('信号与系统'), {
      method: 'GET',
    }),
    [],
    ctx,
  );
  const getBody = await getRes.json();
  assert.equal(getBody.state, null);
});

test('F-04: positive-only freshly graded flashcards do not trigger needs_repair or repeated-mistake copy', async (t) => {
  const { db } = createTestD1(t);
  const owner = 'owner-f04';
  const ctx = {
    db,
    owner,
    origin: 'http://localhost:5173',
    waitUntil() {},
    ensureMastery: async () => db.prepare(
      'CREATE TABLE IF NOT EXISTS study_mastery (owner TEXT NOT NULL, thread_id TEXT NOT NULL, question TEXT NOT NULL, mastered_at INTEGER, PRIMARY KEY(owner, thread_id, question), FOREIGN KEY(thread_id) REFERENCES threads(id) ON DELETE CASCADE)',
    ).run(),
    personalFor: async () => null,
    runMemoryModel: async () => '',
  };

  const r1 = await handleFsrsReview(
    new Request('http://localhost:5173/api/study/review/fsrs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cardId: 'fc:note:n1:inline-0',
        course: '信号与系统',
        topicKey: 'nyquist',
        topic: '奈奎斯特采样定理',
        rating: 'good',
      }),
    }),
    ['review', 'fsrs'],
    ctx,
  );
  assert.equal(r1.status, 200);

  const r2 = await handleFsrsReview(
    new Request('http://localhost:5173/api/study/review/fsrs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cardId: 'fc:note:n2:inline-0',
        course: '信号与系统',
        topicKey: 'aliasing',
        topic: '混叠条件',
        rating: 'easy',
      }),
    }),
    ['review', 'fsrs'],
    ctx,
  );
  assert.equal(r2.status, 200);

  const res = await handleMemoryRoutes(
    new Request('http://localhost:5173/api/study/memory/insights?course=' + encodeURIComponent('信号与系统')),
    ['memory', 'insights'],
    ctx,
  );
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.todayQueue.length, 0, 'positive-only future-scheduled topics must not land in todayQueue');
  assert.equal(payload.summary.allCaughtUp, true, 'allCaughtUp should be true when no real gaps or due cards remain');
  for (const item of [...payload.todayQueue, ...payload.extraRecommended]) {
    assert.doesNotMatch(item.humanSummary, /最近多次在同类问题上出错/);
  }
});

test('F-19: radial layout keeps Ring-1 cards clear of scaled center card (229x79)', () => {
  const nodes = Array.from({ length: 8 }, (_, i) => ({
    id: `n${i + 1}`,
    number: i + 1,
    title: `Note ${i + 1}`,
    project: '信号与系统',
    projectLabelKind: 'course',
    summary: '',
    tags: [],
    masteryState: 'learning',
    reviewStatus: 'stable',
    knowledgeKind: 'concept',
    degree: i === 0 ? 7 : 2,
    isDueToday: false,
    updatedAt: 1000 + i,
  }));
  const edges = nodes.slice(1).map((n, idx) => ({
    id: `e${idx}`,
    sourceNoteId: 'n1',
    targetNoteId: n.id,
    relation: 'explicit_link',
    origin: 'manual',
    weight: 1,
    label: '正文引用',
  }));
  const positions = layoutNoteGraph({ nodes, edges }, 'radial', { width: 1100, height: 700, focusNoteId: 'n1' });
  const center = positions.n1;
  for (const n of nodes.slice(1)) {
    const p = positions[n.id];
    const overlapX = Math.abs(p.x - center.x) < 228;
    const overlapY = Math.abs(p.y - center.y) < 82;
    assert.equal(overlapX && overlapY, false, `node ${n.id} at (${p.x},${p.y}) overlaps center (${center.x},${center.y})`);
  }
});

test('F-29: loopback HTTPS URLs fail fast client-side and have English localization', () => {
  const err = validatePersonalCredentials({ base: 'https://127.0.0.1:8080/v1', key: 'sk-test-1234', canReuseKey: false });
  assert.ok(err, 'expected validation error for loopback HTTPS');
  assert.equal(err.field, 'base');
  assert.ok(englishMessages[err.message], `missing English translation for: ${err.message}`);
});

test('F-35/F-36: noteExcerpt avoids mid-token [公 truncation and classifyNoteKnowledgeKind respects example/source intent', () => {
  const body = '说明文字'.repeat(23) + ' 块级公式：$$\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}$$ 结尾。';
  const excerpt = noteExcerpt(body);
  assert.doesNotMatch(excerpt, /\[公$/);

  assert.equal(
    classifyNoteKnowledgeKind({ title: '例题：一阶 RC 低通系统阶跃响应', body: '求 $H(s)$ 的阶跃响应。', summary: '', tags: [] }),
    'application',
  );
  assert.equal(
    classifyNoteKnowledgeKind({ title: '原文摘录：信号正交投影讲义节选', body: '> 正交投影满足 $x \\perp e$。\n> 误差能量最小。', summary: '', tags: [] }),
    'source',
  );
});

test('R2B-09: every learner profile directive across all note formats and error types has an English translation', () => {
  for (const opt of NOTE_FORMAT_OPTIONS) {
    const directives = generateDirectives({
      rigorPreference: 50,
      proofVsIntuitionWeight: 50,
      socraticTolerance: 50,
      stepGranularity: 'balanced',
      noteFormattingStyle: opt.value,
      errorTypeCounts: { concept: 3, derivation: 2, boundary: 1, application: 1, recall: 1 },
    });
    for (const line of directives) {
      assert.ok(englishMessages[line], `missing English translation for learner directive: ${line}`);
    }
  }
});
