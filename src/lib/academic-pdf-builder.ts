import { PDFDocument } from 'pdf-lib';
import { renderLatexToSvg } from './formula-render.ts';
import {
  stripExamAnswers,
  type ExamPaper,
  type ExamQuestion,
  type HandoutBlock,
  type StandardHandoutDoc,
} from './study-tools-contract.ts';

// Standard ISO A4 dimensions in points (72 pt/in) and 200 DPI pixels for print-sharp PDF export.
const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const RENDER_SCALE = 200 / 72; // ~2.778x -> 1654 x 2339 px
const PAGE_W = Math.round(A4_WIDTH_PT * RENDER_SCALE);
const PAGE_H = Math.round(A4_HEIGHT_PT * RENDER_SCALE);

const SERIF_FONT =
  '"Noto Serif SC", "Songti SC", "SimSun", "STSong", "Noto Serif CJK SC", Georgia, "Times New Roman", serif';
const SANS_FONT =
  '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, -apple-system, sans-serif';

const CN_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

type InlineSegment =
  | { kind: 'text'; text: string }
  | { kind: 'math'; latex: string; display: boolean };

function tokenizeMathAndText(input: string): InlineSegment[] {
  const regex = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$\\])+\$)/g;
  const parts = input.split(regex);
  const out: InlineSegment[] = [];
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (!seg) continue;
    if (i % 2 === 1) {
      const display = seg.startsWith('$$') || seg.startsWith('\\[');
      const latex = seg.startsWith('$$')
        ? seg.slice(2, -2).trim()
        : seg.startsWith('\\[') || seg.startsWith('\\(')
          ? seg.slice(2, -2).trim()
          : seg.slice(1, -1).trim();
      if (latex) out.push({ kind: 'math', latex, display });
    } else {
      out.push({ kind: 'text', text: seg });
    }
  }
  return out;
}

type LoadedMathGraphic = {
  img: HTMLImageElement;
  width: number;
  height: number;
  verticalAlignPx: number;
};

async function loadMathGraphic(
  latex: string,
  display: boolean,
  exPx: number,
  color = '#141414',
): Promise<LoadedMathGraphic | null> {
  try {
    const m = await renderLatexToSvg(latex, { display, color, exPx });
    const w = Math.max(8, Math.ceil(m.widthEx * exPx));
    const h = Math.max(8, Math.ceil(m.heightEx * exPx));
    const blob = new Blob([m.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('SVG load error'));
        el.src = url;
      });
      return { img, width: w, height: h, verticalAlignPx: m.verticalAlignEx * exPx };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

type PageCanvas = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
};

class A4CanvasComposer {
  pages: PageCanvas[] = [];
  current!: PageCanvas;
  cursorY = 0;
  readonly marginLeft: number;
  readonly marginRight: number;
  readonly marginTop: number;
  readonly marginBottom: number;
  readonly contentWidth: number;
  readonly headerText: string;
  readonly footerPrefix: string;
  readonly drawSealLine: boolean;
  readonly zh: boolean;

  constructor(opts: {
    marginLeftPt?: number;
    marginRightPt?: number;
    marginTopPt?: number;
    marginBottomPt?: number;
    headerText?: string;
    footerPrefix?: string;
    drawSealLine?: boolean;
    zh?: boolean;
  }) {
    this.marginLeft = Math.round((opts.marginLeftPt ?? 58) * RENDER_SCALE);
    this.marginRight = Math.round((opts.marginRightPt ?? 54) * RENDER_SCALE);
    this.marginTop = Math.round((opts.marginTopPt ?? 62) * RENDER_SCALE);
    this.marginBottom = Math.round((opts.marginBottomPt ?? 62) * RENDER_SCALE);
    this.contentWidth = PAGE_W - this.marginLeft - this.marginRight;
    this.headerText = opts.headerText ?? '';
    this.footerPrefix = opts.footerPrefix ?? '';
    this.drawSealLine = Boolean(opts.drawSealLine);
    this.zh = opts.zh ?? true;
    this.newPage();
  }

