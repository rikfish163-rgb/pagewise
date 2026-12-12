import { translate, type Locale } from './i18n.ts';

import type {Discussion, StudyDoc} from './workspace-model';

export type NoteSourceInput = {
  project: string;
  docId?: string;
  threadId?: string;
  page?: number;
};

export type NoteSource = NoteSourceInput & {
  key: string;
  documentName?: string;
  discussionTitle?: string;
  available: boolean;
};

export const NOTE_ORIGINS = ['manual', 'auto_refined', 'imported'] as const;
export type NoteOrigin = typeof NOTE_ORIGINS[number];

export type StudyNote = {
  id: string;
  number: number;
  title: string;
  body: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  sources: NoteSource[];
  origin?: NoteOrigin;
  summary?: string;
  tags?: string[];
};

// A save starts from what the student actually selected or read. The dialog
// shows this intent before anything is written.
export type NoteSaveIntent = {
  kind: 'selection' | 'answer' | 'discussion';
  title: string;
  text: string;
  previewText?: string;
  sources: NoteSourceInput[];
};

export type NoteSaveOverride = {
  title?: string;
  text?: string;
  summary?: string;
  tags?: string[];
  origin?: NoteOrigin;
};

export type NoteSaveChoice =
  | {mode: 'create'; refined?: NoteSaveOverride}
  | {mode: 'append'; noteId: string; refined?: NoteSaveOverride};

export type NotebookInsert = {
  id: number;
  noteId: string;
  title: string;
  text: string;
  sources: NoteSourceInput[];
  origin?: NoteOrigin;
  summary?: string;
  tags?: string[];
} & ({mode?: 'create'} | {mode: 'append'; requestId: string});

export type NotebookInsertResult = {
  id: number;
  noteId: string;
  mode: 'create' | 'append';
  noteTitle?: string;
  noteNumber?: number;
  status: 'saving' | 'saved' | 'error';
  error?: string;
};

const saveScopeLabels: Record<NoteSaveIntent['kind'], string> = {
  selection: '所选文字', answer: '一轮回答', discussion: '整段讨论',
};

export function noteSaveScopeLabel(intent: NoteSaveIntent, locale: Locale = 'zh-CN'): string {
  return translate(locale, saveScopeLabels[intent.kind]);
}

export function noteSaveChoiceLabel(choice: NoteSaveChoice, notes: StudyNote[], locale: Locale = 'zh-CN'): string {
  if (choice.mode === 'create') return translate(locale, '新建笔记');
  const note = notes.find(item => item.id === choice.noteId);
  return note ? translate(locale, '追加到 {number} · {title}', {
    number: noteNumber(note.number), title: note.title || translate(locale, '未命名笔记'),
  }) : translate(locale, '追加到已删除的笔记');
}

// One definition for both the client preview and the server write, so the
// append never rewrites or reorders the text already in the note. Existing
// trailing newlines stay exactly as written; only a missing gap is filled.
export function appendNoteBody(body: string, text: string): string {
  const addition = text.replace(/^\s+/, '').replace(/\s+$/, '');
  if (!addition) return body;
  if (!body.trim()) return addition;
  const existing = body.replace(/[ \t]+$/, '');
  const trailing = existing.match(/\n*$/)?.[0].length ?? 0;
  return `${existing}${'\n'.repeat(Math.max(0, 2 - trailing))}${addition}`;
}

export function notebookInsertMode(insert: NotebookInsert): 'create' | 'append' {
  return insert.mode === 'append' ? 'append' : 'create';
}

export function notebookInsertRequest(insert: NotebookInsert) {
  if (insert.mode === 'append') {
    return {
      path: `/${encodeURIComponent(insert.noteId)}`,
      body: {mode: 'append' as const, text: insert.text, sources: insert.sources, requestId: insert.requestId},
    };
  }
  return {
    path: '',
    body: {
      id: insert.noteId,
      title: insert.title,
      body: insert.text,
      sources: insert.sources,
      ...(insert.origin ? {origin: insert.origin} : {}),
      ...(insert.summary !== undefined ? {summary: insert.summary} : {}),
      ...(insert.tags !== undefined ? {tags: insert.tags} : {}),
    },
  };
}

export function noteSourceKey(source: NoteSourceInput): string {
  if (source.threadId) return source.page === undefined ? `thread:${source.threadId}` : `thread-page:${source.page}:${source.threadId}`;
  if (source.docId) return source.page === undefined ? `document:${source.docId}` : `document-page:${source.page}:${source.docId}`;
  return `project:${source.project}`;
}

