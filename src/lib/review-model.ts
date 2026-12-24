import {extractCleanTopic, type Discussion, type StudyDoc} from './workspace-model.ts';
import type {StudyNote} from './notebook-model.ts';
import {messageSources} from './workspace-sources.ts';

export type ReviewEntry = {
  key: string;
  docId: string;
  page: number;
  question: string;
  answer?: string;
  sourcePages: number[];
  threadStart: boolean;
  threadId: string;
  /** Matches `memory_evidence.turn` (0-based index of the paired assistant reply in `thread.messages`). */
  turn?: number;
  /** Stable per-turn identifier when present on the message. */
  turnId?: string;
  noteIds: string[];
  selectionText?: string;
  image?: string;
  rect?: number[];
  topic?: string;
};

export type ReviewDocument = {doc: StudyDoc; entries: ReviewEntry[]; noteIds: string[]};

export type ReviewNote = {
  note: StudyNote;
  docId?: string;
  threadId?: string;
  page?: number;
  project: string;
};

export type ReviewModel = {documents: ReviewDocument[]; notes: ReviewNote[]; total: number};

type MessageWithTurnId = Discussion['messages'][number] & { turnId?: string; id?: string };

/**
 * Unified course-scoped note source resolution shared by review list, flashcards, and corrections.
 * Prevents cross-course notes from jumping to or writing back against a different course's source.
 */
export function resolveNoteSourceForProject(
  note: StudyNote,
  project: string | null,
): { matched: boolean; sources: StudyNote['sources']; source?: StudyNote['sources'][number] } {
  if (project !== null) {
    const sources = note.sources.filter(item => item.project === project);
    if (!sources.length) return { matched: false, sources: [] };
    return { matched: true, sources, source: sources.find(item => item.docId) ?? sources[0] };
  }
  return {
    matched: true,
    sources: note.sources,
    source: note.sources.find(item => item.docId) ?? note.sources[0],
  };
}

function validPage(page?:number): page is number {
  return page !== undefined && Number.isSafeInteger(page) && page > 0;
}

export function buildReview({docs, threads, notes, project = null}:
  {docs: StudyDoc[]; threads: Discussion[]; notes: StudyNote[]; project?: string | null}): ReviewModel {
  const documents = docs.filter(doc => project === null || doc.course === project);
  const grouped = new Map<string, ReviewEntry[]>(documents.map(doc => [doc.id, []]));
  for (const thread of threads) {
    const entries = grouped.get(thread.docId);
    if (thread.id.startsWith('draft-') || !entries) continue;
    const indexedMessages = thread.messages
      .map((message, rawIndex) => ({ message: message as MessageWithTurnId, rawIndex }))
      .filter(({ message }) => message.role === 'user' || message.role === 'assistant');
    indexedMessages.forEach(({ message: question, rawIndex: questionRawIndex }, index) => {
      if (question.role !== 'user' || !question.content.trim()) return;
      const nextItem = indexedMessages[index + 1];
      const reply = nextItem?.message.role === 'assistant' && nextItem.message.content.trim() ? nextItem.message : undefined;
      const turn = reply ? nextItem.rawIndex : questionRawIndex + 1;
      const turnId = (typeof question.turnId === 'string' && question.turnId.trim())
        || (typeof reply?.turnId === 'string' && reply.turnId.trim())
        || (typeof question.id === 'string' && question.id.trim())
        || undefined;
      const roundSources = messageSources(reply ?? {}, thread.docId);
      const sourcePages = [...new Set(roundSources
        .filter(source => source.kind !== 'answer' && source.docId === thread.docId && validPage(source.page))
        .map(source => source.page))];
      const roundPage = validPage(question.page) ? question.page : sourcePages[0];
      const page = roundPage ?? thread.page;
      const selectionSource = roundSources.find(source => source.kind === 'selection' && source.text?.trim());
      const rawThreadText = thread.text?.trim();
      const threadSelection = rawThreadText && rawThreadText !== '按页提问' ? rawThreadText : undefined;
      const sameThreadAnchor = index === 0 || page === thread.page;
      const selectionText = selectionSource?.text?.trim() || (sameThreadAnchor ? threadSelection : undefined);
      const image = sameThreadAnchor && thread.image ? thread.image : undefined;
      const rect = selectionSource?.rect?.length
        ? selectionSource.rect
        : (sameThreadAnchor && thread.rect?.length ? thread.rect : undefined);
      const topic = extractCleanTopic(question.content, selectionText, reply?.content, page);
      const noteIds = notes.filter(note => note.sources.some(source => {
        if (source.threadId && source.threadId !== thread.id) return false;
        if (!source.threadId && source.docId !== thread.docId) return false;
        return source.page ? source.page === page || sourcePages.includes(source.page) : source.threadId === thread.id;
      })).map(note => note.id);
      entries.push({
        key: `review:${thread.id}:${index}`, docId:thread.docId, threadId:thread.id,
        turn,
        ...(turnId ? { turnId } : {}),
        page, threadStart:roundPage === undefined, question:question.content,
        ...(reply ? {answer:reply.content} : {}), sourcePages, noteIds,
        ...(selectionText ? {selectionText} : {}),
        ...(image ? {image} : {}),
        ...(rect ? {rect} : {}),
        ...(topic ? {topic} : {}),
      });
    });
  }
  const reviewDocuments = documents.flatMap(doc => {
    const entries = grouped.get(doc.id)!;
    if (!entries.length) return [];
    entries.sort((a,b) => a.page - b.page);
    return [{doc, entries, noteIds: [...new Set(entries.flatMap(entry => entry.noteIds))]}];
  });
  const reviewNotes = [...notes].sort((a, b) => b.updatedAt - a.updatedAt).flatMap(note => {
    const resolved = resolveNoteSourceForProject(note, project);
    if (!resolved.matched) return [];
    const { source } = resolved;
    return [{
      note,
      project: source?.project ?? '',
      ...(source?.docId ? {docId: source.docId} : {}),
      ...(source?.threadId ? {threadId: source.threadId} : {}),
      ...(source?.page ? {page: source.page} : {}),
    }];
  });
  return {
    documents: reviewDocuments,
    notes: reviewNotes,
    total: reviewDocuments.reduce((sum, item) => sum + item.entries.length, 0) + reviewNotes.length,
  };
}
