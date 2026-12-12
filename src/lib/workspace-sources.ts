import type {Discussion, MessageSource, Selection} from './workspace-model';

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

/**
 * Compute the true anchor page for a submitted question so stale draft pages
 * never leak onto a new page selection or page-targeted question.
 */
export function resolveQuestionSourcePage({
  plannedPages,
  overviewPages,
  hasPrimary,
  primaryPage,
  citations,
  activePage,
  fallbackPage,
  isFollowUp = false,
}: {
  plannedPages?: readonly number[];
  overviewPages?: readonly number[];
  hasPrimary: boolean;
  primaryPage?: number;
  citations?: ReadonlyArray<{ page: number; kind?: MessageSource['kind'] }>;
  activePage: number;
  fallbackPage?: number;
  isFollowUp?: boolean;
}): number {
  if (plannedPages?.length && validPage(plannedPages[0])) return plannedPages[0];
  if (overviewPages?.length && validPage(overviewPages[0])) return overviewPages[0];
  if (!isFollowUp && hasPrimary && validPage(primaryPage)) return primaryPage;
  const docCitation = citations?.find(item => item.kind !== 'answer' && validPage(item.page));
  if (docCitation) return docCitation.page;
  const anyCitation = citations?.find(item => validPage(item.page));
  if (anyCitation) return anyCitation.page;
  if (validPage(fallbackPage)) return fallbackPage;
  if (isFollowUp && hasPrimary && validPage(primaryPage)) return primaryPage;
  return validPage(activePage) ? activePage : 1;
}

/**
 * Drop redundant generic `page` extracts when the same page is already
 * represented by an explicit `selection` or `attachment` in the same round.
 */
export function deduplicateRoundExtracts<T extends { page: number }>(
  manualSources: ReadonlyArray<{ page: number; kind?: MessageSource['kind'] }>,
  pageExtracts: ReadonlyArray<T>,
): T[] {
  const coveredPages = new Set(
    manualSources
      .filter(source => source.kind === 'selection' || source.kind === 'attachment')
      .map(source => source.page),
  );
  const seenPages = new Set<number>();
  return pageExtracts.filter(item => {
    if (coveredPages.has(item.page) || seenPages.has(item.page)) return false;
    seenPages.add(item.page);
    return true;
  });
}

/**
 * Collapse redundant generic `page` pills in rendered answer citations when an
 * explicit `selection` or `attachment` already represents that page.
 */
export function deduplicateDisplaySources<T extends { page: number; kind?: MessageSource['kind']; text?: string }>(
  sources: ReadonlyArray<T>,
): T[] {
  const coveredPages = new Set(
    sources
      .filter(source => source.kind === 'selection' || source.kind === 'attachment')
      .map(source => source.page),
  );
  const seenGenericPages = new Set<number>();
  return sources.filter(source => {
    const isGenericPage = source.kind === 'page' || source.kind === undefined;
    if (!isGenericPage) return true;
    if (coveredPages.has(source.page)) return false;
    if (!source.text && seenGenericPages.has(source.page)) return false;
    seenGenericPages.add(source.page);
    return true;
  });
}

/**
 * Reconstruct non-primary hand-picked citations from a turn being edited or
 * resent so multi-page references survive inline Edit ("保存并重发") & Resend ("重发").
 */
export function extractTurnRetryCitations(
  thread: Pick<Discussion, 'docId' | 'page' | 'messages'>,
  userIndex: number,
  options: {
    primaryText?: string;
    hasPrimaryImage?: boolean;
    fallbackCitations?: ReadonlyArray<{
      page: number;
      text?: string;
      rect?: number[];
      kind?: MessageSource['kind'];
      answerIndex?: number;
      image?: string;
    }>;
  } = {},
): Array<{
  page: number;
  text?: string;
  rect?: number[];
  kind?: MessageSource['kind'];
  answerIndex?: number;
  image?: string;
}> {
  const { primaryText, hasPrimaryImage = false, fallbackCitations } = options;
  const trimmedPrimary = primaryText && primaryText !== '按页提问' ? primaryText.trim() : '';
  const paired = thread.messages[userIndex + 1];
  if (paired?.role === 'assistant' && paired.sources?.length) {
    const recovered: Array<{
      page: number;
      text?: string;
      rect?: number[];
      kind?: MessageSource['kind'];
      answerIndex?: number;
    }> = [];
    for (const source of paired.sources) {
      if (source.docId !== thread.docId || source.kind === 'overview') continue;
      if (source.kind === 'page' || source.kind === undefined) continue;
      if (
        source.kind === 'selection' &&
        source.page === thread.page &&
        trimmedPrimary &&
        (source.text ?? '').trim() === trimmedPrimary
      ) {
        continue;
      }
      if (
        source.kind === 'attachment' &&
        source.page === thread.page &&
        hasPrimaryImage &&
        !source.text
      ) {
        continue;
      }
      recovered.push({
        page: source.page,
        ...(source.text ? { text: source.text } : {}),
        ...(source.rect ? { rect: source.rect } : {}),
        kind: source.kind,
        ...(source.kind === 'answer' && source.answerIndex !== undefined ? { answerIndex: source.answerIndex } : {}),
      });
    }
    return recovered;
  }
  return fallbackCitations ? [...fallbackCitations] : [];
}

/**
 * Choose which unsent draft (if any) to restore when returning to a document.
 * Always prefers the latest persisted unsent draft over older empty server threads.
 */
export function pickDocumentDraftTarget<
  TDraft extends { threadId: string; updatedAt: number },
  TThread extends { id: string; docId: string; messages: ReadonlyArray<unknown>; image?: string; text?: string },
>({
  docId,
  storedDrafts,
  threads,
  omitImage = {},
  omitPrimary = {},
  extras = {},
  questions = {},
}: {
  docId: string;
  storedDrafts: ReadonlyArray<TDraft>;
  threads: ReadonlyArray<TThread>;
  omitImage?: Readonly<Record<string, boolean | undefined>>;
  omitPrimary?: Readonly<Record<string, boolean | undefined>>;
  extras?: Readonly<Record<string, ReadonlyArray<unknown> | undefined>>;
  questions?: Readonly<Record<string, string | undefined>>;
}): { kind: 'stored'; draft: TDraft } | { kind: 'memory'; threadId: string } | { kind: 'new' } {
  const latestStored = storedDrafts[0];
  if (latestStored) {
    const canRestore = latestStored.threadId.startsWith('draft-')
      || threads.some(thread => thread.id === latestStored.threadId && thread.docId === docId);
    if (canRestore) return { kind: 'stored', draft: latestStored };
  }
  for (let i = threads.length - 1; i >= 0; i--) {
    const thread = threads[i];
    if (thread.docId !== docId || thread.messages.length > 0) continue;
    const hasComposerInput = Boolean(extras[thread.id]?.length || questions[thread.id]?.trim());
    const hasLiveDraftAnchor = thread.id.startsWith('draft-') && Boolean(
      (thread.image && !omitImage[thread.id])
      || (thread.text && thread.text !== '按页提问' && !omitPrimary[thread.id]),
    );
    if (hasComposerInput || hasLiveDraftAnchor) {
      return { kind: 'memory', threadId: thread.id };
    }
  }
  return { kind: 'new' };
}
