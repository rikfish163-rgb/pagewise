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

import { verifyFormula, handleAcademicMcp, ACADEMIC_MCP_TOOLS, stripMarkdownLinksAndUrls } from '../server/academic-mcp.ts';
test('reader metadata is removed without losing networking concepts',()=>{
  assert.equal(stripMarkdownLinksAndUrls('HTTP 与 HTTPS ?document=x&page=42&discussion=t#reader'), 'HTTP 与 HTTPS');
  assert.equal(stripMarkdownLinksAndUrls('## 核心要点\n极限\n## 来源锚点\n- [原页](/?document=d#reader)'), '极限');
});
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
  assert.ok(data.sources.some((s) => s.text.includes('Frequency overlap') && s.deepLink.includes('thread=t')));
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

test('Chinese math evidence excludes reader URLs from exam terms, scoring and provenance',async()=>{
  const ctx=seed();
  const link='[原页](http://localhost:5173/?document=abc&page=11&highlight=h1#reader)';
  ctx.sql.prepare("UPDATE study_notes SET title=?,body=? WHERE id='n1'").run('完全平方公式',
    link+' 完全平方公式展开时必须保留交叉项 2ab。 https://example.org/?discussion=xyz#reader\n## 来源锚点\n- '+link);
  const {data}=await invoke(ctx,'exam_diagnostic_generate',{locale:'zh-CN'});
  const q=data.questions.find(q=>q.page===3);
  const grade=async answer=>(await invoke(ctx,'exam_diagnostic_grade',{questionId:q.id,answer,locale:'zh-CN'})).data;
  const real=await grade('完全平方公式 (a+b)^2 = a^2 + 2ab + b^2，展开要保留交叉项 2ab。');
  const junk=await grade('localhost highlight');
  const {data:graph}=await invoke(ctx,'course_graph_provenance_query',{query:'交叉项'});
  assert.equal(graph.sources.length,1);
  assert.doesNotMatch(JSON.stringify([q.prompt,q.rubric,junk.steps.map(s=>s.expected),graph.sources[0].text]),/localhost|https?|highlight|document|discussion|reader|原页|来源|锚点|abc|h1|xyz/i);
  assert.ok(real.score>=80,JSON.stringify(real.steps));
  assert.ok(junk.score<=20);
  for(const question of data.questions) {
    assert.match(question.prompt,/[\u3400-\u9fff]/);
    assert.ok(question.rubric.every(r=>/[\u3400-\u9fff]/.test(r.step)));
  }
  assert.ok(junk.misconceptions.every(s=>/[\u3400-\u9fff]/.test(s)));
  const sampling=data.questions.find(q=>q.page===7);
  const graded=await invoke(ctx,'exam_diagnostic_grade',{questionId:sampling.id,locale:'zh-CN',
    answer:'发生混叠，奈奎斯特采样率为200 Hz，折叠频率为50 Hz。'});
  assert.equal(graded.data.score,100);
  assert.doesNotMatch(JSON.stringify(graded.data.steps),/aliasing|spectral|Nyquist|folded/i);
  assert.equal((await invoke(ctx,'course_graph_provenance_query',{query:'localhost'})).data.sources.length,0);
});

test('successful formula probes evolve the profile, malformed inputs do not',async()=>{
  const ctx=seed();
  const probe=async expression=>handleAcademicMcp(request('mcp/invoke',{
    tool:'formula_verifier_check',arguments:{expression}
  }),['mcp','invoke'],ctx);
  assert.equal((await probe(' ')).status,400);
  assert.equal((await probe('x=x')).status,200);
  const {getLearnerProfile}=await import('../server/learner-profile-service.ts');
  const profile=await getLearnerProfile(ctx);
  assert.equal(profile.interactionCount,1);
  assert.ok(profile.slots.rigorPreference>56);
});

