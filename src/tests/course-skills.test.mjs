import test from 'node:test';
import assert from 'node:assert/strict';
import {
  recommendCourseSkill,
  applyCourseSkillFeedback,
  createCourseSkillState,
  skillInstructionText,
  exportSkillAsJson,
  exportSkillAsMarkdown,
} from '../lib/course-skills.ts';
import { estimateContractTokens } from '../lib/v3-contract.ts';

test('recommendations distinguish technical excerpts and exam intent', () => {
  for (const [sampleText, id] of [
    ['计算机系统', 'cs_systems_trace'],
    ['vout=vin*R2/(R1+R2)', 'stem_first_principles'],
    ['采样定理', 'stem_first_principles'],
    ['data structures', 'cs_systems_trace'],
    ['∫ x dx = x^2/2 + C', 'stem_first_principles'],
    ['采样与频谱混叠 Nyquist', 'stem_first_principles'],
    ['while (i<n) { a[i++] = 0; }', 'cs_systems_trace'],
    ['KVL 小信号放大器', 'stem_first_principles'],
    ['病理与鉴别诊断', 'humanities_medical_recall'],
    ['期末考试高频易错冲刺', 'exam_cram_distiller'],
  ]) {
    const rec = recommendCourseSkill({ sampleText });
    assert.equal(rec.skillId, id);
    assert.ok(rec.confidence > 50 && rec.rationale);
  }
  assert.ok(recommendCourseSkill({ sampleText: 'x^2+y^2=z^2' }).confidence > 50);
});

test('prune and replace, consolidate repeated errors, and export independently', () => {
  let s = createCourseSkillState('Signals: #1', 'stem_waveform_counterexample');
  for (let i = 0; i < 85; i++) {
    s = applyCourseSkillFeedback(
      s,
      {
        signal: ['helpful', 'reask', 'note_adopted', 'unhelpful', 'mistake_recorded'][i % 5],
        pattern: '边界' + i + '频谱'.repeat(60),
      },
      i,
    );
    assert.equal(s.tokenCount, estimateContractTokens(skillInstructionText(s)));
    assert.ok(s.tokenCount <= 420);
  }
  assert.ok(s.rules.length && s.rules.length < 10 && s.rules.some((r) => r.pattern.includes('84')));
  const rule = s.rules.at(-1);
  s = applyCourseSkillFeedback(s, { signal: 'unhelpful', ruleId: rule.id });
  assert.ok(s.rules.at(-1).weight < rule.weight);
  assert.deepEqual(JSON.parse(exportSkillAsJson(s)), s);
  assert.match(
    exportSkillAsMarkdown(s),
    /^---\nname: [a-z-]+\ndescription: .+\n[^]*\n---\n[^]*## Directives[^]*## Mistake rules/,
  );
});

test('feedback reports actual pruning, and clears the notice on ordinary updates',()=>{
  let state=createCourseSkillState('数学','stem_first_principles');
  for(let i=0;i<20;i++) {
    const previous=state;
    state=applyCourseSkillFeedback(state,{signal:'mistake_recorded',pattern:i+'边界'.repeat(38)},i);
    assert.equal(state.pruned,previous.rules.length+1>state.rules.length);
  }
  assert.equal(state.pruned,true);
  for(const signal of ['helpful','unhelpful','reask','note_adopted']) {
    const previous=state;
    state=applyCourseSkillFeedback(state,{signal,ruleId:state.rules[0].id});
    assert.equal(state.version,previous.version+1);
    assert.equal(state.pruned,previous.rules.length>state.rules.length);
  }
});

