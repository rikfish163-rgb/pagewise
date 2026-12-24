import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { PDFDocument, PDFName } from 'pdf-lib';
import { applyMigrations } from './sqlite-migrations.mjs';
import { renderLatexToSvg, renderLatexToWordMathML, latexToVerifierExpression } from '../lib/formula-render.ts';
import { generateExamLatex, generateHandoutLatex } from '../lib/latex-templates.ts';
import {
  examPaperSchema,
  normalizeExamPaper,
  parseRelaxedLatexJson,
  sanitizeLatexBody,
  sumExamPoints,
} from '../lib/study-tools-contract.ts';
import { parsePageRange, purifyImageData, stripStructuralPdfWatermarks } from '../lib/pdf-purify.ts';
import { handleStudy } from '../server/study-service.ts';
import { pricePpioUsage } from '../server/ppio-usage-pricing.ts';
import { answerSelectionWithMetadata } from '../server/tutor.ts';

function setupEnv() {
  const sql = new DatabaseSync(':memory:');
  applyMigrations(sql);
  const db = {
    prepare(query) {
      const statement = sql.prepare(query);
      return {
        run: async () => ({ meta: statement.run() }),
        first: async () => statement.get() ?? null,
        all: async () => ({ results: statement.all() }),
        bind: (...args) => ({
          first: async () => statement.get(...args) ?? null,
          all: async () => ({ results: statement.all(...args) }),
          run: async () => ({ meta: statement.run(...args) }),
        }),
      };
    },
    async batch(stmts) {
      const results = [];
      sql.exec('BEGIN');
      try {
        for (const s of stmts) {
          results.push(await s.run());
        }
        sql.exec('COMMIT');
        return results;
      } catch (err) {
        sql.exec('ROLLBACK');
        throw err;
      }
    },
  };
  const bucket = {
    async get() { return null; },
    async head() { return null; },
    async put() {},
    async delete() {},
  };
  return { sql, db, bucket };
}

test('formula-render compiles complex LaTeX to standalone vector SVG, Word MathML, and verifier bridge', async () => {
  const svgRes = await renderLatexToSvg('\\int_{0}^{\\infty} \\frac{e^{-x^2}}{1+x^2}\\,dx', { display: true });
  assert.ok(svgRes.svg.startsWith('<svg'));
  assert.ok(svgRes.svg.includes('<path'));
  assert.ok(svgRes.widthEx > 2 && svgRes.heightEx > 1);

  const mathml = renderLatexToWordMathML('\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}', true);
  assert.ok(mathml.startsWith('<math'));
  assert.ok(!mathml.includes('<annotation'));

  const okBridge = latexToVerifierExpression('\\frac{x^2-1}{x-1} = x + 1');
  assert.equal(okBridge.ok, true);
  if (okBridge.ok) assert.ok(okBridge.expression.includes('/'));

  const nonScalar = latexToVerifierExpression('\\int_0^1 x^2\\,dx = \\frac{1}{3}');
  assert.equal(nonScalar.ok, false);
});

