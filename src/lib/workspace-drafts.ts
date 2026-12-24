import type {Discussion, MessageSource} from './workspace-model';
import {markdownSummary} from './markdown.ts';
import {MAX_SOURCE_TEXT} from './workspace-sources.ts';

export const ANSWER_QUOTE_PREFIX = '引自讲解：';
export const MAX_ANSWER_QUOTE_LENGTH = 5000;

export type DraftCitation = {
  page: number;
  text?: string;
  rect?: number[];
  kind?: MessageSource['kind'];
  answerIndex?: number;
  /** Present only while writing; never persisted. */
  image?: string;
};
export type DraftSelection = {page: number; text?: string; rect?: number[]; image?: string};
export type WorkspaceDraft = {
  docId: string;
  threadId: string;
  text: string;
  selection?: {page: number; text?: string; rect?: number[]};
  citations: Omit<DraftCitation, 'image'>[];
  omitPrimary: boolean;
  omitImage: boolean;
  /** The draft referenced images that cannot be restored from local storage. */
  imageLost: boolean;
  updatedAt: number;
};
export type DraftBook = {version: 1; drafts: Record<string, WorkspaceDraft>};

const MAX_DRAFT_TEXT = 4000;
const MAX_CITATIONS = 12;
const KINDS = new Set(['selection', 'page', 'attachment', 'answer']);
const validPage = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 100000;
const validRect = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length === 4 && value.every(number => typeof number === 'number' && Number.isFinite(number));

/** Account isolation lives in the storage key; no credential is ever stored. */
export function draftStorageKey(accountKey: string): string {
  return `pagewise:drafts:v1:${accountKey}`;
}

export function emptyDraftBook(): DraftBook {
  return {version: 1, drafts: {}};
}

export function answerQuotePage(thread: Discussion, answerIndex: number): number {
  const question = thread.messages[answerIndex - 1];
  if (question?.role === 'user' && validPage(question.page)) return question.page;
  return thread.messages[answerIndex]?.sources?.find(source =>
    source.docId === thread.docId && source.kind !== 'answer' && validPage(source.page))?.page ?? thread.page;
}

export function citationText(citation: DraftCitation): string {
  const text = citation.text ?? '';
  return citation.kind === 'answer' && text.startsWith(ANSWER_QUOTE_PREFIX) ? text.slice(ANSWER_QUOTE_PREFIX.length) : text;
}

/** Old drafts stored quotes as selections, and old sent sources lacked the message index. */
export function restoreAnswerCitation(citation: DraftCitation, thread?: Discussion, beforeIndex = thread?.messages.length ?? 0): DraftCitation {
  const legacy = citation.kind === 'selection' && !citation.rect && citation.text?.startsWith(ANSWER_QUOTE_PREFIX);
  if (citation.kind !== 'answer' && !legacy) return citation;
  const answer = {...citation, kind: 'answer' as const};
  const index = citation.answerIndex;
  if (index !== undefined) {
    return thread && index < beforeIndex && thread.messages[index]?.role === 'assistant'
      ? {...answer, page: answerQuotePage(thread, index)}
      : {...answer, answerIndex: undefined};
  }
  const quote = citationText(answer).replace(/\s+/g, ' ').trim();
  if (!thread || !quote) return citation;
  let found: number | undefined;
  for (let i = 0; i < beforeIndex; i++) {
    const message = thread.messages[i];
    if (message.role !== 'assistant' || !markdownSummary(message.content, Infinity).includes(quote)) continue;
    if (found !== undefined) return answer;
    found = i;
  }
  return found === undefined ? citation : {...answer, answerIndex: found, page: answerQuotePage(thread, found)};
}

function cleanCitation(value: unknown): Omit<DraftCitation, 'image'> | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  // A filename or screenshot label cannot substitute for the missing image.
  if (item.kind === 'attachment' || item.image) return null;
  if (!validPage(item.page)) return null;
  if (item.text !== undefined && typeof item.text !== 'string') return null;
  if (item.rect !== undefined && !validRect(item.rect)) return null;
  if (item.kind !== undefined && (typeof item.kind !== 'string' || !KINDS.has(item.kind))) return null;
  let text = typeof item.text === 'string' ? item.text.trim() : '';
  if (item.kind === 'answer') text = text.slice(0, MAX_ANSWER_QUOTE_LENGTH + ANSWER_QUOTE_PREFIX.length);
  else if (text.length > MAX_SOURCE_TEXT) return null;
  return {
    page: item.page,
    ...(text ? {text} : {}),
    ...(item.rect ? {rect: item.rect as number[]} : {}),
    ...(item.kind ? {kind: item.kind as MessageSource['kind']} : {}),
    ...(item.kind === 'answer' && typeof item.answerIndex === 'number' && Number.isSafeInteger(item.answerIndex) && item.answerIndex >= 0
      ? {answerIndex: item.answerIndex} : {}),
  };
}

