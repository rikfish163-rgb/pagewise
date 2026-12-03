import {mergeSelectionRects, nearestTextRun, normalizedRect, rectsBounds, type Rect} from './reader-geometry';

const selectableRun = 'span:not(.markedContent):not([role="img"])';
const CONTEXT_CHARS = 64;
export type TextCaret = {node: Text; offset: number};

export type TextPassage = {
  source: {
    page: number;
    text: string;
    rect?: Rect;
    rects?: Rect[];
    prefix?: string;
    suffix?: string;
  };
  range: Range;
  backwards: boolean;
};

function selectionContext(layer: HTMLElement, range: Range): {prefix?: string; suffix?: string} {
  try {
    const doc = layer.ownerDocument;
    const preRange = doc.createRange();
    preRange.setStart(layer, 0);
    preRange.setEnd(range.startContainer, range.startOffset);
    const rawPrefix = preRange.toString().replace(/\s+/g, ' ').trimEnd();
    const prefix = rawPrefix.slice(-CONTEXT_CHARS).trim();

    const postRange = doc.createRange();
    postRange.setStart(range.endContainer, range.endOffset);
    postRange.setEnd(layer, layer.childNodes.length);
    const rawSuffix = postRange.toString().replace(/\s+/g, ' ').trimStart();
    const suffix = rawSuffix.slice(0, CONTEXT_CHARS).trim();

    return {
      ...(prefix ? {prefix} : {}),
      ...(suffix ? {suffix} : {}),
    };
  } catch {
    return {};
  }
}

export function selectedTextPassage(viewport: HTMLElement, selection: Selection | null): TextPassage | null {
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const node = range.commonAncestorContainer;
  const element = node instanceof Element ? node : node.parentElement;
  const layer = element?.closest<HTMLElement>('[data-selection-page]');
  if (!layer || !viewport.contains(layer)) return null;
  const text = selection.toString().trim();
  if (!text) return null;

  const {prefix, suffix} = selectionContext(layer, range);
  const source: TextPassage['source'] = {
    page: Number(layer.dataset.selectionPage),
    text,
    ...(prefix ? {prefix} : {}),
    ...(suffix ? {suffix} : {}),
  };
  const sheet = layer.closest('.reader-page');
  if (sheet) {
    const pageBox = sheet.getBoundingClientRect();
    const mergedRects = mergeSelectionRects(range.getClientRects(), pageBox);
    const bounds = range.getBoundingClientRect();
    const fallbackRect = normalizedRect([bounds.left, bounds.top], [bounds.right, bounds.bottom], pageBox);
    if (mergedRects.length > 0) {
      source.rects = mergedRects;
      source.rect = fallbackRect ?? rectsBounds(mergedRects) ?? undefined;
    } else if (fallbackRect) {
      source.rect = fallbackRect;
      source.rects = [fallbackRect];
    }
  }
  return {
    source, range: range.cloneRange(),
    backwards: selection.focusNode === range.startContainer && selection.focusOffset === range.startOffset,
  };
}

function browserCaret(doc: Document, x: number, y: number): TextCaret | undefined {
  const caret = doc.caretPositionFromPoint?.(x, y);
  if (caret) return caret.offsetNode instanceof Text ? {node: caret.offsetNode, offset: caret.offset} : undefined;
  const range = doc.caretRangeFromPoint?.(x, y);
  if (range?.startContainer instanceof Text) return {node: range.startContainer, offset: range.startOffset};
}

export function textMarginCaret(layer: HTMLElement, target: EventTarget | null, x: number, y: number): TextCaret | undefined {
  if (!(target instanceof Element) || !layer.contains(target) || target.closest(selectableRun)) return;

  const runs = Array.from(layer.querySelectorAll<HTMLElement>(selectableRun)).flatMap(span => {
    const node = span.firstChild;
    if (!(node instanceof Text) || !node.data.trim()) return [];
    const {left, right, top, bottom} = span.getBoundingClientRect();
    return right > left && bottom > top ? [{node, span, left, right, top, bottom}] : [];
  });
  const run = nearestTextRun(runs, x, y);
  if (!run) return;

  if (x <= run.left || x >= run.right) {
    const rtl = getComputedStyle(run.span).direction === 'rtl';
    const onLeft = x <= run.left;
    return {node: run.node, offset: onLeft === rtl ? run.node.length : 0};
  }
  // In an interline gap, keep the horizontal character position on the nearest run.
  const caret = browserCaret(layer.ownerDocument, x, (run.top + run.bottom) / 2);
  if (caret?.node === run.node) return caret;
}

export function snapTextSelection(
  selection: Selection, layer: HTMLElement, target: EventTarget | null, x: number, y: number, marginAnchor?: TextCaret,
) {
  const anchor = marginAnchor?.node ?? selection.anchorNode;
  if (!(anchor instanceof Text) || !layer.contains(anchor) || !(target instanceof Element) || !layer.contains(target)) return;
  // Keep native character selection when both ends are over actual text.
  const focus = target.closest(selectableRun)
    ? marginAnchor && browserCaret(layer.ownerDocument, x, y)
    : textMarginCaret(layer, target, x, y);
  if (!focus || !layer.contains(focus.node)) return;

  const start = marginAnchor?.offset ?? selection.anchorOffset;
  if (selection.anchorNode !== anchor || selection.anchorOffset !== start ||
      selection.focusNode !== focus.node || selection.focusOffset !== focus.offset) {
    selection.setBaseAndExtent(anchor, start, focus.node, focus.offset);
  }
}
