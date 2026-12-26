import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {register} from 'tsx/esm/api';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {buildReview} from '../lib/review-model.ts';
import {buildFlashcards, emptyFlashcardStore} from '../lib/flashcards-model.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.css')) return {url:'data:text/javascript,export {};',shortCircuit:true};
    return next(specifier, context);
  },
});
register();

const {
  parseFlowSession, serializeFlowSession, restoreFlowExecution, updateFlowExecution,
} = await import('../components/Workspace.tsx');
const {default: FlowStage} = await import('../components/FlowStage.tsx');
const {CommandPalette} = await import('../components/CommandPalette.tsx');
const {default: LocaleProvider} = await import('../components/LocaleProvider.tsx');
const workspace = readFileSync(new URL('../components/Workspace.tsx',import.meta.url),'utf8');
const command = readFileSync(new URL('../components/CommandPalette.tsx',import.meta.url),'utf8');
const commandCss = readFileSync(new URL('../components/command-palette.css',import.meta.url),'utf8');
const personalCss = readFileSync(new URL('../components/personal-api.css',import.meta.url),'utf8');

function legacy(names=['A']) {
  return {
    plan: {
      steps: names.map(id=>({id,cardId:`card-${id}`,kind:'retain_card',course:'Signals',topic:id,reason:'Recommendation only',estimatedSeconds:36})),
      overflowPool:[],totalEstimatedSeconds:names.length*36,budgetMinutes:10,
      courseScope:'Signals',docIdScope:null,offline:false,
    },
    currentIndex:0,open:true,returnPending:false,startedAt:1000,
  };
}
function reload(session) {
  const parsed = parseFlowSession(serializeFlowSession(session));
  assert.ok(parsed);
  return restoreFlowExecution(parsed);
}
function renderStage(session, flashcards=[], insights=null) {
  return renderToStaticMarkup(React.createElement(LocaleProvider,{initialLocale:'zh-CN'},
    React.createElement(FlowStage,{
      open:session.open,plan:session.plan,currentIndex:session.currentIndex,
      execution:session.execution,startedAt:session.startedAt,flashcards,insights,
      docs:[],notes:[],onAdvance(){},onOpenSource(){},onComplete(){},onClose(){},
    }),
  ));
}

test('Track01 legacy parser stays exact; restoration normalizes once after its original index clamp',()=>{
  const original = {...legacy(['A','B']),currentIndex:99};
  const parsed = parseFlowSession(serializeFlowSession(original));
  assert.deepEqual(parsed,{...original,currentIndex:1});
  assert.equal('execution' in parsed,false);
  const restored = restoreFlowExecution(parsed);
  assert.equal(restored.currentIndex,1);
  assert.equal(restored.execution.queue.length,2);
  assert.equal(restoreFlowExecution(restored),restored);
  assert.deepEqual(reload(restored),restored);
  assert.match(workspace,/setActiveFlowSession\(restored \? restoreFlowExecution\(restored\) : null\)/);
});

test('Track01 single card again renders a real retry, never promises another retry, then freezes completion time',()=>{
  let session = restoreFlowExecution(legacy());
  session = updateFlowExecution(session,'again',2000);
  assert.equal(session.execution.phase,'remediation');
  assert.equal(session.execution.queue.length,2);
  assert.equal(session.currentIndex,0);
  assert.match(renderStage(session),/已安排稍后再见一次/);
  assert.equal(updateFlowExecution(session,'again',2100),session);
  session = reload(session);
  session = updateFlowExecution(session,'continue',3000);
  assert.equal(session.execution.queue[session.currentIndex].retry,true);
  assert.doesNotMatch(renderStage(session),/data-complete="true"/);
  session = reload(session);
  session = updateFlowExecution(session,'again',4000);
  assert.equal(session.execution.queue.length,2);
  assert.doesNotMatch(renderStage(session),/已安排稍后再见一次/);
  session = updateFlowExecution(reload(session),'continue',181000);
  assert.equal(session.currentIndex,2);
  assert.equal(session.execution.completedAt,181000);
  assert.match(renderStage(session),/今日心流已完成/);
  assert.match(renderStage(session),/3 分钟/);
  assert.deepEqual(reload(session),session);
  assert.equal(updateFlowExecution(session,'skip',999000),session);
});

