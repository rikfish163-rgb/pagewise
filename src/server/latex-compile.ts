import { z } from 'zod';
import {
  examPaperSchema,
  normalizeExamPaper,
  standardHandoutSchema,
  type ExamPaper,
} from '../lib/study-tools-contract.ts';
import { generateExamLatex, generateHandoutLatex } from '../lib/latex-templates.ts';

export const LATEX_CLOUD_ENGINE = 'xelatex';
export const LATEX_CACHE_VERSION = 'v1-xelatex-ctex';
const MAX_TEX_BYTES = 300_000;
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const COMPILE_RATE_WINDOW_MS = 10 * 60 * 1000;
const COMPILE_RATE_LIMIT = 15;
const CONTAINER_POOL_SIZE = 2;

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });

export const latexCompileRequestSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('handout'),
    doc: standardHandoutSchema,
  }),
  z.object({
    kind: z.literal('exam'),
    examId: z.string().trim().min(1).max(120),
    mode: z.enum(['blank', 'solution']),
  }),
  z.object({
    kind: z.literal('exam_doc'),
    paper: examPaperSchema,
    mode: z.enum(['blank', 'solution']),
  }),
]);

export type LatexCompileBackend = {
  db: D1Database;
  bucket: R2Bucket;
  owner: string;
  latexCompiler?: DurableObjectNamespace;
  latexCompilerUrl?: string;
  latexCompilerSecret?: string;
  fetchImpl?: typeof fetch;
};

async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

