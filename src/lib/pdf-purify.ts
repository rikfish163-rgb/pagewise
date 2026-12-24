import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { withChunkReload } from './chunk-reload.ts';

export type ProtectedRect = [x: number, y: number, w: number, h: number];

export type PdfPurifyOptions = {
  /** Strip structural PDF annotations (/Annots) like Watermark, Stamp, Ink, FreeText (never touches /Sig). */
  stripStructuralWatermarks: boolean;
  /** Adaptive pixel-level diagonal/background watermark and scan shadow suppression. */
  removePixelWatermarks: boolean;
  /** Strength 1..100 for light-gray/colored watermark suppression (default 62). */
  watermarkStrength: number;
  /** Automatically invert dark-background slides to crisp white ink-saving paper. */
  invertDarkSlides: boolean;
  /** Remove colored handwritten pen ink (blue/red/green) while preserving dark printed text & formulas. */
  removeHandwriting: boolean;
  /** Preserve colorful charts/photos when inverting dark slides. */
  protectColorCharts: boolean;
  /** Multi-page handout imposition layout. */
  layout: '1up' | '2up' | '4up';
  /** Render DPI for purified raster output (150-240 recommended). */
  dpi: number;
  /** Optional 1-based page numbers to process; empty means all pages. */
  pageNumbers?: number[];
  /** Per-page normalized [x, y, w, h] areas preserved 100% verbatim from the original render. */
  protectedRectsByPage?: Record<number, ProtectedRect[]>;
};

export const DEFAULT_PURIFY_OPTIONS: PdfPurifyOptions = {
  stripStructuralWatermarks: true,
  removePixelWatermarks: true,
  watermarkStrength: 62,
  invertDarkSlides: true,
  removeHandwriting: false,
  protectColorCharts: true,
  layout: '1up',
  dpi: 180,
};

export type PurifyStats = {
  totalPages: number;
  processedPages: number;
  strippedAnnotations: number;
  invertedDarkPages: number;
  cleanedWatermarkPages: number;
  outputPages: number;
};

const REMOVABLE_ANNOT_SUBTYPES = new Set(['Watermark', 'Stamp', 'Ink', 'FreeText', 'Highlight', 'Underline', 'Squiggly', 'StrikeOut']);

/**
 * Stage 1 (Structural): Removes watermark/stamp/ink annotations in PDF object graph while
 * strictly preserving digital signatures (/Sig), links, and vector text streams.
 */
export async function stripStructuralPdfWatermarks(
  pdfBytes: Uint8Array,
): Promise<{ bytes: Uint8Array; removedCount: number }> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  let removedCount = 0;

  for (const page of doc.getPages()) {
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const ref = annots.get(i);
      const annot = doc.context.lookup(ref);
      if (!(annot instanceof PDFDict)) continue;
      const subtype = annot.get(PDFName.of('Subtype'));
      const subtypeName = subtype instanceof PDFName ? subtype.decodeText() : '';
      if (subtypeName === 'Sig' || subtypeName === 'Widget') continue;
      if (REMOVABLE_ANNOT_SUBTYPES.has(subtypeName)) {
        annots.remove(i);
        removedCount += 1;
      }
    }
  }

  // Turn off explicit Watermark OCG layers if present
  const ocProps = doc.catalog.lookup(PDFName.of('OCProperties'));
  if (ocProps instanceof PDFDict) {
    const ocgs = ocProps.lookup(PDFName.of('OCGs'));
    const defaultCfg = ocProps.lookup(PDFName.of('D'));
    if (ocgs instanceof PDFArray && defaultCfg instanceof PDFDict) {
      const offArr = defaultCfg.lookup(PDFName.of('OFF')) instanceof PDFArray
        ? (defaultCfg.lookup(PDFName.of('OFF')) as PDFArray)
        : doc.context.obj([]);
      for (let i = 0; i < ocgs.size(); i++) {
        const ref = ocgs.get(i);
        const ocg = doc.context.lookup(ref);
        if (!(ocg instanceof PDFDict)) continue;
        const nameObj = ocg.get(PDFName.of('Name'));
        const label = nameObj ? String(nameObj).toLowerCase() : '';
        if (label.includes('watermark') || label.includes('水印') || label.includes('background') || label.includes('底纹')) {
          offArr.push(ref);
          removedCount += 1;
        }
      }
      if (offArr.size() > 0) {
        defaultCfg.set(PDFName.of('OFF'), offArr);
      }
    }
  }

  const out = await doc.save();
  return { bytes: out, removedCount };
}

