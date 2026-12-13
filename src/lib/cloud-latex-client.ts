import type { ExamPaper, StandardHandoutDoc } from './study-tools-contract';
import { triggerBlobDownload } from './academic-pdf-builder';

export type CloudLatexCompilePayload =
  | { kind: 'handout'; doc: StandardHandoutDoc }
  | { kind: 'exam'; examId: string; mode: 'blank' | 'solution' }
  | { kind: 'exam_doc'; paper: ExamPaper; mode: 'blank' | 'solution' };

export type CloudLatexDownloadResult = {
  cache: 'HIT' | 'MISS' | null;
  compileMs: number | null;
  passes: number | null;
  bytes: number;
  filename: string;
};

function parseFilenameFromDisposition(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      /* fallback */
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(disposition);
  return plainMatch ? plainMatch[1].trim() : fallback;
}

/**
 * Calls `/api/study/tools/latex-compile` (Cloudflare Container XeLaTeX + R2 content-hash cache)
 * and triggers a browser PDF download for the compiled vector PDF.
 */
export async function downloadCloudXelatexPdf(
  payload: CloudLatexCompilePayload,
  fallbackFilename: string,
): Promise<CloudLatexDownloadResult> {
  const res = await fetch('/api/study/tools/latex-compile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errBody?.error || `云端 XeLaTeX 编译失败（HTTP ${res.status}），可先使用本地即时 PDF 导出。`);
  }

  const blob = await res.blob();
  if (blob.size < 32) {
    throw new Error('云端返回的 PDF 内容为空，请重试。');
  }

  const filename = parseFilenameFromDisposition(res.headers.get('Content-Disposition'), fallbackFilename);
  triggerBlobDownload(blob, filename, 'application/pdf');

  const cacheHeader = res.headers.get('X-Latex-Cache');
  const msHeader = Number(res.headers.get('X-Compile-Ms'));
  const passesHeader = Number(res.headers.get('X-Compile-Passes'));

  return {
    cache: cacheHeader === 'HIT' || cacheHeader === 'MISS' ? cacheHeader : null,
    compileMs: Number.isFinite(msHeader) && msHeader > 0 ? msHeader : null,
    passes: Number.isFinite(passesHeader) && passesHeader > 0 ? passesHeader : null,
    bytes: blob.size,
    filename,
  };
}