test('latex-templates neutralizes dangerous TeX, guarantees blank exam zero answer leakage, and reconciles points', () => {
  assert.ok(!sanitizeLatexBody('\\write18{ls} + \\input{/etc/passwd}').includes('\\write18'));

  const rawPaper = {
    title: '信号与系统期末模拟试卷',
    course: '信号与系统',
    term: '2026—2027 学年第一学期',
    paperCode: 'A',
    preset: 'cn_university',
    closedBook: true,
    showSealLine: true,
    durationMinutes: 120,
    totalPoints: 100,
    sections: [
      {
        title: '单项选择题',
        type: 'single',
        questions: [
          {
            id: 'x1',
            type: 'single',
            points: 20,
            difficulty: 2,
            stem: '若带限信号最高频率为 $f_m=100\\text{ Hz}$，则奈奎斯特采样率为（ ）。',
            options: ['A. 100 Hz', 'B. 200 Hz', 'C. 50 Hz', 'D. 400 Hz'],
            answer: 'UNIQUE_SECRET_ANSWER_B_200HZ',
            explanation: 'UNIQUE_SECRET_EXPLANATION_NYQUIST',
            rubric: [{ step: '选对 B', points: 20 }],
            sourcePages: [4],
            sourceDocName: 'Lecture04.pdf',
          },
        ],
      },
      {
        title: '计算题',
        type: 'calculation',
        questions: [
          {
            id: 'x2',
            type: 'calculation',
            points: 30,
            difficulty: 3,
            stem: '求 $x(t)=e^{-2t}u(t)$ 的傅里叶变换 $X(j\\omega)$。',
            answer: 'UNIQUE_SECRET_FT_RESULT',
            explanation: 'UNIQUE_SECRET_FT_STEPS',
            rubric: [{ step: '正确积分求解', points: 30 }],
            sourcePages: [7],
          },
        ],
      },
    ],
  };

  const normalized = normalizeExamPaper(rawPaper, 100);
  assert.equal(sumExamPoints(normalized), 100);
  assert.equal(normalized.totalPoints, 100);

  const blankTex = generateExamLatex(normalized, 'blank');
  const solTex = generateExamLatex(normalized, 'solution');

  assert.ok(blankTex.includes('\\documentclass[11pt,a4paper]{ctexart}'));
  assert.ok(blankTex.includes('密\\quad 封\\quad 线'));
  assert.ok(!blankTex.includes('UNIQUE\\_SECRET\\_ANSWER\\_B\\_200HZ'));
  assert.ok(!blankTex.includes('UNIQUE\\_SECRET\\_EXPLANATION\\_NYQUIST'));
  assert.ok(!blankTex.includes('UNIQUE\\_SECRET\\_FT\\_RESULT'));

  assert.ok(solTex.includes('UNIQUE\\_SECRET\\_ANSWER\\_B\\_200HZ'));
  assert.ok(solTex.includes('UNIQUE\\_SECRET\\_FT\\_STEPS'));
  assert.ok(solTex.includes('P.4'));

  const handout = {
    title: '傅里叶变换核心讲义',
    course: '信号与系统',
    language: 'zh',
    summary: '涵盖连续时间傅里叶变换定义与性质。',
    sections: [
      {
        heading: '连续时间傅里叶变换',
        sourcePages: [1, 2],
        blocks: [
          { kind: 'paragraph', text: '对于绝对可积信号 $x(t)$，其频谱定义为：' },
          { kind: 'math', latex: 'X(j\\omega)=\\int_{-\\infty}^{\\infty} x(t)e^{-j\\omega t}\\,dt' },
          { kind: 'callout', variant: 'theorem', title: '帕塞瓦尔定理', body: '时域能量等于频域能量密度积分。' },
        ],
      },
    ],
  };
  const handoutTex = generateHandoutLatex(handout);
  assert.ok(handoutTex.includes('\\begin{pwbox}{定理：帕塞瓦尔定理}'));
  assert.ok(handoutTex.includes('X(j\\omega)'));
});

