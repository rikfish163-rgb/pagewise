import type {MessageSource, Selection} from './workspace-model';

export const MAX_MESSAGE_SOURCES = 12;
export const MAX_OVERVIEW_PAGES = 120;
export const MAX_SOURCE_TEXT = 700;
type IndividualSource = Exclude<MessageSource, {kind: 'overview'}>;

function validPage(page: unknown): page is number {
  return typeof page === 'number' && Number.isSafeInteger(page) && page >= 1 && page <= 100000;
}

export function sourceKey(source: MessageSource): string {
  const kind = source.kind === 'answer' && source.answerIndex !== undefined
    ? `answer@${source.answerIndex}` : source.kind ?? 'page';
  const detail = source.kind === 'overview' ? source.pages.join(',') : source.text ?? '';
  return `${kind}:${source.docId}:${source.page}:${detail}`;
}

function uniqueSources<T extends MessageSource>(sources: T[]): T[] {
  const seen = new Set<string>();
  return sources.filter(source => {
    const key = sourceKey(source);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sanitizeSource(item: unknown, docId: string): MessageSource | null {
  if (!item || typeof item !== 'object') return null;
  const {docId: sourceDocId, page, pages, text, rect, kind, answerIndex} = item as Record<string, unknown>;
  if (sourceDocId !== docId || !validPage(page)) return null;
  if (kind === 'overview') {
    if (text !== undefined || rect !== undefined || answerIndex !== undefined) return null;
    if (!Array.isArray(pages) || pages.length > MAX_OVERVIEW_PAGES || pages[0] !== page) return null;
    const unique = [...new Set<unknown>(pages)];
    return unique.every(validPage) ? {docId, page, kind, pages: unique} : null;
  }
  if (pages !== undefined) return null;
  if (text !== undefined && (typeof text !== 'string' || text.length > MAX_SOURCE_TEXT)) return null;
  if (rect !== undefined && (!Array.isArray(rect) || rect.length !== 4
    || rect.some(value => typeof value !== 'number' || !Number.isFinite(value)))) return null;
  const trimmed = text?.trim();
  const excerpt = {docId, page, ...(trimmed ? {text: trimmed} : {}), ...(rect ? {rect} : {})};
  if (kind === 'answer') {
    if (answerIndex !== undefined && (typeof answerIndex !== 'number' || !Number.isSafeInteger(answerIndex) || answerIndex < 0)) return null;
    return {...excerpt, kind, ...(answerIndex !== undefined ? {answerIndex} : {})};
  }
  if (answerIndex !== undefined || (kind !== undefined && kind !== 'page' && kind !== 'selection' && kind !== 'attachment')) return null;
  return kind ? {...excerpt, kind} : excerpt;
}

function parseRoundSources(items: unknown[], docId: string): MessageSource[] | null {
  if (items.length > MAX_MESSAGE_SOURCES + 1) return null;
  const sources: MessageSource[] = [];
  for (const item of items) {
    const source = sanitizeSource(item, docId);
    if (source) sources.push(source);
  }
  const overviews = sources.filter(source => source.kind === 'overview').length;
  return overviews <= 1 && sources.length - overviews <= MAX_MESSAGE_SOURCES ? sources : null;
}

/**
 * Validate evidence supplied with an answer. Returns null when the payload is
 * untrustworthy, so callers can reject it before inference or charging.
 */
export function sanitizeMessageSources(value: unknown, docId: string): MessageSource[] | null {
  if (!Array.isArray(value)) return null;
  const sources = parseRoundSources(value, docId);
  return sources?.length === value.length ? uniqueSources(sources) : null;
}

/** Expand stored evidence into individual links. Legacy rounds may use their own starting page. */
export function messageSources(
  message: {sources?: MessageSource[]}, docId: string, fallbackPage?: number,
): IndividualSource[] {
  if (message.sources?.length) {
    if (!Array.isArray(message.sources)) return [];
    const sources = parseRoundSources(message.sources, docId);
    if (!sources) return [];
    const expanded: IndividualSource[] = [];
    for (const source of sources) {
      if (source.kind === 'overview') {
        for (const page of source.pages) expanded.push({docId, page, kind: 'page'});
      } else {
        expanded.push(source);
      }
    }
    return uniqueSources(expanded);
  }
  return fallbackPage && Number.isSafeInteger(fallbackPage) && fallbackPage > 0
    ? [{docId, page: fallbackPage}]
    : [];
}

/** Build answer evidence from reader selections. Image data stays out of storage. */
export function selectionSources(
  items: ReadonlyArray<Selection & Pick<MessageSource, 'kind' | 'answerIndex' | 'pages'>>,
  docId: string,
  defaultKind: NonNullable<MessageSource['kind']> = 'page',
): MessageSource[] {
  const shaped = [];
  let selectionCount = 0;
  for (const item of items) {
    const kind = item.kind ?? defaultKind;
    if (kind !== 'overview') {
      if (selectionCount >= MAX_MESSAGE_SOURCES) continue;
      selectionCount++;
    }
    shaped.push({
      docId, page: item.page, kind, pages: item.pages, answerIndex: item.answerIndex,
      text: item.text?.trim().slice(0, MAX_SOURCE_TEXT),
      rect: item.rect?.length === 4 && item.rect.every(Number.isFinite) ? item.rect : undefined,
    });
  }
  return sanitizeMessageSources(shaped, docId) ?? [];
}

export function citationFeedback(added: number, total: number): string {
  return `已添加 ${added} 个引用 · 共 ${total} 个（最多 ${MAX_MESSAGE_SOURCES} 个）`;
}

export function citationLimitFeedback(): string {
  return `最多 ${MAX_MESSAGE_SOURCES} 个引用，请先移除部分引用再添加。`;
}