function rgbToHsv(r: number, g: number, b: number): [h: number, s: number, v: number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return [h, s, max];
}

/**
 * Pure deterministic pixel-level purification kernel (runs in browser Canvas and Node unit tests!).
 * - Detects dark-background slides and inverts them cleanly while protecting color figures.
 * - Suppresses light-gray/tinted diagonal watermarks and scanner background haze without breaking dark math strokes.
 * - Optionally filters colored handwriting ink (blue/red/green pen).
 * - Preserves user-specified protectedRects 100% verbatim.
 */
export function purifyImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: Pick<
    PdfPurifyOptions,
    'removePixelWatermarks' | 'watermarkStrength' | 'invertDarkSlides' | 'removeHandwriting' | 'protectColorCharts'
  >,
  protectedRects: ProtectedRect[] = [],
): { wasDarkInverted: boolean; cleanedPixels: number } {
  const pixelCount = width * height;
  if (pixelCount <= 0) return { wasDarkInverted: false, cleanedPixels: 0 };

  // Snapshot original pixels only if protected regions are defined.
  const originalSnapshot = protectedRects.length > 0 ? new Uint8ClampedArray(data) : null;

  // 1. Estimate median/background luminance via uniform stride sampling.
  const stride = Math.max(1, Math.floor(pixelCount / 4096));
  const hist = new Uint32Array(256);
  let sampled = 0;
  for (let p = 0; p < pixelCount; p += stride) {
    const idx = p * 4;
    const lum = Math.round(0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2]);
    hist[lum] += 1;
    sampled += 1;
  }
  let acc = 0;
  let medianLum = 255;
  const half = sampled * 0.5;
  for (let l = 0; l < 256; l++) {
    acc += hist[l];
    if (acc >= half) {
      medianLum = l;
      break;
    }
  }

  let wasDarkInverted = false;
  if (options.invertDarkSlides && medianLum < 110) {
    wasDarkInverted = true;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const [, sat, val] = rgbToHsv(r, g, b);
      // Preserve vivid mid-bright color diagrams/photos if protectColorCharts is active.
      if (options.protectColorCharts && sat > 0.45 && val > 0.35 && val < 0.92) {
        continue;
      }
      data[i] = 255 - r;
      data[i + 1] = 255 - g;
      data[i + 2] = 255 - b;
    }
  }

  let cleanedPixels = 0;
  const strength = Math.max(0, Math.min(100, options.watermarkStrength));
  // Lower threshold = more aggressive watermark removal, while hard floor protects dark math strokes (< 138).
  const grayCutoff = Math.round(238 - strength * 0.72); // strength 62 -> ~193, strength 100 -> 166
  const tintedCutoff = Math.round(212 - strength * 0.52); // strength 62 -> ~180

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const [h, s, v] = rgbToHsv(r, g, b);

    if (options.removeHandwriting) {
      // Target typical student blue/red/purple/green ballpoint or gel pen ink while sparing black/dark-gray print.
      const isColoredInk = s > 0.28 && v > 0.16 && (h < 45 || h > 165);
      if (isColoredInk) {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        cleanedPixels += 1;
        continue;
      }
    }

    if (options.removePixelWatermarks) {
      // Protect deep dark strokes (text, minus signs, fraction bars, subscripts)
      if (lum < 128 && s < 0.22) continue;

      const isLightGrayWatermark = s < 0.18 && lum >= grayCutoff;
      const isLightTintedWatermark = s >= 0.12 && s <= 0.65 && lum >= tintedCutoff && v >= 0.74;
      if (isLightGrayWatermark || isLightTintedWatermark) {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        cleanedPixels += 1;
      } else if (lum >= grayCutoff - 22 && s < 0.16) {
        // Soft shoulder lift prevents jagged aliasing halos around dark text strokes
        const t = (lum - (grayCutoff - 22)) / 22;
        const boost = Math.round(t * t * (255 - lum) * 0.65);
        data[i] = Math.min(255, r + boost);
        data[i + 1] = Math.min(255, g + boost);
        data[i + 2] = Math.min(255, b + boost);
      }
    }
  }

  // Restore protected regions verbatim
  if (originalSnapshot && protectedRects.length > 0) {
    for (const [rx, ry, rw, rh] of protectedRects) {
      const x0 = Math.max(0, Math.floor(rx * width));
      const y0 = Math.max(0, Math.floor(ry * height));
      const x1 = Math.min(width, Math.ceil((rx + rw) * width));
      const y1 = Math.min(height, Math.ceil((ry + rh) * height));
      for (let y = y0; y < y1; y++) {
        const rowStart = (y * width + x0) * 4;
        const rowEnd = (y * width + x1) * 4;
        data.set(originalSnapshot.subarray(rowStart, rowEnd), rowStart);
      }
    }
  }

  return { wasDarkInverted, cleanedPixels };
}