test('pdf-purify removes light watermarks, inverts dark slides, preserves dark math ink & protected rects, and strips non-Sig annots', async () => {
  assert.deepEqual(parsePageRange('1-3, 5, 7-8', 10), [1, 2, 3, 5, 7, 8]);

  // Build 4x4 synthetic page: white background, light-gray watermark (215,215,215), dark math ink (18,18,18), blue pen ink (30,80,220)
  const buf = new Uint8ClampedArray(4 * 4 * 4).fill(255);
  const setPx = (x, y, r, g, b) => {
    const i = (y * 4 + x) * 4;
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = 255;
  };
  setPx(0, 0, 215, 215, 215); // light gray watermark
  setPx(1, 0, 18, 18, 18);    // dark math minus sign
  setPx(2, 0, 30, 80, 220);   // blue pen handwriting
  setPx(3, 3, 215, 215, 215); // inside protected rect

  const res = purifyImageData(
    buf,
    4,
    4,
    {
      removePixelWatermarks: true,
      watermarkStrength: 62,
      invertDarkSlides: true,
      removeHandwriting: true,
      protectColorCharts: true,
    },
    [[0.75, 0.75, 0.25, 0.25]],
  );

  assert.equal(res.wasDarkInverted, false);
  assert.equal(buf[0], 255); // watermark cleaned to white
  assert.equal(buf[4], 18);  // dark math ink preserved untouched
  assert.equal(buf[8], 255); // blue handwriting erased to white
  assert.equal(buf[(3 * 4 + 3) * 4], 215); // protected rect preserved verbatim

  // Structural annotation strip test: Watermark removed, Sig preserved
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([400, 400]);
  const wmAnnot = pdf.context.obj({ Type: PDFName.of('Annot'), Subtype: PDFName.of('Watermark'), Rect: [0, 0, 100, 100] });
  const sigAnnot = pdf.context.obj({ Type: PDFName.of('Annot'), Subtype: PDFName.of('Sig'), Rect: [0, 0, 50, 50] });
  page.node.set(PDFName.of('Annots'), pdf.context.obj([pdf.context.register(wmAnnot), pdf.context.register(sigAnnot)]));
  const bytes = await pdf.save();

  const stripped = await stripStructuralPdfWatermarks(bytes);
  assert.equal(stripped.removedCount, 1);
  const reloaded = await PDFDocument.load(stripped.bytes);
  const remainingAnnots = reloaded.getPage(0).node.lookup(PDFName.of('Annots'));
  assert.equal(remainingAnnots.size(), 1);
});

