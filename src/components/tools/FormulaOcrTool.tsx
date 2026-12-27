'use client';

import { useToolRequest } from './useToolRequest';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Camera,
  Check,
  Clipboard,
  Copy,
  Download,
  Image as ImageIcon,
  MoreHorizontal,
  NotebookPen,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import MarkdownAnswer from '../MarkdownAnswer';
import {
  copyFormulaPngToClipboard,
  copyFormulaWordMathML,
  latexToVerifierExpression,
  renderLatexToPng,
} from '../../lib/formula-render';
import { triggerBlobDownload } from '../../lib/blob-download';
import type { FormulaOcrItem } from '../../lib/study-tools-contract';

export type ToolStatusTone = 'info' | 'success' | 'error';

export function useSafeTimeout() {
  const timerRef = useRef<number | null>(null);
  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);
  useEffect(() => clear, [clear]);
  return useCallback(
    (fn: () => void, ms: number) => {
      clear();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        fn();
      }, ms);
    },
    [clear],
  );
}

export function ToolOverflowMenu({ label, children }: { label: string; children: ReactNode }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  return (
    <details
      ref={detailsRef}
      className="pw-formula-more"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && detailsRef.current?.open) {
          e.preventDefault();
          e.stopPropagation();
          detailsRef.current.open = false;
          summaryRef.current?.focus();
        }
      }}
    >
      <summary ref={summaryRef} aria-label={label}>
        <MoreHorizontal size={16} aria-hidden="true" />
      </summary>
      <div className="pw-export-group">{children}</div>
    </details>
  );
}

export type ToolAiParams = {
  source?: 'personal';
  revision?: string;
  model?: string;
  maxCredits?: number;
};

type FormulaOcrToolProps = {
  active?: boolean;
  en: boolean;
  course: string;
  page?: number;
  initialImage?: string;
  autoRunKey?: number;
  onConsumeAutoRun?: () => void;
  getAiParams: (cap: number) => Promise<ToolAiParams>;
  onCreditsChanged?: () => void;
  onSendToVerifier: (expression: string) => void;
  onSaveToNote?: (title: string, markdown: string) => Promise<boolean> | boolean | void;
};

