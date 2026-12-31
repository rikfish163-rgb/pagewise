'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookOpen, BookmarkPlus, MessageSquare, StickyNote, Trash2, X } from 'lucide-react';
import {
  highlightBounds,
  type HighlightUpdateInput,
  type StudyHighlight,
} from '../lib/highlights-model';
import { useLocale } from './LocaleProvider';
import './highlight-overlay.css';

export type InspectorBox = { left: number; top: number; right: number; bottom: number };

function intersectionArea(a: InspectorBox, b: InspectorBox): number {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return width * height;
}

/**
 * Place HighlightInspector cleanly outside the highlighted formula/diagram whenever
 * space permits (below → above → right → left), falling back to minimal overlap
 * while always clamping inside the visible viewport.
 */
export function computeInspectorPosition(
  anchor: InspectorBox,
  viewport: InspectorBox,
  size: { width: number; height: number },
  gap = 10,
  inset = 8,
): { left: number; top: number } {
  const minLeft = viewport.left + inset;
  const maxLeft = Math.max(minLeft, viewport.right - inset - size.width);
  const minTop = viewport.top + inset;
  const maxTop = Math.max(minTop, viewport.bottom - inset - size.height);
  const clampLeft = (value: number) => Math.max(minLeft, Math.min(value, maxLeft));
  const clampTop = (value: number) => Math.max(minTop, Math.min(value, maxTop));

  const centeredLeft = clampLeft((anchor.left + anchor.right - size.width) / 2);
  const alignedTop = clampTop(anchor.top);

  if (viewport.bottom - anchor.bottom >= size.height + gap + inset) {
    return { left: centeredLeft, top: anchor.bottom + gap };
  }
  if (anchor.top - viewport.top >= size.height + gap + inset) {
    return { left: centeredLeft, top: anchor.top - gap - size.height };
  }
  if (viewport.right - anchor.right >= size.width + gap + inset) {
    return { left: anchor.right + gap, top: alignedTop };
  }
  if (anchor.left - viewport.left >= size.width + gap + inset) {
    return { left: anchor.left - gap - size.width, top: alignedTop };
  }

  const candidates = [
    { left: centeredLeft, top: clampTop(anchor.bottom + gap) },
    { left: centeredLeft, top: clampTop(anchor.top - gap - size.height) },
    { left: clampLeft(anchor.right + gap), top: alignedTop },
    { left: clampLeft(anchor.left - gap - size.width), top: alignedTop },
  ];
  let best = candidates[0];
  let bestOverlap = Infinity;
  for (const candidate of candidates) {
    const box: InspectorBox = {
      left: candidate.left,
      top: candidate.top,
      right: candidate.left + size.width,
      bottom: candidate.top + size.height,
    };
    const area = intersectionArea(box, anchor);
    if (area < bestOverlap) {
      bestOverlap = area;
      best = candidate;
    }
  }
  return best;
}

export type PageHighlightLayerProps = {
  highlights: StudyHighlight[];
  activeHighlightId: string | null;
  focusHighlightId?: string | null;
  onInspectHighlight: (highlight: StudyHighlight) => void;
  onContextHighlight?: (highlight: StudyHighlight, clientX: number, clientY: number) => void;
};

