import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applyMigrations } from './sqlite-migrations.mjs';

function setup() {
  const sql = new DatabaseSync(':memory:');
  applyMigrations(sql);
  const db = {
    prepare(query) {
      const statement = sql.prepare(query);
      return {
        bind: (...args) => ({
          first: async () => statement.get(...args) ?? null,
          all: async () => ({ results: statement.all(...args) }),
          run: async () => ({ meta: statement.run(...args) }),
        }),
      };
    },
  };
  return { sql, db, owner: 'alice', origin: 'https://pw.test' };
}
function request(path, body, method = body ? 'POST' : 'GET') {
  return new Request('https://pw.test/api/study/' + path, { method, body: JSON.stringify(body) });
}
import {
  createLearnerProfileState,
  distillLearnerProfile,
  estimateProfileTokens,
  learnerProfileInstructionText,
  applyLearnerProfileOverride,
} from '../lib/learner-profile.ts';
import { estimateContractTokens } from '../lib/v3-contract.ts';
import { handleCourseSkills } from '../server/course-skills-service.ts';
import { handleLearnerProfile, buildDecoupledPromptContext } from '../server/learner-profile-service.ts';

test('162 interactions across three courses overwrite preferences without retaining conversations', () => {
  let p = createLearnerProfileState('alice');
  const kinds = [
    'note_edit',
    'socratic_accepted',
    'socratic_skipped',
    'figure_dwell',
    'flashcard_easy',
    'followup_rigor',
    'flashcard_lapse',
    'followup_why',
    'followup_intuition',
  ];
  for (let i = 0; i < 162; i++) {
    p = distillLearnerProfile(
      p,
      {
        kind: kinds[i % 9],
        course: ['ML', '英语', '化学'][Math.floor(i / 9) % 3],
        excerpt: 'PRIVATE_LOG',
        topic: ['符号方向', '遗漏边界', '变量定义', '因果倒置', '单位换算'][i % 5],
        dwellSeconds: 30,
        noteStyleHint: 'cornell_qa',
      },
      i,
    );
    assert.equal(p.interactionCount, i + 1);
    assert.ok(p.tokenCount <= 480 && p.slots.crossCourseBlindSpots.length <= 4);
    assert.equal(p.tokenCount, estimateProfileTokens(p));
    assert.equal(p.tokenCount, estimateContractTokens(learnerProfileInstructionText(p)));
    assert.doesNotMatch(JSON.stringify(p), /PRIVATE_LOG|skillId|baseDirectives/);
  }
  assert.ok(p.slots.proofVsIntuitionWeight > 65);
  assert.equal(p.slots.stepGranularity, 'micro_steps');
  assert.equal(p.slots.noteFormattingStyle, 'cornell_qa');
  p = distillLearnerProfile(p, { kind: 'flashcard_lapse', excerpt: 'PRIVATE_LOG' });
  assert.doesNotMatch(JSON.stringify(p), /PRIVATE_LOG/);
  p = applyLearnerProfileOverride(p, {
    crossCourseBlindSpots: ['甲', '乙', '丙', '丁', '戊'].map((v) => v.repeat(5000)),
  });
  assert.ok(p.tokenCount <= 480 && p.directives.length > 0);
});
test('independent bindings, preferences, prompts and reset', async () => {
  const ctx = setup();
  const course = 'ML';
  const api = async (path, body, method) => {
    const handler = path.startsWith('skills') ? handleCourseSkills : handleLearnerProfile;
    const res = await handler(request(path, body, method), path.split('?')[0].split('/'), ctx);
    return [res.status, await res.json()];
  };
  assert.equal((await api('skills', { course, skillId: 'stem_first_principles' }))[0], 201);
  await api('skills/feedback', { course, signal: 'mistake_recorded', pattern: 'COURSE_ONLY' });
  assert.equal((await api('profile/signal', { kind: 'followup_why' }))[1].profile.interactionCount, 1);
  const before = await buildDecoupledPromptContext(ctx.db, 'alice', course);
  assert.match(before.skillInstruction, /COURSE_ONLY/);
  assert.doesNotMatch(before.learnerProfileInstruction, /COURSE_ONLY/);
  assert.equal(before.profileTokenCount, estimateContractTokens(before.learnerProfileInstruction));
  assert.equal((await api('profile', { rigorPreference: 250 }, 'PATCH'))[0], 400);
  await api('profile', { rigorPreference: 91 }, 'PATCH');
  const other = await buildDecoupledPromptContext(ctx.db, 'alice', 'History');
  assert.match(other.learnerProfileInstruction, /rigor=91/);
  assert.equal(other.skillInstruction, '');
  assert.equal((await api('profile', undefined, 'DELETE'))[1].profile.interactionCount, 0);
  assert.equal(
    (await buildDecoupledPromptContext(ctx.db, 'alice', course)).skillInstruction,
    before.skillInstruction,
  );
});

test('a reader link in a note does not count as proof or formula work',()=>{
  const original=createLearnerProfileState('alice');
  const saved=distillLearnerProfile(original,{kind:'note_edit',excerpt:'普通笔记 [原页](http://localhost:5173/?document=doc&page=11&highlight=h1#reader)'});
  assert.equal(saved.interactionCount,1);
  assert.deepEqual(saved.slots,original.slots);
});

test('concurrent study signals merge without losing the other action or storing raw content',async()=>{
  const {recordLearnerSignal,getLearnerProfile}=await import('../server/learner-profile-service.ts');
  const ctx=setup();
  await Promise.all(['flashcard_easy','flashcard_lapse','note_edit'].map(kind=>
    recordLearnerSignal(ctx.db,ctx.owner,{kind,excerpt:'PRIVATE_LOG x=2'},123)));
  const profile=await getLearnerProfile(ctx);
  assert.equal(profile.interactionCount,3);
  assert.equal(profile.updatedAt,123);
  assert.ok(profile.tokenCount<=480);
  assert.doesNotMatch(JSON.stringify(profile),/PRIVATE_LOG/);
});

test('crossCourseBlindSpots retains real course topics and filters out quick-ask templates', async () => {
  let p = createLearnerProfileState('alice');
  p = distillLearnerProfile(p, {
    kind: 'followup_why',
    course: '矩阵微积分',
    topic: '链式法则与雅可比矩阵',
  }, 10);
  assert.deepEqual(p.slots.crossCourseBlindSpots, ['链式法则与雅可比矩阵需要再次辨析']);

  // Quick-ask template topic must not pollute crossCourseBlindSpots
  p = distillLearnerProfile(p, {
    kind: 'followup_why',
    course: '矩阵微积分',
    topic: '请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。',
  }, 20);
  assert.deepEqual(p.slots.crossCourseBlindSpots, ['链式法则与雅可比矩阵需要再次辨析']);

  // recordFollowUp skips built-in quick-ask templates on fresh accounts and captures real follow-up topics
  const { recordFollowUp, getLearnerProfile } = await import('../server/learner-profile-service.ts');
  const ctx = setup();
  await recordFollowUp(
    ctx,
    '矩阵微积分',
    '请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。',
  );
  assert.equal((await getLearnerProfile(ctx)).interactionCount, 0);

  await recordFollowUp(ctx, '矩阵微积分', '为什么雅可比矩阵乘法不满足交换律？');
  const after = await getLearnerProfile(ctx);
  assert.equal(after.interactionCount, 1);
  assert.ok(after.slots.crossCourseBlindSpots.some(item => item.includes('雅可比矩阵乘法不满足交换律')));
});
