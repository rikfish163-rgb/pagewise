'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import {
  BookmarkPlus,
  Calculator,
  Loader2,
  MessageSquare,
  Plus,
  StickyNote,
  X,
} from 'lucide-react';
import {
  HIGHLIGHT_COLORS,
  HIGHLIGHT_COLOR_LABELS,
  type HighlightColor,
  type HighlightPaletteColor,
} from '../lib/highlights-model';
import { FormulaCard, type FormulaResult } from './tools/FormulaCard';
import { useLocale } from './LocaleProvider';

const MOBILE_MEDIA_QUERY = '(max-width: 767px)';

function subscribeMobile(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
  mql.addEventListener?.('change', callback);
  return () => mql.removeEventListener?.('change', callback);
}

function getMobileSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
}

export type SelectionMagicBarProps = {
  barRef?: Ref<HTMLDivElement>;
  page: number;
  selectedText: string;
  hasGeometry: boolean;
  canAppendToCurrent?: boolean;
  canCreateHighlight: boolean;
  hasFormula: boolean;
  activeColor?: HighlightPaletteColor;
  onHighlightColor: (color: HighlightColor) => void;
  onAsk: () => void;
  onAddToCurrent: () => void;
  onAnnotate: () => void;
  onSaveToNote: () => void;
  onOpenFullFormulaVerifier?: (formulaText: string) => void;
  onClose: () => void;
};

type FormulaVerifyState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; result: FormulaResult }
  | { status: 'error'; message: string };