  newPage() {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建 PDF 排版画布。');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.textBaseline = 'alphabetic';
    this.current = { canvas, ctx };
    this.pages.push(this.current);
    this.cursorY = this.marginTop;

    if (this.headerText) {
      ctx.save();
      ctx.font = `400 ${Math.round(9.5 * RENDER_SCALE)}px ${SERIF_FONT}`;
      ctx.fillStyle = '#6b7280';
      ctx.fillText(this.headerText, this.marginLeft, this.marginTop - Math.round(20 * RENDER_SCALE));
      ctx.strokeStyle = '#d1d5db';
      ctx.lineWidth = Math.max(1, Math.round(0.6 * RENDER_SCALE));
      ctx.beginPath();
      ctx.moveTo(this.marginLeft, this.marginTop - Math.round(14 * RENDER_SCALE));
      ctx.lineTo(PAGE_W - this.marginRight, this.marginTop - Math.round(14 * RENDER_SCALE));
      ctx.stroke();
      ctx.restore();
    }

    if (this.drawSealLine) {
      this.paintSealLine(ctx);
    }
  }

  private paintSealLine(ctx: CanvasRenderingContext2D) {
    const lineX = Math.round(64 * RENDER_SCALE);
    ctx.save();
    ctx.strokeStyle = '#6b7280';
    ctx.lineWidth = Math.max(1.5, Math.round(0.7 * RENDER_SCALE));
    ctx.setLineDash([Math.round(5 * RENDER_SCALE), Math.round(4 * RENDER_SCALE)]);
    ctx.beginPath();
    ctx.moveTo(lineX, Math.round(36 * RENDER_SCALE));
    ctx.lineTo(lineX, PAGE_H - Math.round(36 * RENDER_SCALE));
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.translate(Math.round(51 * RENDER_SCALE), PAGE_H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `500 ${Math.round(9.5 * RENDER_SCALE)}px ${SERIF_FONT}`;
    ctx.fillStyle = '#4b5563';
    ctx.textAlign = 'center';
    ctx.fillText('密   封   线   内   不   得   答   题', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(Math.round(30 * RENDER_SCALE), PAGE_H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `400 ${Math.round(9 * RENDER_SCALE)}px ${SERIF_FONT}`;
    ctx.fillStyle = '#4b5563';
    ctx.textAlign = 'center';
    ctx.fillText('学院：___________    班级：___________    姓名：___________    学号：_______________', 0, 0);
    ctx.restore();
  }

  ensureSpace(heightPx: number) {
    if (this.cursorY + heightPx > PAGE_H - this.marginBottom) {
      this.newPage();
    }
  }

  drawRule(color = '#1f2937', widthPt = 0.8, spaceBeforePt = 6, spaceAfterPt = 10) {
    this.cursorY += Math.round(spaceBeforePt * RENDER_SCALE);
    this.ensureSpace(Math.round(6 * RENDER_SCALE));
    const { ctx } = this.current;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, widthPt * RENDER_SCALE);
    ctx.beginPath();
    ctx.moveTo(this.marginLeft, this.cursorY);
    ctx.lineTo(PAGE_W - this.marginRight, this.cursorY);
    ctx.stroke();
    ctx.restore();
    this.cursorY += Math.round(spaceAfterPt * RENDER_SCALE);
  }

  drawCenteredText(text: string, fontSizePt: number, weight: 400 | 600 | 700 = 700, color = '#111827', family = SERIF_FONT, gapAfterPt = 6) {
    const px = Math.round(fontSizePt * RENDER_SCALE);
    const lineH = Math.round(px * 1.38);
    this.ensureSpace(lineH);
    const { ctx } = this.current;
    ctx.save();
    ctx.font = `${weight} ${px}px ${family}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    const centerX = this.marginLeft + this.contentWidth / 2;
    ctx.fillText(text, centerX, this.cursorY + px, this.contentWidth);
    ctx.restore();
    this.cursorY += lineH + Math.round(gapAfterPt * RENDER_SCALE);
  }

  async drawDisplayMath(latex: string, fontSizePt = 11.5) {
    const exPx = Math.round(fontSizePt * 0.56 * RENDER_SCALE);
    const graphic = await loadMathGraphic(latex, true, exPx);
    if (!graphic) {
      await this.drawRichParagraph(latex, { fontSizePt, color: '#1f2937' });
      return;
    }
    const maxW = this.contentWidth * 0.94;
    const scale = graphic.width > maxW ? maxW / graphic.width : 1;
    const drawW = Math.round(graphic.width * scale);
    const drawH = Math.round(graphic.height * scale);
    const pad = Math.round(8 * RENDER_SCALE);
    this.ensureSpace(drawH + pad * 2);
    const x = this.marginLeft + Math.round((this.contentWidth - drawW) / 2);
    this.current.ctx.drawImage(graphic.img, x, this.cursorY + pad, drawW, drawH);
    this.cursorY += drawH + pad * 2;
  }

  async drawRichParagraph(
    text: string,
    opts: {
      fontSizePt?: number;
      weight?: 400 | 600 | 700;
      color?: string;
      indentPx?: number;
      maxWidthPx?: number;
      originX?: number;
      gapAfterPt?: number;
      lineHeightRatio?: number;
    } = {},
  ) {
    const fontSizePt = opts.fontSizePt ?? 10.8;
    const fontPx = Math.round(fontSizePt * RENDER_SCALE);
    const lineH = Math.round(fontPx * (opts.lineHeightRatio ?? 1.62));
    const color = opts.color ?? '#141414';
    const weight = opts.weight ?? 400;
    const baseX = (opts.originX ?? this.marginLeft) + (opts.indentPx ?? 0);
    const maxW = (opts.maxWidthPx ?? this.contentWidth) - (opts.indentPx ?? 0);
    const inlineExPx = Math.round(fontSizePt * 0.49 * RENDER_SCALE);

    type DrawToken =
      | { kind: 'text'; text: string; width: number }
      | { kind: 'math'; graphic: LoadedMathGraphic; drawW: number; drawH: number; valign: number }
      | { kind: 'newline' };

    const segments = tokenizeMathAndText(text);
    const tokens: DrawToken[] = [];
    const measureCtx = this.current.ctx;
    measureCtx.font = `${weight} ${fontPx}px ${SERIF_FONT}`;

    for (const seg of segments) {
      if (seg.kind === 'math') {
        if (seg.display) {
          tokens.push({ kind: 'newline' });
          const g = await loadMathGraphic(seg.latex, true, Math.round(inlineExPx * 1.12), color);
          if (g) {
            const s = g.width > maxW * 0.94 ? (maxW * 0.94) / g.width : 1;
            tokens.push({ kind: 'math', graphic: g, drawW: g.width * s, drawH: g.height * s, valign: g.verticalAlignPx * s });
          } else {
            tokens.push({ kind: 'text', text: seg.latex, width: measureCtx.measureText(seg.latex).width });
          }
          tokens.push({ kind: 'newline' });
        } else {
          const g = await loadMathGraphic(seg.latex, false, inlineExPx, color);
          if (g) {
            const s = g.width > maxW * 0.92 ? (maxW * 0.92) / g.width : 1;
            tokens.push({ kind: 'math', graphic: g, drawW: g.width * s, drawH: g.height * s, valign: g.verticalAlignPx * s });
          } else {
            tokens.push({ kind: 'text', text: seg.latex, width: measureCtx.measureText(seg.latex).width });
          }
        }
      } else {
        const lines = seg.text.split('\n');
        for (let li = 0; li < lines.length; li++) {
          if (li > 0) tokens.push({ kind: 'newline' });
          const line = lines[li];
          // Split into CJK single characters and Latin words/spaces for clean wrapping.
          const chunks = line.match(/[A-Za-z0-9_.,:;!?()[\]{}+\-*/=]+|\s+|./g) ?? [];
          for (const ch of chunks) {
            tokens.push({ kind: 'text', text: ch, width: measureCtx.measureText(ch).width });
          }
        }
      }
    }

    // Break tokens into visual lines
    type VisualLine = { items: Exclude<DrawToken, { kind: 'newline' }>[]; height: number };
    const visualLines: VisualLine[] = [];
    let curLine: Exclude<DrawToken, { kind: 'newline' }>[] = [];
    let curWidth = 0;
    let curMaxH = lineH;

    const flushLine = () => {
      if (curLine.length > 0) {
        visualLines.push({ items: curLine, height: Math.max(lineH, Math.ceil(curMaxH)) });
      }
      curLine = [];
      curWidth = 0;
      curMaxH = lineH;
    };

    for (const tok of tokens) {
      if (tok.kind === 'newline') {
        flushLine();
        continue;
      }
      const w = tok.kind === 'text' ? tok.width : tok.drawW + Math.round(3 * RENDER_SCALE);
      if (curWidth > 0 && curWidth + w > maxW) {
        flushLine();
        if (tok.kind === 'text' && /^\s+$/.test(tok.text)) continue;
      }
      curLine.push(tok);
      curWidth += w;
      if (tok.kind === 'math') {
        curMaxH = Math.max(curMaxH, tok.drawH + Math.round(6 * RENDER_SCALE));
      }
    }
    flushLine();

    for (const line of visualLines) {
      this.ensureSpace(line.height);
      const { ctx } = this.current;
      ctx.save();
      ctx.font = `${weight} ${fontPx}px ${SERIF_FONT}`;
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      const baselineY = this.cursorY + Math.round(line.height * 0.76);
      let x = baseX;
      for (const item of line.items) {
        if (item.kind === 'text') {
          ctx.fillText(item.text, x, baselineY);
          x += item.width;
        } else {
          const padX = Math.round(1.5 * RENDER_SCALE);
          const topY = baselineY - item.drawH - item.valign;
          ctx.drawImage(item.graphic.img, x + padX, topY, item.drawW, item.drawH);
          x += item.drawW + padX * 2;
        }
      }
      ctx.restore();
      this.cursorY += line.height;
    }

    this.cursorY += Math.round((opts.gapAfterPt ?? 5) * RENDER_SCALE);
  }

  async drawCalloutBox(title: string, body: string, accent = '#334155') {
    const padX = Math.round(12 * RENDER_SCALE);
    const padY = Math.round(8 * RENDER_SCALE);
    const headerH = Math.round(22 * RENDER_SCALE);
    this.ensureSpace(headerH + Math.round(48 * RENDER_SCALE));

    const startPage = this.current;
    const startY = this.cursorY;

    // Header bar
    const { ctx } = startPage;
    ctx.save();
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(1, Math.round(0.7 * RENDER_SCALE));
    ctx.fillRect(this.marginLeft, startY, this.contentWidth, headerH);
    ctx.fillStyle = accent;
    ctx.fillRect(this.marginLeft, startY, Math.round(3.5 * RENDER_SCALE), headerH);
    ctx.font = `700 ${Math.round(10.2 * RENDER_SCALE)}px ${SANS_FONT}`;
    ctx.fillStyle = '#0f172a';
    ctx.fillText(title, this.marginLeft + padX, startY + Math.round(15 * RENDER_SCALE));
    ctx.restore();

    this.cursorY = startY + headerH + padY;
    await this.drawRichParagraph(body, {
      fontSizePt: 10.3,
      originX: this.marginLeft + padX,
      maxWidthPx: this.contentWidth - padX * 2,
      gapAfterPt: 4,
    });

    if (this.current === startPage) {
      const boxH = this.cursorY - startY + Math.round(4 * RENDER_SCALE);
      const boxCtx = startPage.ctx;
      boxCtx.save();
      boxCtx.strokeStyle = '#cbd5e1';
      boxCtx.lineWidth = Math.max(1, Math.round(0.7 * RENDER_SCALE));
      boxCtx.strokeRect(this.marginLeft, startY, this.contentWidth, boxH);
      boxCtx.fillStyle = accent;
      boxCtx.fillRect(this.marginLeft, startY, Math.round(3.5 * RENDER_SCALE), boxH);
      boxCtx.restore();
    }
    this.cursorY += Math.round(8 * RENDER_SCALE);
  }

  drawScoreTable(sectionCount: number) {
    const cols = Array.from({ length: sectionCount }, (_, i) => (this.zh ? (CN_NUMERALS[i] ?? String(i + 1)) : String(i + 1)));
    const labels = [this.zh ? '题号' : 'Sec.', ...cols, this.zh ? '总分' : 'Total'];
    const rowH = Math.round(22 * RENDER_SCALE);
    const tableW = Math.min(this.contentWidth, Math.round((labels.length * 46 + 16) * RENDER_SCALE));
    const colW = tableW / labels.length;
    const startX = this.marginLeft + Math.round((this.contentWidth - tableW) / 2);

    this.ensureSpace(rowH * 2 + Math.round(10 * RENDER_SCALE));
    const startY = this.cursorY;
    const { ctx } = this.current;
    ctx.save();
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = Math.max(1, Math.round(0.75 * RENDER_SCALE));
    ctx.font = `600 ${Math.round(9.8 * RENDER_SCALE)}px ${SERIF_FONT}`;
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'center';

    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < labels.length; c++) {
        const x = startX + c * colW;
        const y = startY + r * rowH;
        ctx.strokeRect(x, y, colW, rowH);
        const txt = r === 0 ? labels[c] : c === 0 ? (this.zh ? '得分' : 'Score') : '';
        if (txt) {
          ctx.fillText(txt, x + colW / 2, y + Math.round(14.5 * RENDER_SCALE));
        }
      }
    }
    ctx.restore();
    this.cursorY = startY + rowH * 2 + Math.round(10 * RENDER_SCALE);
  }

  finalizeFooters() {
    const total = this.pages.length;
    for (let i = 0; i < total; i++) {
      const { ctx } = this.pages[i];
      ctx.save();
      ctx.font = `400 ${Math.round(9.2 * RENDER_SCALE)}px ${SERIF_FONT}`;
      ctx.fillStyle = '#6b7280';
      ctx.textAlign = 'center';
      const label = this.zh
        ? `第 ${i + 1} 页，共 ${total} 页${this.footerPrefix ? `  ·  ${this.footerPrefix}` : ''}`
        : `Page ${i + 1} of ${total}${this.footerPrefix ? `  ·  ${this.footerPrefix}` : ''}`;
      ctx.fillText(label, this.marginLeft + this.contentWidth / 2, PAGE_H - Math.round(28 * RENDER_SCALE));
      ctx.restore();
    }
  }

  async toPdfBytes(): Promise<Uint8Array> {
    this.finalizeFooters();
    const pdf = await PDFDocument.create();
    for (const page of this.pages) {
      const jpegUrl = page.canvas.toDataURL('image/jpeg', 0.94);
      const res = await fetch(jpegUrl);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const img = await pdf.embedJpg(bytes);
      const pdfPage = pdf.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
      pdfPage.drawImage(img, { x: 0, y: 0, width: A4_WIDTH_PT, height: A4_HEIGHT_PT });
      // Release canvas backing store promptly
      page.canvas.width = 1;
      page.canvas.height = 1;
    }
    return pdf.save();
  }
}

async function renderHandoutBlockCanvas(composer: A4CanvasComposer, block: HandoutBlock, zh: boolean) {
  switch (block.kind) {
    case 'paragraph':
      await composer.drawRichParagraph(block.text, { fontSizePt: 10.8, gapAfterPt: 6 });
      break;
    case 'math':
      await composer.drawDisplayMath(block.latex, 11.8);
      break;
    case 'callout': {
      const labels: Record<string, [string, string]> = {
        definition: [zh ? '定义' : 'Definition', '#0f766e'],
        theorem: [zh ? '定理' : 'Theorem', '#1d4ed8'],
        example: [zh ? '例题' : 'Example', '#9a3412'],
        proof: [zh ? '证明要点' : 'Proof Sketch', '#4338ca'],
        note: [zh ? '核心要点' : 'Key Note', '#334155'],
      };
      const [prefix, accent] = labels[block.variant] ?? labels.note;
      const heading = block.title ? `${prefix}：${block.title}` : prefix;
      await composer.drawCalloutBox(heading, block.body, accent);
      break;
    }
    case 'list':
      for (let i = 0; i < block.items.length; i++) {
        const bullet = block.ordered ? `${i + 1}. ` : '•  ';
        await composer.drawRichParagraph(bullet + block.items[i], {
          fontSizePt: 10.5,
          indentPx: Math.round(12 * RENDER_SCALE),
          gapAfterPt: 3,
        });
      }
      composer.cursorY += Math.round(4 * RENDER_SCALE);
      break;
    case 'table': {
      const colCount = block.headers.length;
      const colW = composer.contentWidth / colCount;
      const rowH = Math.round(24 * RENDER_SCALE);
      composer.ensureSpace(rowH * (block.rows.length + 1) + Math.round(10 * RENDER_SCALE));
      const { ctx } = composer.current;
      const allRows = [block.headers, ...block.rows];
      for (let r = 0; r < allRows.length; r++) {
        composer.ensureSpace(rowH);
        const y = composer.cursorY;
        ctx.save();
        if (r === 0) {
          ctx.fillStyle = '#f1f5f9';
          ctx.fillRect(composer.marginLeft, y, composer.contentWidth, rowH);
        }
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = Math.max(1, Math.round(0.6 * RENDER_SCALE));
        ctx.beginPath();
        ctx.moveTo(composer.marginLeft, y + rowH);
        ctx.lineTo(composer.marginLeft + composer.contentWidth, y + rowH);
        ctx.stroke();
        ctx.font = `${r === 0 ? 700 : 400} ${Math.round(9.8 * RENDER_SCALE)}px ${SERIF_FONT}`;
        ctx.fillStyle = '#111827';
        ctx.textAlign = 'left';
        for (let c = 0; c < colCount; c++) {
          ctx.fillText(
            allRows[r][c] ?? '',
            composer.marginLeft + c * colW + Math.round(6 * RENDER_SCALE),
            y + Math.round(16 * RENDER_SCALE),
            colW - Math.round(12 * RENDER_SCALE),
          );
        }
        ctx.restore();
        composer.cursorY += rowH;
      }
      composer.cursorY += Math.round(8 * RENDER_SCALE);
      break;
    }
  }
}

/**
 * Builds a print-ready Standard LaTeX-styled A4 PDF directly in the browser from a purified Handout Doc.
 */
export async function buildHandoutPdf(doc: StandardHandoutDoc): Promise<Uint8Array> {
  const zh = doc.language !== 'en';
  const composer = new A4CanvasComposer({
    headerText: `${doc.course ? `${doc.course}  ·  ` : ''}${zh ? 'Pagewise 标准版净化讲义' : 'Pagewise Standard Handout'}`,
    footerPrefix: doc.title,
    zh,
  });

  composer.drawCenteredText(doc.title, 18, 700, '#111827', SERIF_FONT, 4);
  if (doc.subtitle) {
    composer.drawCenteredText(doc.subtitle, 11.5, 400, '#374151', SERIF_FONT, 3);
  }
  if (doc.course) {
    composer.drawCenteredText(`${zh ? '所属课程：' : 'Course: '}${doc.course}`, 10, 400, '#6b7280', SANS_FONT, 4);
  }
  composer.drawRule('#111827', 1.1, 4, 12);

  if (doc.summary) {
    await composer.drawCalloutBox(zh ? '核心导读' : 'Overview', doc.summary, '#0f766e');
  }

  for (let sIdx = 0; sIdx < doc.sections.length; sIdx++) {
    const sec = doc.sections[sIdx];
    const pageTag = sec.sourcePages?.length ? `  [P.${sec.sourcePages.join(', ')}]` : '';
    composer.ensureSpace(Math.round(42 * RENDER_SCALE));
    await composer.drawRichParagraph(`${sIdx + 1}. ${sec.heading}${pageTag}`, {
      fontSizePt: 13.2,
      weight: 700,
      color: '#0f172a',
      gapAfterPt: 6,
    });
    for (const block of sec.blocks) {
      await renderHandoutBlockCanvas(composer, block, zh);
    }
  }

  return composer.toPdfBytes();
}

/**
 * Builds a print-ready Standard A4 Exam PDF (mode: 'blank' or 'solution') directly in the browser.
 * Blank mode strictly projects through stripExamAnswers() so zero answer text ever enters the blank PDF.
 */
export async function buildExamPdf(paper: ExamPaper, mode: 'blank' | 'solution'): Promise<Uint8Array> {
  const zh = paper.preset === 'cn_university';
  const isBlank = mode === 'blank';
  const blankView = stripExamAnswers(paper);
  const seal = zh && isBlank && paper.showSealLine;

  const composer = new A4CanvasComposer({
    marginLeftPt: seal ? 84 : 54,
    marginRightPt: 50,
    marginTopPt: 54,
    marginBottomPt: 58,
    drawSealLine: seal,
    footerPrefix: `${paper.paperCode}${zh ? ' 卷' : ''} · ${isBlank ? (zh ? 'Pagewise 模拟练习卷' : 'Practice Exam') : (zh ? '参考答案与评分标准' : 'Solutions & Rubric')}`,
    zh,
  });

  if (paper.term) {
    composer.drawCenteredText(paper.term, 10.5, 400, '#374151', SERIF_FONT, 2);
  }
  composer.drawCenteredText(paper.title, 16.5, 700, '#111827', SERIF_FONT, 3);
  const sub = isBlank
    ? (paper.subtitle || (zh ? `《${paper.course || paper.title}》期末模拟试卷（${paper.paperCode} 卷）` : `${paper.course || paper.title} Practice Exam (${paper.paperCode})`))
    : (zh ? `《${paper.course || paper.title}》参考答案与评分标准（${paper.paperCode} 卷）` : `${paper.course || paper.title} Solutions & Grading Rubric (${paper.paperCode})`);
  composer.drawCenteredText(sub, 11.5, 600, '#1f2937', SERIF_FONT, 4);

  const metaLine = zh
    ? `考试时间：${paper.durationMinutes} 分钟     满分：${paper.totalPoints} 分     考试方式：${paper.closedBook ? '闭卷' : '开卷'}`
    : `Duration: ${paper.durationMinutes} min     Total: ${paper.totalPoints} pts     ${paper.closedBook ? 'Closed Book' : 'Open Book'}`;
  composer.drawCenteredText(metaLine, 9.8, 400, '#374151', SANS_FONT, 6);

  if (isBlank && !seal) {
    composer.drawCenteredText(
      zh ? '班级：____________     姓名：____________     学号：________________' : 'Name: _____________________     Student ID: _____________________',
      10,
      400,
      '#374151',
      SERIF_FONT,
      6,
    );
  }

  if (isBlank) {
    composer.drawScoreTable(paper.sections.length);
  }
  composer.drawRule('#111827', 1.0, 2, 10);

  let qNum = 1;
  const sections = isBlank ? blankView.sections : paper.sections;
  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const sec = sections[sIdx];
    const secPts = sec.questions.reduce((acc, q) => acc + q.points, 0);
    const heading = zh
      ? `${CN_NUMERALS[sIdx] ?? sIdx + 1}、${sec.title}（共 ${sec.questions.length} 题，共 ${secPts} 分）`
      : `Section ${sIdx + 1}. ${sec.title} (${sec.questions.length} questions, ${secPts} pts)`;

    composer.ensureSpace(Math.round(52 * RENDER_SCALE));
    await composer.drawRichParagraph(heading, { fontSizePt: 12, weight: 700, color: '#0f172a', gapAfterPt: 4 });
    if (sec.instructions) {
      await composer.drawRichParagraph(sec.instructions, { fontSizePt: 9.6, color: '#4b5563', gapAfterPt: 5 });
    }

    for (const q of sec.questions) {
      composer.ensureSpace(Math.round(70 * RENDER_SCALE));
      const ptsTag = zh ? `（${q.points} 分）` : `[${q.points} pts]`;
      await composer.drawRichParagraph(`${qNum}. ${ptsTag} ${q.stem}`, {
        fontSizePt: 10.6,
        weight: isBlank ? 400 : 600,
        gapAfterPt: 4,
      });

      if (q.options && q.options.length > 0) {
        const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
        for (let oi = 0; oi < q.options.length; oi++) {
          const optText = q.options[oi].replace(/^[A-F][.、)\s]+/i, '');
          await composer.drawRichParagraph(`${letters[oi] ?? oi + 1}. ${optText}`, {
            fontSizePt: 10.2,
            indentPx: Math.round(18 * RENDER_SCALE),
            gapAfterPt: 2,
          });
        }
      }

      if (isBlank) {
        if (q.type === 'calculation' || q.type === 'proof' || q.type === 'short') {
          await composer.drawRichParagraph(zh ? '解：' : 'Solution:', { fontSizePt: 10.2, weight: 600, gapAfterPt: 2 });
          const blankPt = Math.max(68, Math.min(220, (q.blankLines ?? 6) * 20));
          const blankPx = Math.round(blankPt * RENDER_SCALE);
          if (composer.cursorY + blankPx <= PAGE_H - composer.marginBottom) {
            composer.cursorY += blankPx;
          } else {
            composer.newPage();
          }
        } else {
          composer.cursorY += Math.round(8 * RENDER_SCALE);
        }
      } else {
        const fullQ = q as ExamQuestion;
        const srcTag = fullQ.sourcePages.length > 0
          ? zh
            ? `（出处：${fullQ.sourceDocName || '上传讲义'} P.${fullQ.sourcePages.join(', ')}）`
            : `(Source: ${fullQ.sourceDocName || 'Slides'} p.${fullQ.sourcePages.join(', ')})`
          : '';
        await composer.drawCalloutBox(
          `${zh ? '参考答案与解析' : 'Worked Solution'}${srcTag ? `  ${srcTag}` : ''}`,
          `${zh ? '答案：' : 'Answer: '}${fullQ.answer}\n${zh ? '解析：' : 'Explanation: '}${fullQ.explanation}${
            fullQ.rubric.length > 0
              ? `\n${zh ? '评分标准：' : 'Rubric: '}${fullQ.rubric.map((r) => zh ? `${r.step}（${r.points}分）` : `${r.step} (${r.points} pts)`).join(zh ? '；' : ', ')}`
              : ''
          }`,
          '#0f766e',
        );
      }

      qNum += 1;
    }
  }

  return composer.toPdfBytes();
}

export function triggerBlobDownload(bytes: Uint8Array | Blob, filename: string, mime = 'application/pdf') {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