async function fileToCompressedDataUrl(file: File | Blob): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取该图片，请更换 PNG/JPG 图片。'));
      el.src = bitmapUrl;
    });
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持图片处理。');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const out = canvas.toDataURL('image/jpeg', 0.9);
    canvas.width = 1;
    canvas.height = 1;
    return out;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function FormulaOcrTool({
  active = true,
  en,
  course,
  page,
  initialImage,
  autoRunKey,
  onConsumeAutoRun,
  getAiParams,
  onCreditsChanged,
  onSendToVerifier,
  onSaveToNote,
}: FormulaOcrToolProps) {
  const [image, setImage] = useState(initialImage ?? '');
  const [hint, setHint] = useState('');
  const postTool = useToolRequest();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [statusTone, setStatusTone] = useState<ToolStatusTone>('info');
  const scheduleCopyReset = useSafeTimeout();
  const updateStatus = useCallback((msg: string, tone: ToolStatusTone = 'info') => {
    setStatus(msg);
    setStatusTone(tone);
  }, []);
  const [formulas, setFormulas] = useState<FormulaOcrItem[]>([
    {
      id: 'manual-1',
      label: en ? 'Editable LaTeX' : '可直接编辑或识别公式',
      latex: '\\int_{0}^{\\infty} \\frac{e^{-x^2}}{1+x^2}\\,dx',
      display: true,
      uncertainty: [],
    },
  ]);
  const [activeId, setActiveId] = useState('manual-1');
  const [formulaIsSample, setFormulaIsSample] = useState(true);
  const [pngBg, setPngBg] = useState<'white' | 'transparent'>('white');
  const [copiedKey, setCopiedKey] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);

  const recognizing = useRef(false);
  const [saving, setSaving] = useState(false);
  const cameraSession = useRef(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastAutoKeyRef = useRef<number | undefined>(undefined);

  const activeFormula = formulas.find((f) => f.id === activeId) ?? formulas[0];

  const stopCamera = useCallback(() => {
    cameraSession.current++;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => () => stopCamera(), [active, stopCamera]);

  const flashCopied = (key: string, msg: string) => {
    setCopiedKey(key);
    updateStatus(msg, 'success');
    scheduleCopyReset(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 2000);
  };

  const recognize = useCallback(
    async (source: string | File) => {
      if (recognizing.current) return;
      if (!source) {
        updateStatus(en ? 'Upload, paste, or capture a formula image first.' : '请先拍照、粘贴截图或从讲义框选公式图片。', 'error');
        return;
      }
      recognizing.current = true;
      setBusy(true);
      updateStatus(en ? 'Recognizing formula into LaTeX…' : '正在识别公式并生成 TeX 源码…', 'info');
      try {
        const targetImage = typeof source === 'string' ? source : await fileToCompressedDataUrl(source);
        setImage(targetImage);
        const aiParams = await getAiParams(0.5);
        const { res, payload: data } = await postTool('formula-ocr', {
          image: targetImage,
          hint: hint.trim() || undefined,
          ...aiParams,
        });
        const payload = data as {
          ok?: boolean;
          error?: string;
          data?: { formulas: FormulaOcrItem[]; notes?: string };
          receipt?: { creditsCharged: number };
        };
        if (!res.ok || !payload.data?.formulas?.length) {
          throw new Error(payload.error || (en ? 'Formula recognition failed.' : '公式识别失败，请重试。'));
        }
        setFormulas(payload.data.formulas);
        setActiveId(payload.data.formulas[0].id);
        setFormulaIsSample(false);
        onCreditsChanged?.();
        updateStatus(
          en
            ? `Recognized ${payload.data.formulas.length} formula(s).`
            : `已识别 ${payload.data.formulas.length} 条公式，可复制图片或 TeX 源码。`,
          'success',
        );
      } catch (err) {
        updateStatus(err instanceof Error ? err.message : en ? 'Recognition failed.' : '识别未完成，请重试。', 'error');
      } finally {
        recognizing.current = false;
        setBusy(false);
      }
    },
    [en, getAiParams, hint, onCreditsChanged, postTool, updateStatus],
  );

  useEffect(() => {
    if (active && !busy && initialImage && autoRunKey !== undefined && autoRunKey !== lastAutoKeyRef.current) {
      lastAutoKeyRef.current = autoRunKey;
      onConsumeAutoRun?.();
      void recognize(initialImage);
    }
  }, [active, busy, initialImage, autoRunKey, onConsumeAutoRun, recognize]);

  const openCamera = async () => {
    updateStatus('', 'info');
    if (!navigator.mediaDevices?.getUserMedia) {
      updateStatus(en ? 'Camera unavailable; use photo upload instead.' : '当前浏览器不支持网页实时取景，请点「拍照 / 选图」调用系统相机。', 'error');
      return;
    }
    try {
      const session = ++cameraSession.current;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 } },
        audio: false,
      });
      if (session !== cameraSession.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      updateStatus(en ? 'Camera permission denied. Use photo upload instead.' : '未获取摄像头权限，可使用「拍照 / 选图」上传照片。', 'error');
    }
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      updateStatus(en ? 'Camera capture unavailable.' : '当前浏览器无法拍摄。', 'error');
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    canvas.width = 1;
    canvas.height = 1;
    stopCamera();
    void recognize(dataUrl);
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((it) => it.type.startsWith('image/'));
    if (!imgItem) return;
    e.preventDefault();
    const file = imgItem.getAsFile();
    if (file) await recognize(file);
  };

  const updateActiveLatex = (nextLatex: string) => {
    setFormulaIsSample(false);
    setFormulas((prev) => prev.map((f) => (f.id === activeFormula.id ? { ...f, latex: nextLatex } : f)));
  };

  const handleCopyPng = async () => {
    try {
      const res = await copyFormulaPngToClipboard(activeFormula.latex, {
        display: activeFormula.display,
        background: pngBg,
        scale: 3,
      });
      flashCopied(
        'png',
        en
          ? `Copied ${res.width}×${res.height} formula PNG to clipboard!`
          : `已复制 ${res.width}×${res.height} 超清公式图片（可直接粘贴至 Word / PPT / 微信）`,
      );
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : '复制图片失败，请尝试下载 PNG。', 'error');
    }
  };

  const handleDownloadPng = async () => {
    try {
      const res = await renderLatexToPng(activeFormula.latex, {
        display: activeFormula.display,
        background: pngBg,
        scale: 3,
      });
      triggerBlobDownload(res.blob, `pagewise-formula-${pngBg}.png`, 'image/png');
      flashCopied('dl-png', en ? 'Downloaded 3× PNG.' : '已下载 3× 超清公式 PNG。');
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : '导出 PNG 失败。', 'error');
    }
  };

  const handleDownloadSvg = async () => {
    try {
      const res = await renderLatexToPng(activeFormula.latex, {
        display: activeFormula.display,
        background: pngBg,
        scale: 2,
      });
      triggerBlobDownload(new Blob([res.svg], { type: 'image/svg+xml;charset=utf-8' }), 'pagewise-formula.svg', 'image/svg+xml');
      flashCopied('dl-svg', en ? 'Downloaded vector SVG.' : '已下载矢量公式 SVG。');
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : '导出 SVG 失败。', 'error');
    }
  };

  const handleCopyTex = async (wrap: 'raw' | 'inline' | 'block') => {
    const tex = activeFormula.latex.trim();
    const out = wrap === 'inline' ? `$${tex}$` : wrap === 'block' ? `$$\n${tex}\n$$` : tex;
    try {
      await navigator.clipboard.writeText(out);
    } catch (error) {
      updateStatus(error instanceof Error ? error.message : en ? 'Clipboard copy failed.' : '复制 LaTeX 失败，请手动复制。', 'error');
      return;
    }
    flashCopied(`tex-${wrap}`, en ? 'Copied LaTeX source.' : `已复制 ${wrap === 'raw' ? 'TeX 源码' : wrap === 'inline' ? '行内公式' : '块级公式'}。`);
  };

  const handleCopyWord = async () => {
    try {
      await copyFormulaWordMathML(activeFormula.latex, activeFormula.display);
      flashCopied('word', en ? 'Copied editable Word MathML equation.' : '已复制 Word / WPS 可编辑公式（Ctrl+V 直接粘贴）。');
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : 'Word 公式复制失败。', 'error');
    }
  };

  const handleSendVerify = () => {
    const bridge = latexToVerifierExpression(activeFormula.latex);
    if (!bridge.ok) {
      updateStatus(bridge.reason, 'error');
      return;
    }
    onSendToVerifier(bridge.expression);
  };

  return (
    <div className="pw-tool-pane pw-tool-pane--formula-ocr" aria-busy={busy} onPaste={(e) => void handlePaste(e)}>
      <div className="pw-tool-banner">
        <strong>{en ? 'Formula Capture (PNG + TeX)' : '拍照 / 框选公式转图与 TeX'}</strong>
        {(course || page) && (
          <small className="pw-tool-meta">
            {course}
            {page ? `${course ? ' · ' : ''}P.${page}` : ''}
          </small>
        )}
      </div>

      {busy && <span className="pw-light-rail" aria-hidden="true" />}
      <div className="pw-tool-upload-row">
        <label className="pw-upload-btn">
          <Upload size={14} aria-hidden="true" />
          <span>{en ? 'Photo / Upload' : '拍照 / 上传公式图'}</span>
          <input
            disabled={busy}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void recognize(f);
            }}
          />
        </label>
        <button type="button" onClick={() => (cameraOpen ? stopCamera() : void openCamera())}>
          <Camera size={14} aria-hidden="true" />
          {cameraOpen ? (en ? 'Close camera' : '关闭相机') : en ? 'Live camera' : '实时摄像头拍照'}
        </button>
        <input
          type="text"
          placeholder={en ? 'Optional hint (e.g. handwritten matrix / integral)' : '可选提示（如：手写三阶矩阵 / 分段函数）'}
          value={hint}
          onChange={(e) => setHint(e.target.value)}
        />
        {image && (
          <button type="button" className="primary" disabled={busy} onClick={() => void recognize(image)}>
            <Sparkles size={14} aria-hidden="true" />
            {busy ? (en ? 'Recognizing…' : '识别中…') : en ? 'Re-recognize' : '识别公式'}
          </button>
        )}
      </div>

      {cameraOpen && (
        <div className="pw-camera-box">
          <video ref={videoRef} playsInline muted className="pw-camera-video" />
          <div className="pw-camera-actions">
            <button type="button" className="primary" disabled={busy} onClick={captureFromCamera}>
              <Camera size={14} aria-hidden="true" /> {en ? 'Capture & Recognize' : '拍摄并识别'}
            </button>
            <button type="button" onClick={stopCamera}>{en ? 'Cancel' : '取消'}</button>
          </div>
        </div>
      )}

      <div className="pw-formula-grid">
        <div className="pw-formula-col">
          <span className="pw-col-label">{en ? 'Source Image (or paste Ctrl+V here)' : '原图对照（支持直接 Ctrl+V 粘贴截图）'}</span>
          {image ? (
            <div className="pw-source-img-frame">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image} alt={en ? 'Formula crop' : '公式原图'} />
            </div>
          ) : (
            <div className="pw-empty-drop">
              <ImageIcon size={22} aria-hidden="true" />
              <p>{en ? 'Upload, crop, or Ctrl+V paste.' : '上传、拍照、框选或 Ctrl+V 粘贴公式截图'}</p>
            </div>
          )}
        </div>

        <div className="pw-formula-col">
          <div className="pw-col-head">
            <span className="pw-col-label">{en ? 'Live Formula Render & TeX Source' : '实时渲染预览与 TeX 源码'}</span>
            {formulaIsSample && (
              <span className="pw-formula-sample-badge" role="status">
                {en ? 'Sample formula' : '示例公式'}
              </span>
            )}
            {formulas.length > 1 && (
              <div className="pw-pill-row">
                {formulas.map((f, idx) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={f.id === activeFormula.id}
                    onClick={() => setActiveId(f.id)}
                  >
                    {f.label || `#${idx + 1}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className={`pw-formula-render-box ${pngBg === 'transparent' ? 'is-checker' : ''}`}>
            <MarkdownAnswer content={`$$\n${activeFormula.latex}\n$$`} />
          </div>

          {activeFormula.uncertainty.length > 0 && (
            <div className="pw-warn-box" role="note">
              <strong>{en ? 'Check ambiguous symbols:' : '建议人工核对以下模糊符号：'}</strong>
              <span>{activeFormula.uncertainty.join(' · ')}</span>
            </div>
          )}

          <textarea
            aria-label={en ? 'LaTeX source code' : 'TeX 源代码'}
            value={activeFormula.latex}
            onChange={(e) => updateActiveLatex(e.target.value)}
            rows={4}
            spellCheck={false}
          />
          {formulaIsSample && (
            <p className="pw-formula-sample-note" role="note">
              {en
                ? 'This is a preview sample. Upload, recognize, or edit your own formula before saving it to page notes.'
                : '这是预览用示例。请先上传并识别，或编辑成你自己的公式，再存入本页笔记。'}
            </p>
          )}
        </div>
      </div>

      <div className="pw-export-group">
        <button type="button" onClick={() => void handleCopyTex('raw')}>
          {copiedKey === 'tex-raw' ? <Check size={14} /> : <Copy size={14} />}
          {en ? 'Copy LaTeX' : '复制 LaTeX'}
        </button>
        <button type="button" onClick={() => void handleCopyPng()}>
          {copiedKey === 'png' ? <Check size={14} /> : <ImageIcon size={14} />}
          {en ? 'Copy image' : '复制图片'}
        </button>
        {onSaveToNote && (
          <button
            type="button"
            disabled={saving || formulaIsSample}
            title={formulaIsSample
              ? (en ? 'Recognize or edit your own formula before saving.' : '请先识别或编辑自己的公式，再存入笔记。')
              : undefined}
            onClick={async () => {
              setSaving(true);
              try {
                const title = activeFormula.label || (course ? `${course} · 公式摘录` : '公式摘录');
                const pageTag = page ? `（第 ${page} 页）` : '';
                const ok = await onSaveToNote(
                  title,
                  `### ${title}${pageTag}\n\n$$\n${activeFormula.latex}\n$$\n\n\`\`\`latex\n${activeFormula.latex}\n\`\`\`\n`,
                );
                if (ok === false) {
                  updateStatus(en ? 'Failed to save note. Please retry.' : '写入笔记失败，请稍后重试。', 'error');
                } else {
                  flashCopied('note', en ? 'Saved formula to course notes.' : '已写入当前课程笔记。');
                }
              } catch (error) {
                updateStatus(error instanceof Error ? error.message : String(error), 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            <NotebookPen size={14} /> {en ? 'Save to page notes' : '存入本页笔记'}
          </button>
        )}

        <ToolOverflowMenu label={en ? 'More formula actions' : '更多公式操作'}>
          <label className="pw-inline-toggle">
            <span>{en ? 'Image BG:' : '图片底色：'}</span>
            <select value={pngBg} onChange={(e) => setPngBg(e.target.value as 'white' | 'transparent')}>
              <option value="white">{en ? 'White paper' : '纯白论文底'}</option>
              <option value="transparent">{en ? 'Transparent (PPT)' : '透明背景（PPT 推荐）'}</option>
            </select>
          </label>
          <button type="button" onClick={() => void handleDownloadPng()}>
            <Download size={14} /> PNG
          </button>
          <button type="button" onClick={() => void handleDownloadSvg()}>
            <Download size={14} /> SVG
          </button>
          <button type="button" onClick={() => void handleCopyTex('inline')}>
            $...$
          </button>
          <button type="button" onClick={() => void handleCopyTex('block')}>
            $$...$$
          </button>
          <button type="button" onClick={() => void handleCopyWord()}>
            {copiedKey === 'word' ? <Check size={14} /> : <Clipboard size={14} />}
            {en ? 'Copy for Word' : '复制 Word 公式'}
          </button>
          <button type="button" onClick={handleSendVerify}>
            <Wand2 size={14} /> {en ? 'Verify' : '送去验算'}
          </button>
        </ToolOverflowMenu>
      </div>

      {status && <output className="pw-tool-status" data-tone={statusTone} aria-live="polite">{status}</output>}
    </div>
  );
}