test('mistake_recorded avoids physics量纲 boilerplate on math/general courses and rejects raw quick-ask templates', () => {
  let state = createCourseSkillState('线性代数', 'stem_first_principles');

  // Raw quick-ask template must be rejected cleanly without creating a mistake rule
  const afterTemplate = applyCourseSkillFeedback(state, {
    signal: 'mistake_recorded',
    pattern: '请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。',
  }, 100);
  assert.equal(afterTemplate.rules.length, 0);

  // Matrix mistake receives matrix-specific heuristic, never physics 量纲 boilerplate
  state = applyCourseSkillFeedback(afterTemplate, {
    signal: 'mistake_recorded',
    pattern: '雅可比矩阵乘法顺序搞反',
  }, 200);
  assert.equal(state.rules.length, 1);
  assert.doesNotMatch(state.rules[0].heuristic, /量纲/);
  assert.match(state.rules[0].heuristic, /AB ≠ BA|矩阵/);

  // General non-physics concept mistake falls back to neutral reminder
  const general = applyCourseSkillFeedback(createCourseSkillState('概率论', 'stem_first_principles'), {
    signal: 'mistake_recorded',
    pattern: '条件独立与两两独立混淆',
  }, 300);
  assert.equal(general.rules[0].heuristic, '复习该概念的定义、适用前提与典型反例。');
});

test('universal university course matcher recognizes nuclear fusion, papers, and econ/law courses', () => {
  const fusion = recommendCourseSkill({ course: '聚变' });
  assert.equal(fusion.skillId, 'stem_first_principles');
  assert.ok(fusion.confidence >= 55);

  const rlPaper = recommendCourseSkill({ course: '论文组会', documentNames: ['RLVR_Reasoning_Paper.pdf'] });
  assert.equal(rlPaper.skillId, 'research_paper_reading');
  assert.ok(rlPaper.confidence >= 55);

  const econ = recommendCourseSkill({ course: '宏观经济学' });
  assert.equal(econ.skillId, 'econ_mgmt_modeling');
  assert.ok(econ.confidence >= 55);
});

test('W3 template preview and all mountable course instructions fit the contract',async()=>{
  const {GENERAL_TUTOR_DIRECTIVES,COURSE_SKILL_IDS}=await import('../lib/course-skills.ts');
  assert.ok(GENERAL_TUTOR_DIRECTIVES.length>=2);
  assert.ok(estimateContractTokens(GENERAL_TUTOR_DIRECTIVES.join('\n'))<=420);
  for(const skill of COURSE_SKILL_IDS){
    const state=createCourseSkillState('Signals',skill);
    assert.ok(estimateContractTokens(skillInstructionText(state))<=420);
    assert.match(exportSkillAsMarkdown(state),/token_budget: 420/);
  }
});

test('Codex Bug #5: autoRecommended POST never overwrites existing course skill or wipes accumulated rules', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { applyMigrations } = await import('./sqlite-migrations.mjs');
  const { handleCourseSkills } = await import('../server/course-skills-service.ts');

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
  const ctx = { db, owner: 'alice' };
  const post = (subpath, body) =>
    handleCourseSkills(
      new Request(`https://pw.test/api/study/${subpath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      subpath.split('/'),
      ctx,
    );

  // 1. User binds stem_first_principles and accumulates a mistake rule
  const bindRes = await post('skills', { course: '信号与系统', skillId: 'stem_first_principles' });
  assert.equal(bindRes.status, 201);
  const fbRes = await post('skills/feedback', {
    course: '信号与系统',
    signal: 'mistake_recorded',
    pattern: '忽略奈奎斯特采样边界条件',
  });
  assert.equal(fbRes.status, 200);
  const { state: before } = await fbRes.json();
  assert.equal(before.rules.length, 1);

  // 2. Subsequent PDF upload triggers autoRecommended: true with a DIFFERENT skillId -> must skip & keep rules intact!
  const autoRes = await post('skills', {
    course: '信号与系统',
    skillId: 'research_paper_reading',
    autoRecommended: true,
  });
  assert.equal(autoRes.status, 200);
  const autoBody = await autoRes.json();
  assert.equal(autoBody.skippedAutoBind, true);
  assert.equal(autoBody.state.skillId, 'stem_first_principles');
  assert.equal(autoBody.state.rules.length, 1);
  assert.equal(autoBody.state.rules[0].pattern, '忽略奈奎斯特采样边界条件');

  // 3. Explicit manual switch (autoRecommended omitted/false) still works as expected
  const manualRes = await post('skills', {
    course: '信号与系统',
    skillId: 'exam_cram_distiller',
  });
  assert.equal(manualRes.status, 200);
  const manualBody = await manualRes.json();
  assert.equal(manualBody.state.skillId, 'exam_cram_distiller');
  sql.close();
});
