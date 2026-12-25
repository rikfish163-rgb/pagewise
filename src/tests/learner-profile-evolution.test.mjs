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

test('customPreference, 985/211 presets, note format alignment, blind-spot scrubbing, and error fingerprint work within 480 tokens', async () => {
  const {
    UNIVERSITY_TUTOR_PRESETS,
    noteFormatToSynthesisStyle,
    sanitizeBlindSpotTopic,
  } = await import('../lib/learner-profile.ts');
  assert.ok(UNIVERSITY_TUTOR_PRESETS.length >= 6);
  assert.equal(noteFormatToSynthesisStyle('structured_outline'), 'structured');
  assert.equal(noteFormatToSynthesisStyle('formula_sheet'), 'weakness_review');
  assert.equal(noteFormatToSynthesisStyle('cornell_qa'), 'feynman');
  assert.equal(noteFormatToSynthesisStyle('concise_bullets'), 'flashcards');

  // Truncated English prose with prompt prefix must be scrubbed out completely
  assert.equal(sanitizeBlindSpotTopic('请对比辨析：Recent RLVR work also allocates supe需要再次辨析'), null);
  assert.equal(sanitizeBlindSpotTopic('请对比辨析：特征值与奇异值'), '特征值与奇异值');

  let p = createLearnerProfileState('alice');
  p = applyLearnerProfileOverride(p, {
    ...UNIVERSITY_TUTOR_PRESETS[0].patch,
    tutoringPresetId: UNIVERSITY_TUTOR_PRESETS[0].id,
    crossCourseBlindSpots: [
      '请对比辨析：Recent RLVR work also allocates supe需要再次辨析',
      '特征值与奇异值需要再次辨析',
    ],
  }, 100);
  assert.ok(p.tokenCount <= 480);
  assert.match(learnerProfileInstructionText(p), /Custom tutoring preference/);
  assert.deepEqual(p.slots.crossCourseBlindSpots, ['特征值与奇异值需要再次辨析']);

  // Repeated errorType signals build cross-course cognitive fingerprint directives
  p = distillLearnerProfile(p, [
    { kind: 'followup_why', course: '信号与系统', topic: '采样边界', errorType: 'boundary' },
    { kind: 'followup_why', course: '微积分', topic: '积分上下限', errorType: 'boundary' },
  ], 200);
  assert.equal(p.slots.errorTypeCounts?.boundary, 2);
  assert.ok(p.directives.some(d => d.includes('边界')));
  assert.ok(p.tokenCount <= 480);
});

test('W3 neutral defaults, live preview and saved profile export stay independent of course data',async()=>{
  const {learnerStylePreview,resetLearnerProfile}=await import('../lib/learner-profile.ts');
  const ctx=setup();
  const initial=createLearnerProfileState('alice');
  for(const {slots} of [initial,resetLearnerProfile('alice')]){
    assert.deepEqual([slots.rigorPreference,slots.proofVsIntuitionWeight,slots.socraticTolerance],[50,50,50]);
  }
  const preview=learnerStylePreview(initial.slots);
  for(const key of ['rigorPreference','proofVsIntuitionWeight','socraticTolerance']){
    assert.notDeepEqual(learnerStylePreview({...initial.slots,[key]:90}),preview);
  }
  const saved=await handleLearnerProfile(request('profile',{slots:{rigorPreference:90,customPreference:'举例'.repeat(100)}},'PATCH'),'profile',ctx);
  assert.equal(saved.status,200);
  const exported=await handleLearnerProfile(request('profile/export'),'profile/export',ctx);
  assert.match(exported.headers.get('Content-Disposition'),/SKILL\.md/);
  const markdown=await exported.text();
  assert.match(markdown,/rigor=90/);assert.doesNotMatch(markdown,/alice|interactionCount/);
  assert.ok(estimateContractTokens(markdown.split('---\n').at(-1))<=480);
});

test('v5 Invariant: 4-slot style override preserves crossCourseBlindSpots, customPreference, and errorTypeCounts 100% intact', async () => {
  const ctx = setup();
  let p = createLearnerProfileState('alice', 100);
  p = distillLearnerProfile(
    p,
    [
      { kind: 'followup_why', course: '信号与系统', topic: '傅里叶变换边界', errorType: 'boundary' },
      { kind: 'followup_why', course: '微积分', topic: '分部积分界限', errorType: 'boundary' },
      { kind: 'followup_intuition', course: '线性代数', topic: '奇异值几何意义', errorType: 'concept' },
    ],
    150,
  );
  p = applyLearnerProfileOverride(
    p,
    { customPreference: '推导先给反例，再给公式证明' },
    200,
  );
  const beforeBlindSpots = [...p.slots.crossCourseBlindSpots];
  const beforeCustom = p.slots.customPreference;
  const beforeErrorCounts = { ...p.slots.errorTypeCounts };

  // Apply only the 4 style preference slots via pure function
  const afterPure = applyLearnerProfileOverride(
    p,
    {
      rigorPreference: 88,
      proofVsIntuitionWeight: 72,
      socraticTolerance: 35,
      stepGranularity: 'micro_steps',
    },
    300,
  );
  assert.deepEqual(afterPure.slots.crossCourseBlindSpots, beforeBlindSpots);
  assert.equal(afterPure.slots.customPreference, beforeCustom);
  assert.deepEqual(afterPure.slots.errorTypeCounts, beforeErrorCounts);
  assert.equal(afterPure.slots.rigorPreference, 88);
  assert.equal(afterPure.slots.stepGranularity, 'micro_steps');

  // Verify HTTP PATCH route preserves them too
  await handleLearnerProfile(
    request('profile', { slots: { crossCourseBlindSpots: beforeBlindSpots, customPreference: beforeCustom } }, 'PATCH'),
    'profile',
    ctx,
  );
  const patchRes = await handleLearnerProfile(
    request(
      'profile',
      { slots: { rigorPreference: 82, proofVsIntuitionWeight: 64, socraticTolerance: 40, stepGranularity: 'compact' } },
      'PATCH',
    ),
    'profile',
    ctx,
  );
  assert.equal(patchRes.status, 200);
  const { profile } = await patchRes.json();
  assert.deepEqual(profile.slots.crossCourseBlindSpots, beforeBlindSpots);
  assert.equal(profile.slots.customPreference, beforeCustom);
  assert.equal(profile.slots.rigorPreference, 82);
  assert.equal(profile.slots.stepGranularity, 'compact');
});