test('backend study tools APIs: formula-ocr, handout-latex, exam-generate + persistence + PPIO credit metering', async () => {
  const { db, bucket } = setupEnv();
  const pricing = pricePpioUsage('qwen/qwen3-vl-plus', { inputTokens: 1500, outputTokens: 250 });
  assert.ok(pricing && pricing.usd > 0);

  let lastTutorInput = null;
  const ctx = {
    db,
    bucket,
    owner: 'student-1',
    key: 'test-ppio-key',
    baseUrl: 'https://api.ppio.com/openai/v1',
    defaultModel: 'qwen/qwen3-vl-plus',
    siteUsagePricing: false,
    answer: async (input) => {
      lastTutorInput = input;
      if (input.question === 'formula_ocr') {
        return {
          model: 'qwen/qwen3-vl-plus',
          usage: { inputTokens: 1500, outputTokens: 250, totalTokens: 1750 },
          answer: JSON.stringify({
            formulas: [{ id: 'f1', label: '二次求根公式', latex: 'x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}', display: true, uncertainty: [] }],
          }),
          processing: { requestedSpeed: 'auto', serviceTier: 'default', fallback: false, message: 'ok' },
        };
      }
      if (input.question === 'handout_latex') {
        return {
          model: 'qwen/qwen3-vl-plus',
          usage: { inputTokens: 3000, outputTokens: 1200, totalTokens: 4200 },
          answer: JSON.stringify({
            title: '线性代数特征值精编',
            course: '线性代数',
            language: 'zh',
            summary: '特征值与特征向量定义。',
            sections: [
              {
                heading: '特征值定义',
                sourcePages: [1],
                blocks: [
                  { kind: 'paragraph', text: '设 $A$ 为 $n$ 阶方阵，若存在非零向量 $x$ 满足：' },
                  { kind: 'math', latex: 'Ax = \\lambda x' },
                ],
              },
            ],
          }),
          processing: { requestedSpeed: 'auto', serviceTier: 'default', fallback: false, message: 'ok' },
        };
      }
      if (input.question === 'exam_generate') {
        return {
          model: 'qwen/qwen3-vl-plus',
          usage: { inputTokens: 5000, outputTokens: 2500, totalTokens: 7500 },
          answer: JSON.stringify({
            title: '线性代数期末模拟卷',
            course: '线性代数',
            paperCode: 'A',
            preset: 'cn_university',
            closedBook: true,
            showSealLine: true,
            durationMinutes: 120,
            totalPoints: 100,
            sections: [
              {
                title: '单项选择题',
                type: 'single',
                questions: [
                  {
                    id: 'q1',
                    type: 'single',
                    points: 40,
                    difficulty: 2,
                    stem: '若 $Ax=\\lambda x$ 且 $x\\ne 0$，则 $\\det(A-\\lambda I)$ 等于（ ）。',
                    options: ['A. 0', 'B. 1', 'C. -1', 'D. \\lambda'],
                    answer: 'A',
                    explanation: '由齐次线性方程组有非零解充要条件得系数行列式为 0。',
                    rubric: [{ step: '选 A', points: 40 }],
                    sourcePages: [1],
                    sourceDocName: 'LA_Ch4.pdf',
                  },
                ],
              },
              {
                title: '计算题',
                type: 'calculation',
                questions: [
                  {
                    id: 'q2',
                    type: 'calculation',
                    points: 60,
                    difficulty: 3,
                    stem: '求矩阵 $A=\\begin{pmatrix}2&0\\\\0&3\\end{pmatrix}$ 的全部特征值。',
                    answer: '$\\lambda_1=2, \\lambda_2=3$',
                    explanation: '对角矩阵特征值即主对角元。',
                    rubric: [{ step: '写出特征多项式并求解', points: 60 }],
                    sourcePages: [2],
                  },
                ],
              },
            ],
          }),
          processing: { requestedSpeed: 'auto', serviceTier: 'default', fallback: false, message: 'ok' },
        };
      }
      throw new Error('unexpected call');
    },
  };

  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

  // 1. Formula OCR
  const ocrRes = await handleStudy(
    new Request('https://pw.test/api/study/tools/formula-ocr', {
      method: 'POST',
      body: JSON.stringify({ requestId: crypto.randomUUID(), image: tinyPng, maxCredits: 0.5 }),
    }),
    ['tools', 'formula-ocr'],
    ctx,
  );
  assert.equal(ocrRes.status, 200);
  const ocrData = await ocrRes.json();
  assert.equal(ocrData.data.formulas[0].latex, 'x=\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}');
  assert.equal(lastTutorInput.modelTask.allowImage, true);
  assert.equal(lastTutorInput.image, tinyPng);
  assert.ok(ocrData.receipt.creditsCharged > 0 && ocrData.receipt.creditsCharged <= 0.5);

  // 2. Handout LaTeX Reconstruction
  const handoutRes = await handleStudy(
    new Request('https://pw.test/api/study/tools/handout-latex', {
      method: 'POST',
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        title: '线性代数特征值精编',
        course: '线性代数',
        language: 'zh',
        pages: [{ page: 1, text: '特征值定义 Ax = lambda x', imageDataUrl: tinyPng }],
        maxCredits: 4,
      }),
    }),
    ['tools', 'handout-latex'],
    ctx,
  );
  assert.equal(handoutRes.status, 200);
  const handoutData = await handoutRes.json();
  assert.ok(handoutData.data.tex.includes('Ax = \\lambda x'));

  // 3. Smart Exam Generate + Snapshot Persistence + Free Reload
  const examRes = await handleStudy(
    new Request('https://pw.test/api/study/tools/exam-generate', {
      method: 'POST',
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        course: '线性代数',
        title: '线性代数期末模拟卷',
        totalPoints: 100,
        counts: { single: 1, blank: 0, calculation: 1, short: 0, proof: 0 },
        pages: [
          { docName: 'LA_Ch4.pdf', page: 1, text: 'Ax=lambda x, det(A-lambda I)=0' },
          { docName: 'LA_Ch4.pdf', page: 2, text: '对角矩阵特征值即主对角元' },
        ],
        maxCredits: 4,
      }),
    }),
    ['tools', 'exam-generate'],
    ctx,
  );
  assert.equal(examRes.status, 200);
  const examData = await examRes.json();
  assert.equal(examData.exam.totalPoints, 100);
  assert.ok(examData.exam.texBlank.includes('线性代数期末模拟卷'));
  assert.ok(!examData.exam.texBlank.includes('对角矩阵特征值即主对角元'));
  assert.ok(examData.exam.texSolution.includes('对角矩阵特征值即主对角元'));

  const listRes = await handleStudy(new Request('https://pw.test/api/study/tools/exams?course=%E7%BA%BF%E6%80%A7%E4%BB%A3%E6%95%B0'), ['tools', 'exams'], ctx);
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.exams.length, 1);

  const getRes = await handleStudy(new Request(`https://pw.test/api/study/tools/exams/${examData.exam.id}`), ['tools', 'exams', examData.exam.id], ctx);
  assert.equal(getRes.status, 200);
  assert.equal((await getRes.json()).exam.id, examData.exam.id);

  // Check ledger displays clean Chinese tool labels
  const accRes = await handleStudy(new Request('https://pw.test/api/study/account'), ['account'], ctx);
  const accData = await accRes.json();
  const labels = accData.ledger.map((row) => row.label);
  assert.ok(labels.includes('公式提取'));
  assert.ok(labels.includes('讲义标准 LaTeX 净化'));
  assert.ok(labels.includes('智能资料组卷'));
});