async function loadPdfJsDocument(pdfBytes: Uint8Array) {
  const pdfjs = await withChunkReload(() => import('pdfjs-dist'));
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({
    data: pdfBytes.slice(),
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
  });
  return task.promise;
}

export type PagePreviewPair = {
  pageNumber: number;
  originalDataUrl: string;
  purifiedDataUrl: string;
  wasDarkInverted: boolean;
  cleanedPixels: number;
};

/**
 * Generates a fast side-by-side before/after preview for a single PDF page in the browser.
 */
export async function renderPurifyPagePreview(
  pdfBytes: Uint8Array,
  pageNumber: number,
  options: PdfPurifyOptions,
): Promise<PagePreviewPair> {
  const prepared = options.stripStructuralWatermarks
    ? (await stripStructuralPdfWatermarks(pdfBytes)).bytes
    : pdfBytes;

  const origDoc = await loadPdfJsDocument(pdfBytes);
  const workDoc = options.stripStructuralWatermarks ? await loadPdfJsDocument(prepared) : origDoc;

  try {
    const safePage = Math.max(1, Math.min(origDoc.numPages, pageNumber));
    const scale = 110 / 72;

    const origPage = await origDoc.getPage(safePage);
    const origVp = origPage.getViewport({ scale });
    const origCanvas = document.createElement('canvas');
    origCanvas.width = Math.ceil(origVp.width);
    origCanvas.height = Math.ceil(origVp.height);
    const origCtx = origCanvas.getContext('2d')!;
    origCtx.fillStyle = '#ffffff';
    origCtx.fillRect(0, 0, origCanvas.width, origCanvas.height);
    await origPage.render({ canvasContext: origCtx, canvas: origCanvas, viewport: origVp }).promise;
    const originalDataUrl = origCanvas.toDataURL('image/jpeg', 0.88);

    const workPage = workDoc === origDoc ? origPage : await workDoc.getPage(safePage);
    const workVp = workPage.getViewport({ scale });
    const workCanvas = document.createElement('canvas');
    workCanvas.width = Math.ceil(workVp.width);
    workCanvas.height = Math.ceil(workVp.height);
    const workCtx = workCanvas.getContext('2d')!;
    workCtx.fillStyle = '#ffffff';
    workCtx.fillRect(0, 0, workCanvas.width, workCanvas.height);
    await workPage.render({ canvasContext: workCtx, canvas: workCanvas, viewport: workVp }).promise;

    const imgData = workCtx.getImageData(0, 0, workCanvas.width, workCanvas.height);
    const { wasDarkInverted, cleanedPixels } = purifyImageData(
      imgData.data,
      workCanvas.width,
      workCanvas.height,
      options,
      options.protectedRectsByPage?.[safePage] ?? [],
    );
    workCtx.putImageData(imgData, 0, 0);
    const purifiedDataUrl = workCanvas.toDataURL('image/jpeg', 0.9);

    origCanvas.width = 1;
    workCanvas.width = 1;
    return { pageNumber: safePage, originalDataUrl, purifiedDataUrl, wasDarkInverted, cleanedPixels };
  } finally {
    await origDoc.destroy();
    if (workDoc !== origDoc) await workDoc.destroy();
  }
}

