'use client';

import { useLocale } from './LocaleProvider';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, FilePlus2, NotebookPen, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import {
  DEFAULT_NOTE_AI_SETTINGS,
  getOrCreateNoteAiAttempt,
  isQuoteChangedError,
  type NoteAiAttempt,
  type NoteAiRouteResult,
  type NoteAiSettings,
} from '../lib/note-ai-settings';
import {
  NOTE_SYNTHESIS_STYLE_LABELS,
  NOTE_SYNTHESIS_STYLES,
  synthesizeNoteDeterministic,
  type NoteSynthesisInput,
  type NoteSynthesisStyle,
  type SynthesizedNoteDraft,
} from '../lib/note-synthesis';
import {
  noteExcerpt, noteNumber, noteSaveChoiceLabel, noteSaveScopeLabel,
  type NoteSaveChoice, type NoteSaveIntent, type StudyNote,
} from '../lib/notebook-model';
import MarkdownAnswer from './MarkdownAnswer';
import './note-save.css';
import { translate, type Locale } from '../lib/i18n';

export type NoteSaveReceipt = {
  status: 'saving' | 'saved' | 'error';
  noteId?: string;
  noteNumber?: number;
  noteTitle?: string;
  error?: string;
};

export type NoteSaveRouteInfo = NoteAiRouteResult & {
  routeKey: string;
};

export type NoteSaveDialogProps = {
  intent: NoteSaveIntent | null;
  notes: StudyNote[];
  onConfirm: (choice: NoteSaveChoice) => void;
  onClose: () => void;
  busy?: boolean;
  receipt?: NoteSaveReceipt;
  suspended?: boolean;
  noteAiSettings?: NoteAiSettings;
  noteAiRouteForStyle?: (style: NoteSynthesisStyle, rawLength: number) => NoteSaveRouteInfo;
  onOpenNoteAiSettings?: () => void;
  onAiSynthesize?: (input: NoteSynthesisInput, options: { attempt: NoteAiAttempt }) => Promise<SynthesizedNoteDraft>;
  modelLabel?: string;
  defaultRefineStyle?: NoteSynthesisStyle;
};

const dateLabel = (value: number, locale: Locale) =>
  Number.isFinite(value) ? new Intl.DateTimeFormat(locale, { month: locale === 'en' ? 'short' : 'numeric', day: 'numeric' }).format(value) : '';

function cleanPreviewMarkdown(raw: string): string {
  return raw
    .replace(/(?<!!)\[([^\]]+)\]\(https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(\/\?[^)\s]+)\)/gi, '[$1]($2)')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function sourceLine(source: NoteSaveIntent['sources'][number], locale: Locale = 'zh-CN'): string {
  return [source.project, source.page ? translate(locale, '第 {page} 页', { page: source.page }) : ''].filter(Boolean).join(' · ')
    || translate(locale, '未标注来源');
}

function buildSynthesisInput(intent: NoteSaveIntent, style: NoteSynthesisStyle): NoteSynthesisInput {
  const firstSource = intent.sources[0];
  return {
    project: firstSource?.project ?? '学习笔记',
    docId: firstSource?.docId,
    threadId: firstSource?.threadId,
    style,
    titleHint: intent.title,
    rawText: intent.text,
    sources: intent.sources,
  };
}