export function noteSaveSources(inputs: readonly NoteSourceInput[]): NoteSourceInput[] {
  const limit = 50;
  const unique = new Map<string, NoteSourceInput>();
  for (const source of inputs) {
    const key = noteSourceKey(source);
    const previous = unique.get(key);
    if (!previous || (!previous.docId && source.docId)) unique.set(key, source);
  }
  const sources = [...unique.values()];
  if (sources.length <= limit) return sources;

  // The note body retains its page links. Each group below can use one
  // document or discussion link without losing the identity of its source.
  const groups = new Map<string, NoteSourceInput[]>();
  for (const source of sources) {
    if (!source.docId && !source.threadId) continue;
    const scope = noteSourceKey({...source, page: undefined});
    const group = groups.get(scope);
    if (group) group.push(source);
    else groups.set(scope, [source]);
  }
  // Fold the fewest groups possible. The scope key breaks ties consistently on retry.
  const largestFirst = [...groups].sort(([leftKey, left], [rightKey, right]) =>
    right.length - left.length || (leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0));
  for (const [, group] of largestFirst) {
    if (group.length === 1) break;
    // A thread-only link can share the document explicitly identified by its other links.
    const docId = group.find(source => source.docId)?.docId;
    if (!docId || group.some(source => source.docId && source.docId !== docId)) continue;
    const [first, ...rest] = group;
    // Replace the first occurrence in place to keep the original reading order.
    unique.set(noteSourceKey(first), {
      project: first.project, docId, ...(first.threadId ? {threadId: first.threadId} : {}),
    });
    for (const source of rest) unique.delete(noteSourceKey(source));
    if (unique.size <= limit) return [...unique.values()];
  }
  // Let the existing save error report genuinely distinct sources over the limit.
  return sources;
}

export function currentNoteSource(doc: StudyDoc, thread?: Discussion): NoteSourceInput {
  return {
    project: doc.course,
    docId: doc.id,
    ...(thread && !thread.id.startsWith('draft-') ? {threadId: thread.id} : {}),
    ...(thread ? {page: thread.page} : {}),
  };
}

export function noteNumber(number: number): string {
  return `#${String(number).padStart(3, '0')}`;
}

function normalizeInlineMathForExcerpt(expr: string): string {
  if (/\\(?:sum|frac|dfrac|tfrac|int|oint|prod|lim|sqrt|begin|end|matrix|cases|partial|nabla|infty|delta|omega|Omega|alpha|beta|gamma|theta|lambda|sigma|mu|pi|tau|phi|psi|left|right|text|mathrm|mathbf|mathcal|mathbb)\b/.test(expr)) {
    return '[公式]';
  }
  const readable = expr
    .replace(/\\(?:ge|geq)\b/g, '≥')
    .replace(/\\(?:le|leq)\b/g, '≤')
    .replace(/\\neq\b/g, '≠')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\(max|min|log|ln|exp|sin|cos|tan)\b/g, '$1')
    .replace(/\\[A-Za-z]+/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return readable && readable.length <= 28 ? readable : '[公式]';
}

export function noteExcerpt(body: string): string {
  return body
    .replace(/```[\s\S]*?```/g, ' [代码] ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' [公式] ')
    .replace(/\$(?!\s)([^$\n]{1,200}?)(?<!\s)\$/g, (_, inner: string) => ` ${normalizeInlineMathForExcerpt(inner)} `)
    .replace(/!?\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[\[(#?\d{1,9}|[^\[\]\n]+)\]\]/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/==([^=\n]+)==/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\\[A-Za-z]+/g, '')
    .replace(/[$`~{}]/g, '')
    .replace(/(?:\[公式\]\s*){2,}/g, '[公式] ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

export function matchingNotes(notes: StudyNote[], {
  project = '', threadId = '', query = '',
}: {project?: string; threadId?: string; query?: string}): StudyNote[] {
  const term = query.trim().toLocaleLowerCase();
  return notes.filter(note =>
    (!project || note.sources.some(source => source.project === project)) &&
    (!threadId || note.sources.some(source => source.threadId === threadId)) &&
    (!term || `${noteNumber(note.number)} ${note.number} ${note.title} ${note.summary ?? ''} ${(note.tags ?? []).join(' ')} ${note.body} ${
      note.sources.map(source => `${source.project} ${source.documentName ?? ''} ${source.discussionTitle ?? ''}`).join(' ')
    }`.toLocaleLowerCase().includes(term)),
  ).sort((a, b) => b.updatedAt - a.updatedAt || b.number - a.number);
}
