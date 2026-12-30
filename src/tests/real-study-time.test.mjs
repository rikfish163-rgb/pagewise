import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REAL_STUDY_AFK_MS,
  formatRealStudyDuration,
  mergeTodayStudySeconds,
  shouldAccrueStudySecond,
} from '../lib/real-study-time.ts';

test('formatRealStudyDuration displays truthful 0 min, exact seconds under 1m, minutes, and hours', () => {
  assert.equal(formatRealStudyDuration(0, 'zh-CN'), '0 分钟');
  assert.equal(formatRealStudyDuration(-5, 'zh-CN'), '0 分钟');
  assert.equal(formatRealStudyDuration(42, 'zh-CN'), '42 秒');
  assert.equal(formatRealStudyDuration(60, 'zh-CN'), '1 分钟');
  assert.equal(formatRealStudyDuration(12 * 60 + 45, 'zh-CN'), '12 分钟');
  assert.equal(formatRealStudyDuration(3660, 'zh-CN'), '1 小时 1 分');

  assert.equal(formatRealStudyDuration(0, 'en'), '0 min');
  assert.equal(formatRealStudyDuration(35, 'en'), '35s');
  assert.equal(formatRealStudyDuration(15 * 60, 'en'), '15 min');
  assert.equal(formatRealStudyDuration(7200, 'en'), '2h');
});

test('mergeTodayStudySeconds takes truthful max of server focus seconds and local active study seconds', () => {
  assert.equal(mergeTodayStudySeconds(0, 0), 0);
  assert.equal(mergeTodayStudySeconds(180, 45), 180);
  assert.equal(mergeTodayStudySeconds(60, 240), 240);
  assert.equal(mergeTodayStudySeconds(Number.NaN, 15.9), 15);
});

test('shouldAccrueStudySecond stops ticking when tab is hidden, outside study view, or AFK >= 90s', () => {
  assert.equal(shouldAccrueStudySecond({ inStudyView: true, tabVisible: true, msSinceActivity: 12_000 }), true);
  assert.equal(shouldAccrueStudySecond({ inStudyView: true, tabVisible: false, msSinceActivity: 1_000 }), false);
  assert.equal(shouldAccrueStudySecond({ inStudyView: false, tabVisible: true, msSinceActivity: 1_000 }), false);
  assert.equal(shouldAccrueStudySecond({ inStudyView: true, tabVisible: true, msSinceActivity: REAL_STUDY_AFK_MS }), false);
});
