'use client';

import { useToolRequest } from './useToolRequest';

import { useCallback, useEffect, useState } from 'react';
import { Check, Cloud, Copy, Download, FileCode2, FileText, History, Sparkles, Trash2, Upload } from 'lucide-react';
import MarkdownAnswer from '../MarkdownAnswer';
import { SpringLayoutGroup, SpringPill } from '../SpringPill';
import { buildExamPdf } from '../../lib/academic-pdf-builder';
import { triggerBlobDownload } from '../../lib/blob-download';
import { downloadCloudXelatexPdf } from '../../lib/cloud-latex-client';
import { extractPdfPagesForAi, parsePageRange } from '../../lib/pdf-purify';
import { examCoverage, type ExamSourcePage, type ExamPreset, type StoredExamPaper, type StoredExamPaperSummary } from '../../lib/study-tools-contract';
import {
  type ToolAiParams,
  type ToolStatusTone,
  ToolOverflowMenu,
  useSafeTimeout,
} from './FormulaOcrTool';
import { fetchPdfBytes, type ToolboxDocSummary } from './HandoutPurifierTool';

type SmartExamToolProps = {
  en: boolean;
  course: string;
  docs: ToolboxDocSummary[];
  activeDocId?: string;
  getAiParams: (cap: number) => Promise<ToolAiParams>;
  onCreditsChanged?: () => void;
};