export function PageHighlightLayer({
  highlights,
  activeHighlightId,
  focusHighlightId,
  onInspectHighlight,
  onContextHighlight,
}: PageHighlightLayerProps) {
  const { t } = useLocale();
  const layerRef = useRef<HTMLDivElement>(null);
  const seenIdsRef = useRef<Set<string> | null>(null);

  useLayoutEffect(() => {
    const seen = seenIdsRef.current;
    if (seen === null) {
      seenIdsRef.current = new Set(highlights.map(h => h.id));
      return;
    }
    const fresh = new Set<string>();
    for (const h of highlights) {
      if (!seen.has(h.id)) {
        fresh.add(h.id);
        seen.add(h.id);
      }
    }
    if (!fresh.size || !layerRef.current) return;
    const perHighlightIndex = new Map<string, number>();
    const nodes = layerRef.current.querySelectorAll<HTMLElement>('.reader-hl-rect');
    for (const el of nodes) {
      const hid = el.dataset.highlightId;
      if (!hid || !fresh.has(hid)) continue;
      const idx = perHighlightIndex.get(hid) ?? 0;
      perHighlightIndex.set(hid, idx + 1);
      el.style.setProperty('--hl-sweep-delay', `${Math.min(idx, 8) * 30}ms`);
      el.dataset.fresh = 'true';
    }
  }, [highlights]);

  if (!highlights.length) return null;

  const textHighlights = highlights.filter(h => h.kind === 'text');
  const freehandHighlights = highlights.filter(
    h => h.style?.penType === 'freehand' && Array.isArray(h.style.points) && h.style.points.length >= 2,
  );
  const areaHighlights = highlights.filter(
    h => h.kind === 'area' && !(h.style?.penType === 'freehand' && Array.isArray(h.style.points) && h.style.points.length >= 2),
  );
  const freehandStrokePx = (w?: string) => (w === 'thin' ? 2 : w === 'thick' ? 5.5 : 3.4);

  return (
    <>
      {(textHighlights.length > 0 || freehandHighlights.length > 0) && (
        <div ref={layerRef} className="reader-highlights-layer" aria-hidden="true">
          {textHighlights.map(highlight => {
            const isActive = activeHighlightId === highlight.id;
            const isFocus = focusHighlightId === highlight.id;
            const paletteColor = highlight.style?.paletteColor ?? highlight.color;
            const penType = highlight.style?.penType ?? 'highlight';
            const strokeWidth = highlight.style?.strokeWidth ?? 'medium';
            return highlight.rects.map((rect, index) => (
              <div
                key={`${highlight.id}-${index}`}
                className="reader-hl-rect"
                data-color={paletteColor}
                data-pen={penType}
                data-weight={strokeWidth}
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
          {freehandHighlights.length > 0 && (
            <svg className="reader-hl-freehand-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
              {freehandHighlights.map(highlight => {
                const paletteColor = highlight.style?.paletteColor ?? highlight.color;
                const pts = (highlight.style?.points ?? [])
                  .map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`)
                  .join(' ');
                return (
                  <polyline
                    key={`freehand-${highlight.id}`}
                    className="reader-hl-freehand-stroke"
                    data-color={paletteColor}
                    data-active={activeHighlightId === highlight.id ? 'true' : undefined}
                    points={pts}
                    fill="none"
                    strokeWidth={freehandStrokePx(highlight.style?.strokeWidth)}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}
            </svg>
          )}
        </div>
      )}

      {(textHighlights.length > 0 || freehandHighlights.length > 0) && (
        <div className="reader-highlights-anchors">
          {[...textHighlights, ...freehandHighlights].map(highlight => {
            const tail = highlight.rects[highlight.rects.length - 1];
            if (!tail) return null;
            const isActive = activeHighlightId === highlight.id;
            const paletteColor = highlight.style?.paletteColor ?? highlight.color;
            const hasMeta = Boolean(highlight.annotation || highlight.threadId || highlight.noteId);
            const label = highlight.annotation
              ? highlight.annotation
              : highlight.quote
                ? highlight.quote.slice(0, 40)
                : highlight.style?.penType === 'freehand'
                  ? t('手绘划线')
                  : t('页边批注');
            return (
              <button
                key={`tab-${highlight.id}`}
                type="button"
                className="reader-hl-tab"
                data-color={paletteColor}
                data-active={isActive ? 'true' : undefined}
                data-noted={hasMeta ? 'true' : undefined}
                aria-label={t('查看批注：{0}', { 0: label })}
                title={label}
                style={{
                  left: `${Math.min(98.5, (tail[0] + tail[2]) * 100)}%`,
                  top: `${(tail[1] + tail[3] / 2) * 100}%`,
                }}
                onPointerDown={event => event.stopPropagation()}
                onContextMenu={event => {
                  if (!onContextHighlight) return;
                  event.preventDefault();
                  event.stopPropagation();
                  onContextHighlight(highlight, event.clientX, event.clientY);
                }}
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
            const paletteColor = highlight.style?.paletteColor ?? highlight.color;
            const badgeText = highlight.annotation?.trim() || t('区域批注');
            return (
              <div
                key={`area-${highlight.id}`}
                className="reader-hl-area"
                data-color={paletteColor}
                data-highlight-id={highlight.id}
                data-active={isActive ? 'true' : undefined}
                data-focus={isFocus ? 'true' : undefined}
                data-badge-below={rect[1] < 0.06 ? 'true' : undefined}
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
                  data-color={paletteColor}
                  aria-label={t('查看区域批注：{0}', { 0: badgeText })}
                  title={badgeText}
                  onPointerDown={event => event.stopPropagation()}
                  onContextMenu={event => {
                    if (!onContextHighlight) return;
                    event.preventDefault();
                    event.stopPropagation();
                    onContextHighlight(highlight, event.clientX, event.clientY);
                  }}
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
  autoFocusNote?: boolean;
  onAutoFocusConsumed?: () => void;
  onAutoFocusCancel?: () => void;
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
  autoFocusNote = false,
  onAutoFocusConsumed,
  onAutoFocusCancel,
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

  // Keyed by highlight.id at the call site: local draft stays authoritative
  // while open so an older network response can never wipe newer user input.
  const [noteDraft, setNoteDraft] = useState(highlight.annotation ?? '');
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
  const mutationSeqRef = useRef(0);
  const mutationChainRef = useRef<Promise<void>>(Promise.resolve());
  const debounceTimerRef = useRef<number | null>(null);
  const deletingRef = useRef(false);
  const mountedRef = useRef(true);
  const onUpdateRef = useRef(onUpdate);
  const onAutoFocusConsumedRef = useRef(onAutoFocusConsumed);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
    onAutoFocusConsumedRef.current = onAutoFocusConsumed;
  }, [onUpdate, onAutoFocusConsumed]);

  useEffect(() => {
    if (!autoFocusNote) return;
    const frame = window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      const end = el.value.length;
      el.setSelectionRange(end, end);
      onAutoFocusConsumedRef.current?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [autoFocusNote]);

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
      if (dirtyNote) {
        const patch: HighlightUpdateInput = {
          annotation: normalizeDraftAnnotation(latestDraftRef.current),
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
   * Enqueue a serialized mutation for this annotation so concurrent PATCHes never race.
   */
  const enqueueSync = useCallback(() => {
    if (!onUpdateRef.current || deletingRef.current) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const seq = ++mutationSeqRef.current;
    const targetId = highlightIdRef.current;

    mutationChainRef.current = mutationChainRef.current.then(async () => {
      if (deletingRef.current || !onUpdateRef.current) return;
      const desiredNote = latestDraftRef.current;
      if (desiredNote === committedAnnotationRef.current) return;

      const patch: HighlightUpdateInput = {
        annotation: normalizeDraftAnnotation(desiredNote),
      };

      if (mountedRef.current) setSaveState('saving');
      try {
        const result = await onUpdateRef.current(targetId, patch);
        if (result === null) {
          if (mountedRef.current) setSaveState('error');
          return;
        }
        committedAnnotationRef.current = desiredNote;
        if (mountedRef.current) {
          if (latestDraftRef.current === committedAnnotationRef.current && seq === mutationSeqRef.current) {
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
    if (latestDraftRef.current !== committedAnnotationRef.current) {
      enqueueSync();
    }
  }, [enqueueSync]);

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

  // Build snapshot carrying the latest unsaved local annotation when launching AI/Note actions.
  function currentHighlightSnapshot(): StudyHighlight {
    const normalized = normalizeDraftAnnotation(latestDraftRef.current);
    return {
      ...highlight,
      ...(normalized !== null ? { annotation: normalized } : { annotation: undefined }),
    };
  }

  // Position popover outside the highlight bounding box inside .document-reader
  // and clamp strictly inside the visible viewport on scroll/resize.
  useLayoutEffect(() => {
    const popover = popoverRef.current;
    const viewport = scrollRef.current;
    const root = popover?.parentElement;
    if (!popover || !viewport || !root) return;

    const visual = window.visualViewport;
    const position = () => {
      const parentRect = root.getBoundingClientRect();
      const rawVisible = viewport.getBoundingClientRect();
      const visibleRect: InspectorBox = {
        left: Math.max(rawVisible.left, visual?.offsetLeft ?? 0),
        top: Math.max(rawVisible.top, visual?.offsetTop ?? 0),
        right: Math.min(rawVisible.left + viewport.clientWidth, visual ? visual.offsetLeft + visual.width : window.innerWidth),
        bottom: Math.min(rawVisible.top + viewport.clientHeight, visual ? visual.offsetTop + visual.height : window.innerHeight),
      };
      const pageEl = viewport.querySelector<HTMLElement>(`.reader-page[data-page="${highlight.page}"]`);
      const bounds = highlightBounds(highlight.rects);
      const popWidth = Math.min(popover.offsetWidth || 304, Math.max(180, visibleRect.right - visibleRect.left - 16));
      const popHeight = popover.offsetHeight || 220;
      if (!pageEl || !bounds) {
        popover.style.visibility = 'visible';
        popover.style.left = `${Math.max(8, (parentRect.width - popWidth) / 2)}px`;
        popover.style.top = `${Math.max(48, visibleRect.top - parentRect.top + 16)}px`;
        return;
      }
      const pageRect = pageEl.getBoundingClientRect();
      const anchor: InspectorBox = {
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
      const pos = computeInspectorPosition(anchor, visibleRect, {
        width: popWidth,
        height: popHeight,
      });
      popover.style.left = `${pos.left - parentRect.left}px`;
      popover.style.top = `${pos.top - parentRect.top}px`;
    };

    position();
    const resizeObserver = new ResizeObserver(position);
    resizeObserver.observe(viewport);
    resizeObserver.observe(popover);
    resizeObserver.observe(root);
    const pageEl = viewport.querySelector<HTMLElement>(`.reader-page[data-page="${highlight.page}"]`);
    if (pageEl) resizeObserver.observe(pageEl);
    viewport.addEventListener('scroll', position, { passive: true });
    window.addEventListener('resize', position);
    visual?.addEventListener('resize', position);
    visual?.addEventListener('scroll', position);
    return () => {
      resizeObserver.disconnect();
      viewport.removeEventListener('scroll', position);
      window.removeEventListener('resize', position);
      visual?.removeEventListener('resize', position);
      visual?.removeEventListener('scroll', position);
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
        <div className="hl-inspector-title">
          <StickyNote size={14} aria-hidden="true" />
          <span>{t('页边批注')}</span>
        </div>
        <div className="hl-inspector-meta">
          <span className="hl-inspector-page">{t('第 {0} 页', { 0: highlight.page })}</span>
          {onDelete && (
            <button
              type="button"
              className="hl-inspector-icon-btn is-danger"
              aria-label={t('删除批注')}
              title={t('删除批注')}
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              <Trash2 size={14} />
            </button>
          )}
          <button
            type="button"
            className="hl-inspector-icon-btn"
            aria-label={t('关闭批注面板')}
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
        <blockquote className="hl-inspector-quote" data-color={highlight.color}>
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
            onBlur={() => {
              onAutoFocusCancel?.();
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
              <MessageSquare size={13} />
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