/**
 * Runs the full client-side PDF watermark removal, ink-saver inversion, and 1/2/4-up imposition
 * pipeline, returning a downloadable PDF Uint8Array with zero server uploads.
 */
export async function purifyPdfLocally(
  pdfBytes: Uint8Array,
  options: PdfPurifyOptions,
  onProgress?: (current: number, total: number) => void,
): Promise<{ pdfBytes: Uint8Array; stats: PurifyStats }> {
  let workingBytes = pdfBytes;
  let strippedAnnotations = 0;

  if (options.stripStructuralWatermarks) {
    const stripped = await stripStructuralPdfWatermarks(pdfBytes);
    workingBytes = stripped.bytes;
    strippedAnnotations = stripped.removedCount;
  }

  const needsRaster = options.removePixelWatermarks || options.invertDarkSlides || options.removeHandwriting;
  const A4_W = 595.28;
  const A4_H = 841.89;

  // Fast vector path if user only wants structural cleanup + N-up imposition without pixel processing
  if (!needsRaster) {
    const srcPdf = await PDFDocument.load(workingBytes, { ignoreEncryption: true });
    const totalPages = srcPdf.getPageCount();
    const targetIndices = (options.pageNumbers?.length
      ? options.pageNumbers.filter((n) => n >= 1 && n <= totalPages).map((n) => n - 1)
      : Array.from({ length: totalPages }, (_, i) => i));

    const outPdf = await PDFDocument.create();
    const embedded = await outPdf.embedPages(targetIndices.map((idx) => srcPdf.getPage(idx)));
    const perSheet = options.layout === '4up' ? 4 : options.layout === '2up' ? 2 : 1;

    if (perSheet === 1) {
      for (const ep of embedded) {
        const p = outPdf.addPage([ep.width, ep.height]);
        p.drawPage(ep, { x: 0, y: 0, width: ep.width, height: ep.height });
      }
    } else {
      const cols = perSheet === 4 ? 2 : 1;
      const rows = 2;
      const margin = 20;
      const gap = 12;
      const cellW = (A4_W - margin * 2 - gap * (cols - 1)) / cols;
      const cellH = (A4_H - margin * 2 - gap * (rows - 1)) / rows;
      for (let i = 0; i < embedded.length; i += perSheet) {
        const sheet = outPdf.addPage([A4_W, A4_H]);
        for (let k = 0; k < perSheet && i + k < embedded.length; k++) {
          const ep = embedded[i + k];
          const col = k % cols;
          const row = Math.floor(k / cols);
          const s = Math.min(cellW / ep.width, cellH / ep.height);
          const dw = ep.width * s;
          const dh = ep.height * s;
          const x = margin + col * (cellW + gap) + (cellW - dw) / 2;
          const y = A4_H - margin - (row + 1) * cellH - row * gap + (cellH - dh) / 2;
          sheet.drawPage(ep, { x, y, width: dw, height: dh });
        }
      }
    }

    const bytes = await outPdf.save();
    return {
      pdfBytes: bytes,
      stats: {
        totalPages,
        processedPages: targetIndices.length,
        strippedAnnotations,
        invertedDarkPages: 0,
        cleanedWatermarkPages: 0,
        outputPages: outPdf.getPageCount(),
      },
    };
  }

  // Full raster purification path
  const pdfJsDoc = await loadPdfJsDocument(workingBytes);
  const totalPages = pdfJsDoc.numPages;
  const pageList = options.pageNumbers?.length
    ? options.pageNumbers.filter((n) => n >= 1 && n <= totalPages)
    : Array.from({ length: totalPages }, (_, i) => i + 1);

  const outPdf = await PDFDocument.create();
  const scale = Math.max(1.2, Math.min(3.5, options.dpi / 72));
  const perSheet = options.layout === '4up' ? 4 : options.layout === '2up' ? 2 : 1;
  let invertedDarkPages = 0;
  let cleanedWatermarkPages = 0;

  type SheetImage = { jpeg: Uint8Array; widthPt: number; heightPt: number };
  const batch: SheetImage[] = [];

  const flushBatch = async () => {
    if (batch.length === 0) return;
    if (perSheet === 1) {
      for (const item of batch) {
        const embedded = await outPdf.embedJpg(item.jpeg);
        const page = outPdf.addPage([item.widthPt, item.heightPt]);
        page.drawImage(embedded, { x: 0, y: 0, width: item.widthPt, height: item.heightPt });
      }
    } else {
      const cols = perSheet === 4 ? 2 : 1;
      const rows = 2;
      const margin = 18;
      const gap = 10;
      const cellW = (A4_W - margin * 2 - gap * (cols - 1)) / cols;
      const cellH = (A4_H - margin * 2 - gap * (rows - 1)) / rows;
      const sheet = outPdf.addPage([A4_W, A4_H]);
      for (let k = 0; k < batch.length; k++) {
        const item = batch[k];
        const embedded = await outPdf.embedJpg(item.jpeg);
        const col = k % cols;
        const row = Math.floor(k / cols);
        const s = Math.min(cellW / item.widthPt, cellH / item.heightPt);
        const dw = item.widthPt * s;
        const dh = item.heightPt * s;
        const x = margin + col * (cellW + gap) + (cellW - dw) / 2;
        const y = A4_H - margin - (row + 1) * cellH - row * gap + (cellH - dh) / 2;
        sheet.drawImage(embedded, { x, y, width: dw, height: dh });
      }
    }
    batch.length = 0;
  };

  try {
    for (let i = 0; i < pageList.length; i++) {
      const pageNum = pageList[i];
      onProgress?.(i + 1, pageList.length);
      const page = await pdfJsDoc.getPage(pageNum);
      const baseVp = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const res = purifyImageData(
        imgData.data,
        canvas.width,
        canvas.height,
        options,
        options.protectedRectsByPage?.[pageNum] ?? [],
      );
      if (res.wasDarkInverted) invertedDarkPages += 1;
      if (res.cleanedPixels > 200) cleanedWatermarkPages += 1;
      ctx.putImageData(imgData, 0, 0);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('页面编码失败'))), 'image/jpeg', 0.9);
      });
      const jpeg = new Uint8Array(await blob.arrayBuffer());
      canvas.width = 1;
      canvas.height = 1;

      batch.push({ jpeg, widthPt: baseVp.width, heightPt: baseVp.height });
      if (batch.length >= perSheet) {
        await flushBatch();
      }
    }
    await flushBatch();
  } finally {
    await pdfJsDoc.destroy();
  }

  const bytes = await outPdf.save();
  return {
    pdfBytes: bytes,
    stats: {
      totalPages,
      processedPages: pageList.length,
      strippedAnnotations,
      invertedDarkPages,
      cleanedWatermarkPages,
      outputPages: outPdf.getPageCount(),
    },
  };
}

