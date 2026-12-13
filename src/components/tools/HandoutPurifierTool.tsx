'use client';

import { useState } from 'react';
import { Check, Cloud, Copy, Download, Eye, FileCode2, FileText, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import MarkdownAnswer from '../MarkdownAnswer';
import { buildHandoutPdf, triggerBlobDownload } from '../../lib/academic-pdf-builder';
import { downloadCloudXelatexPdf } from '../../lib/cloud-latex-client';
import {
  DEFAULT_PURIFY_OPTIONS,
  extractPdfPagesForAi,
  parsePageRange,
  purifyPdfLocally,
  renderPurifyPagePreview,
  type PagePreviewPair,
  type PdfPurifyOptions,
} from '../../lib/pdf-purify';
import type { StandardHandoutDoc } from '../../lib/study-tools-contract';
import type { ToolAiParams } from './FormulaOcrTool';

export type ToolboxDocSummary = {
  id: string;
  name: string;
  kind: string;
  course: string;
};

type HandoutPurifierToolProps = {
  en: boolean;
  course: string;
  docs: ToolboxDocSummary[];
  activeDocId?: string;
  isPersonalModel: boolean;
  getAiParams: (cap: number) => Promise<ToolAiParams>;
  onCreditsChanged?: () => void;
};

async function fetchPdfBytes(docId: string): Promise<Uint8Array> {
  const url = docId === 'sample' ? '/lesson.pdf' : `/api/study/docs/${docId}/file`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('无法读取该讲义 PDF 文件，请检查是否已上传完成。');
  return new Uint8Array(await res.arrayBuffer());
}

export function HandoutPurifierTool({
  en,
  course,
  docs,
  activeDocId,
  isPersonalModel,
  getAiParams,
  onCreditsChanged,
}: HandoutPurifierToolProps) {
  const pdfDocs = docs.filter((d) => d.kind === 'pdf');
  const [subMode, setSubMode] = useState<'local' | 'latex'>('local');
  const [selectedDocId, setSelectedDocId] = useState(
    activeDocId && pdfDocs.some((d) => d.id === activeDocId) ? activeDocId : (pdfDocs[0]?.id ?? ''),
  );
  const [localFile, setLocalFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(true);

  const [options, setOptions] = useState<PdfPurifyOptions>(DEFAULT_PURIFY_OPTIONS);
  const [pageRangeInput, setPageRangeInput] = useState('');
  const [previewPage, setPreviewPage] = useState(1);
  const [preview, setPreview] = useState<PagePreviewPair | null>(null);

  const [latexTitle, setLatexTitle] = useState('');
  const [latexLang, setLatexLang] = useState<'zh' | 'en'>(en ? 'en' : 'zh');
  const [latexRange, setLatexRange] = useState('1-6');
  const [latexOutput, setLatexOutput] = useState<{ doc: StandardHandoutDoc; tex: string } | null>(null);
  const [showTex, setShowTex] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [status, setStatus] = useState('');
  const [copiedTex, setCopiedTex] = useState(false);

  const activeDoc = pdfDocs.find((d) => d.id === selectedDocId);
  const sourceName = localFile?.name ?? activeDoc?.name ?? '';

  const loadSourceBytes = async (): Promise<{ bytes: Uint8Array; name: string }> => {
    if (localFile) return localFile;
    if (!selectedDocId) throw new Error(en ? 'Select an uploaded PDF or choose a local file first.' : '请先选择课程 PDF 讲义或上传本地 PDF。');
    const bytes = await fetchPdfBytes(selectedDocId);
    return { bytes, name: activeDoc?.name ?? 'handout.pdf' };
  };

  const handleLocalUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setStatus(en ? 'Only PDF files are supported here.' : '仅支持 PDF 格式文件。');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    setLocalFile({ name: file.name, bytes });
    setPreview(null);
    setLatexTitle((prev) => prev || file.name.replace(/\.pdf$/i, ''));
    setStatus(en ? `Loaded local PDF: ${file.name} (never uploaded in Local mode).` : `已载入本地 PDF：${file.name}（本地净化模式绝不上传服务器）。`);
  };

  const handlePreview = async () => {
    if (!rightsConfirmed) {
      setStatus(en ? 'Please confirm authorization before processing.' : '请先勾选确认您对该讲义拥有合法学习使用权限。');
      return;
    }
    setBusy(true);
    setStatus(en ? 'Rendering before/after preview locally…' : '正在浏览器本地生成去水印前后对比预览…');
    try {
      const { bytes } = await loadSourceBytes();
      const pair = await renderPurifyPagePreview(bytes, previewPage, options);
      setPreview(pair);
      setStatus(
        en
          ? `Preview ready (Page ${pair.pageNumber}${pair.wasDarkInverted ? ', dark slide inverted' : ''}).`
          : `第 ${pair.pageNumber} 页对比预览已就绪${pair.wasDarkInverted ? '（已自动识别黑底并白底省墨）' : ''}。`,
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '预览生成失败。');
    } finally {
      setBusy(false);
    }
  };

  const handleLocalExport = async () => {
    if (!rightsConfirmed) {
      setStatus(en ? 'Please confirm authorization before processing.' : '请先勾选确认您对该讲义拥有合法学习使用权限。');
      return;
    }
    setBusy(true);
    setProgress('');
    setStatus(en ? 'Purifying PDF locally in browser…' : '正在浏览器本地执行去水印与打印净化…');
    try {
      const { bytes, name } = await loadSourceBytes();
      const pageNumbers = pageRangeInput.trim() ? parsePageRange(pageRangeInput, 2000) : undefined;
      const result = await purifyPdfLocally(
        bytes,
        { ...options, pageNumbers },
        (cur, total) => setProgress(`${cur} / ${total}`),
      );
      const base = name.replace(/\.pdf$/i, '');
      const suffix = options.layout === '1up' ? '净化版' : `净化_${options.layout}`;
      triggerBlobDownload(result.pdfBytes, `${base}_${suffix}.pdf`, 'application/pdf');
      setStatus(
        en
          ? `Exported ${result.stats.outputPages} pages (stripped ${result.stats.strippedAnnotations} watermark objects, inverted ${result.stats.invertedDarkPages} dark slides).`
          : `导出成功！共输出 ${result.stats.outputPages} 页（移除结构水印对象 ${result.stats.strippedAnnotations} 处，白底省墨 ${result.stats.invertedDarkPages} 页，底纹净化 ${result.stats.cleanedWatermarkPages} 页）。`,
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'PDF 净化导出失败。');
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleGenerateLatexHandout = async () => {
    if (!rightsConfirmed) {
      setStatus(en ? 'Please confirm authorization first.' : '请先勾选权利确认。');
      return;
    }
    setBusy(true);
    setStatus(en ? 'Pre-purifying slides and reconstructing into Standard LaTeX…' : '正在对选定页面预去水印并重构为标准版 LaTeX 讲义…');
    try {
      const { bytes, name } = await loadSourceBytes();
      const desiredPages = parsePageRange(latexRange || '1-6', 2000).slice(0, 10);
      if (desiredPages.length === 0) throw new Error(en ? 'Invalid page range.' : '请输入有效的页码范围（例如 1-6）。');

      const extracted = await extractPdfPagesForAi(bytes, desiredPages, {
        includeImages: true,
        maxImages: 4,
        purifyBeforeVision: true,
      });
      if (!extracted.pages.length) throw new Error(en ? 'No readable pages in selected range.' : '所选页码超出该 PDF 总页数。');

      const aiParams = await getAiParams(4);
      const title = latexTitle.trim() || name.replace(/\.pdf$/i, '');
      const res = await fetch('/api/study/tools/handout-latex', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: crypto.randomUUID(),
          title,
          course,
          language: latexLang,
          pages: extracted.pages,
          ...aiParams,
        }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: { doc: StandardHandoutDoc; tex: string };
        receipt?: { creditsCharged: number };
      };
      if (!res.ok || !payload.data) {
        throw new Error(payload.error || (en ? 'LaTeX reconstruction failed.' : '标准版 LaTeX 讲义重构失败，请重试。'));
      }
      setLatexOutput(payload.data);
      onCreditsChanged?.();
      const costText =
        payload.receipt && payload.receipt.creditsCharged > 0
          ? `（消耗 ${payload.receipt.creditsCharged} 积分）`
          : '';
      setStatus(
        en
          ? `Standard LaTeX handout ready (${payload.data.doc.sections.length} sections). Download PDF or .tex below.`
          : `标准版 LaTeX 讲义已生成（共 ${payload.data.doc.sections.length} 个章节）${costText}，可直接下载标准 A4 PDF 或 .tex 源码！`,
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '讲义重构失败。');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadLatexPdf = async () => {
    if (!latexOutput) return;
    setBusy(true);
    setStatus(en ? 'Compiling Standard A4 PDF in browser…' : '正在浏览器本地渲染标准版 A4 学术讲义 PDF…');
    try {
      const pdfBytes = await buildHandoutPdf(latexOutput.doc);
      triggerBlobDownload(pdfBytes, `${latexOutput.doc.title}_标准LaTeX讲义.pdf`, 'application/pdf');
      setStatus(en ? 'Standard Handout PDF downloaded!' : '标准版 LaTeX 排版 A4 PDF 已下载！');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'PDF 构建失败。');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadCloudXelatexPdf = async () => {
    if (!latexOutput) return;
    setBusy(true);
    setStatus(
      en
        ? 'Compiling vector PDF via Cloud XeLaTeX container (first compile ~5–10s, cached instant)…'
        : '正在调用云端 XeLaTeX 容器精编可复制矢量 PDF（首次冷启动约 5–10 秒，命中 R2 缓存秒下）…',
    );
    try {
      const res = await downloadCloudXelatexPdf(
        { kind: 'handout', doc: latexOutput.doc },
        `${latexOutput.doc.title}_XeLaTeX标准讲义.pdf`,
      );
      const detail =
        res.cache === 'HIT'
          ? en ? 'R2 cache hit · 0s' : '命中 R2 缓存 · 0 算力秒下'
          : res.compileMs
            ? `${(res.compileMs / 1000).toFixed(1)}s`
            : 'XeLaTeX';
      setStatus(
        en
          ? `Cloud XeLaTeX vector PDF downloaded (${detail}, ${(res.bytes / 1024).toFixed(0)} KB).`
          : `云端 XeLaTeX 精编矢量 PDF 已下载（${detail} · ${(res.bytes / 1024).toFixed(0)} KB，支持文字复制选中）！`,
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '云端 XeLaTeX 编译失败，请使用本地即时 PDF 导出。');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTex = () => {
    if (!latexOutput) return;
    triggerBlobDownload(
      new Blob([latexOutput.tex], { type: 'application/x-tex;charset=utf-8' }),
      `${latexOutput.doc.title}_标准讲义.tex`,
      'application/x-tex',
    );
  };

  return (
    <div className="pw-tool-pane">
      <div className="pw-tool-banner">
        <div>
          <strong>{en ? 'Auto Watermark Removal & Standard LaTeX PDF Handout' : '讲义自动去水印 + 净化重构标准版 LaTeX PDF'}</strong>
          <small>
            {en
              ? 'Mode 1 cleans watermarks/dark backgrounds 100% locally (0 credits). Mode 2 restructures cluttered slides into a crisp Standard LaTeX PDF + .tex.'
              : '模式一：纯浏览器本地 0 积分自动去水印/反色省墨/拼版；模式二：先去水印再重构为学术标准版 LaTeX 排版 PDF + .tex 源码。'}
          </small>
        </div>
        <span className={`pw-cost-badge ${subMode === 'local' || isPersonalModel ? 'is-local' : 'is-ai'}`}>
          {subMode === 'local'
            ? en ? '100% Local · 0 credits' : '纯本地处理 · 0 积分'
            : isPersonalModel
              ? en ? 'Personal API · 0 credits' : '个人 API · 0 站内积分'
              : en ? 'LaTeX Rebuild · ≤4 credits' : '标准重构 · ≤4 分（重下载 0 分）'}
        </span>
      </div>

      <div className="pw-submode-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={subMode === 'local'} onClick={() => setSubMode('local')}>
          <Sparkles size={14} /> {en ? '1. Local Watermark & Print Cleanup (Free)' : '① 本地自动去水印 & 打印净化（0 积分）'}
        </button>
        <button type="button" role="tab" aria-selected={subMode === 'latex'} onClick={() => setSubMode('latex')}>
          <FileText size={14} /> {en ? '2. Rebuild as Standard LaTeX PDF + .tex' : '② 净化重构为标准版 LaTeX PDF + .tex'}
        </button>
      </div>

      <div className="pw-source-selector">
        {pdfDocs.length > 0 && (
          <label>
            <span>{en ? 'Course PDF:' : '选择已上传讲义：'}</span>
            <select
              value={localFile ? '' : selectedDocId}
              onChange={(e) => {
                setLocalFile(null);
                setSelectedDocId(e.target.value);
                setPreview(null);
              }}
            >
              {pdfDocs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} {d.course ? `(${d.course})` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="pw-upload-btn">
          <Upload size={14} />
          <span>{localFile ? localFile.name : en ? 'Or pick local PDF' : '或选取本地 PDF'}</span>
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleLocalUpload(f);
            }}
          />
        </label>
      </div>

      <label className="pw-rights-check">
        <input type="checkbox" checked={rightsConfirmed} onChange={(e) => setRightsConfirmed(e.target.checked)} />
        <ShieldCheck size={14} aria-hidden="true" />
        <span>
          {en
            ? 'I confirm this document is my own or authorized course material for personal study & printing.'
            : '本人确认所处理文件为自有或已获合法授权的学习讲义，仅用于个人学习与打印净化（不支持破密或规避版权保护）。'}
        </span>
      </label>

      {subMode === 'local' ? (
        <>
          <div className="pw-purify-controls">
            <label className="pw-check-item">
              <input
                type="checkbox"
                checked={options.stripStructuralWatermarks}
                onChange={(e) => setOptions((o) => ({ ...o, stripStructuralWatermarks: e.target.checked }))}
              />
              <span>{en ? 'Strip PDF watermark/stamp/ink layers' : '移除 PDF 结构水印 / 印章 / 批注层'}</span>
            </label>
            <label className="pw-check-item">
              <input
                type="checkbox"
                checked={options.removePixelWatermarks}
                onChange={(e) => setOptions((o) => ({ ...o, removePixelWatermarks: e.target.checked }))}
              />
              <span>{en ? 'Auto-clean diagonal watermark & scan haze' : '像素级智能去底纹与浅色斜向水印（保护公式笔画）'}</span>
            </label>
            <label className="pw-check-item">
              <input
                type="checkbox"
                checked={options.invertDarkSlides}
                onChange={(e) => setOptions((o) => ({ ...o, invertDarkSlides: e.target.checked }))}
              />
              <span>{en ? 'Auto-invert dark slides (save ink)' : '黑底/深色 PPT 一键转白底省墨'}</span>
            </label>
            <label className="pw-check-item">
              <input
                type="checkbox"
                checked={options.removeHandwriting}
                onChange={(e) => setOptions((o) => ({ ...o, removeHandwriting: e.target.checked }))}
              />
              <span>{en ? 'Erase colored pen handwriting' : '擦除蓝/红彩笔手写笔迹（恢复空白题）'}</span>
            </label>
          </div>

          <div className="pw-purify-params">
            <label>
              <span>{en ? `Cleanup strength (${options.watermarkStrength})` : `去水印强度（${options.watermarkStrength}）`}</span>
              <input
                type="range"
                min={20}
                max={95}
                value={options.watermarkStrength}
                onChange={(e) => setOptions((o) => ({ ...o, watermarkStrength: Number(e.target.value) }))}
              />
            </label>
            <label>
              <span>{en ? 'Handout layout' : '打印拼版'}</span>
              <select
                value={options.layout}
                onChange={(e) => setOptions((o) => ({ ...o, layout: e.target.value as '1up' | '2up' | '4up' }))}
              >
                <option value="1up">{en ? '1 page / sheet (Original)' : '单页原版（1 合 1）'}</option>
                <option value="2up">{en ? '2 slides / A4 sheet' : 'A4 双页拼版（2 合 1）'}</option>
                <option value="4up">{en ? '4 slides / A4 sheet (Save 75% paper)' : 'A4 四页拼版（4 合 1 · 省 75% 纸）'}</option>
              </select>
            </label>
            <label>
              <span>{en ? 'Pages (blank = all)' : '页码范围（留空全部）'}</span>
              <input
                type="text"
                placeholder="1-12"
                value={pageRangeInput}
                onChange={(e) => setPageRangeInput(e.target.value)}
              />
            </label>
            <label>
              <span>{en ? 'Preview page #' : '对比预览页码'}</span>
              <input
                type="number"
                min={1}
                max={2000}
                value={previewPage}
                onChange={(e) => setPreviewPage(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
          </div>

          <div className="pw-action-row">
            <button type="button" disabled={busy || !sourceName} onClick={() => void handlePreview()}>
              <Eye size={14} /> {en ? 'Preview Before / After' : '生成前后对比预览'}
            </button>
            <button type="button" className="primary" disabled={busy || !sourceName} onClick={() => void handleLocalExport()}>
              <Download size={14} />
              {busy
                ? (progress ? `${en ? 'Processing' : '处理中'} ${progress}` : en ? 'Processing…' : '净化中…')
                : en ? 'Export Purified PDF' : '一键去水印并导出净化 PDF'}
            </button>
          </div>

          {preview && (
            <div className="pw-preview-compare">
              <div>
                <span className="pw-col-label">{en ? `Original · P.${preview.pageNumber}` : `原件 · 第 ${preview.pageNumber} 页`}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview.originalDataUrl} alt="原页预览" />
              </div>
              <div>
                <span className="pw-col-label">{en ? `Purified · P.${preview.pageNumber}` : `净化后 · 第 ${preview.pageNumber} 页`}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview.purifiedDataUrl} alt="净化后预览" />
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="pw-purify-params">
            <label>
              <span>{en ? 'Handout title' : '标准讲义标题'}</span>
              <input
                type="text"
                placeholder={sourceName ? sourceName.replace(/\.pdf$/i, '') : '例如：信号与系统第3章精编讲义'}
                value={latexTitle}
                onChange={(e) => setLatexTitle(e.target.value)}
              />
            </label>
            <label>
              <span>{en ? 'Page range (up to 10 pages/batch)' : '重构页码范围（每次最多 10 页）'}</span>
              <input
                type="text"
                value={latexRange}
                onChange={(e) => setLatexRange(e.target.value)}
                placeholder="1-6"
              />
            </label>
            <label>
              <span>{en ? 'Typeset language' : '排版语言'}</span>
              <select value={latexLang} onChange={(e) => setLatexLang(e.target.value as 'zh' | 'en')}>
                <option value="zh">中文学术讲义（ctexart）</option>
                <option value="en">English Academic Handout</option>
              </select>
            </label>
          </div>

          <div className="pw-action-row">
            <button
              type="button"
              className="primary"
              disabled={busy || !sourceName}
              onClick={() => void handleGenerateLatexHandout()}
            >
              <Sparkles size={14} />
              {busy ? (en ? 'Purifying & Rebuilding…' : '正在去水印并重构标准讲义…') : en ? 'Purify & Build Standard LaTeX Handout' : '自动去水印并重构为标准版 LaTeX'}
            </button>
          </div>

          {latexOutput && (
            <div className="pw-result-card">
              <div className="pw-result-head">
                <div>
                  <strong>{latexOutput.doc.title}</strong>
                  <small>{en ? `${latexOutput.doc.sections.length} sections ready` : `共 ${latexOutput.doc.sections.length} 节 · 已生成标准排版与 .tex 源码`}</small>
                </div>
                <div className="pw-export-group">
                  <button type="button" className="primary" disabled={busy} onClick={() => void handleDownloadLatexPdf()}>
                    <Download size={14} /> {en ? 'Download Standard PDF' : '下载标准版 A4 PDF'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    title={en ? 'Native Cloud XeLaTeX vector PDF (selectable text, R2 cached)' : '云端原生 XeLaTeX 精编矢量 PDF（文字可选中复制，R2 哈希缓存复用）'}
                    onClick={() => void handleDownloadCloudXelatexPdf()}
                  >
                    <Cloud size={14} /> {en ? 'Cloud XeLaTeX PDF' : '云端 XeLaTeX 精编 PDF'}
                  </button>
                  <button type="button" onClick={handleDownloadTex}>
                    <FileCode2 size={14} /> {en ? 'Download .tex' : '下载 .tex 源码'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(latexOutput.tex);
                      setCopiedTex(true);
                      setTimeout(() => setCopiedTex(false), 1800);
                    }}
                  >
                    {copiedTex ? <Check size={14} /> : <Copy size={14} />}
                    {en ? 'Copy .tex' : '复制源码'}
                  </button>
                  <button type="button" onClick={() => setShowTex((v) => !v)}>
                    {showTex ? (en ? 'Show Preview' : '看渲染预览') : en ? 'View .tex' : '查看 .tex'}
                  </button>
                </div>
              </div>

              {showTex ? (
                <pre className="pw-code-preview">{latexOutput.tex}</pre>
              ) : (
                <div className="pw-handout-preview">
                  {latexOutput.doc.summary && <p className="pw-handout-summary">{latexOutput.doc.summary}</p>}
                  {latexOutput.doc.sections.map((sec, idx) => (
                    <div key={idx} className="pw-handout-sec">
                      <h4>
                        {idx + 1}. {sec.heading}
                        {sec.sourcePages?.length ? <small> · P.{sec.sourcePages.join(', ')}</small> : null}
                      </h4>
                      {sec.blocks.map((blk, bi) => {
                        if (blk.kind === 'paragraph') {
                          return <MarkdownAnswer key={bi} content={blk.text} />;
                        }
                        if (blk.kind === 'math') {
                          return <MarkdownAnswer key={bi} content={`$$\n${blk.latex}\n$$`} />;
                        }
                        if (blk.kind === 'callout') {
                          return (
                            <blockquote key={bi} className="pw-handout-callout">
                              <strong>{blk.title || blk.variant}</strong>
                              <MarkdownAnswer content={blk.body} />
                            </blockquote>
                          );
                        }
                        if (blk.kind === 'list') {
                          return (
                            <MarkdownAnswer
                              key={bi}
                              content={blk.items.map((it, ii) => `${blk.ordered ? `${ii + 1}.` : '-'} ${it}`).join('\n')}
                            />
                          );
                        }
                        return null;
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {status && <output className="pw-tool-status" aria-live="polite">{status}</output>}
    </div>
  );
}
