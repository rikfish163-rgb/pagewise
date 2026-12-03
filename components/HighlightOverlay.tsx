'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, BookmarkPlus, MessageSquare, Sparkles, StickyNote, Trash2, X } from 'lucide-react';
import {
  HIGHLIGHT_COLORS,
  HIGHLIGHT_COLOR_LABELS,
  highlightBounds,
  type HighlightColor,
  type HighlightUpdateInput,
  type StudyHighlight,
} from '../lib/highlights-model';
import { selectionMenuPosition } from './reader-geometry';
import { useLocale } from './LocaleProvider';
import './highlight-overlay.css';

export type PageHighlightLayerProps = {
  highlights: StudyHighlight[];
  activeHighlightId: string | null;
  focusHighlightId?: string | null;
  onInspectHighlight: (highlight: StudyHighlight) => void;
};

export function PageHighlightLayer({
  highlights,
  activeHighlightId,
  focusHighlightId,
  onInspectHighlight,
}: PageHighlightLayerProps) {
  const { t } = useLocale();
  if (!highlights.length) return null;

  const textHighlights = highlights.filter(h => h.kind === 'text');
  const areaHighlights = highlights.filter(h => h.kind === 'area');

  return (
    <>
      {textHighlights.length > 0 && (
        <div className="reader-highlights-layer" aria-hidden="true">
          {textHighlights.map(highlight => {
            const isActive = activeHighlightId === highlight.id;
            const isFocus = focusHighlightId === highlight.id;
            return highlight.rects.map((rect, index) => (
              <div
                key={`${highlight.id}-${index}`}
                className="reader-hl-rect"
                data-color={highlight.color}
                data-highlight-id={highlight.id}
                data-active={isActive ? 'true' : undefined}
                data-focus={isFocus ? 'true' : undefined}
                style={{
                  left: `${rect[0] * 100}%`,
                  top: `${rect[1] * 100}%`,
                  width: `${rect[2] * 100}%`,
                  height: `${rect[3] * 100}%`,
                }}
              />
            ));
          })}
        </div>
      )}

      {textHighlights.length > 0 && (
        <div className="reader-highlights-anchors">
          {textHighlights.map(highlight => {
            const tail = highlight.rects[highlight.rects.length - 1];
            if (!tail) return null;
            const isActive = activeHighlightId === highlight.id;
            const hasMeta = Boolean(highlight.annotation || highlight.threadId || highlight.noteId);
            const label = highlight.annotation
              ? highlight.annotation
              : highlight.quote
                ? highlight.quote.slice(0, 40)
                : t(HIGHLIGHT_COLOR_LABELS[highlight.color]);
            return (
              <button
                key={`tab-${highlight.id}`}
                type="button"
                className="reader-hl-tab"
                data-color={highlight.color}
                data-active={isActive ? 'true' : undefined}
                data-noted={hasMeta ? 'true' : undefined}
                aria-label={t('查看高亮：{0}', { 0: label })}
                title={label}
                style={{
                  left: `${Math.min(98.5, (tail[0] + tail[2]) * 100)}%`,
                  top: `${(tail[1] + tail[3] / 2) * 100}%`,
                }}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => {
                  event.stopPropagation();
                  onInspectHighlight(highlight);
                }}
              >
                <span className="reader-hl-tab-dot" aria-hidden="true" />
                {highlight.annotation && <StickyNote size={10} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}

      {areaHighlights.length > 0 && (
        <div className="reader-highlights-areas">
          {areaHighlights.map(highlight => {
            const rect = highlight.rects[0];
            if (!rect) return null;
            const isActive = activeHighlightId === highlight.id;
            const isFocus = focusHighlightId === highlight.id;
            const badgeText = highlight.annotation?.trim() || t(HIGHLIGHT_COLOR_LABELS[highlight.color]);
            return (
              <div
                key={`area-${highlight.id}`}
                className="reader-hl-area"
                data-color={highlight.color}
                data-highlight-id={highlight.id}
                data-active={isActive ? 'true' : undefined}
                data-focus={isFocus ? 'true' : undefined}
                style={{
                  left: `${rect[0] * 100}%`,
                  top: `${rect[1] * 100}%`,
                  width: `${rect[2] * 100}%`,
                  height: `${rect[3] * 100}%`,
                }}
              >
                <button
                  type="button"
                  className="reader-hl-area-badge"
                  data-color={highlight.color}
                  aria-label={t('查看区域高亮：{0}', { 0: badgeText })}
                  title={badgeText}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => {
                    event.stopPropagation();
                    onInspectHighlight(highlight);
                  }}
                >
                  <span className="reader-hl-tab-dot" aria-hidden="true" />
                  <span>{badgeText}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

export type HighlightInspectorProps = {
  highlight: StudyHighlight;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onUpdate?: (id: string, patch: HighlightUpdateInput) => Promise<StudyHighlight | null> | void;
  onDelete?: (id: string) => Promise<void> | void;
  onAsk?: (highlight: StudyHighlight) => void;
  onSaveToNote?: (highlight: StudyHighlight) => void;
  onOpenThread?: (threadId: string) => void;
  onOpenNote?: (noteId: string) => void;
};

function normalizeDraftAnnotation(value: string): string | null {
  return value.trim() ? value : null;
}

export function HighlightInspector({
  highlight,
  scrollRef,
  onClose,
  onUpdate,
  onDelete,
  onAsk,
  onSaveToNote,
  onOpenThread,
  onOpenNote,
}: HighlightInspectorProps) {
  const { t } = useLocale();
  const popoverRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Keyed by highlight.id at the call site: local draft & color stay authoritative
  // while open so an older network response can never wipe newer user input.
  const [noteDraft, setNoteDraft] = useState(highlight.annotation ?? '');
  const [selectedColor, setSelectedColor] = useState<HighlightColor>(highlight.color);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [deleting, setDeleting] = useState(false);

  // Auto-grow annotation textarea cleanly without browser resize handle.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(64, Math.min(168, el.scrollHeight))}px`;
  }, [noteDraft]);

  const highlightIdRef = useRef(highlight.id);
  const latestDraftRef = useRef(highlight.annotation ?? '');
  const committedAnnotationRef = useRef(highlight.annotation ?? '');
  const selectedColorRef = useRef<HighlightColor>(highlight.color);
  const committedColorRef = useRef<HighlightColor>(highlight.color);
  const mutationSeqRef = useRef(0);
  const mutationChainRef = useRef<Promise<void>>(Promise.resolve());
  const debounceTimerRef = useRef<number | null>(null);
  const deletingRef = useRef(false);
  const mountedRef = useRef(true);
  const onUpdateRef = useRef(onUpdate);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    mountedRef.current = true;
    const targetId = highlightIdRef.current;
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (deletingRef.current || !onUpdateRef.current) return;
      const dirtyNote = latestDraftRef.current !== committedAnnotationRef.current;
      const dirtyColor = selectedColorRef.current !== committedColorRef.current;
      if (dirtyNote || dirtyColor) {
        const patch: HighlightUpdateInput = {
          ...(dirtyColor ? { color: selectedColorRef.current } : {}),
          ...(dirtyNote ? { annotation: normalizeDraftAnnotation(latestDraftRef.current) } : {}),
        };
        mutationChainRef.current = mutationChainRef.current.then(async () => {
          if (deletingRef.current || !onUpdateRef.current) return;
          try {
            await onUpdateRef.current(targetId, patch);
          } catch {
            // Component already unmounted.
          }
        });
      }
    };
  }, []);

  /**
   * Enqueue a serialized mutation for this highlight. Never fires concurrent PATCHes:
   * if both color and annotation have unsaved local changes, merges them into a single
   * atomic `PATCH { color, annotation }` so neither can overwrite the other.
   */
  const enqueueSync = useCallback((forcedColor?: HighlightColor) => {
    if (!onUpdateRef.current || deletingRef.current) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (forcedColor) {
      selectedColorRef.current = forcedColor;
    }
    const seq = ++mutationSeqRef.current;
    const targetId = highlightIdRef.current;

    mutationChainRef.current = mutationChainRef.current.then(async () => {
      if (deletingRef.current || !onUpdateRef.current) return;
      const desiredColor = selectedColorRef.current;
      const desiredNote = latestDraftRef.current;
      const dirtyColor = desiredColor !== committedColorRef.current;
      const dirtyNote = desiredNote !== committedAnnotationRef.current;
      if (!dirtyColor && !dirtyNote) return;

      const patch: HighlightUpdateInput = {
        ...(dirtyColor ? { color: desiredColor } : {}),
        ...(dirtyNote ? { annotation: normalizeDraftAnnotation(desiredNote) } : {}),
      };

      if (mountedRef.current) setSaveState('saving');
      try {
        await onUpdateRef.current(targetId, patch);
        if (dirtyColor) committedColorRef.current = desiredColor;
        if (dirtyNote) committedAnnotationRef.current = desiredNote;
        if (mountedRef.current) {
          const allSynced =
            latestDraftRef.current === committedAnnotationRef.current &&
            selectedColorRef.current === committedColorRef.current;
          if (allSynced && seq === mutationSeqRef.current) {
            setSaveState('saved');
          }
        }
      } catch {
        if (mountedRef.current) {
          setSaveState('error');
        }
      }
    });
  }, []);

  function handleNoteChange(next: string) {
    setNoteDraft(next);
    latestDraftRef.current = next;
    setSaveState('idle');
    if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      enqueueSync();
    }, 500);
  }

  const flushNow = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (
      latestDraftRef.current !== committedAnnotationRef.current ||
      selectedColorRef.current !== committedColorRef.current
    ) {
      enqueueSync();
    }
  }, [enqueueSync]);

  function handleColorSwitch(color: HighlightColor) {
    if (!onUpdate || deletingRef.current) return;
    const hasDirtyNote = latestDraftRef.current !== committedAnnotationRef.current;
    if (color === selectedColorRef.current && !hasDirtyNote) return;
    setSelectedColor(color);
    // Merges any dirty annotation + new color into a single PATCH!
    enqueueSync(color);
  }

  async function handleDelete() {
    if (!onDelete || deletingRef.current) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    deletingRef.current = true;
    setDeleting(true);
    try {
      await mutationChainRef.current.catch(() => {});
      await onDelete(highlight.id);
      onClose();
    } catch {
      deletingRef.current = false;
      if (mountedRef.current) {
        setDeleting(false);
        setSaveState('error');
      }
    }
  }

  // Build snapshot carrying the latest unsaved local annotation/color when launching AI/Note actions.
  function currentHighlightSnapshot(): StudyHighlight {
    const normalized = normalizeDraftAnnotation(latestDraftRef.current);
    return {
      ...highlight,
      color: selectedColorRef.current,
      ...(normalized !== null ? { annotation: normalized } : { annotation: undefined }),
    };
  }

  // Position popover next to highlight bounding box inside .document-reader.
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    const viewport = scrollRef.current;
    const root = popover?.parentElement;
    if (!popover || !viewport || !root) return;

    const position = () => {
      const parentRect = root.getBoundingClientRect();
      const visibleRect = viewport.getBoundingClientRect();
      const pageEl = viewport.querySelector<HTMLElement>(`.reader-page[data-page="${highlight.page}"]`);
      const bounds = highlightBounds(highlight.rects);
      if (!pageEl || !bounds) {
        popover.style.visibility = 'visible';
        popover.style.left = `${Math.max(8, (parentRect.width - popover.offsetWidth) / 2)}px`;
        popover.style.top = `${Math.max(48, visibleRect.top - parentRect.top + 16)}px`;
        return;
      }
      const pageRect = pageEl.getBoundingClientRect();
      const anchor = {
        left: pageRect.left + bounds[0] * pageRect.width,
        top: pageRect.top + bounds[1] * pageRect.height,
        right: pageRect.left + (bounds[0] + bounds[2]) * pageRect.width,
        bottom: pageRect.top + (bounds[1] + bounds[3]) * pageRect.height,
      };
      const inView =
        anchor.right > visibleRect.left &&
        anchor.left < visibleRect.right &&
        anchor.bottom > visibleRect.top &&
        anchor.top < visibleRect.bottom;
      popover.style.visibility = inView ? 'visible' : 'hidden';
      if (!inView) return;
      const pos = selectionMenuPosition(anchor, visibleRect, {
        width: popover.offsetWidth || 304,
        height: popover.offsetHeight || 220,
      });
      popover.style.left = `${pos.left - parentRect.left}px`;
      popover.style.top = `${pos.top - parentRect.top}px`;
    };

    position();
    const resizeObserver = new ResizeObserver(position);
    resizeObserver.observe(viewport);
    resizeObserver.observe(popover);
    viewport.addEventListener('scroll', position, { passive: true });
    return () => {
      resizeObserver.disconnect();
      viewport.removeEventListener('scroll', position);
    };
  }, [highlight, scrollRef]);

  // Dismiss on outside click or Escape.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (popoverRef.current?.contains(event.target)) return;
      flushNow();
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      flushNow();
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, flushNow]);

  return (
    <div
      ref={popoverRef}
      className="hl-inspector"
      role="dialog"
      aria-label={t('高亮批注与操作')}
      onPointerDown={event => event.stopPropagation()}
    >
      <div className="hl-inspector-header">
        <div className="hl-color-swatches" role="group" aria-label={t('切换高亮颜色')}>
          {HIGHLIGHT_COLORS.map(color => (
            <button
              key={color}
              type="button"
              className="hl-dot"
              data-color={color}
              data-hl-color-btn="true"
              aria-pressed={selectedColor === color}
              aria-label={t('切换为{0}', { 0: t(HIGHLIGHT_COLOR_LABELS[color]) })}
              title={t(HIGHLIGHT_COLOR_LABELS[color])}
              disabled={!onUpdate}
              onMouseDown={event => event.preventDefault()}
              onClick={() => handleColorSwitch(color)}
            />
          ))}
        </div>
        <div className="hl-inspector-meta">
          <span className="hl-inspector-page">{t('第 {0} 页', { 0: highlight.page })}</span>
          {onDelete && (
            <button
              type="button"
              className="hl-inspector-icon-btn is-danger"
              aria-label={t('删除高亮')}
              title={t('删除高亮')}
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              <Trash2 size={14} />
            </button>
          )}
          <button
            type="button"
            className="hl-inspector-icon-btn"
            aria-label={t('关闭高亮面板')}
            title={t('关闭')}
            onClick={() => {
              flushNow();
              onClose();
            }}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {highlight.quote && (
        <blockquote className="hl-inspector-quote" data-color={selectedColor}>
          {highlight.quote}
        </blockquote>
      )}

      {onUpdate && (
        <div className="hl-inspector-note-wrap">
          <textarea
            ref={textareaRef}
            className="hl-inspector-note"
            aria-label={t('页边批注')}
            placeholder={t('写一句批注…')}
            rows={2}
            maxLength={4000}
            value={noteDraft}
            onChange={event => handleNoteChange(event.target.value)}
            onBlur={event => {
              // If focus moves to a color dot inside this inspector, let handleColorSwitch merge
              // color + dirty annotation into one atomic PATCH instead of double-firing.
              const nextTarget = event.relatedTarget;
              if (nextTarget instanceof Element && nextTarget.getAttribute('data-hl-color-btn') === 'true') {
                return;
              }
              flushNow();
            }}
            onKeyDown={event => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault();
                flushNow();
              }
            }}
          />
          <div
            className={`hl-inspector-status ${saveState === 'error' ? 'is-error' : ''} ${saveState === 'saved' ? 'is-saved' : ''}`}
            data-state={saveState}
            role="status"
          >
            {saveState === 'saving'
              ? t('正在保存批注…')
              : saveState === 'saved'
                ? t('批注已保存')
                : saveState === 'error'
                  ? t('批注保存失败，请重试')
                  : ''}
          </div>
        </div>
      )}

      {(highlight.threadId || highlight.noteId) && (
        <div className="hl-inspector-links">
          {highlight.threadId && onOpenThread && (
            <button
              type="button"
              className="hl-inspector-link-chip"
              onClick={() => {
                flushNow();
                onOpenThread(highlight.threadId!);
                onClose();
              }}
            >
              <MessageSquare size={13} />
              <span>{t('查看关联讨论')}</span>
            </button>
          )}
          {highlight.noteId && onOpenNote && (
            <button
              type="button"
              className="hl-inspector-link-chip"
              onClick={() => {
                flushNow();
                onOpenNote(highlight.noteId!);
                onClose();
              }}
            >
              <BookOpen size={13} />
              <span>{t('查看关联笔记')}</span>
            </button>
          )}
        </div>
      )}

      {(onAsk || onSaveToNote) && (
        <div className="hl-inspector-actions">
          {onAsk && (
            <button
              type="button"
              className="hl-inspector-action is-primary"
              onClick={() => {
                const snapshot = currentHighlightSnapshot();
                flushNow();
                onAsk(snapshot);
                onClose();
              }}
            >
              <Sparkles size={13} />
              <span>{t('向 AI 提问')}</span>
            </button>
          )}
          {onSaveToNote && (
            <button
              type="button"
              className="hl-inspector-action"
              onClick={() => {
                const snapshot = currentHighlightSnapshot();
                flushNow();
                onSaveToNote(snapshot);
                onClose();
              }}
            >
              <BookmarkPlus size={13} />
              <span>{t('存入笔记')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