test('formula verifier flags matrix non-commutativity, supports x² & implicit multiplication, and populates sampling', () => {
  const matSwap = verifyFormula({ expression: 'A*B = B*A' });
  assert.equal(matSwap.verdict, 'conditional');
  assert.equal(matSwap.verified, false);
  assert.match(matSwap.domainNote, /实数标量/);
  assert.equal(matSwap.matrixWarning.reason, 'non_commutative');
  assert.notDeepEqual(matSwap.matrixWarning.counterexample.left, matSwap.matrixWarning.counterexample.right);
  assert.ok(matSwap.sampling.length >= 3);

  const matImplicit = verifyFormula({ expression: 'AB = BA' });
  assert.equal(matImplicit.verdict, 'conditional');
  assert.equal(matImplicit.verified, false);

  const matSquare = verifyFormula({ expression: '(A+B)^2 = A^2 + 2*A*B + B^2' });
  assert.equal(matSquare.verdict, 'conditional');
  assert.equal(matSquare.verified, false);

  // Genuine matrix distributive law still passes
  const matDist = verifyFormula({ expression: '(A+B)*C = A*C + B*C' });
  assert.equal(matDist.verdict, 'passed');
  assert.equal(matDist.verified, true);
  assert.match(matDist.domainNote, /实数标量/);

  // Unicode superscripts & implicit multiplication
  const poly = verifyFormula({ expression: 'x² - 1 = (x-1)(x+1)' });
  assert.equal(poly.verdict, 'passed');
  assert.ok(poly.sampling.length >= 3);
  assert.equal(typeof poly.sampling[0].left, 'number');

  const implicit = verifyFormula({ expression: '6xy = 3*2*x*y' });
  assert.equal(implicit.verdict, 'passed');
  assert.ok(implicit.sampling.length >= 3);

  // Unsupported vector/calculus operator reports actionable symbol hint
  assert.throws(() => verifyFormula({ expression: '∇f = 0' }), /Unsupported symbol "∇"/);
});

test('weak-spot quiz never blanks stop-words or raw templates, keeps LaTeX intact, and grades conceptual answers fairly', async () => {
  const ctx = seed();
  const quickTemplate = '请结合讲义上下文，解释这个选区的内容，并给出直观例子。';
  ctx.sql.prepare("UPDATE study_notes SET title=?,body=? WHERE id='n1'").run(
    '雅可比矩阵与链式法则',
    `${quickTemplate} 这个符号的内容说明了多变量复合函数求导满足雅可比矩阵乘积，保持梯度方向一致，满足严格不等式 $f_s > 2 f_{\\max}$ 与向量微积分链式法则。${'补充说明文本'.repeat(18)} 核心公式 $J_{f\\circ g}(x) = J_f(g(x)) \\cdot J_g(x)$。`,
  );
  // Seed a legacy flashcard whose front was a raw quick-ask template — must be ignored
  ctx.sql.exec(
    "INSERT INTO study_flashcard_schedules(owner,card_id,course,doc_id,page,front,lapses,next_review_at,updated_at) VALUES('alice','c-tpl','DSP','d1',3,'请逐步推导框选区域中的公式或定理，解释每个符号的物理/数学含义、前提假设与易错边界。',5,0,0)",
  );

  const { data } = await invoke(ctx, 'exam_diagnostic_generate', { locale: 'zh-CN' });
  const q = data.questions.find((item) => item.page === 3);
  assert.ok(q);
  // Prompt never contains raw quick-ask template or unbalanced LaTeX $ delimiters
  assert.doesNotMatch(q.prompt, /请结合讲义上下文|请逐步推导框选区域/);
  assert.equal((q.prompt.match(/\$/g) ?? []).length % 2, 0);

  // Parroting raw template scores 0
  const parrot = (await invoke(ctx, 'exam_diagnostic_grade', {
    questionId: q.id,
    locale: 'zh-CN',
    answer: quickTemplate,
  })).data;
  assert.equal(parrot.score, 0);

  // None of the rubric expected answers can be Chinese/English stop-words
  for (const step of parrot.steps) {
    assert.doesNotMatch(step.expected, /^(?:这个|符号|内容|选区|讲义|上下文)$/);
  }

  // Conceptual answer mentioning core terms earns credit even without exact verbatim title ordering
  const conceptual = (await invoke(ctx, 'exam_diagnostic_grade', {
    questionId: q.id,
    locale: 'zh-CN',
    answer: '多元复合函数用链式法则结合雅可比矩阵相乘计算导数，其中涉及 ' + parrot.steps.slice(1).map((s) => s.expected).join(' 和 '),
  })).data;
  assert.ok(conceptual.score >= 80, JSON.stringify(conceptual.steps));
});