for (const againCard of ['A','B','C']) {
  test(`Track01 ${againCard} again preserves successors and appends exactly one retry`,()=>{
    let session = restoreFlowExecution(legacy(['A','B','C']));
    const order = [];
    while(session.currentIndex<session.execution.queue.length) {
      const current = session.execution.queue[session.currentIndex];
      order.push(current.step.id+(current.retry?' retry':''));
      if(current.step.id===againCard&&!current.retry) {
        session = updateFlowExecution(session,'again');
        session = updateFlowExecution(reload(session),'continue');
      } else session = updateFlowExecution(session,'good');
      session = reload(session);
    }
    assert.deepEqual(order,['A','B','C',`${againCard} retry`]);
    assert.equal(session.plan.totalEstimatedSeconds,108);
    assert.equal(session.plan.steps.length,3);
    assert.equal(Object.keys(session.execution.results).length,4);
  });
}

test('Track01 retry retains original fallback learning identity, without inventing a new card/topic',()=>{
  const original = legacy();
  delete original.plan.steps[0].cardId;
  let session = updateFlowExecution(restoreFlowExecution(original),'again');
  const [first,retry] = session.execution.queue;
  assert.equal(first.learningItemKey,'A');
  assert.equal(retry.learningItemKey,'A');
  assert.notEqual(first.occurrenceId,retry.occurrenceId);
  assert.equal(first.step,retry.step);
  assert.deepEqual(reload(session).execution.queue[1].step,original.plan.steps[0]);
  session = updateFlowExecution(session,'continue');
  assert.equal(session.execution.queue[session.currentIndex].step.id,'A');
});

test('Track01 source return/reload preserves cursor, remediation and ratings, without reinitializing startedAt',()=>{
  let session = updateFlowExecution(restoreFlowExecution(legacy(['A','B'])),'again',2000);
  session = {...updateFlowExecution(session,'source'),open:false,returnPending:true};
  const saved = reload(session);
  session = {...saved,open:true,returnPending:false};
  assert.equal(session.startedAt,1000);
  assert.equal(session.currentIndex,0);
  assert.equal(session.execution.phase,'remediation');
  assert.equal(session.execution.sourceChecked,true);
  assert.equal(session.execution.queue.length,3);
  assert.equal(updateFlowExecution(session,'again'),session);
  assert.deepEqual(reload(session).execution.results,saved.execution.results);
});

test('Track01 positive and exclusion feedback remove pending retries; budget restart replaces execution atomically',()=>{
  for(const action of ['good','confirm_mastered','dismiss_false_positive']) {
    let session = restoreFlowExecution(legacy(['A','B']));
    session = updateFlowExecution(session,'again');
    session = updateFlowExecution(session,'continue');
    session = updateFlowExecution(session,'again');
    session = updateFlowExecution(session,'continue');
    session = updateFlowExecution(session,action);
    assert.equal(session.execution.queue.filter(item=>item.retry&&item.learningItemKey==='card-A').length,1);
    assert.equal(session.execution.results[session.execution.queue[2].occurrenceId],action);
  }
  const previous = updateFlowExecution(restoreFlowExecution(legacy()),'again');
  const next = restoreFlowExecution({...previous,plan:legacy(['B','C']).plan,currentIndex:0,execution:undefined,startedAt:9000});
  assert.equal(next.execution.queue.length,2);
  assert.deepEqual(next.execution.results,{});
  assert.equal(next.execution.phase,'question');
  assert.equal(next.startedAt,9000);
});

test('Track01 malformed new execution never silently degrades into a legacy restart',()=>{
  const valid = updateFlowExecution(restoreFlowExecution(legacy()),'again');
  for(const mutate of [
    session=>{session.execution=null;},
    session=>{session.execution.queue=[];},
    session=>{session.execution.phase='unknown';},
    session=>{session.execution.queue[1].occurrenceId=session.execution.queue[0].occurrenceId;},
    session=>{session.execution.queue[1].learningItemKey='wrong';},
    session=>{session.execution.queue[1].step={...session.execution.queue[1].step,id:'invented'};},
    session=>{session.execution.results.unknown='good';},
    session=>{session.currentIndex=2;},
    session=>{session.execution.results[session.execution.queue[0].occurrenceId]='good';},
  ]) {
    const damaged = structuredClone(valid);
    mutate(damaged);
    assert.equal(parseFlowSession(JSON.stringify(damaged)),null);
  }
});

