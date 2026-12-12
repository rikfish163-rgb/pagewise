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
    const messages = thread.messages.filter(message => message.role === 'user' || message.role === 'assistant');
    messages.forEach((question, index) => {
      if (question.role !== 'user' || !question.content.trim()) return;
      const next = messages[index + 1];
      const reply = next?.role === 'assistant' && next.content.trim() ? next : undefined;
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
    const sources = project === null ? note.sources : note.sources.filter(source => source.project === project);
    if (project !== null && !sources.length) return [];
    const source = sources.find(item => item.docId) ?? sources[0];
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
