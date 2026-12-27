'use client';

import { useToolRequest } from './useToolRequest';

import { useCallback, useState } from 'react';
import { Check, Cloud, Copy, Download, Eye, FileCode2, FileText, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import MarkdownAnswer from '../MarkdownAnswer';
import { SpringLayoutGroup, SpringPill } from '../SpringPill';
import { buildHandoutPdf } from '../../lib/academic-pdf-builder';
import { triggerBlobDownload } from '../../lib/blob-download';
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
import {
  type ToolAiParams,
  type ToolStatusTone,
  ToolOverflowMenu,
  useSafeTimeout,
} from './FormulaOcrTool';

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
  getAiParams: (cap: number) => Promise<ToolAiParams>;
  onCreditsChanged?: () => void;
};

export async function fetchPdfBytes(docId: string): Promise<Uint8Array> {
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

  const postTool = useToolRequest();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number }>();
  const [status, setStatus] = useState('');
  const [statusTone, setStatusTone] = useState<ToolStatusTone>('info');
  const [copiedTex, setCopiedTex] = useState(false);
  const scheduleCopyReset = useSafeTimeout();
  const updateStatus = useCallback((msg: string, tone: ToolStatusTone = 'info') => {
    setStatus(msg);
    setStatusTone(tone);
  }, []);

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
      updateStatus(en ? 'Only PDF files are supported here.' : '仅支持 PDF 格式文件。', 'error');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    setLocalFile({ name: file.name, bytes });
    setPreview(null);
    setLatexTitle((prev) => prev || file.name.replace(/\.pdf$/i, ''));
    updateStatus(en ? `Loaded ${file.name}` : `已载入本地 PDF：${file.name}`, 'success');
  };

  const handlePreview = async () => {
    if (!rightsConfirmed) {
      updateStatus(en ? 'Please confirm authorization before processing.' : '请先勾选确认您对该讲义拥有合法学习使用权限。', 'error');
      return;
    }
    setBusy(true);
    updateStatus(en ? 'Rendering before/after preview locally…' : '正在浏览器本地生成去水印前后对比预览…', 'info');
    try {
      const { bytes } = await loadSourceBytes();
      const pair = await renderPurifyPagePreview(bytes, previewPage, options);
      setPreview(pair);
      updateStatus(
        en
          ? `Preview ready (Page ${pair.pageNumber}${pair.wasDarkInverted ? ', dark slide inverted' : ''}).`
          : `第 ${pair.pageNumber} 页对比预览已就绪${pair.wasDarkInverted ? '（已自动识别黑底并白底省墨）' : ''}。`,
        'success',
      );
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : '预览生成失败。', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLocalExport = async () => {
    if (!rightsConfirmed) {
      updateStatus(en ? 'Please confirm authorization before processing.' : '请先勾选确认您对该讲义拥有合法学习使用权限。', 'error');
      return;
    }
    setBusy(true);
    setProgress(undefined);
    updateStatus(en ? 'Purifying PDF locally in browser…' : '正在浏览器本地执行去水印与打印净化…', 'info');
    try {
      const { bytes, name } = await loadSourceBytes();
      const pageNumbers = pageRangeInput.trim() ? parsePageRange(pageRangeInput, 2000) : undefined;
      const result = await purifyPdfLocally(
        bytes,
        { ...options, pageNumbers },
        (cur, total) => setProgress({ current: cur, total }),
      );
      const base = name.replace(/\.pdf$/i, '');
      const suffix = options.layout === '1up' ? '净化版' : `净化_${options.layout}`;
      triggerBlobDownload(result.pdfBytes, `${base}_${suffix}.pdf`, 'application/pdf');
      updateStatus(
        en
          ? `Exported ${result.stats.outputPages} pages.`
          : `导出完成，共 ${result.stats.outputPages} 页。`,
        'success',
      );
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : 'PDF 净化导出失败。', 'error');
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  };

  const handleGenerateLatexHandout = async () => {
    if (!rightsConfirmed) {
      updateStatus(en ? 'Please confirm authorization first.' : '请先勾选权利确认。', 'error');
      return;
    }
    setBusy(true);
    updateStatus(en ? 'Pre-purifying slides and reconstructing into Standard LaTeX…' : '正在对选定页面预去水印并重构为标准版 LaTeX 讲义…', 'info');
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
      const { res, payload: data } = await postTool('handout-latex', {
        title,
        course,
        language: latexLang,
        pages: extracted.pages,
        ...aiParams,
      });
      const payload = data as {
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
      updateStatus(
        en
          ? `Standard LaTeX handout ready (${payload.data.doc.sections.length} sections). Download PDF or .tex below.`
          : `标准版 LaTeX 讲义已生成（共 ${payload.data.doc.sections.length} 节），可直接下载 PDF 或 .tex 源码。`,
        'success',
      );
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : '讲义重构失败。', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadLatexPdf = async () => {
    if (!latexOutput) return;
    setBusy(true);
    updateStatus(en ? 'Compiling Standard A4 PDF in browser…' : '正在浏览器本地渲染标准版 A4 学术讲义 PDF…', 'info');
    try {
      const pdfBytes = await buildHandoutPdf(latexOutput.doc);
      triggerBlobDownload(pdfBytes, `${latexOutput.doc.title}_标准LaTeX讲义.pdf`, 'application/pdf');
      updateStatus(en ? 'Standard Handout PDF downloaded!' : '标准版 LaTeX 排版 A4 PDF 已下载！', 'success');
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : 'PDF 构建失败。', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadCloudXelatexPdf = async () => {
    if (!latexOutput) return;
    setBusy(true);
    updateStatus(
      en
        ? 'Compiling vector PDF via Cloud XeLaTeX…'
        : '正在云端编译矢量 PDF…',
      'info',
    );
    try {
      const res = await downloadCloudXelatexPdf(
        { kind: 'handout', doc: latexOutput.doc },
        `${latexOutput.doc.title}_XeLaTeX标准讲义.pdf`,
      );
      updateStatus(
        en
          ? `Vector PDF downloaded (${(res.bytes / 1024).toFixed(0)} KB).`
          : `云端矢量 PDF 已下载（${(res.bytes / 1024).toFixed(0)} KB）。`,
        'success',
      );
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : '云端 XeLaTeX 编译失败，请使用本地即时 PDF 导出。', 'error');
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
        <strong>{en ? 'Handout Purifier & LaTeX PDF' : '讲义去水印与标准 LaTeX PDF'}</strong>
      </div>

      <SpringLayoutGroup id="pw-purify-submodes">
        <div className="pw-submode-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={subMode === 'local'} onClick={() => setSubMode('local')}>
            {subMode === 'local' && <SpringPill layoutId="pw-purify-submode-pill" className="pw-submode-pill" />}
            <span className="pw-submode-label">
              <Sparkles size={14} /> {en ? 'Local Cleanup (Free)' : '本地去水印 & 拼版'}
            </span>
          </button>
          <button type="button" role="tab" aria-selected={subMode === 'latex'} onClick={() => setSubMode('latex')}>
            {subMode === 'latex' && <SpringPill layoutId="pw-purify-submode-pill" className="pw-submode-pill" />}
            <span className="pw-submode-label">
              <FileText size={14} /> {en ? 'Standard LaTeX PDF' : '重构标准 LaTeX PDF'}
            </span>
          </button>
        </div>
      </SpringLayoutGroup>

      <div className="pw-source-selector">
        {pdfDocs.length > 0 && (
          <label>
            <span>{en ? 'Course PDF:' : '选择已上传讲义：'}</span>
            <select
              disabled={busy}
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
            disabled={busy}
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
            ? 'Authorized personal study material'
            : '确认本文件为个人合法学习资料'}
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
                ? (progress ? `${en ? 'Processing' : '处理中'} ${progress.current} / ${progress.total}` : en ? 'Processing…' : '净化中…')
                : en ? 'Export Purified PDF' : '一键去水印并导出净化 PDF'}
            </button>
          </div>

          {progress && (
            <div className="pw-purify-progress" role="progressbar" aria-label={en ? 'Pages processed' : '已处理页数'}
              aria-valuenow={progress.current} aria-valuemax={progress.total}>
              <span style={{ transform: `scaleX(${progress.current / progress.total})` }} />
            </div>
          )}
          {preview && <PageComparison preview={preview} en={en} />}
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
                    title={en ? 'Cloud XeLaTeX vector PDF (selectable text)' : '云端 XeLaTeX 精编矢量 PDF（文字可选中复制）'}
                    onClick={() => void handleDownloadCloudXelatexPdf()}
                  >
                    <Cloud size={14} /> {en ? 'Cloud XeLaTeX PDF' : '云端 XeLaTeX 精编 PDF'}
                  </button>
                  <ToolOverflowMenu label={en ? 'More export actions' : '更多导出操作'}>
                    <button type="button" onClick={handleDownloadTex}>
                      <FileCode2 size={14} /> {en ? 'Download .tex' : '下载 .tex 源码'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(latexOutput.tex);
                          setCopiedTex(true);
                          updateStatus(en ? 'Copied .tex source.' : '已复制 .tex 源码。', 'success');
                          scheduleCopyReset(() => setCopiedTex(false), 1800);
                        } catch (err) {
                          updateStatus(
                            err instanceof Error ? err.message : en ? 'Clipboard copy failed.' : '复制源码失败，请手动复制。',
                            'error',
                          );
                        }
                      }}
                    >
                      {copiedTex ? <Check size={14} /> : <Copy size={14} />}
                      {en ? 'Copy .tex' : '复制源码'}
                    </button>
                    <button type="button" onClick={() => setShowTex((v) => !v)}>
                      {showTex ? (en ? 'Show Preview' : '看渲染预览') : en ? 'View .tex' : '查看 .tex'}
                    </button>
                  </ToolOverflowMenu>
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

      {status && <output className="pw-tool-status" data-tone={statusTone} aria-live="polite">{status}</output>}
    </div>
  );
}

export function PageComparison({ preview, en }: { preview: PagePreviewPair; en: boolean }) {
  const [split, setSplit] = useState(50);
  const before = en ? 'Original' : '原件';
  const after = en ? 'Purified' : '净化后';
  return (
    <figure className="pw-preview-compare">
      <figcaption>{before} · {en ? 'Page' : '页码'} {preview.pageNumber} · {after}</figcaption>
      <div className="pw-curtain">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={preview.purifiedDataUrl} alt={after} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={preview.originalDataUrl} alt={before} style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
        <span className="pw-curtain-handle" aria-hidden="true" style={{ left: split + '%' }}>↔</span>
        <input type="range" min={0} max={100} value={split}
          aria-label={en ? 'Compare before and after cleanup' : '对比净化前后'}
          aria-valuetext={`${before} ${split}% · ${after} ${100 - split}%`}
          onChange={event => setSplit(event.target.valueAsNumber)} />
      </div>
    </figure>
  );
}