export function SmartExamTool({
  en,
  course,
  docs,
  activeDocId,
  getAiParams,
  onCreditsChanged,
}: SmartExamToolProps) {
  const pdfDocs = docs.filter((d) => d.kind === 'pdf');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>(() => {
    if (activeDocId && pdfDocs.some((d) => d.id === activeDocId)) return [activeDocId];
    return pdfDocs[0] ? [pdfDocs[0].id] : [];
  });
  const [localPdf, setLocalPdf] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [pageRange, setPageRange] = useState('1-10');

  const [title, setTitle] = useState(en ? (course + ' Practice Exam').trim() : course ? `${course} 期末模拟试卷` : '课程综合模拟试卷');
  const [term, setTerm] = useState(en ? 'Fall 2026' : '2026—2027 学年第一学期');
  const [paperCode, setPaperCode] = useState<'A' | 'B' | 'C'>('A');
  const [preset, setPreset] = useState<ExamPreset>(en ? 'en_university' : 'cn_university');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [totalPoints, setTotalPoints] = useState(100);
  const [closedBook, setClosedBook] = useState(true);
  const [showSealLine, setShowSealLine] = useState(true);
  const [difficulty, setDifficulty] = useState<'basic' | 'balanced' | 'challenge'>('balanced');
  const [includeCourseMemory, setIncludeCourseMemory] = useState(Boolean(course));
  const [coverageText, setCoverageText] = useState('');

  const [counts, setCounts] = useState({
    single: 4,
    blank: 3,
    calculation: 3,
    short: 2,
    proof: 1,
  });

  const [history, setHistory] = useState<StoredExamPaperSummary[]>([]);
  const [activeExam, setActiveExam] = useState<StoredExamPaper | null>(null);
  const [viewMode, setViewMode] = useState<'blank' | 'solution' | 'tex'>('blank');
  const postTool = useToolRequest();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [statusTone, setStatusTone] = useState<ToolStatusTone>('info');
  const [copiedTex, setCopiedTex] = useState(false);
  const scheduleCopyReset = useSafeTimeout();
  const updateStatus = useCallback((msg: string, tone: ToolStatusTone = 'info') => {
    setStatus(msg);
    setStatusTone(tone);
  }, []);

  const totalQuestions =
    counts.single + counts.blank + counts.calculation + counts.short + counts.proof;

  const loadHistory = useCallback(async (signal?: AbortSignal): Promise<StoredExamPaperSummary[] | null> => {
    try {
      const url = '/api/study/tools/exams' + (course ? `?course=${encodeURIComponent(course)}` : '');
      const res = await fetch(url, { signal });
      if (!res.ok) return null;
      const data = (await res.json()) as { exams?: StoredExamPaperSummary[] };
      return Array.isArray(data.exams) ? data.exams : null;
    } catch {
      return null;
    }
  }, [course]);

  const refreshHistory = useCallback(async () => {
    const list = await loadHistory();
    if (list) setHistory(list);
  }, [loadHistory]);

  useEffect(() => {
    const controller = new AbortController();
    void loadHistory(controller.signal).then((list) => {
      if (!controller.signal.aborted && list) setHistory(list);
    });
    return () => controller.abort();
  }, [loadHistory]);

  const toggleDoc = (id: string) => {
    setSelectedDocIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleLocalUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      updateStatus(en ? 'Please upload a PDF document.' : '请上传 PDF 格式课程资料。', 'error');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    setLocalPdf({ name: file.name, bytes });
    updateStatus(en ? `Attached local PDF: ${file.name}` : `已添加本地资料：${file.name}`, 'success');
  };

  const handleGenerate = async () => {
    if (selectedDocIds.length === 0 && !localPdf) {
      updateStatus(en ? 'Select at least one uploaded course PDF or attach a local PDF.' : '请至少勾选一份已上传课程资料或附加本地 PDF。', 'error');
      return;
    }
    if (totalQuestions < 1 || totalQuestions > 35) {
      updateStatus(en ? 'Total questions must be between 1 and 35.' : '总题数须在 1 到 35 题之间。', 'error');
      return;
    }

    setBusy(true);
    updateStatus(en ? 'Extracting course materials and drafting exam paper…' : '正在解析所选上传资料并智能命制标准模拟试卷…', 'info');
    try {
      const aggregatedPages: ExamSourcePage[] = [];
      const requested = parsePageRange(pageRange, 2000);
      if (!requested.length) throw new Error(en ? 'Invalid page range.' : '请输入有效页码。');
      let remainingImageBudget = 2;

      const sources: Array<{ id?: string; name: string; bytes: Uint8Array }> = [];
      for (const id of selectedDocIds) {
        const meta = pdfDocs.find((d) => d.id === id);
        if (!meta) throw new Error(en ? 'Document no longer available.' : '所选文档已不可用。');
        sources.push({ id, name: meta.name, bytes: await fetchPdfBytes(id) });
      }
      if (localPdf) {
        sources.push({ name: localPdf.name, bytes: localPdf.bytes });
      }

      if (new Set(sources.map(s => s.name)).size !== sources.length)
        throw new Error(en ? 'Select PDFs with distinct names.' : '存在同名讲义，无法区分来源，请分别组卷。');
      const perDocMaxPages = Math.max(4, Math.floor(20 / Math.max(1, sources.length)));
      for (const src of sources) {
        const wanted = requested.slice(0, perDocMaxPages);
        const extracted = await extractPdfPagesForAi(src.bytes, wanted, {
          includeImages: remainingImageBudget > 0,
          maxImages: Math.min(2, remainingImageBudget),
          onlyImagesForSparseText: true,
          purifyBeforeVision: true,
          maxCharsPerPage: 1800,
        });
        for (const p of extracted.pages) {
          if (p.imageDataUrl) remainingImageBudget -= 1;
          aggregatedPages.push({ docName: src.name, ...p });
        }
      }

      const coverage = examCoverage(aggregatedPages);
      if (!coverage.included.length) {
        throw new Error(en ? 'Could not extract pages from selected documents.' : '所选页码范围超出讲义总页数，请调整页码范围。');
      }

      const summary = sources.map(src => {
        const pages = coverage.included.filter(p => p.docName === src.name);
        const omitted = requested.length - pages.length;
        const pageList = pages.map(p => 'P' + p.page + (p.truncated ? '*' : '') + (p.imageDataUrl ? '+' : '')).join(', ');
        return src.name + ' · ' + (pageList || '—') + (omitted ? (en ? ' · omitted ' : ' · 未纳入 ') + omitted : '');
      }).join('\n');
      setCoverageText(summary);
      const aiParams = await getAiParams(4);
      const { res, payload: data } = await postTool('exam-generate', {
        course,
        title: title.trim() || (en ? 'Practice Exam' : `${course || '课程'}模拟试卷`),
        term: term.trim() || undefined,
        paperCode,
        preset,
        closedBook,
        showSealLine,
        durationMinutes,
        totalPoints,
        difficulty,
        includeCourseMemory,
        counts,
        sourceDocIds: sources.flatMap(s => s.id && coverage.included.some(p => p.docName === s.name) ? [s.id] : []),
        pages: aggregatedPages,
        ...aiParams,
      });
      const payload = data as {
        ok?: boolean;
        error?: string;
        exam?: StoredExamPaper;
        receipt?: { creditsCharged: number };
      };
      if (!res.ok || !payload.exam) {
        throw new Error(payload.error || (en ? 'Exam generation failed.' : '智能组卷失败，请稍后重试。'));
      }
      setActiveExam(payload.exam);
      setViewMode('blank');
      onCreditsChanged?.();
      void refreshHistory();
      updateStatus(
        en
          ? `Practice exam ready (${payload.exam.questionCount} questions, ${payload.exam.totalPoints} pts).`
          : `模拟试卷已生成（共 ${payload.exam.questionCount} 题，满分 ${payload.exam.totalPoints} 分）。`,
        'success',
      );
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : '组卷失败。', 'error');
    } finally {
      setBusy(false);
    }
  };

  const loadSavedExam = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/study/tools/exams/${encodeURIComponent(id)}`);
      const data = (await res.json()) as { exam?: StoredExamPaper; error?: string };
      if (!res.ok || !data.exam) throw new Error(data.error || '加载试卷失败');
      setActiveExam(data.exam);
      updateStatus(en ? 'Loaded saved exam.' : '已载入历史试卷。', 'success');
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : '加载失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const deleteSavedExam = async (id: string) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/study/tools/exams/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!response.ok) throw new Error(en ? 'Could not delete the exam.' : '删除试卷失败。');
      if (activeExam?.id === id) setActiveExam(null);
      setHistory(items => items.filter(item => item.id !== id));
    } catch (error) {
      updateStatus(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async (mode: 'blank' | 'solution') => {
    if (!activeExam) return;
    setBusy(true);
    updateStatus(
      mode === 'blank'
        ? en ? 'Rendering Blank Standard Exam PDF…' : '正在本地渲染空白标准试卷 A4 PDF…'
        : en ? 'Rendering Solutions & Rubric PDF…' : '正在本地渲染独立答案与评分解析 A4 PDF…',
      'info',
    );
    try {
      const bytes = await buildExamPdf(activeExam.paper, mode);
      const suffix = en ? mode + '_' + activeExam.paper.paperCode : mode === 'blank' ? `模拟试卷_${activeExam.paper.paperCode}卷` : `参考答案与解析_${activeExam.paper.paperCode}卷`;
      triggerBlobDownload(bytes, `${activeExam.title}_${suffix}.pdf`, 'application/pdf');
      updateStatus(
        mode === 'blank'
          ? en ? 'Blank Exam PDF downloaded.' : '空白模拟卷 PDF 已下载。'
          : en ? 'Solutions & Grading Rubric PDF downloaded.' : '参考答案与解析 PDF 已下载。',
        'success',
      );
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : 'PDF 导出失败。', 'error');
    } finally {
      setBusy(false);
    }
  };

  const downloadCloudPdf = async (mode: 'blank' | 'solution') => {
    if (!activeExam) return;
    setBusy(true);
    updateStatus(
      mode === 'blank'
        ? en
          ? 'Compiling Blank Exam vector PDF…'
          : '正在云端编译空白试卷矢量 PDF…'
        : en
          ? 'Compiling Solutions vector PDF…'
          : '正在云端编译答案解析矢量 PDF…',
      'info',
    );
    try {
      const suffix = en ? mode + '_' + activeExam.paper.paperCode : mode === 'blank' ? `XeLaTeX模拟试卷_${activeExam.paper.paperCode}卷` : `XeLaTeX答案解析_${activeExam.paper.paperCode}卷`;
      const res = await downloadCloudXelatexPdf(
        activeExam.id
          ? { kind: 'exam', examId: activeExam.id, mode }
          : { kind: 'exam_doc', paper: activeExam.paper, mode },
        `${activeExam.title}_${suffix}.pdf`,
      );
      updateStatus(
        mode === 'blank'
          ? en
            ? `Blank Exam vector PDF downloaded (${(res.bytes / 1024).toFixed(0)} KB).`
            : `云端空白试卷 PDF 已下载（${(res.bytes / 1024).toFixed(0)} KB）。`
          : en
            ? `Solutions vector PDF downloaded (${(res.bytes / 1024).toFixed(0)} KB).`
            : `云端答案解析 PDF 已下载（${(res.bytes / 1024).toFixed(0)} KB）。`,
        'success',
      );
    } catch (err) {
      updateStatus(err instanceof Error ? err.message : '云端 XeLaTeX 编译失败，请先使用本地即时 PDF 导出。', 'error');
    } finally {
      setBusy(false);
    }
  };

  const downloadTex = (mode: 'blank' | 'solution') => {
    if (!activeExam) return;
    const src = mode === 'blank' ? activeExam.texBlank : activeExam.texSolution;
    const suffix = en ? mode + '_' + activeExam.paper.paperCode : mode === 'blank' ? '空白卷' : '答案解析卷';
    triggerBlobDownload(
      new Blob([src], { type: 'application/x-tex;charset=utf-8' }),
      `${activeExam.title}_${suffix}.tex`,
      'application/x-tex',
    );
  };

  return (
    <div className="pw-tool-pane">
      <div className="pw-tool-banner">
        <strong>{en ? 'Smart Exam Generator' : '资料智能组卷'}</strong>
      </div>

      <div className="pw-exam-source-box">
        <span className="pw-col-label">{en ? '1. Source PDFs' : '① 命题资料'}</span>
        <small>{en
          ? 'Up to 4 library PDFs and 1 local PDF (up to 20 pages per exam).'
          : '最多可选 4 份讲义与 1 份本地 PDF（单次最多提取 20 页）。'}</small>
        {coverageText && <pre className="pw-code-preview">{en ? 'Last extraction' : '上次提取范围'}{'\n'}{coverageText}</pre>}
        <div className="pw-doc-chips">
          {pdfDocs.map((d) => {
            const checked = selectedDocIds.includes(d.id);
            return (
              <label key={d.id} className={`pw-doc-chip ${checked ? 'is-selected' : ''}`}>
                <input type="checkbox" disabled={!checked && selectedDocIds.length >= 4} checked={checked} onChange={() => toggleDoc(d.id)} />
                <span>{d.name}</span>
              </label>
            );
          })}
          <label className="pw-upload-btn">
            <Upload size={13} />
            <span>{localPdf ? localPdf.name : en ? '+ Attach local PDF' : '+ 附加本地 PDF'}</span>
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

        <div className="pw-purify-params">
          <label>
            <span>{en ? 'Page range per doc' : '每份资料页码范围'}</span>
            <input type="text" value={pageRange} onChange={(e) => setPageRange(e.target.value)} placeholder="1-10" />
          </label>
          <label className="pw-check-item">
            <input
              type="checkbox"
              disabled={!course}
              checked={includeCourseMemory}
              onChange={(e) => setIncludeCourseMemory(e.target.checked)}
            />
            <span>{en ? 'Weight my weak spots & notes' : '融入本课程历史薄弱点与笔记加权出题'}</span>
          </label>
        </div>
      </div>

      <div className="pw-purify-params">
        <label>
          <span>{en ? 'Exam title' : '试卷标题'}</span>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          <span>{en ? 'Term / Header' : '学年学期'}</span>
          <input type="text" value={term} onChange={(e) => setTerm(e.target.value)} />
        </label>
        <label className="pw-exam-preset-field">
          <span>{en ? 'Template style' : '试卷版式'}</span>
          <select value={preset} onChange={(e) => setPreset(e.target.value as ExamPreset)}>
            <option value="cn_university">{en ? 'Chinese university exam' : '中国高校标准期末卷（得分表 / 密封线）'}</option>
            <option value="en_university">University Exam (Rubric)</option>
          </select>
        </label>
        <label>
          <span>{en ? 'Difficulty' : '难度分布'}</span>
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as 'basic' | 'balanced' | 'challenge')}>
            <option value="basic">{en ? 'Foundational' : '基础巩固'}</option>
            <option value="balanced">{en ? 'Balanced Exam' : '均衡期末考纲'}</option>
            <option value="challenge">{en ? 'Challenge / Honors' : '综合拔高'}</option>
          </select>
        </label>
        <label>
          <span>{en ? 'Total points' : '卷面满分'}</span>
          <input type="number" min={10} max={300} value={totalPoints} onChange={(e) => setTotalPoints(Number(e.target.value) || 100)} />
        </label>
        <label>
          <span>{en ? 'Duration (min)' : '考试时长（分）'}</span>
          <input type="number" min={15} max={300} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value) || 120)} />
        </label>
        <label>
          <span>{en ? 'Paper Code' : '卷别'}</span>
          <select value={paperCode} onChange={(e) => setPaperCode(e.target.value as 'A' | 'B' | 'C')}>
            <option value="A">{en ? 'Paper A' : 'A 卷'}</option>
            <option value="B">{en ? 'Paper B' : 'B 卷'}</option>
            <option value="C">{en ? 'Paper C' : 'C 卷'}</option>
          </select>
        </label>
        <div className="pw-inline-checks">
          <label className="pw-check-item">
            <input type="checkbox" checked={closedBook} onChange={(e) => setClosedBook(e.target.checked)} />
            <span>{en ? 'Closed book' : '闭卷'}</span>
          </label>
          {preset === 'cn_university' && (
            <label className="pw-check-item">
              <input type="checkbox" checked={showSealLine} onChange={(e) => setShowSealLine(e.target.checked)} />
              <span>{en ? 'Seal line' : '左侧密封线'}</span>
            </label>
          )}
        </div>
      </div>

      <div className="pw-question-counts">
        <span className="pw-col-label">
          {en ? `2. Question Mix (${totalQuestions})` : `② 题型题量（共 ${totalQuestions} 题）`}
        </span>
        <div className="pw-count-grid">
          {(
            [
              ['single', en ? 'MCQ' : '单选题'],
              ['blank', en ? 'Fill-in' : '填空题'],
              ['calculation', en ? 'Calc' : '计算题'],
              ['short', en ? 'Short' : '简答题'],
              ['proof', en ? 'Proof' : '证明题'],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              <span>{label}</span>
              <input
                type="number"
                min={0}
                max={15}
                value={counts[key]}
                onChange={(e) => setCounts((c) => ({ ...c, [key]: Math.max(0, Math.min(15, Number(e.target.value) || 0)) }))}
              />
            </label>
          ))}
        </div>
      </div>

      <div className="pw-action-row">
        <button type="button" className="primary" disabled={busy} onClick={() => void handleGenerate()}>
          <Sparkles size={14} />
          {busy ? (en ? 'Generating Standard Exam…' : '正在智能命题并生成标准卷…') : en ? 'Generate Standard Exam Suite' : '一键智能组卷（PDF + LaTeX 三件套）'}
        </button>
      </div>

      {history.length > 0 && (
        <div className="pw-exam-history">
          <span className="pw-col-label">
            <History size={13} /> {en ? 'Saved Exams' : '历史试卷'}
          </span>
          <div className="pw-history-list">
            {history.slice(0, 6).map((item) => (
              <div key={item.id} className={`pw-history-chip ${activeExam?.id === item.id ? 'is-active' : ''}`}>
                <button type="button" disabled={busy} onClick={() => void loadSavedExam(item.id)}>
                  <strong>{item.title}</strong>
                  <small>{item.questionCount} {en ? 'questions' : '题'} · {item.totalPoints} {en ? 'pts' : '分'}</small>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={en ? 'Delete exam' : '删除试卷'}
                  onClick={() => void deleteSavedExam(item.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeExam && (
        <div className="pw-result-card">
          <div className="pw-result-head">
            <div>
              <strong>{activeExam.paper.title} {en ? '(Paper ' + activeExam.paper.paperCode + ')' : '（' + activeExam.paper.paperCode + ' 卷）'}</strong>
              <small>
                {activeExam.questionCount} {en ? 'questions' : '题'} · {activeExam.paper.totalPoints} {en ? 'pts' : '分'} · {activeExam.paper.durationMinutes} {en ? 'min' : '分钟'}
              </small>
            </div>
            <div className="pw-export-group">
              <button type="button" className="primary" disabled={busy} onClick={() => void downloadPdf('blank')}>
                <Download size={14} /> {en ? 'Blank Exam PDF' : '下载空白试卷 PDF'}
              </button>
              <button type="button" disabled={busy} onClick={() => void downloadPdf('solution')}>
                <FileText size={14} /> {en ? 'Solutions PDF' : '下载答案解析 PDF'}
              </button>
              <button
                type="button"
                disabled={busy}
                title={en ? 'Cloud XeLaTeX Blank Exam vector PDF' : '云端 XeLaTeX 精编空白试卷（矢量文字、装订密封线）'}
                onClick={() => void downloadCloudPdf('blank')}
              >
                <Cloud size={14} /> {en ? 'Cloud XeLaTeX Blank' : '云端 XeLaTeX 空白卷'}
              </button>
              <button
                type="button"
                disabled={busy}
                title={en ? 'Cloud XeLaTeX Solutions vector PDF' : '云端 XeLaTeX 精编答案解析（矢量文字）'}
                onClick={() => void downloadCloudPdf('solution')}
              >
                <Cloud size={14} /> {en ? 'Cloud XeLaTeX Solutions' : '云端 XeLaTeX 解析卷'}
              </button>
              <ToolOverflowMenu label={en ? 'More export actions' : '更多导出操作'}>
                <button type="button" onClick={() => downloadTex('blank')}>
                  <FileCode2 size={14} /> {en ? 'Blank .tex' : '空白卷 .tex'}
                </button>
                <button type="button" onClick={() => downloadTex('solution')}>
                  <FileCode2 size={14} /> {en ? 'Solutions .tex' : '解析卷 .tex'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(activeExam.texBlank);
                      setCopiedTex(true);
                      updateStatus(en ? 'Copied .tex source.' : '已复制 .tex 源码。', 'success');
                      scheduleCopyReset(() => setCopiedTex(false), 1800);
                    } catch (err) {
                      updateStatus(
                        err instanceof Error ? err.message : en ? 'Clipboard copy failed.' : '复制 .tex 失败，请手动复制。',
                        'error',
                      );
                    }
                  }}
                >
                  {copiedTex ? <Check size={14} /> : <Copy size={14} />}
                  {en ? 'Copy .tex' : '复制 .tex'}
                </button>
              </ToolOverflowMenu>
            </div>
          </div>

          <SpringLayoutGroup id="pw-exam-view-submodes">
            <div className="pw-submode-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={viewMode === 'blank'} onClick={() => setViewMode('blank')}>
                {viewMode === 'blank' && <SpringPill layoutId="pw-exam-view-pill" className="pw-submode-pill" />}
                <span className="pw-submode-label">{en ? 'Blank Paper Preview' : '空白模拟卷预览'}</span>
              </button>
              <button type="button" role="tab" aria-selected={viewMode === 'solution'} onClick={() => setViewMode('solution')}>
                {viewMode === 'solution' && <SpringPill layoutId="pw-exam-view-pill" className="pw-submode-pill" />}
                <span className="pw-submode-label">{en ? 'Solutions & Rubric' : '答案解析与评分标准'}</span>
              </button>
              <button type="button" role="tab" aria-selected={viewMode === 'tex'} onClick={() => setViewMode('tex')}>
                {viewMode === 'tex' && <SpringPill layoutId="pw-exam-view-pill" className="pw-submode-pill" />}
                <span className="pw-submode-label">LaTeX (.tex)</span>
              </button>
            </div>
          </SpringLayoutGroup>

          {viewMode === 'tex' ? (
            <pre className="pw-code-preview">{activeExam.texBlank}</pre>
          ) : (
            <div className="pw-exam-preview">
              {activeExam.paper.sections.map((sec, sIdx) => (
                <div key={sIdx} className="pw-exam-sec">
                  <h4>
                    {sIdx + 1}. {sec.title}
                    {en
                      ? ` (${sec.questions.reduce((s, q) => s + q.points, 0)} pts)`
                      : `（${sec.questions.reduce((s, q) => s + q.points, 0)} 分）`}
                  </h4>
                  {sec.questions.map((q, qIdx) => (
                    <div key={q.id} className="pw-exam-q">
                      <div className="pw-exam-q-head">
                        <strong>
                          ({qIdx + 1}) [{q.points} {en ? 'pts' : '分'}]
                        </strong>
                        {q.sourcePages.length > 0 && (
                          <small>
                            {q.sourceDocName ? `${q.sourceDocName} · ` : ''}P.{q.sourcePages.join(', ')}
                          </small>
                        )}
                      </div>
                      <MarkdownAnswer content={q.stem} />
                      {q.options && q.options.length > 0 && (
                        <ul className="pw-exam-opts">
                          {q.options.map((opt, oi) => (
                            <li key={oi}>
                              <MarkdownAnswer content={opt} />
                            </li>
                          ))}
                        </ul>
                      )}
                      {viewMode === 'solution' && (
                        <div className="pw-exam-sol">
                          <strong>{en ? 'Answer:' : '参考答案：'}</strong>
                          <MarkdownAnswer content={q.answer} />
                          <strong>{en ? 'Explanation:' : '解析：'}</strong>
                          <MarkdownAnswer content={q.explanation} />
                          {q.rubric.length > 0 && (
                            <small>
                              {en ? 'Rubric: ' : '评分细则：'}
                              {q.rubric.map((r) => en ? `${r.step} (${r.points} pts)` : `${r.step}（${r.points}分）`).join(' / ')}
                            </small>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {status && <output className="pw-tool-status" data-tone={statusTone} aria-live="polite">{status}</output>}
    </div>
  );
}