function cleanDraft(value: unknown): WorkspaceDraft | null {
  if (!value || typeof value !== 'object') return null;
  const draft = value as Record<string, unknown>;
  if (typeof draft.docId !== 'string' || !draft.docId || draft.docId.length > 100) return null;
  if (typeof draft.threadId !== 'string' || !draft.threadId || draft.threadId.length > 100) return null;
  const text = typeof draft.text === 'string' ? draft.text.slice(0, MAX_DRAFT_TEXT) : '';
  const rawSelection = draft.selection as Record<string, unknown> | undefined;
  const selection = rawSelection && validPage(rawSelection.page)
    ? {
        page: rawSelection.page,
        ...(typeof rawSelection.text === 'string' && rawSelection.text.trim() ? {text: rawSelection.text.trim()} : {}),
        ...(validRect(rawSelection.rect) ? {rect: rawSelection.rect} : {}),
      }
    : undefined;
  const rawCitations = Array.isArray(draft.citations) ? draft.citations : [];
  const citations = rawCitations.map(cleanCitation).filter((item): item is Omit<DraftCitation, 'image'> => !!item).slice(0, MAX_CITATIONS);
  const imageLost = draft.imageLost === true || (draft.omitImage !== true && !!rawSelection?.image)
    || rawCitations.some(item => item?.kind === 'attachment' || !!item?.image);
  if (!text.trim() && !citations.length && !selection && !imageLost) return null;
  return {
    docId: draft.docId, threadId: draft.threadId, text, citations,
    omitPrimary: draft.omitPrimary === true, omitImage: draft.omitImage === true,
    imageLost, updatedAt: Number.isFinite(draft.updatedAt) ? Number(draft.updatedAt) : 0,
    ...(selection ? {selection} : {}),
  };
}

export function parseDraftBook(raw: string | null): DraftBook {
  try {
    const value = JSON.parse(raw ?? 'null') as Record<string, unknown> | null;
    if (!value || value.version !== 1 || !value.drafts || typeof value.drafts !== 'object') return emptyDraftBook();
    const drafts: Record<string, WorkspaceDraft> = {};
    for (const draft of Object.values(value.drafts as Record<string, unknown>)) {
      const cleaned = cleanDraft(draft);
      if (cleaned) drafts[cleaned.threadId] = cleaned;
    }
    return {version: 1, drafts};
  } catch {
    return emptyDraftBook();
  }
}

export function saveDraft(book: DraftBook, draft: WorkspaceDraft & {selection?: DraftSelection}): DraftBook {
  const cleaned = cleanDraft(draft);
  // A saved discussion supplies its original selection even when the follow-up is empty.
  const localText = draft.threadId.startsWith('draft-') && !cleaned?.omitPrimary && cleaned?.selection?.text;
  if (!cleaned || !(localText || cleaned.text.trim() || cleaned.citations.length || cleaned.imageLost)) {
    return removeDraft(book, draft.threadId);
  }
  return {version: 1, drafts: {...book.drafts, [cleaned.threadId]: cleaned}};
}

export function removeDraft(book: DraftBook, threadId: string): DraftBook {
  if (!Object.hasOwn(book.drafts, threadId)) return book;
  const drafts = {...book.drafts};
  delete drafts[threadId];
  return {version: 1, drafts};
}

/** A server-backed discussion now owns the same unsent composer. */
export function moveDraft(book: DraftBook, from: string, to: string, docId: string): DraftBook {
  const draft = draftForThread(book, from);
  if (!draft) return book;
  const next = removeDraft(book, from);
  return {...next, drafts: {...next.drafts, [to]: {...draft, threadId: to, docId}}};
}

export function draftForThread(book: DraftBook, threadId: string): WorkspaceDraft | undefined {
  return book.drafts[threadId];
}

export function draftsForDoc(book: DraftBook, docId: string): WorkspaceDraft[] {
  return Object.values(book.drafts)
    .filter(draft => draft.docId === docId)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Re-anchor all unsent drafts from a temporary upload document ID to its cloud ID. */
export function migrateDraftsDocId(book: DraftBook, fromDocId: string, toDocId: string): DraftBook {
  if (!fromDocId || !toDocId || fromDocId === toDocId) return book;
  let changed = false;
  const drafts: Record<string, WorkspaceDraft> = {};
  for (const [threadId, draft] of Object.entries(book.drafts)) {
    if (draft.docId === fromDocId) {
      changed = true;
      drafts[threadId] = { ...draft, docId: toDocId };
    } else {
      drafts[threadId] = draft;
    }
  }
  return changed ? { version: 1, drafts } : book;
}