export default function NoteSaveDialog({
  intent,
  notes,
  onConfirm,
  onClose,
  busy = false,
  receipt,
  suspended = false,
  noteAiSettings = DEFAULT_NOTE_AI_SETTINGS,
  noteAiRouteForStyle,
  onOpenNoteAiSettings,
  onAiSynthesize,
  modelLabel,
  defaultRefineStyle = 'structured',
}: NoteSaveDialogProps) {
  const { t, locale } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const doneButton = useRef<HTMLButtonElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const resumeFocusRef = useRef(false);
  const mountedRef = useRef(true);
  const sessionGenRef = useRef(0);
  const activeKeyRef = useRef('');
  const attemptsRef = useRef(new Map<string, NoteAiAttempt>());

  const titleId = useId(), searchId = useId(), customTitleId = useId();
  const [prevIntent, setPrevIntent] = useState<NoteSaveIntent | null>(intent);
  const [prevSuspendGate, setPrevSuspendGate] = useState<boolean>(!noteAiSettings.enabled || suspended);
  const [prevActiveCacheKey, setPrevActiveCacheKey] = useState<string>('');
  const [mode, setMode] = useState<'create' | 'append'>('create');
  const [targetsRendered, setTargetsRendered] = useState(false);
  const [targetsOpen, setTargetsOpen] = useState(false);
  const targetsShellRef = useRef<HTMLDivElement>(null);
  const targetsRafRef = useRef<number | null>(null);
  const targetsTimerRef = useRef<number | null>(null);
  const [targetId, setTargetId] = useState('');
  const [query, setQuery] = useState('');
  const [refineStyle, setRefineStyle] = useState<NoteSynthesisStyle>(defaultRefineStyle);
  const [aiDraftsByKey, setAiDraftsByKey] = useState<Record<string, SynthesizedNoteDraft>>({});
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiError, setAiError] = useState('');
  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [removedTags, setRemovedTags] = useState<string[]>([]);

  const noteAiEnabled = noteAiSettings.enabled;
  const suspendGate = !noteAiEnabled || suspended;

  if (prevIntent !== intent) {
    setPrevIntent(intent);
    setPrevSuspendGate(suspendGate);
    setMode('create');
    setTargetsRendered(false);
    setTargetsOpen(false);
    setTargetId('');
    setQuery('');
    setRefineStyle(defaultRefineStyle);
    setAiDraftsByKey({});
    setAiBusy(false);
    setAiSaving(false);
    setAiError('');
    setCustomTitle(null);
    setRemovedTags([]);
  } else if (prevSuspendGate !== suspendGate) {
    setPrevSuspendGate(suspendGate);
    if (suspendGate) {
      setAiBusy(false);
      setAiSaving(false);
      setAiError('');
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionGenRef.current += 1;
      if (targetsRafRef.current !== null) window.cancelAnimationFrame(targetsRafRef.current);
      if (targetsTimerRef.current !== null) window.clearTimeout(targetsTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const shell = targetsShellRef.current;
    if (shell) shell.inert = !targetsOpen;
  }, [targetsOpen, targetsRendered]);

  const handleSelectMode = useCallback((nextMode: 'create' | 'append') => {
    if (targetsRafRef.current !== null) {
      window.cancelAnimationFrame(targetsRafRef.current);
      targetsRafRef.current = null;
    }
    if (targetsTimerRef.current !== null) {
      window.clearTimeout(targetsTimerRef.current);
      targetsTimerRef.current = null;
    }
    setMode(nextMode);
    const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (nextMode === 'append') {
      setTargetsRendered(true);
      if (reduced) {
        setTargetsOpen(true);
      } else {
        targetsRafRef.current = window.requestAnimationFrame(() => {
          targetsRafRef.current = null;
          setTargetsOpen(true);
        });
      }
      return;
    }
    setTargetsOpen(false);
    if (reduced) {
      setTargetsRendered(false);
    } else {
      targetsTimerRef.current = window.setTimeout(() => {
        targetsTimerRef.current = null;
        setTargetsRendered(false);
      }, 240);
    }
  }, []);

  // Reset attempt IDs and invalidate in-flight synthesis whenever intent changes or dialog closes.
  useEffect(() => {
    sessionGenRef.current += 1;
    attemptsRef.current.clear();
  }, [intent]);

  // Invalidate in-flight synthesis if AI mode toggles or modal suspends into Settings.
  useEffect(() => {
    if (suspendGate) {
      sessionGenRef.current += 1;
    }
  }, [suspendGate]);

  // Single native modal host: suspend dialog when Settings opens, restore cleanly on return.
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (intent && !suspended) {
      if (!node.open) node.showModal();
      if (resumeFocusRef.current) {
        resumeFocusRef.current = false;
        window.requestAnimationFrame(() => {
          settingsTriggerRef.current?.focus({ preventScroll: true });
        });
      }
    } else if (node.open) {
      node.close();
    }
  }, [intent, suspended]);

  const rawLength = intent?.text.length ?? 0;
  const routeInfo = useMemo<NoteSaveRouteInfo | null>(() => {
    if (!intent || !noteAiEnabled) return null;
    if (noteAiRouteForStyle) return noteAiRouteForStyle(refineStyle, rawLength);
    return {
      model: undefined,
      label: modelLabel ?? '',
      routedBy: noteAiSettings.modelMode,
      fallbackFromManual: false,
      tier: refineStyle === 'weakness_review' || refineStyle === 'feynman' || rawLength >= 1200 ? 'deep' : 'fast',
      routeKey: `${noteAiSettings.modelMode}:${noteAiSettings.model ?? ''}:${modelLabel ?? ''}`,
    };
  }, [intent, noteAiEnabled, noteAiRouteForStyle, refineStyle, rawLength, modelLabel, noteAiSettings.modelMode, noteAiSettings.model]);

  const activeCacheKey = routeInfo ? `${refineStyle}::${routeInfo.routeKey}` : '';
  if (prevActiveCacheKey !== activeCacheKey) {
    setPrevActiveCacheKey(activeCacheKey);
    if (aiBusy || aiSaving) {
      setAiBusy(false);
      setAiSaving(false);
      setAiError('');
    }
  }
  useEffect(() => {
    sessionGenRef.current += 1;
    activeKeyRef.current = activeCacheKey;
  }, [activeCacheKey]);

  const cachedAiDraft = activeCacheKey ? aiDraftsByKey[activeCacheKey] ?? null : null;

  const deterministicDraft = useMemo(() => {
    if (!intent || !noteAiEnabled) return null;
    return synthesizeNoteDeterministic(buildSynthesisInput(intent, refineStyle));
  }, [intent, noteAiEnabled, refineStyle]);

  const activeDraft = noteAiEnabled ? (cachedAiDraft ?? deterministicDraft) : null;
  const activeTags = useMemo(() => {
    if (!activeDraft) return [];
    const dropped = new Set(removedTags);
    return activeDraft.tags.filter(tag => !dropped.has(tag));
  }, [activeDraft, removedTags]);

  const intentThreadIds = useMemo(
    () => new Set((intent?.sources ?? []).flatMap(source => (source.threadId ? [source.threadId] : []))),
    [intent],
  );

  const term = query.trim().toLocaleLowerCase();
  const matching = useMemo(() => notes.filter(note => !term || `${noteNumber(note.number)} ${note.number} ${
    note.title} ${note.body} ${note.sources.map(source => source.project).join(' ')}`.toLocaleLowerCase().includes(term))
    .sort((a, b) => b.updatedAt - a.updatedAt), [notes, term]);
  const target = notes.find(note => note.id === targetId);
  const targetAlreadyHasThread = !!target && intentThreadIds.size > 0
    && target.sources.some(source => !!source.threadId && intentThreadIds.has(source.threadId));
  const sources = intent ? [...new Map(intent.sources.map(source => [sourceLine(source), source])).values()] : [];
  const baseChoice: NoteSaveChoice = mode === 'create' ? { mode: 'create' } : { mode: 'append', noteId: targetId };
  const saved = receipt?.status === 'saved';
  useEffect(() => {
    if (saved) doneButton.current?.focus({ preventScroll: true });
  }, [saved]);
  const retrying = receipt?.status === 'error' && !!receipt.noteId;
  const lockDestination = busy || aiBusy || saved || retrying;
  const canConfirm = !!intent && !busy && !aiBusy && !saved && (retrying || mode === 'create' || !!target);
  const targetLabel = mode === 'append' && target ? noteSaveChoiceLabel(baseChoice, notes, locale) : t('新建笔记');
  const hasAiRunner = !!onAiSynthesize;

  const defaultTitle = activeDraft ? activeDraft.title : (intent?.title ?? '');
  const effectiveTitle = (customTitle !== null ? customTitle : defaultTitle).trim() || defaultTitle || t('未命名内容');
  const titleEdited = customTitle !== null && customTitle.trim() !== (intent?.title ?? '').trim();

  function commitRawSave() {
    if (mode === 'create' && titleEdited) {
      onConfirm({
        ...baseChoice,
        refined: { title: effectiveTitle },
      });
      return;
    }
    onConfirm(baseChoice);
  }

  function commitDraftSave(draft: SynthesizedNoteDraft) {
    const dropped = new Set(removedTags);
    const finalTitle = (customTitle !== null ? customTitle : draft.title).trim() || draft.title || t('未命名内容');
    onConfirm({
      ...baseChoice,
      refined: {
        title: finalTitle,
        text: draft.body,
        summary: draft.summary,
        tags: draft.tags.filter(tag => !dropped.has(tag)),
        origin: 'auto_refined',
      },
    });
  }

  async function runAiRefine(options: { forceNew?: boolean; saveOnSuccess?: boolean } = {}) {
    if (!intent || !noteAiEnabled || aiBusy || lockDestination || !hasAiRunner || !activeCacheKey) return;
    const capturedSessionGen = sessionGenRef.current;
    const capturedKey = activeCacheKey;
    const capturedStyle = refineStyle;
    const attempt = getOrCreateNoteAiAttempt(attemptsRef.current, capturedKey, { forceNew: options.forceNew });

    setAiBusy(true);
    setAiSaving(Boolean(options.saveOnSuccess));
    setAiError('');
    setRemovedTags([]);
    try {
      const synthInput = buildSynthesisInput(intent, capturedStyle);
      const draft = await onAiSynthesize!(synthInput, { attempt });
      if (!mountedRef.current || sessionGenRef.current !== capturedSessionGen || activeKeyRef.current !== capturedKey) {
        return;
      }
      setAiDraftsByKey(prev => ({ ...prev, [capturedKey]: draft }));
      if (options.saveOnSuccess) {
        commitDraftSave(draft);
      }
    } catch (error) {
      if (isQuoteChangedError(error)) {
        attemptsRef.current.delete(capturedKey);
      }
      if (!mountedRef.current || sessionGenRef.current !== capturedSessionGen || activeKeyRef.current !== capturedKey) {
        return;
      }
      setAiError((error as Error).message || 'AI 整理失败，可重试或改用原文保存。');
    } finally {
      if (mountedRef.current && sessionGenRef.current === capturedSessionGen && activeKeyRef.current === capturedKey) {
        setAiBusy(false);
        setAiSaving(false);
      }
    }
  }

  function confirm() {
    if (!canConfirm) return;
    if (!noteAiEnabled) {
      commitRawSave();
      return;
    }
    if (cachedAiDraft) {
      commitDraftSave(cachedAiDraft);
      return;
    }
    if (hasAiRunner && !retrying) {
      void runAiRefine({ saveOnSuccess: true });
      return;
    }
    if (activeDraft) {
      commitDraftSave(activeDraft);
      return;
    }
    commitRawSave();
  }

  function openSettings() {
    if (!onOpenNoteAiSettings || busy || aiBusy) return;
    resumeFocusRef.current = true;
    // Close our native modal <dialog> synchronously before mounting Settings
    // so two modal dialogs are never open simultaneously.
    if (dialog.current?.open) dialog.current.close();
    onOpenNoteAiSettings();
  }

  function dismiss() {
    sessionGenRef.current += 1;
    // Native close restores the opening control while both elements are still mounted.
    dialog.current?.close();
    onClose();
  }

  if (!intent) return null;
  const showingRefinedPreview = Boolean(noteAiEnabled && cachedAiDraft);
  const preview = cleanPreviewMarkdown(showingRefinedPreview && cachedAiDraft ? cachedAiDraft.body : (intent.previewText ?? intent.text));
  const routeBadgeLabel = routeInfo
    ? routeInfo.routedBy === 'manual'
      ? t('指定模型 · {0}', { 0: routeInfo.label || modelLabel || t('默认模型') })
      : routeInfo.fallbackFromManual
        ? t('已回退智能路由 · {0}', { 0: routeInfo.label || modelLabel || t('自动选择') })
        : t('智能路由 · {0}', { 0: routeInfo.label || modelLabel || t('自动选择') })
    : '';

  return <dialog ref={dialog} className="nsd" aria-modal="true" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (!suspended) dismiss(); }}
    onClick={event => { if (event.target === event.currentTarget && !suspended) dismiss(); }}>
    <div className="nsd-sheet">
      <header className="nsd-header">
        <div><NotebookPen size={19} aria-hidden="true" /><h2 id={titleId}>{t("存入笔记")}</h2></div>
        <button type="button" aria-label={t("关闭保存笔记")} onClick={dismiss}><X size={18} /></button>
      </header>

      <div className="nsd-body">
        <section className="nsd-scope" aria-label={t("要保存的内容")}>
          <div className="nsd-scope-head">
            <p className="nsd-scope-label">{noteSaveScopeLabel(intent, locale)}</p>
            <span className={`nsd-stage-pill${showingRefinedPreview ? ' is-refined' : ''}`}>
              {showingRefinedPreview ? t("整理预览") : t("原文")}
            </span>
          </div>
          {mode === 'create' ? (
            <label className="nsd-title-field" htmlFor={customTitleId}>
              <span className="nsd-sr-only">{t("新笔记标题")}</span>
              <input
                id={customTitleId}
                type="text"
                maxLength={120}
                disabled={lockDestination || aiBusy}
                value={customTitle !== null ? customTitle : defaultTitle}
                placeholder={t("输入新笔记标题")}
                onChange={event => setCustomTitle(event.target.value)}
              />
            </label>
          ) : (
            <h3>{effectiveTitle}</h3>
          )}
          <div className="nsd-preview">
            {preview ? <MarkdownAnswer content={preview} /> : t("没有可保存的正文")}
          </div>
          {sources.length > 0 && <ul className="nsd-sources" aria-label={t("内容来源")}>
            {sources.map(source => <li key={sourceLine(source)}>{sourceLine(source, locale)}</li>)}
          </ul>}
        </section>

        {noteAiEnabled ? (
          <section className="nsd-refine" aria-label={t("AI 整理笔记")}>
            <div className="nsd-refine-styles" role="group" aria-label={t("笔记风格")}>
              {NOTE_SYNTHESIS_STYLES.map(styleKey => (
                <button
                  key={styleKey}
                  type="button"
                  aria-pressed={refineStyle === styleKey}
                  disabled={lockDestination || aiBusy}
                  onClick={() => {
                    setRefineStyle(styleKey);
                    setAiError('');
                    setRemovedTags([]);
                  }}
                >
                  {t(NOTE_SYNTHESIS_STYLE_LABELS[styleKey])}
                </button>
              ))}
            </div>
            <div className="nsd-refine-bar">
              <div className="nsd-refine-meta" role={cachedAiDraft ? 'status' : undefined}>
                <span>{cachedAiDraft ? t("已整理并关联原页") : routeBadgeLabel}</span>
                {cachedAiDraft && routeBadgeLabel && <span>· {routeBadgeLabel}</span>}
              </div>
              <div className="nsd-refine-actions">
                {hasAiRunner && (
                  <button
                    type="button"
                    className="nsd-refine-ai-btn"
                    disabled={lockDestination || aiBusy}
                    onClick={() => { void runAiRefine({ forceNew: Boolean(cachedAiDraft) }); }}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    {aiBusy ? t("正在整理…") : cachedAiDraft ? t("重新生成") : t("AI 预览")}
                  </button>
                )}
                {onOpenNoteAiSettings && (
                  <button
                    ref={settingsTriggerRef}
                    type="button"
                    className="nsd-refine-settings-btn"
                    disabled={lockDestination || aiBusy}
                    aria-label={t("调整 AI 整理设置")}
                    title={t("在设置中开关 AI 整理或指定模型")}
                    onClick={openSettings}
                  >
                    <SlidersHorizontal size={13} aria-hidden="true" />
                    <span>{t("设置")}</span>
                  </button>
                )}
              </div>
            </div>
            {activeTags.length > 0 && (
              <div className="nsd-refine-tags" aria-label={t("自动标签")}>
                {activeTags.slice(0, 8).map(tag => (
                  <span key={tag} className="nsd-tag-chip">
                    {tag}
                    <button
                      type="button"
                      disabled={lockDestination || aiBusy}
                      aria-label={t("移除标签：{0}", { 0: tag })}
                      onClick={() => setRemovedTags(prev => [...prev, tag])}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {aiError && (
              <div className="nsd-refine-error-row" role="alert">
                <p className="nsd-refine-error">{t(aiError)}</p>
                <button type="button" className="nsd-refine-fallback-btn" disabled={busy || saved || aiBusy || (mode === 'append' && !target && !retrying)} onClick={commitRawSave}>
                  {t("直接原文保存")}
                </button>
              </div>
            )}
          </section>
        ) : (
          <div className="nsd-raw-banner">
            <span>{t("当前按原文直接存入笔记")}</span>
            {onOpenNoteAiSettings && (
              <button
                ref={settingsTriggerRef}
                type="button"
                className="nsd-refine-settings-btn"
                disabled={lockDestination}
                onClick={openSettings}
              >
                <SlidersHorizontal size={12} aria-hidden="true" />
                <span>{t("去设置开启 AI 整理")}</span>
              </button>
            )}
          </div>
        )}

        <section className="nsd-choice" aria-label={t("保存方式")}>
          <div className="nsd-modes" role="group" aria-label={t("新建或追加")}>
            <button type="button" aria-pressed={mode === 'create'} disabled={lockDestination} onClick={() => handleSelectMode('create')}>
              <FilePlus2 size={16} aria-hidden="true" />{t("新建笔记")}</button>
            <button type="button" aria-pressed={mode === 'append'} disabled={lockDestination || !notes.length}
              title={!notes.length ? t("还没有可追加的笔记") : undefined} onClick={() => handleSelectMode('append')}>
              <NotebookPen size={16} aria-hidden="true" />{t("追加到已有笔记")}{notes.length ? ` · ${notes.length}` : ''}
            </button>
          </div>

          {targetsRendered && (
            <div
              ref={targetsShellRef}
              className="nsd-targets-shell"
              data-open={targetsOpen ? 'true' : 'false'}
              aria-hidden={!targetsOpen || undefined}
              onTransitionEnd={event => {
                if (event.target !== event.currentTarget || event.propertyName !== 'grid-template-rows') return;
                if (!targetsOpen) {
                  if (targetsTimerRef.current !== null) {
                    window.clearTimeout(targetsTimerRef.current);
                    targetsTimerRef.current = null;
                  }
                  setTargetsRendered(false);
                }
              }}
            >
              <div className="nsd-targets-clip">
                <div className="nsd-targets">
                  <label className="nsd-search" htmlFor={searchId}><Search size={15} aria-hidden="true" />
                    <span className="nsd-sr-only">{t("搜索要追加的笔记")}</span>
                    <input id={searchId} type="search" value={query} placeholder={t("搜索编号、标题或正文")}
                      disabled={lockDestination} onChange={event => setQuery(event.target.value)} />
                  </label>
                  {matching.length > 0
                    ? <ul className="nsd-list" aria-label={t("选择要追加的笔记")}>{matching.map(note => {
                      const hasDup = intentThreadIds.size > 0
                        && note.sources.some(source => !!source.threadId && intentThreadIds.has(source.threadId));
                      return <li key={note.id}><button type="button" aria-pressed={note.id === targetId} disabled={lockDestination}
                        onClick={() => setTargetId(note.id)}>
                        <span className="nsd-note-head"><span className="nsd-number">{noteNumber(note.number)}</span>
                          <strong>{note.title || t("未命名笔记")}</strong>
                          {hasDup && <span className="nsd-dup-pill">{t("已存过此对话")}</span>}
                          {note.id === targetId && <Check size={15} aria-hidden="true" />}</span>
                        <span className="nsd-note-excerpt">{noteExcerpt(note.body) || t("还没有正文")}</span>
                        <small>{[...new Set(note.sources.map(source => source.project))].join('、') || t("独立笔记")}
                          {dateLabel(note.updatedAt, locale) && ` · ${dateLabel(note.updatedAt, locale)}`}</small>
                      </button></li>;
                    })}
                    </ul>
                    : <p className="nsd-empty" role="status">{notes.length ? t("没有匹配的笔记。") : t("还没有笔记，先新建一条。")}</p>}
                  {targetAlreadyHasThread && (
                    <p className="nsd-dup-warn" role="alert">
                      <AlertTriangle size={14} aria-hidden="true" />
                      <span>{t("该对话已存入此笔记，再次追加会产生重复段落。")}</span>
                    </p>
                  )}
                  {target && <p className="nsd-hint" role="status">{t("将追加至末尾：{0}", { 0: noteExcerpt(target.body) || t('（空白笔记）') })}</p>}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {receipt?.status === 'error' && <p className="nsd-receipt is-error" role="alert">
        <strong>{t("未确认保存")}</strong>{receipt.error ? t(receipt.error) : t("请重试。")}
      </p>}
      {saved && <p className="nsd-receipt is-saved" role="status">
        <Check size={16} aria-hidden="true" />{t("已保存到 ")}{receipt?.noteNumber
          ? t("{0} · {1}", { 0: noteNumber(receipt.noteNumber), 1: receipt.noteTitle ?? t('笔记') })
          : receipt?.noteTitle ?? t("笔记")}
      </p>}

      <footer className="nsd-actions">
        {saved
          ? <button ref={doneButton} type="button" className="nsd-primary" onClick={dismiss}><Check size={16} aria-hidden="true" />{t("完成")}</button>
          : <>
            <button type="button" onClick={dismiss}>{t("取消")}</button>
            {receipt?.status === 'error' && <button type="button" className="nsd-primary" disabled={!canConfirm} onClick={confirm}>
              {busy ? t("保存中…") : t("重试保存")}
            </button>}
            {receipt?.status !== 'error' && <button type="button" className="nsd-primary" disabled={!canConfirm} onClick={confirm}>
              <span className="nsd-primary-label">{aiSaving ? t("AI 整理并保存中…") : busy ? t("保存中…") : targetLabel}</span>
            </button>}
          </>}
      </footer>
    </div>
  </dialog>;
}