export default function SelectionMagicBar({
  barRef,
  page,
  selectedText,
  hasGeometry,
  canAppendToCurrent = false,
  canCreateHighlight,
  hasFormula,
  activeColor = 'amber',
  onHighlightColor,
  onAsk,
  onAddToCurrent,
  onAnnotate,
  onSaveToNote,
  onOpenFullFormulaVerifier,
  onClose,
}: SelectionMagicBarProps) {
  const { t, locale } = useLocale();
  const isEn = locale === 'en';
  const isMobile = useSyncExternalStore(subscribeMobile, getMobileSnapshot, () => false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [formulaState, setFormulaState] = useState<FormulaVerifyState>({ status: 'idle' });
  const formulaAbortRef = useRef<AbortController | null>(null);

  const abortFormulaVerify = useCallback(() => {
    formulaAbortRef.current?.abort();
    formulaAbortRef.current = null;
  }, []);

  useEffect(() => () => abortFormulaVerify(), [abortFormulaVerify, selectedText]);

  const runFormulaVerify = useCallback(async () => {
    const trimmed = selectedText.trim();
    if (!trimmed) return;
    abortFormulaVerify();
    const controller = new AbortController();
    formulaAbortRef.current = controller;
    setFormulaOpen(true);
    setFormulaState({ status: 'loading' });
    try {
      const response = await fetch('/api/study/mcp/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool: 'formula_verifier_check',
          arguments: { expression: trimmed.slice(0, 512), mode: 'identity' },
        }),
        signal: controller.signal,
      });
      const payload = (await response.json()) as { data?: FormulaResult; error?: string };
      if (!response.ok || !payload.data) {
        throw new Error(payload.error || response.statusText || t('公式验算暂不可用'));
      }
      if (controller.signal.aborted) return;
      setFormulaState({ status: 'done', result: payload.data });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      const msg = error instanceof Error && error.message ? error.message : t('公式验算失败，可送往助教或完整验算器查看');
      setFormulaState({ status: 'error', message: msg });
    } finally {
      if (formulaAbortRef.current === controller) formulaAbortRef.current = null;
    }
  }, [abortFormulaVerify, selectedText, t]);

  const surfaceClass = isMobile ? 'reader-magic-bar--mobile' : 'pw-glass-2';

  return (
    <div
      ref={barRef}
      className={`reader-selection-actions reader-magic-bar ${surfaceClass}`}
      role="group"
      aria-label={t('选区操作')}
      data-surface-mode={isMobile ? 'solid-mobile' : 'glass-desktop'}
      data-palette-open={paletteOpen ? 'true' : undefined}
      data-formula-open={formulaOpen ? 'true' : undefined}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="reader-magic-row">
        {canCreateHighlight && hasGeometry && (
          <div className={`reader-magic-color-group ${paletteOpen ? 'is-expanded' : ''}`}>
            <button
              type="button"
              className="reader-magic-orb"
              data-color={activeColor}
              aria-label={t('高亮颜色')}
              aria-expanded={paletteOpen}
              title={t('选择高亮颜色')}
              onClick={() => setPaletteOpen((open) => !open)}
            >
              <span className="reader-magic-orb-dot" aria-hidden="true" />
            </button>
            {paletteOpen && (
              <div className="reader-magic-palette" role="group" aria-label={t('五色语义高亮')}>
                {HIGHLIGHT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className="reader-magic-swatch"
                    data-color={color}
                    aria-label={t('标记为{0}', { 0: t(HIGHLIGHT_COLOR_LABELS[color]) })}
                    title={t(HIGHLIGHT_COLOR_LABELS[color])}
                    onClick={() => {
                      setPaletteOpen(false);
                      onHighlightColor(color);
                    }}
                  >
                    <span className="reader-magic-orb-dot" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          className="reader-selection-primary reader-magic-ask"
          title={t('围绕这段内容新建一个问题')}
          onClick={onAsk}
        >
          <MessageSquare size={13} aria-hidden="true" />
          <span>{t('提问')}</span>
        </button>

        {canAppendToCurrent && (
          <button
            type="button"
            className="reader-magic-icon-btn"
            aria-label={t('加入当前问题')}
            title={t('作为补充引用加入右侧当前问题')}
            onClick={onAddToCurrent}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        )}

        {canCreateHighlight && hasGeometry && (
          <button
            type="button"
            className="reader-magic-icon-btn reader-magic-labeled-btn"
            aria-label={t('批注')}
            title={t('在这段文字旁写一句小批注')}
            onClick={onAnnotate}
          >
            <StickyNote size={14} aria-hidden="true" />
            <span>{t('批注')}</span>
          </button>
        )}

        <button
          type="button"
          className="reader-magic-icon-btn reader-magic-labeled-btn"
          aria-label={t('存入笔记')}
          title={t('将这段内容存入笔记')}
          onClick={onSaveToNote}
        >
          <BookmarkPlus size={14} aria-hidden="true" />
          <span>{t('存入笔记')}</span>
        </button>

        {hasFormula && (
          <button
            type="button"
            className={`reader-magic-icon-btn ${formulaOpen ? 'is-active' : ''}`}
            aria-label={t('验算公式')}
            aria-expanded={formulaOpen}
            title={t('就地验算选中公式')}
            onClick={() => {
              if (formulaOpen && formulaState.status !== 'idle') {
                abortFormulaVerify();
                setFormulaOpen(false);
              } else {
                void runFormulaVerify();
              }
            }}
          >
            <Calculator size={14} aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          className="reader-selection-close reader-magic-icon-btn"
          aria-label={t('取消选区操作')}
          title={t('取消')}
          onClick={() => {
            abortFormulaVerify();
            onClose();
          }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      {formulaOpen && (
        <div
          className="reader-formula-card"
          role="region"
          aria-label={t('公式验算卡片')}
        >
          <div className="reader-formula-card-head">
            <strong>{t('公式验算 · 第 {0} 页', { 0: page })}</strong>
            <button
              type="button"
              className="reader-formula-card-close"
              aria-label={t('关闭公式验算')}
              onClick={() => {
                abortFormulaVerify();
                setFormulaOpen(false);
              }}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>

          <code className="reader-formula-card-expr">{selectedText.trim().slice(0, 180)}</code>

          {formulaState.status === 'loading' && (
            <div className="reader-formula-card-loading" role="status">
              <Loader2 size={14} className="reader-formula-spin" aria-hidden="true" />
              <span>{t('正在验算公式…')}</span>
            </div>
          )}

          {formulaState.status === 'done' && (
            <FormulaCard result={formulaState.result} en={isEn} />
          )}

          {formulaState.status === 'error' && (
            <p className="reader-formula-card-error" role="alert">
              {formulaState.message}
            </p>
          )}

          <div className="reader-formula-card-actions">
            <button
              type="button"
              className="reader-formula-action is-primary"
              onClick={onAsk}
            >
              <MessageSquare size={12} aria-hidden="true" />
              <span>{t('追问助教')}</span>
            </button>
            <button
              type="button"
              className="reader-formula-action"
              onClick={onSaveToNote}
            >
              <BookmarkPlus size={12} aria-hidden="true" />
              <span>{t('存入笔记')}</span>
            </button>
            {onOpenFullFormulaVerifier && (
              <button
                type="button"
                className="reader-formula-action"
                onClick={() => {
                  abortFormulaVerify();
                  onClose();
                  onOpenFullFormulaVerifier(selectedText);
                }}
              >
                <Calculator size={12} aria-hidden="true" />
                <span>{t('详细验算')}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