test('parseRelaxedLatexJson repairs unescaped LaTeX backslashes without corrupting valid JSON or math braces', () => {
  // Single-escaped LaTeX commands (\frac, \bar, \begin, \text, \right, \nabla, \alpha, \epsilon, \, , \{) + raw newline + trailing comma
  const messy = [
    '```json',
    '{',
    '  "latex": "A_i(r)=\\frac{r_i-\\bar{r}}{s(r)+\\epsilon} + \\alpha \\left( \\nabla f \\right) + \\text{ok}\\,dx + \\{a_{i,}\\}",',
    '  "doubleEscaped": "\\\\frac{1}{2} + \\\\bar{x}",',
    '  "prose": "first line\\nother line',
    'second raw line",',
    '  "items": ["\\begin{pmatrix}1\\\\2\\end{pmatrix}",],',
    '}',
    '```',
  ].join('\n');

  const parsed = parseRelaxedLatexJson(messy);
  assert.equal(
    parsed.latex,
    'A_i(r)=\\frac{r_i-\\bar{r}}{s(r)+\\epsilon} + \\alpha \\left( \\nabla f \\right) + \\text{ok}\\,dx + \\{a_{i,}\\}',
  );
  assert.equal(parsed.doubleEscaped, '\\frac{1}{2} + \\bar{x}');
  assert.equal(parsed.prose, 'first line\nother line\nsecond raw line');
  assert.deepEqual(parsed.items, ['\\begin{pmatrix}1\\2\\end{pmatrix}']);

  // Silently valid JSON with \frac / \bar / \text (otherwise corrupted to \f / \b / \t control chars by raw JSON.parse)
  const silentControlTrap = '{"latex":"\\frac{1}{2} + \\bar{x} + \\text{Hz} + \\rho"}';
  const safeParsed = parseRelaxedLatexJson(silentControlTrap);
  assert.equal(safeParsed.latex, '\\frac{1}{2} + \\bar{x} + \\text{Hz} + \\rho');
});

test('examPaperSchema accepts blankLines=0, null optional fields, and string/float points cleanly', () => {
  const parsed = examPaperSchema.parse({
    title: '概率论测试卷',
    subtitle: null,
    course: null,
    term: null,
    paperCode: null,
    preset: null,
    sections: [
      {
        title: '单项选择题',
        type: 'single',
        instructions: null,
        questions: [
          {
            id: null,
            type: 'single',
            points: '25',
            difficulty: null,
            stem: '方差性质测试',
            options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'],
            answer: 'A',
            explanation: '由定义得。',
            rubric: null,
            sourcePages: [1],
            sourceDocName: null,
            blankLines: 0,
          },
        ],
      },
      {
        title: '计算题',
        type: 'calculation',
        questions: [
          {
            id: 'q2',
            type: 'calculation',
            points: 75,
            stem: '求方差',
            options: null,
            answer: '1',
            explanation: '计算过程。',
            blankLines: 0,
          },
        ],
      },
    ],
  });
  const normalized = normalizeExamPaper(parsed, 100);
  assert.equal(normalized.sections[0].questions[0].blankLines, 0);
  assert.equal(normalized.sections[1].questions[0].blankLines, 7);
  assert.equal(sumExamPoints(normalized), 100);
});

