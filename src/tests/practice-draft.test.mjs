import test from 'node:test';
import assert from 'node:assert/strict';
import { practicePrompt, buildPracticeDraft, stripPracticeWrapper } from '../lib/practice-draft.ts';

test('a self-test names the stable topic even when the last reply was 1/q',()=>{
  const prompt=practicePrompt('卷积和频谱的关系是什么？','1/q');
  assert.match(prompt,/请围绕「卷积和频谱的关系是什么？」给我一道自测题/);
  assert.doesNotMatch(prompt,/1\/q/);
  assert.match(prompt,/先只出题/);
  assert.match(prompt,/不要给答案/);
});

test('a substantive latest question adds a concrete check target',()=>{
  assert.match(practicePrompt('卷积和频谱的关系','卷积核大小怎么影响频谱？'),/检查我对「卷积核大小怎么影响频谱？」的理解/);
});

test('blank or missing questions fall back to the topic alone',()=>{
  assert.equal(practicePrompt('采样定理'),'请围绕「采样定理」给我一道自测题。先只出题，不要给答案；等我作答后再给提示与解析。');
  assert.doesNotMatch(practicePrompt('采样定理','  '),/检查我/);
});

test('buildPracticeDraft never double-wraps quick-ask templates or nested self-test prompts', () => {
  const quickAsk = '请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。';
  const fromQuickAsk = buildPracticeDraft('雅可比矩阵与链式法则', quickAsk);
  assert.equal(fromQuickAsk, '请围绕「雅可比矩阵与链式法则」给我一道自测题。先只出题，不要给答案；等我作答后再给提示与解析。');
  assert.doesNotMatch(fromQuickAsk, /框选区域中的公式/);

  const nested = '请根据第 2 页围绕「复述笔记 #001「梯度下降收敛条件」的核心要点与推导」出一道自测题。等我作答后再讲解。';
  assert.equal(stripPracticeWrapper(nested), '梯度下降收敛条件');
  const unwrapped = buildPracticeDraft(nested, quickAsk);
  assert.equal(unwrapped, '请围绕「梯度下降收敛条件」给我一道自测题。先只出题，不要给答案；等我作答后再给提示与解析。');
});