test('Track01 retain and repair render actual buildFlashcards Q&A front/back, never model instructions as a quiz',()=>{
  const doc = {id:'doc',name:'Signals.pdf',kind:'pdf',course:'Signals'};
  const threads = [{
    id:'thread',docId:'doc',page:1,createdAt:1000,messages:[
      {role:'user',content:'What is the sampling condition?',turnId:'turn'},
      {role:'assistant',content:'Sampling frequency must exceed twice the highest signal frequency.',turnId:'turn'},
    ],
  }];
  const review = buildReview({docs:[doc],threads,notes:[],project:null});
  const cards = buildFlashcards({reviewDocs:review.documents,notes:[],store:emptyFlashcardStore(2000),project:null,now:2000});
  const card = cards.find(item=>item.source==='qa');
  assert.ok(card);
  for(const kind of ['retain_card','repair_quiz']) {
    const original = legacy();
    original.plan.steps[0] = {...original.plan.steps[0],kind,cardId:card.id,topicKey:'sampling'};
    const session = updateFlowExecution(restoreFlowExecution(original),'reveal');
    const html = renderStage(session,cards,{
      todayQueue:[{course:'Signals',topicKey:'sampling',humanSummary:'Recommendation only',actions:{drillPrompt:'请为我出题：MODEL INSTRUCTIONS'}}],
      extraRecommended:[],
    });
    assert.match(html,/What is the sampling condition/);
    assert.match(html,/must exceed twice the highest signal frequency/);
    assert.doesNotMatch(html,/MODEL INSTRUCTIONS/);
    assert.match(html,/fs-tier-actions/);
    const rated = updateFlowExecution(session,'good');
    assert.equal(rated.execution.queue[0].step.cardId,card.id);
    assert.equal(rated.execution.queue[0].step.topicKey,'sampling');
  }
});

test('Track01 answerless repair offers source verification instead of score buttons or recommendation-as-answer',()=>{
  const original = legacy();
  original.plan.steps[0] = {...original.plan.steps[0],kind:'repair_quiz',docId:'doc',topicKey:'sampling'};
  const session = updateFlowExecution(restoreFlowExecution(original),'reveal');
  const html = renderStage(session,[],{
    todayQueue:[{course:'Signals',topicKey:'sampling',humanSummary:'Recommendation only',actions:{drillPrompt:'MODEL INSTRUCTIONS'}}],
    extraRecommended:[],
  });
  assert.doesNotMatch(html,/MODEL INSTRUCTIONS|fs-tier-actions/);
  assert.match(html,/回看原页/);
  assert.doesNotMatch(html,/<div class="fs-answer-box"[^>]*>[\s\S]*Recommendation only/);
  assert.match(renderStage(updateFlowExecution(session,'source')),/fs-tier-actions/);
});

test('Track01 command options keep the combobox as sole list cursor, with Home/End and shared close arbitration',()=>{
  const html = renderToStaticMarkup(React.createElement(LocaleProvider,{initialLocale:'en'},
    React.createElement(CommandPalette,{
      open:true,docs:[],threads:[],notes:[],reading:false,resolvedTheme:'light',
      onClose(){},onToggleTheme(){},onOpenDoc(){},onOpenNote(){},onOpenNotebook(){},
      onOpenNetwork(){},onOpenReview(){},onOpenImport(){},onOpenExport(){},onOpenShortcuts(){},
    }),
  ));
  const options = html.match(/<button[^>]*role="option"[^>]*>/g);
  assert.ok(options?.length);
  assert.ok(options.every(option=>option.includes('tabindex="-1"')));
  assert.match(command,/e\.key === 'Home' \|\| e\.key === 'End'/);
  assert.match(command,/onCancel=\{event => \{event\.preventDefault\(\); onClose\('cancel'\);\}\}/);
  assert.match(command,/flushSync\(onClosed\)/);
  assert.match(command,/openerRef\.current = document\.activeElement/);
  assert.match(workspace,/commandControllerRef\.current\?\.toggle\(\)/);
  assert.doesNotMatch(commandCss,/\.cmd-dialog \.cmd-item:hover,\s*\.cmd-dialog \.cmd-item.is-active/);
  assert.match(commandCss,/\.cmd-input-row:focus-within/);
  assert.match(commandCss,/dialog\.cmd-dialog\[open\]/);
  assert.match(commandCss,/cmd-sheet-in/);
});

test('Track01 import and PersonalApi integration stay within their coordinator seams and tokenized motion contracts',()=>{
  assert.match(workspace,/function handleHomeDropFile\(file: File, course\?: string\)[\s\S]{0,160}setCourse\(course \?\? ''\)[\s\S]{0,120}dropped\(file\)/);
  assert.match(workspace,/<StudyHomeView[\s\S]*?onDropFile=\{handleHomeDropFile\}/);
  assert.match(workspace,/modal-backdrop is-import-backdrop/);
  assert.match(workspace,/\.slice\(0,6\)\.map\(name/);
  assert.match(workspace,/onBeforeOpen=\{handleBeforePersonalApiOpen\}/);
  assert.match(personalCss,/backdrop-filter: var\(--glass-1-filter\)/);
  assert.match(personalCss,/summary::-webkit-details-marker/);
  assert.match(personalCss,/prefers-reduced-motion: reduce/);
  assert.doesNotMatch(personalCss,/backdrop-filter:\s*blur\(/);
});