test('tutor customBase sends json_object + enable_thinking=false + /no_think for Qwen tasks and falls back step-by-step on HTTP 400', async () => {
  const sentPayloads = [];
  const mockFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    sentPayloads.push(body);
    if (sentPayloads.length <= 2) {
      return new Response(JSON.stringify({ error: 'unsupported parameter' }), { status: 400 });
    }
    return Response.json({
      model: 'qwen/qwen3-vl-plus',
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
    });
  };

  const result = await answerSelectionWithMetadata(
    {
      question: 'handout_latex',
      history: [],
      memories: [],
      key: 'test-key',
      baseUrl: 'https://api.ppio.com/openai/v1',
      model: 'qwen/qwen3-vl-plus',
      modelTask: {
        instructions: 'return json',
        input: 'hello',
        tokenBudget: 1000,
        timeoutMs: 10000,
        jsonMode: true,
        disableThinking: true,
      },
    },
    mockFetch,
  );

  assert.equal(sentPayloads.length, 3);
  assert.ok(sentPayloads[0].messages[0].content.endsWith('/no_think'));
  assert.deepEqual(sentPayloads[0].response_format, { type: 'json_object' });
  assert.equal(sentPayloads[0].enable_thinking, false);
  // Step 2 keeps json_object while dropping enable_thinking
  assert.deepEqual(sentPayloads[1].response_format, { type: 'json_object' });
  assert.equal(sentPayloads[1].enable_thinking, undefined);
  // Step 3 falls back to plain basePayload
  assert.equal(sentPayloads[2].response_format, undefined);
  assert.equal(sentPayloads[2].enable_thinking, undefined);
  assert.equal(result.answer, '{"ok":true}');
});