test('obsidian export generates readable padded filenames with title and page metadata', async () => {
  const ctx = seed();
  const { handleExternalSync } = await import('../server/external-sync-service.ts');
  const res = await handleExternalSync(
    request('sync/obsidian?course=DSP'),
    ['sync', 'obsidian'],
    ctx,
  );
  const { files } = await res.json();
  assert.equal(files[0].filename, 'Pagewise-001-Sampling.md');
  assert.equal(files[0].title, 'Sampling');
  assert.equal(files[0].course, 'DSP');
  assert.equal(files[0].page, 3);
});

test('FormulaCard renders matrix non-commutativity warning, scalar scope note, and formatted sample table', async () => {
  const { registerHooks } = await import('node:module');
  const { register } = await import('tsx/esm/api');
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.endsWith('.css')) return { url: 'data:text/javascript,export {};', shortCircuit: true };
      return next(specifier, context);
    },
  });
  register();
  const { FormulaCard } = await import('../components/AcademicMcpPanel.tsx');

  const matHtml = renderToStaticMarkup(React.createElement(FormulaCard, {
    result: verifyFormula({ expression: 'A*B = B*A' }),
    en: false,
  }));
  assert.match(matHtml, /仅标量成立，矩阵不成立/);
  assert.match(matHtml, /AB ≠ BA/);
  assert.match(matHtml, /仅按实数标量数值抽样/);
  assert.match(matHtml, /<table class="formula-samples">/);

  const polyHtml = renderToStaticMarkup(React.createElement(FormulaCard, {
    result: verifyFormula({ expression: 'x² - 1 = (x-1)(x+1)' }),
    en: false,
  }));
  assert.match(polyHtml, /验算通过（实数标量范围）/);
  assert.match(polyHtml, /<table class="formula-samples">/);
  assert.match(polyHtml, /<details><summary>查看详细验算记录<\/summary><pre>/);
});

test('limits need shrinking residuals, singularities and static hints are not proofs', () => {
  for (const expression of ['n/1000000000000=0', '1e-8+0*n=0', 'n=n'])
    assert.equal(verifyFormula({ mode: 'convergence', expression }).verdict, 'inconclusive');
  const cusp = verifyFormula({ mode: 'derivative', expression: 'abs(x)=x/abs(x)' });
  assert.equal(cusp.verified, false);
  assert.ok(cusp.issues.some(issue => issue.includes('x=0')));
  assert.equal(verifyFormula({ mode: 'pseudocode', expression: 'return n' }).verdict, 'inconclusive');
  assert.equal(verifyFormula({ mode: 'pseudocode', expression: 'return n*n' }).verdict, 'inconclusive');
  assert.equal(verifyFormula({ mode: 'pseudocode', expression: 'return n', invariant: 'n>0' }).verdict, 'counterexample');
  assert.equal(verifyFormula({ expression: 'x(x+1)=x²+x' }).verdict, 'passed');
  assert.equal(verifyFormula({ expression: '2πx=2*pi*x' }).verdict, 'passed');
});