function safeDownloadFilename(rawTitle: string, suffix: string): string {
  const cleaned = rawTitle
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${cleaned || 'Pagewise'}_${suffix}.pdf`;
}

function isValidPdfBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 32
    && bytes.byteLength <= MAX_PDF_BYTES
    && bytes[0] === 0x25 // %
    && bytes[1] === 0x50 // P
    && bytes[2] === 0x44 // D
    && bytes[3] === 0x46 // F
    && bytes[4] === 0x2d // -
  );
}

async function checkAndRecordCompileRate(db: D1Database, owner: string): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - COMPILE_RATE_WINDOW_MS;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS study_latex_compile_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
    )
    .run();
  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_study_latex_compile_owner_time ON study_latex_compile_events (owner, created_at)')
    .run();

  const row = await db
    .prepare('SELECT COUNT(*) AS cnt FROM study_latex_compile_events WHERE owner = ? AND created_at >= ?')
    .bind(owner, windowStart)
    .first<{ cnt: number }>();

  if ((row?.cnt ?? 0) >= COMPILE_RATE_LIMIT) {
    return false;
  }

  await db
    .prepare('INSERT INTO study_latex_compile_events (owner, created_at) VALUES (?, ?)')
    .bind(owner, now)
    .run();

  // Opportunistic cleanup of stale rate-limit rows older than 1 hour
  await db
    .prepare('DELETE FROM study_latex_compile_events WHERE created_at < ?')
    .bind(now - 60 * 60 * 1000)
    .run()
    .catch(() => {});

  return true;
}

export function isCloudLatexAvailable(ctx: Pick<LatexCompileBackend, 'latexCompiler' | 'latexCompilerUrl'>): boolean {
  return Boolean(ctx.latexCompiler || ctx.latexCompilerUrl?.trim());
}

export function handleLatexCompileStatus(
  ctx: Pick<LatexCompileBackend, 'latexCompiler' | 'latexCompilerUrl'>,
): Response {
  return json({
    ok: true,
    available: isCloudLatexAvailable(ctx),
    engine: LATEX_CLOUD_ENGINE,
    cacheVersion: LATEX_CACHE_VERSION,
  });
}

async function resolveTrustedLatexSource(
  body: z.infer<typeof latexCompileRequestSchema>,
  db: D1Database,
  owner: string,
): Promise<{ ok: true; tex: string; filename: string } | { ok: false; response: Response }> {
  if (body.kind === 'handout') {
    const tex = generateHandoutLatex(body.doc);
    return {
      ok: true,
      tex,
      filename: safeDownloadFilename(body.doc.title, 'XeLaTeX标准讲义'),
    };
  }

  if (body.kind === 'exam') {
    const row = await db
      .prepare('SELECT title, paper_json FROM study_exam_papers WHERE id = ? AND owner = ?')
      .bind(body.examId, owner)
      .first<{ title: string; paper_json: string }>();
    if (!row) {
      return { ok: false, response: json({ error: '找不到这份已保存的试卷快照。' }, 404) };
    }
    const rawPaper = JSON.parse(row.paper_json) as ExamPaper;
    const normalized = normalizeExamPaper(examPaperSchema.parse(rawPaper), rawPaper.totalPoints);
    const tex = generateExamLatex(normalized, body.mode);
    const suffix = body.mode === 'blank' ? `XeLaTeX模拟试卷_${normalized.paperCode}卷` : `XeLaTeX答案解析_${normalized.paperCode}卷`;
    return {
      ok: true,
      tex,
      filename: safeDownloadFilename(normalized.title || row.title, suffix),
    };
  }

  const normalized = normalizeExamPaper(body.paper, body.paper.totalPoints);
  const tex = generateExamLatex(normalized, body.mode);
  const suffix = body.mode === 'blank' ? `XeLaTeX模拟试卷_${normalized.paperCode}卷` : `XeLaTeX答案解析_${normalized.paperCode}卷`;
  return {
    ok: true,
    tex,
    filename: safeDownloadFilename(normalized.title, suffix),
  };
}

async function invokeCompilerService(
  ctx: LatexCompileBackend,
  tex: string,
  hashHex: string,
): Promise<{ pdfBytes: Uint8Array; compileMs?: string; passes?: string }> {
  const payload = JSON.stringify({ tex, passes: 2 });
  let res: Response;

  if (ctx.latexCompiler) {
    // Route across a small deterministic shard pool to reuse warm container instances while bounding concurrency
    const shard = parseInt(hashHex.slice(0, 2), 16) % CONTAINER_POOL_SIZE;
    const id = ctx.latexCompiler.idFromName(`latex-pool-${shard}`);
    const stub = ctx.latexCompiler.get(id);
    res = await stub.fetch('http://container/compile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
  } else if (ctx.latexCompilerUrl?.trim()) {
    const endpoint = `${ctx.latexCompilerUrl.trim().replace(/\/+$/, '')}/compile`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (ctx.latexCompilerSecret?.trim()) {
      headers.Authorization = `Bearer ${ctx.latexCompilerSecret.trim()}`;
    }
    const fetchFn = ctx.fetchImpl ?? fetch;
    res = await fetchFn(endpoint, {
      method: 'POST',
      headers,
      body: payload,
      signal: AbortSignal.timeout(45_000),
    });
  } else {
    throw Object.assign(new Error('云端 XeLaTeX 编译容器尚未启用，请使用本地即时 PDF 导出。'), {
      statusCode: 503,
      code: 'latex_cloud_unavailable',
    });
  }

  if (!res.ok) {
    const errPayload = (await res.json().catch(() => null)) as { error?: string } | null;
    const detail = errPayload?.error?.trim();
    throw Object.assign(
      new Error(
        res.status === 503
          ? '云端 XeLaTeX 编译队列繁忙，请稍候几秒重试，或先使用本地即时 PDF 导出。'
          : detail
            ? `云端 XeLaTeX 编译未通过：${detail}`
            : `云端 XeLaTeX 编译失败（HTTP ${res.status}），请重试或下载 .tex 源码。`,
      ),
      { statusCode: res.status === 422 ? 422 : 502 },
    );
  }

  const pdfBytes = new Uint8Array(await res.arrayBuffer());
  if (!isValidPdfBytes(pdfBytes)) {
    throw Object.assign(new Error('云端编译返回的 PDF 数据无效，请重试。'), { statusCode: 502 });
  }
  return {
    pdfBytes,
    compileMs: res.headers.get('X-Compile-Ms') ?? undefined,
    passes: res.headers.get('X-Compile-Passes') ?? undefined,
  };
}

export async function handleLatexCompile(request: Request, ctx: LatexCompileBackend): Promise<Response> {
  const parsedBody = latexCompileRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsedBody.success) {
    return json({ error: parsedBody.error.issues[0]?.message ?? 'LaTeX 编译参数无效。' }, 400);
  }

  const source = await resolveTrustedLatexSource(parsedBody.data, ctx.db, ctx.owner);
  if (!source.ok) return source.response;

  const texByteLength = new TextEncoder().encode(source.tex).byteLength;
  if (texByteLength > MAX_TEX_BYTES) {
    return json({ error: '待编译的 LaTeX 文档过大，请减少页码或题量后重试。' }, 413);
  }

  const hashHex = await sha256Hex(`${LATEX_CACHE_VERSION}\n${source.tex}`);
  const cacheKey = `latex-pdf/${LATEX_CACHE_VERSION}/${hashHex}.pdf`;

  // 1. Check content-addressed R2 cache first (0 compute cost, instant return, unlimited re-downloads)
  const cached = await ctx.bucket.get(cacheKey);
  if (cached) {
    const cachedBytes = new Uint8Array(await cached.arrayBuffer());
    if (isValidPdfBytes(cachedBytes)) {
      return new Response(cachedBytes as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Length': String(cachedBytes.byteLength),
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(source.filename)}`,
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
          'X-Latex-Engine': LATEX_CLOUD_ENGINE,
          'X-Latex-Cache': 'HIT',
          'X-Latex-Hash': hashHex.slice(0, 16),
        },
      });
    }
  }

  if (!isCloudLatexAvailable(ctx)) {
    return json(
      {
        error: '云端 XeLaTeX 编译容器尚未启用，请使用本地即时 PDF 导出或下载 .tex 源码。',
        code: 'latex_cloud_unavailable',
      },
      503,
    );
  }

  // 2. Enforce per-owner sliding-window rate limit only on cache misses
  const allowed = await checkAndRecordCompileRate(ctx.db, ctx.owner);
  if (!allowed) {
    return json({ error: '云端 XeLaTeX 编译过于频繁（每 10 分钟限 15 次新编译），请稍后再试或使用本地即时 PDF。' }, 429);
  }

  // 3. Compile inside isolated Cloudflare Container & populate R2 cache
  try {
    const { pdfBytes, compileMs, passes } = await invokeCompilerService(ctx, source.tex, hashHex);
    await ctx.bucket
      .put(cacheKey, pdfBytes, {
        httpMetadata: { contentType: 'application/pdf' },
        customMetadata: {
          engine: LATEX_CLOUD_ENGINE,
          cacheVersion: LATEX_CACHE_VERSION,
        },
      })
      .catch(() => {});

    return new Response(pdfBytes as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdfBytes.byteLength),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(source.filename)}`,
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'X-Latex-Engine': LATEX_CLOUD_ENGINE,
        'X-Latex-Cache': 'MISS',
        'X-Latex-Hash': hashHex.slice(0, 16),
        ...(compileMs ? { 'X-Compile-Ms': compileMs } : {}),
        ...(passes ? { 'X-Compile-Passes': passes } : {}),
      },
    });
  } catch (err) {
    const status =
      typeof err === 'object' && err !== null && 'statusCode' in err && typeof err.statusCode === 'number'
        ? err.statusCode
        : 502;
    const code =
      typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
        ? err.code
        : undefined;
    const message = err instanceof Error ? err.message : '云端 XeLaTeX 编译失败，请重试。';
    return json({ error: message, ...(code ? { code } : {}) }, status);
  }
}