test('cloud latex-compile compiles trusted templates via VPS HTTP endpoint with Bearer auth, caches PDF in R2, blocks raw .tex', async () => {
  const { db } = setupEnv();
  const r2Store = new Map();
  const bucket = {
    async get(key) {
      const val = r2Store.get(key);
      if (!val) return null;
      return {
        arrayBuffer: async () => val.buffer.slice(val.byteOffset, val.byteOffset + val.byteLength),
      };
    },
    async head(key) {
      return r2Store.has(key) ? { size: r2Store.get(key).byteLength } : null;
    },
    async put(key, value) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      r2Store.set(key, new Uint8Array(bytes));
    },
    async delete(key) {
      r2Store.delete(key);
    },
  };

  const fakePdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
  let compilerCalls = 0;
  let lastCompiledTex = '';
  let lastAuthHeader = '';
  let lastEndpoint = '';
  const mockCompilerFetch = async (url, init) => {
    compilerCalls += 1;
    lastEndpoint = String(url);
    lastAuthHeader = init.headers?.Authorization ?? '';
    const body = JSON.parse(init.body);
    lastCompiledTex = body.tex;
    return new Response(fakePdf, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'X-Compile-Ms': '840',
        'X-Compile-Passes': '2',
      },
    });
  };

  const ctx = {
    db,
    bucket,
    owner: 'student-latex',
    env: {
      LATEX_COMPILER_URL: 'https://latex.example.com',
      LATEX_COMPILER_SECRET: 'super-secret-token',
    },
    latexCompilerFetch: mockCompilerFetch,
    answer: async () => { throw new Error('should not call tutor'); },
  };

  // Status reports available
  const statusRes = await handleStudy(
    new Request('https://pw.test/api/study/tools/latex-compile/status'),
    ['tools', 'latex-compile', 'status'],
    ctx,
  );
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.equal(statusJson.available, true);
  assert.equal(statusJson.engine, 'xelatex');

  // Arbitrary raw .tex payload is rejected by discriminated union schema
  const rawTexRes = await handleStudy(
    new Request('https://pw.test/api/study/tools/latex-compile', {
      method: 'POST',
      body: JSON.stringify({ kind: 'raw', tex: '\\write18{id}' }),
    }),
    ['tools', 'latex-compile'],
    ctx,
  );
  assert.equal(rawTexRes.status, 400);

  const handoutPayload = {
    kind: 'handout',
    doc: {
      title: '信号与系统核心讲义',
      course: '信号与系统',
      language: 'zh',
      summary: '傅里叶变换定义。',
      sections: [
        {
          heading: '连续时间傅里叶变换',
          sourcePages: [1],
          blocks: [{ kind: 'math', latex: 'X(j\\omega)=\\int_{-\\infty}^{\\infty} x(t)e^{-j\\omega t}\\,dt' }],
        },
      ],
    },
  };

  // 1st compile: Cache MISS -> invokes VPS endpoint with Bearer secret -> populates R2
  const missRes = await handleStudy(
    new Request('https://pw.test/api/study/tools/latex-compile', {
      method: 'POST',
      body: JSON.stringify(handoutPayload),
    }),
    ['tools', 'latex-compile'],
    ctx,
  );
  assert.equal(missRes.status, 200);
  assert.equal(missRes.headers.get('Content-Type'), 'application/pdf');
  assert.equal(missRes.headers.get('X-Latex-Cache'), 'MISS');
  assert.equal(missRes.headers.get('X-Compile-Ms'), '840');
  assert.equal(compilerCalls, 1);
  assert.equal(lastEndpoint, 'https://latex.example.com/compile');
  assert.equal(lastAuthHeader, 'Bearer super-secret-token');
  assert.ok(lastCompiledTex.includes('\\documentclass[11pt,a4paper]{ctexart}'));
  const missBytes = new Uint8Array(await missRes.arrayBuffer());
  assert.equal(new TextDecoder().decode(missBytes.subarray(0, 5)), '%PDF-');

  // 2nd identical compile: Cache HIT -> 0 VPS calls!
  const hitRes = await handleStudy(
    new Request('https://pw.test/api/study/tools/latex-compile', {
      method: 'POST',
      body: JSON.stringify(handoutPayload),
    }),
    ['tools', 'latex-compile'],
    ctx,
  );
  assert.equal(hitRes.status, 200);
  assert.equal(hitRes.headers.get('X-Latex-Cache'), 'HIT');
  assert.equal(compilerCalls, 1);

  // Unconfigured endpoint returns clean 503 with code
  const unavailRes = await handleStudy(
    new Request('https://pw.test/api/study/tools/latex-compile', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'handout',
        doc: { ...handoutPayload.doc, title: '另一份未缓存讲义' },
      }),
    }),
    ['tools', 'latex-compile'],
    { ...ctx, env: {} },
  );
  assert.equal(unavailRes.status, 503);
  assert.equal((await unavailRes.json()).code, 'latex_cloud_unavailable');
});

function examFixture() {
  const {db,bucket,sql}=setupEnv();
  const question={type:'short',stem:'Define rank',answer:'Dimension',explanation:'Dimension of image',points:40,
    sourceDocName:'A.pdf',sourcePages:[1],rubric:[{step:'Definition',points:10},{step:'Image',points:30}]};
  const paper={title:'Exam',sections:[{title:'Definitions',type:'short',questions:[question]}]};
  let calls=0;
  const ctx={owner:'alice',db,bucket,key:'key',baseUrl:'https://api.ppio.com/openai/v1',defaultModel:'qwen/qwen3-vl-plus',
    answer:async()=>{calls++;return {model:'qwen/qwen3-vl-plus',usage:{inputTokens:5000,outputTokens:2500,totalTokens:7500},answer:JSON.stringify(paper)}}};
  const body={requestId:crypto.randomUUID(),title:'Exam',course:'Algebra',totalPoints:80,maxCredits:4,
    counts:{single:0,short:1,calculation:0,blank:0,proof:0},pages:[{docName:'A.pdf',page:1,text:'Rank'}]};
  const post=(input=body,tool='exam-generate')=>handleStudy(new Request('https://pw.test/api/study/tools/'+tool,
    {method:'POST',body:JSON.stringify(input)}),['tools',tool],ctx);
  return {post,sql,question,paper,body,calls:()=>calls};
}