test('frozen diagnostic rubric survives edits and scores derivations by result', async () => {
  const ctx = seed();
  const { data } = await invoke(ctx, 'exam_diagnostic_generate', { locale: 'zh-CN' });
  const q = data.questions[0];
  assert.doesNotMatch(JSON.stringify(q.rubric), /answer|diagnosis/);
  const stored = ctx.sql.prepare('SELECT * FROM study_diagnostic_sessions WHERE owner=?').get(ctx.owner);
  assert.equal(JSON.parse(stored.items_json)[0].rubric[1].answer, '200');
  ctx.sql.exec("UPDATE study_notes SET title='changed',body='' WHERE id='n2'");
  const grade = (answer, context=ctx) => invoke(context, 'exam_diagnostic_grade', { questionId: q.id, answer });
  for (const answer of ['频谱重叠，因为输入 100 Hz，奈奎斯特采样率为 200 Hz，折叠频率为 50 Hz',
    '混叠，2 × 100 = 200 Hz，150 − 100 = 50 Hz', '混叠，折叠频率 50 Hz，奈奎斯特采样率 200 Hz'])
    assert.equal((await grade(answer)).data.score, 100);
  assert.equal((await grade('混叠，奈奎斯特采样率 50 Hz，折叠频率 200 Hz')).data.score, 30);
  assert.equal((await grade('unrelated')).data.score, 0);
  const signals = ctx.sql.prepare('SELECT * FROM memory_signal_events WHERE owner=?').all(ctx.owner);
  assert.deepEqual(new Set(signals.map(s=>s.outcome)), new Set(['partial','positive','negative']));
  assert.ok(signals.every(s=>s.topic_key==='Aliasing' && s.doc_id==='d2' && s.page===7));
  assert.equal((await grade('guess',{...ctx,owner:'bob'})).status,404);
  ctx.sql.exec('UPDATE study_diagnostic_sessions SET expires_at=0');
  assert.equal((await grade('guess')).status,404);
});

test('toolbox renders five tabs, KaTeX, quiz and preconfiguration without a course', async () => {
  const React = (await import('react')).default;
  const {renderToStaticMarkup} = await import('react-dom/server');
  const {AcademicMcpPanel} = await import('../components/AcademicMcpPanel.tsx');
  const panel = initialTab => renderToStaticMarkup(React.createElement(AcademicMcpPanel, {course:'',initialTab}));
  const sync = panel('sync');
  assert.equal(sync.match(/aria-pressed=/g).length,5);
  assert.match(sync,/预览导出模板/);
  assert.match(sync,/使用密钥连接/);
  assert.match(sync,/导出 Obsidian/);
  assert.match(sync,/pagewise_note_id/);
  assert.match(panel('verify'),/class="katex"/);
  assert.match(panel('smart_exam'),/薄弱点 3 题自测/);
});

test('vault refresh resolves a renamed file by note ID and keeps numbered backlinks on its path',async()=>{
  const {syncVault} = await import('../components/AcademicMcpPanel.tsx');
  const {handleExternalSync} = await import('../server/external-sync-service.ts');
  const ctx=seed();
  ctx.sql.exec("UPDATE study_notes SET body='See [[#002]]' WHERE id='n1'");
  const load=async()=> (await (await handleExternalSync(request('sync/obsidian?course=DSP'),['sync','obsidian'],ctx)).json()).files;
  const originals=await load();
  const vault=new Map(originals.map(file=>[file.filename,file.markdown]));
  const dir={
    async *values(){for(const name of vault.keys()) yield {name,kind:'file'};},
    async getFileHandle(name,{create}={}){
      if(!vault.has(name)&&!create) throw new DOMException(name,'NotFoundError');
      return {
        getFile:async()=>({text:async()=>vault.get(name)}),
        createWritable:async()=>({write:async text=>vault.set(name,text),close:async()=>{}}),
      };
    },
  };
  ctx.sql.exec("UPDATE study_notes SET title='Renamed',revision=revision+1 WHERE id='n2'");
  const result=await syncVault(dir,'DSP',load);
  assert.equal(vault.size,2);
  assert.equal(result[1].filename,originals[1].filename);
  assert.match(vault.get(originals[1].filename),/# Renamed/);
  assert.match(vault.get(originals[0].filename),/\[\[Pagewise-002-Aliasing\|#002\]\]/);
});
