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
function seed() {
  const ctx = setup();
  ctx.sql.exec(`
    INSERT INTO documents VALUES ('d1','alice','A.pdf','pdf','DSP','a',1),('d2','alice','B.pdf','pdf','DSP','b',1);
    INSERT INTO study_notes(id,owner,number,title,body,write_token,created_at,updated_at) VALUES
      ('n1','alice',1,'Sampling','Band limit','a',1,1),('n2','alice',2,'Aliasing','Spectrum replicas overlap','b',1,1);
    INSERT INTO study_note_sources(note_id,source_key,owner,project,doc_id,page) VALUES
      ('n1','a','alice','DSP','d1',3),('n2','b','alice','DSP','d2',7);
    INSERT INTO memory_topic_state(owner,course,topic_key,weakness_score,summary,updated_at) VALUES('alice','DSP','Aliasing',96,'Frequency folding',1);
  `);
  return ctx;
}

import { verifyFormula, handleAcademicMcp, ACADEMIC_MCP_TOOLS } from '../server/academic-mcp.ts';
test('numeric identities, counterexamples, boundary, derivative, convergence and invariants', () => {
  for (const expression of [
    'sin(x)^2+cos(x)^2=1',
    '-2^2=-4',
    'ln(exp(x))=x',
    'sqrt(x^2)=abs(x)',
    '2^3^2=512',
    'log(100)=2',
    'tan(pi/4)=1',
  ]) {
    assert.equal(verifyFormula({ expression }).verdict, 'passed', expression);
  }
  assert.equal(verifyFormula({ mode: 'derivative', expression: 'x+1e12', expected: '1' }).verdict, 'passed');
  const bad = verifyFormula({ expression: '(a+b)^2 = a^2 + b^2' });
  assert.equal(bad.verdict, 'counterexample');
  const { a, b } = bad.counterexample.point;
  assert.notEqual((a + b) ** 2, a * a + b * b);
  assert.equal(verifyFormula({ expression: 'x/y=1' }).verdict, 'counterexample');
  assert.equal(verifyFormula({ expression: 'sqrt(x) = sqrt(x)', values: { x: -1 } }).verdict, 'inconclusive');
  const nyquist = verifyFormula({ expression: 'f_s < 2*f_max' });
  assert.equal(nyquist.counterexample.point.f_s, 2 * nyquist.counterexample.point.f_max);
  assert.equal(nyquist.sampling[0].aliasing, true);
  assert.equal(verifyFormula({ expression: 'sqrt(-1)=0' }).verdict, 'inconclusive');
  assert.equal(verifyFormula({ mode: 'derivative', expression: 'x^3', expected: '3*x^2' }).verdict, 'passed');
  assert.equal(
    verifyFormula({ mode: 'convergence', expression: '1/n', variable: 'n', expected: '0' }).verdict,
    'passed',
  );
  assert.notEqual(
    verifyFormula({ mode: 'convergence', expression: '(-1)^n', variable: 'n', expected: '1' }).verdict,
    'passed',
  );
  assert.ok(
    verifyFormula({ mode: 'pseudocode', expression: 'a[0] + n * n', invariant: 'n>0' }).issues.length >= 3,
  );
  for (const expression of [
    'x.constructor()',
    'process.exit()',
    'sin(',
    '1+2 garbage',
    'x=x=1',
    'constructor(2)',
    'x=2;bad',
  ])
    assert.throws(() => verifyFormula({ expression }));
});
async function invoke(ctx, tool, args) {
  const res = await handleAcademicMcp(
    request('mcp/invoke', { tool, arguments: { course: 'DSP', ...args } }),
    ['mcp', 'invoke'],
    ctx,
  );
  return { status: res.status, ...(await res.json()) };
}
test('owner-scoped cross-file dependencies include exact evidence and support verified links', async () => {
  const ctx = seed();
  ctx.sql
    .exec(`INSERT INTO threads(id,owner,doc_id,page,selection_text,created) VALUES('t','alice','d2',7,'Aliasing',1);
    INSERT INTO memory_evidence(owner,thread_id,turn,topic_key,topic,detail,asked_at) VALUES('alice','t',1,'Aliasing','Aliasing','Frequency overlap',1);
    INSERT INTO study_highlights(id,owner,doc_id,page,quote,rects,note_id,created_at,updated_at) VALUES('h','alice','d2',7,'Aliasing','[{"x":0.3}]','n2',1,1);`);
  const edge = { sourceNoteId: 'n1', targetNoteId: 'n2', relation: 'prerequisite' };
  assert.equal((await invoke({ ...ctx, owner: 'bob' }, 'course_graph_provenance_link', edge)).status, 404);
  assert.ok((await invoke(ctx, 'course_graph_provenance_link', edge)).ok);
  const { data } = await invoke(ctx, 'course_graph_provenance_query', { query: 'Aliasing' });
  assert.deepEqual(data.chains, [['n1', 'n2']]);
  assert.ok(data.sources.some((s) => s.deepLink.includes('document=d1&page=3') && s.text.includes('Band limit')));
  assert.equal(data.sources.find((s) => s.highlightId === 'h').rects[0].x, 0.3);
  assert.ok(data.sources.some((s) => s.text.includes('Frequency overlap') && s.deepLink.includes('discussion=t')));
  ctx.sql.prepare("UPDATE study_notes SET body=? WHERE id='n1'").run('x'.repeat(5000) + 'Long definition');
  const long = await invoke(ctx, 'course_graph_provenance_query', { query: 'Long definition' });
  assert.ok(long.data.sources.some((s) => s.text.includes('Long definition')));
  assert.equal(ACADEMIC_MCP_TOOLS.length, 7);
  assert.ok(ACADEMIC_MCP_TOOLS.every((t) => t.inputSchema.type === 'object'));
});
test('weak-page diagnostic regrades from server evidence and logs partial credit', async () => {
  const ctx = seed();
  ctx.sql.exec(
    "INSERT INTO study_flashcard_schedules(owner,card_id,course,doc_id,page,front,lapses,next_review_at,updated_at) VALUES('alice','c','DSP','d2',7,'Aliasing',4,0,0)",
  );
  const { data } = await invoke(ctx, 'exam_diagnostic_generate', {});
  const q = data.questions[0];
  assert.match(q.deepLink, /document=d2&page=7/);
  assert.ok(q.rubric.length >= 2);
  const grade = (answer) => invoke(ctx, 'exam_diagnostic_grade', { questionId: q.id, answer });
  const partial = (await grade('Spectrum replicas overlap')).data;
  assert.ok(partial.score > 0 && partial.score < 100 && partial.misconceptions.length);
  assert.equal((await grade('No aliasing. 50 Hz, 200 Hz')).data.score, 0);
  assert.equal((await grade('频谱重叠，200 Hz，50 Hz')).data.score, 100);
  assert.ok((await grade('Aliasing does not occur. 200 Hz, 50 Hz')).data.score < 100);
  assert.equal(
    (
      await grade(
        'At a sampling rate of 150 Hz, aliasing occurs. Nyquist rate is 200 Hz and observed frequency is 50 Hz.',
      )
    ).data.score,
    100,
  );
  assert.equal((await grade('unrelated')).data.score, 0);
  assert.equal(
    ctx.sql.prepare("SELECT count(*) n FROM study_review_logs WHERE kind='exam_diagnostic'").get().n,
    6,
  );
});