test('exam response replay includes the same exam and receipt, changed paper conflicts',async()=>{
  const {post,body,calls,sql}=examFixture();
  const first=await (await post()).json();
  assert.ok(first.exam && first.receipt.creditsCharged>0);
  assert.deepEqual(await (await post()).json(),first);
  assert.equal((await post({...body,paperCode:'B'})).status,409);
  assert.equal(calls(),1);
  assert.equal(sql.prepare('SELECT count(*) n FROM model_credit_expenses').get().n,1);
});

test('question points and rubric points stay aligned under rescaling',()=>{
  const {paper,question}=examFixture();
  paper.sections[0].questions.push({...question,points:60});
  const questions=normalizeExamPaper(examPaperSchema.parse(paper),80).sections[0].questions;
  assert.deepEqual(questions.map(q=>q.points),[32,48]);
  assert.deepEqual(questions.map(q=>q.rubric.reduce((n,r)=>n+r.points,0)),[32,48]);
});

test('fabricated doc/page pairs or mismatched question types never settle',async()=>{
  for (const patch of [{sourcePages:[2]},{sourceDocName:'B.pdf'},{sourcePages:[]},{type:'proof'}]){
    const {post,sql,question}=examFixture();
    Object.assign(question,patch);
    assert.equal((await post()).status,502);
    assert.equal(sql.prepare('SELECT count(*) n FROM study_exam_papers').get().n,0);
    assert.equal(sql.prepare('SELECT count(*) n FROM model_credit_expenses').get().n,0);
    assert.equal(sql.prepare('SELECT reserved_milli FROM credit_requests').get().reserved_milli,0);
  }
});

test('invalid OCR model cannot leave a 0.5 credit hold',async()=>{
  const {post,sql,calls}=examFixture();
  const res=await post({requestId:crypto.randomUUID(),image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',model:'bad model!',maxCredits:0.5},'formula-ocr');
  assert.ok(res.status>=400);
  assert.equal(calls(),0);
  assert.equal(sql.prepare('SELECT coalesce(sum(reserved_milli),0) held FROM credit_requests').get().held,0);
});

test('coverage includes only usable pages and explicitly flags truncated text', async()=>{
  const {examCoverage}=await import('../lib/study-tools-contract.ts');
  const pages=Array.from({length:20},(_,i)=>({docName:'DSP',page:i+1,text:'text '.repeat(350)}));
  const result=examCoverage([...pages,{page:21,text:' '},{page:22,text:'',imageDataUrl:'image'}]);
  assert.ok(result.text.length<=18000);
  assert.equal(result.omitted,1);
  assert.ok(result.included[0].truncated);
  assert.ok(result.text.includes('P.20'));
  assert.equal(result.included.at(-1).page,22);
  assert.deepEqual(result.images,['image']);
});

test('a second question outside the supplied pages rejects the entire paper before billing',async()=>{
  const {post,sql,paper,question,body}=examFixture();
  body.counts.short=2;
  paper.sections[0].questions.push({...question,stem:'Compute rank',sourceDocName:undefined,sourcePages:[2]});
  const res=await post();
  assert.equal(res.status,502);
  assert.match((await res.json()).error,/页码/);
  assert.equal(sql.prepare('SELECT count(*) n FROM study_exam_papers').get().n,0);
  assert.equal(sql.prepare('SELECT count(*) n FROM model_credit_expenses').get().n,0);
  assert.equal(sql.prepare('SELECT reserved_milli FROM credit_requests').get().reserved_milli,0);
  body.requestId=crypto.randomUUID();
  body.pages.push({docName:'A.pdf',page:2,text:'Compute rank by reduction'});
  const valid=await post();
  assert.equal(valid.status,200);
  assert.equal((await valid.json()).exam.questionCount,2);
  assert.equal(sql.prepare('SELECT count(*) n FROM model_credit_expenses').get().n,1);
});
