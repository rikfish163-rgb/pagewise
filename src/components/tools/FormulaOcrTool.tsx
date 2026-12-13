'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clipboard,
  Copy,
  Download,
  Image as ImageIcon,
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
import { triggerBlobDownload } from '../../lib/academic-pdf-builder';
import type { FormulaOcrItem } from '../../lib/study-tools-contract';

export type ToolAiParams = {
  source?: 'personal';
  revision?: string;
  model?: string;
  maxCredits?: number;
};

type FormulaOcrToolProps = {
  en: boolean;
  course: string;
  docId?: string;
  page?: number;
  initialImage?: string;
  autoRunKey?: number;
  isPersonalModel: boolean;
  getAiParams: (cap: number) => Promise<ToolAiParams>;
  onCreditsChanged?: () => void;
  onSendToVerifier: (expression: string) => void;
  onSaveToNote?: (title: string, markdown: string) => void;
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
  en,
  course,
  page,
  initialImage,
  autoRunKey,
  isPersonalModel,
  getAiParams,
  onCreditsChanged,
  onSendToVerifier,
  onSaveToNote,
}: FormulaOcrToolProps) {
  const [image, setImage] = useState(initialImage ?? '');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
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
  const [pngBg, setPngBg] = useState<'white' | 'transparent'>('white');
  const [copiedKey, setCopiedKey] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastAutoKeyRef = useRef<number | undefined>(undefined);

  const activeFormula = formulas.find((f) => f.id === activeId) ?? formulas[0];

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const flashCopied = (key: string, msg: string) => {
    setCopiedKey(key);
    setStatus(msg);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 2000);
  };

  const recognize = useCallback(
    async (targetImage: string) => {
      if (!targetImage) {
        setStatus(en ? 'Upload, paste, or capture a formula image first.' : '请先拍照、粘贴截图或从讲义框选公式图片。');
        return;
      }
      setBusy(true);
      setStatus(en ? 'Recognizing formula into LaTeX…' : '正在识别公式并生成 TeX 源码…');
      try {
        const aiParams = await getAiParams(0.5);
        const res = await fetch('/api/study/tools/formula-ocr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: crypto.randomUUID(),
            image: targetImage,
            hint: hint.trim() || undefined,
            ...aiParams,
          }),
        });
        const payload = (await res.json()) as {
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
        onCreditsChanged?.();
        const creditNote =
          payload.receipt && payload.receipt.creditsCharged > 0
            ? en
              ? ` · ${payload.receipt.creditsCharged} credits`
              : ` · 本次消耗 ${payload.receipt.creditsCharged} 积分`
            : '';
        setStatus(
          (en
            ? `Recognized ${payload.data.formulas.length} formula(s)`
            : `已识别 ${payload.data.formulas.length} 条公式，可直接复制超清图片或 TeX 源码`) + creditNote,
        );
      } catch (err) {
        setStatus(err instanceof Error ? err.message : en ? 'Recognition failed.' : '识别未完成，请重试。');
      } finally {
        setBusy(false);
      }
    },
    [en, getAiParams, hint, onCreditsChanged],
  );

  useEffect(() => {
    if (initialImage && autoRunKey !== undefined && autoRunKey !== lastAutoKeyRef.current) {
      lastAutoKeyRef.current = autoRunKey;
      setImage(initialImage);
      void recognize(initialImage);
    }
  }, [initialImage, autoRunKey, recognize]);

  const openCamera = async () => {
    setStatus('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus(en ? 'Camera unavailable; use photo upload instead.' : '当前浏览器不支持网页实时取景，请点「拍照 / 选图」调用系统相机。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setStatus(en ? 'Camera permission denied. Use photo upload instead.' : '未获取摄像头权限，可使用「拍照 / 选图」上传照片。');
    }
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    canvas.width = 1;
    canvas.height = 1;
    stopCamera();
    setImage(dataUrl);
    void recognize(dataUrl);
  };

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await fileToCompressedDataUrl(file);
      setImage(dataUrl);
      await recognize(dataUrl);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '图片读取失败');
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((it) => it.type.startsWith('image/'));
    if (!imgItem) return;
    e.preventDefault();
    const file = imgItem.getAsFile();
    if (file) await handleFilePick(file);
  };

  const updateActiveLatex = (nextLatex: string) => {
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
      setStatus(err instanceof Error ? err.message : '复制图片失败，请尝试下载 PNG。');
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
      setStatus(err instanceof Error ? err.message : '导出 PNG 失败。');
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
      setStatus(err instanceof Error ? err.message : '导出 SVG 失败。');
    }
  };

  const handleCopyTex = async (wrap: 'raw' | 'inline' | 'block') => {
    const tex = activeFormula.latex.trim();
    const out = wrap === 'inline' ? `$${tex}$` : wrap === 'block' ? `$$\n${tex}\n$$` : tex;
    await navigator.clipboard.writeText(out);
    flashCopied(`tex-${wrap}`, en ? 'Copied LaTeX source.' : `已复制 ${wrap === 'raw' ? 'TeX 源码' : wrap === 'inline' ? '行内公式' : '块级公式'}。`);
  };

  const handleCopyWord = async () => {
    try {
      await copyFormulaWordMathML(activeFormula.latex, activeFormula.display);
      flashCopied('word', en ? 'Copied editable Word MathML equation.' : '已复制 Word / WPS 可编辑公式（Ctrl+V 直接粘贴）。');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Word 公式复制失败。');
    }
  };

  const handleSendVerify = () => {
    const bridge = latexToVerifierExpression(activeFormula.latex);
    if (!bridge.ok) {
      setStatus(bridge.reason);
      return;
    }
    onSendToVerifier(bridge.expression);
  };

  return (
    <div className="pw-tool-pane" onPaste={(e) => void handlePaste(e)}>
      <div className="pw-tool-banner">
        <div>
          <strong>{en ? 'Photo / Crop → Formula Image & LaTeX' : '拍照 / 框选转公式图片与 TeX 源码'}</strong>
          <small>
            {en
              ? 'Supports reader crop, phone camera, upload, or Ctrl+V screenshot. Exports 3× PNG, SVG, LaTeX, and Word MathML.'
              : '支持讲义框选、手机拍照、上传图片或 Ctrl+V 粘贴截图；本地生成 3× 超清可复制公式图片与标准 TeX 源码。'}
          </small>
        </div>
        <span className={`pw-cost-badge ${isPersonalModel ? 'is-local' : 'is-ai'}`}>
          {isPersonalModel
            ? en ? 'Personal API · 0 credits' : '个人 API · 0 站内积分'
            : en ? 'Vision AI · ≤0.5 credits' : '视觉 AI · 识别 ≤0.5 分 / 转图 0 分'}
        </span>
      </div>

      <div className="pw-tool-upload-row">
        <label className="pw-upload-btn">
          <Upload size={14} aria-hidden="true" />
          <span>{en ? 'Photo / Upload' : '拍照 / 上传公式图'}</span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleFilePick(f);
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
            <button type="button" className="primary" onClick={captureFromCamera}>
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
              <p>
                {en
                  ? 'Drag a box in the reader, upload a photo, or edit LaTeX on the right to export formula PNG for free.'
                  : '在讲义中拖框选择公式、点击上方拍照/上传，或直接在右侧编辑 LaTeX 免费导出高清公式图。'}
              </p>
            </div>
          )}
        </div>

        <div className="pw-formula-col">
          <div className="pw-col-head">
            <span className="pw-col-label">{en ? 'Live Formula Render & TeX Source' : '实时渲染预览与 TeX 源码'}</span>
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
        </div>
      </div>

      <div className="pw-export-bar">
        <div className="pw-export-group">
          <label className="pw-inline-toggle">
            <span>{en ? 'Image BG:' : '图片底色：'}</span>
            <select value={pngBg} onChange={(e) => setPngBg(e.target.value as 'white' | 'transparent')}>
              <option value="white">{en ? 'White paper' : '纯白论文底'}</option>
              <option value="transparent">{en ? 'Transparent (PPT)' : '透明背景（PPT 推荐）'}</option>
            </select>
          </label>
          <button type="button" className="primary" onClick={() => void handleCopyPng()}>
            {copiedKey === 'png' ? <Check size={14} /> : <ImageIcon size={14} />}
            {en ? 'Copy Formula PNG' : '复制公式图片 (PNG)'}
          </button>
          <button type="button" onClick={() => void handleDownloadPng()}>
            <Download size={14} /> PNG
          </button>
          <button type="button" onClick={() => void handleDownloadSvg()}>
            <Download size={14} /> SVG
          </button>
        </div>

        <div className="pw-export-group">
          <button type="button" onClick={() => void handleCopyTex('raw')}>
            {copiedKey === 'tex-raw' ? <Check size={14} /> : <Copy size={14} />}
            {en ? 'Copy TeX' : '复制 TeX 源码'}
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
          {onSaveToNote && (
            <button
              type="button"
              onClick={() => {
                const title = activeFormula.label || (course ? `${course} · 公式摘录` : '公式摘录');
                const pageTag = page ? `（第 ${page} 页）` : '';
                onSaveToNote(title, `### ${title}${pageTag}\n\n$$\n${activeFormula.latex}\n$$\n\n\`\`\`latex\n${activeFormula.latex}\n\`\`\`\n`);
                flashCopied('note', en ? 'Saved formula to course notes.' : '已写入当前课程笔记。');
              }}
            >
              <NotebookPen size={14} /> {en ? 'Save Note' : '存入笔记'}
            </button>
          )}
        </div>
      </div>

      {status && <output className="pw-tool-status" aria-live="polite">{status}</output>}
    </div>
  );
}