export type ExtractedPdfPagePayload = {
  truncated?: boolean;
  page: number;
  text: string;
  imageDataUrl?: string;
};

/**
 * Extracts text and (optionally) watermark-purified JPEG images from selected PDF pages
 * in the browser so AI Handout LaTeX Reconstruction and Smart Exam Generation can directly
 * read uploaded course materials without requiring server-side indexing.
 */
export async function extractPdfPagesForAi(
  pdfBytes: Uint8Array,
  pageNumbers: number[],
  opts: {
    includeImages?: boolean;
    maxImages?: number;
    onlyImagesForSparseText?: boolean;
    purifyBeforeVision?: boolean;
    maxCharsPerPage?: number;
  } = {},
): Promise<{ totalPages: number; pages: ExtractedPdfPagePayload[] }> {
  const prepared = opts.purifyBeforeVision
    ? (await stripStructuralPdfWatermarks(pdfBytes)).bytes
    : pdfBytes;
  const pdfJsDoc = await loadPdfJsDocument(prepared);
  const totalPages = pdfJsDoc.numPages;
  const cleanPages = [...new Set(pageNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= totalPages))]
    .sort((a, b) => a - b)
    .slice(0, 24);
  const maxImages = opts.includeImages ? Math.min(opts.maxImages ?? 4, 6) : 0;
  const maxChars = opts.maxCharsPerPage ?? 2200;

  const results: ExtractedPdfPagePayload[] = [];
  let attachedImageCount = 0;
  try {
    for (let i = 0; i < cleanPages.length; i++) {
      const pageNum = cleanPages[i];
      const page = await pdfJsDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const fullText = textContent.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      const text = fullText.slice(0, maxChars);

      const shouldAttachImage =
        attachedImageCount < maxImages
        && (!opts.onlyImagesForSparseText || text.length < 300 || attachedImageCount === 0);

      let imageDataUrl: string | undefined;
      if (shouldAttachImage) {
        const vp = page.getViewport({ scale: 1.25 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(960, Math.ceil(vp.width));
        canvas.height = Math.min(1440, Math.ceil(vp.height * (canvas.width / vp.width)));
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const adjVp = page.getViewport({ scale: 1.25 * (canvas.width / vp.width) });
        await page.render({ canvasContext: ctx, canvas, viewport: adjVp }).promise;
        if (opts.purifyBeforeVision) {
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          purifyImageData(imgData.data, canvas.width, canvas.height, {
            removePixelWatermarks: true,
            watermarkStrength: 62,
            invertDarkSlides: true,
            removeHandwriting: false,
            protectColorCharts: true,
          });
          ctx.putImageData(imgData, 0, 0);
        }
        imageDataUrl = canvas.toDataURL('image/jpeg', 0.76);
        canvas.width = 1;
        canvas.height = 1;
        attachedImageCount += 1;
      }

      results.push({ page: pageNum, text, truncated: fullText.length > maxChars, ...(imageDataUrl ? { imageDataUrl } : {}) });
    }
  } finally {
    await pdfJsDoc.destroy();
  }

  return { totalPages, pages: results };
}

/**
 * Parses user page range strings like "1-6, 9, 12-15" into a sorted 1-based page array.
 */
export function parsePageRange(input: string, totalPages: number): number[] {
  const trimmed = input.trim();
  if (!trimmed) return Array.from({ length: Math.min(totalPages, 12) }, (_, i) => i + 1);
  const out = new Set<number>();
  for (const part of trimmed.split(/[,，\s]+/)) {
    if (!part) continue;
    const range = /^(\d+)\s*[-–~]\s*(\d+)$/.exec(part);
    if (range) {
      const a = Math.max(1, Math.min(totalPages, Number(range[1])));
      const b = Math.max(1, Math.min(totalPages, Number(range[2])));
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let p = lo; p <= hi; p++) out.add(p);
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && p <= totalPages) out.add(p);
    }
  }
  return [...out].sort((a, b) => a - b);
}
