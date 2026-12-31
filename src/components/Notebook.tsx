'use client';

import { useLocale } from './LocaleProvider';
import { translate, type Locale } from '../lib/i18n';
import {lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  BookOpen, ChevronDown, ChevronLeft, Columns2, Download, FileText, Link2, ListTree, MessageSquare, MoreHorizontal, Network,
  NotebookPen, Pencil, Plus, Search, Sparkles, Tag, Trash2, X,
} from 'lucide-react';
import type { TopicCard } from '../lib/learning-memory';
import type { MemoryInsightsResponse } from '../lib/v4-memory-contract';
import {
  buildNoteGraph,
  NOTE_EDGE_RELATIONS,
  NOTE_GRAPH_RELATION_LABELS,
  type PersistedEdgeRelation,
  type PersistedNoteEdge,
  type MemoryTopicEdge,
  type ScopedTopicCard,
} from '../lib/note-graph';
import {
  NOTE_SYNTHESIS_STYLE_LABELS,
  NOTE_SYNTHESIS_STYLES,
  synthesizeNoteDeterministic,
  type NoteSynthesisInput,
  type NoteSynthesisStyle,
  type SynthesizedNoteDraft,
} from '../lib/note-synthesis';
import {discussionTitle, type Discussion, type StudyDoc} from '../lib/workspace-model';
import {
  currentNoteSource, matchingNotes, noteExcerpt, noteNumber, noteSourceKey, notebookInsertMode, notebookInsertRequest,
  resolveNotebookViewTransition,
  type NotebookInsert, type NotebookInsertResult, type NoteSource, type NoteSourceInput, type StudyNote,
} from '../lib/notebook-model';
import {completeNoteReload, completeNoteSave, editNoteEntry, savedNoteEntry, type NoteEntry} from '../lib/notebook-drafts';
const loadNoteGraph = () => import('./NoteGraphView');
const NoteGraphView = lazy(loadNoteGraph);
const NoteLocalGraphDrawer = lazy(() => loadNoteGraph().then((m) => ({ default: m.NoteLocalGraphDrawer })));
import NotebookEditor, { NotebookDivider, switchNotebookMode, type NotebookEditorMode } from './NotebookEditor';
import { SpringLayoutGroup, SpringPill } from './SpringPill';
import './notebook-library.css';

export type NotebookSurfaceMode = 'document' | 'graph' | 'split';
export type NotebookView = {
  project?: string;
  threadId?: string;
  noteId?: string;
  mode?: NotebookSurfaceMode;
};
export type NoteAiRequestParams = {
  source?: 'personal';
  revision?: string;
  model?: string;
  reasoningEffort?: string;
  speed?: string;
  maxCredits?: number;
};
export type NotebookProps = {
  visible: boolean;
  full: boolean;
  panelHost: HTMLElement | null;
  docs: StudyDoc[];
  threads: Discussion[];
  projects: string[];
  currentSource?: NoteSourceInput;
  view: NotebookView;
  inserts: NotebookInsert[];
  retryInsertId: number | null;
  onInsertResult: (result: NotebookInsertResult) => void;
  onNotesChange: (notes: StudyNote[]) => void;
  onExpand: (noteId?: string) => void;
  onClose: () => void;
  onOpenSource: (source: NoteSource) => void;
  onExportGuide?: (project?: string) => void;
  onModeChange?: (mode: NotebookSurfaceMode) => void;
  topicCards?: TopicCard[];
  insights?: MemoryInsightsResponse | null;
  onPracticeCluster?: (topicKeys: string[]) => void;
  onOpenSample?: () => void;
  modelLabel?: string;
  getNoteAiRequestParams?: (options?: { style?: NoteSynthesisStyle; rawLength?: number }) => Promise<NoteAiRequestParams | null> | NoteAiRequestParams | null;
};
type Store = Record<string, NoteEntry>;
class NoteApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {super(message); this.status = status; this.code = code;}
}

async function noteRequest<T>(path = '', value?: unknown, method = value === undefined ? 'GET' : 'POST'): Promise<T> {
  const response = await fetch(`/api/study/notes${path}`, {
    method, ...(value === undefined ? {} : {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value)}),
  });
  const data = await response.json().catch(() => ({error: '笔记服务暂时无法响应，请重试。'})) as T & {error?: string; code?: string};
  if (!response.ok) throw new NoteApiError(data.error || '笔记操作失败，请重试。', response.status, data.code);
  return data as T;
}
const saveLabels = {saved: '已同步', dirty: '待保存', saving: '保存中…', error: '保存失败', conflict: '需要合并'};
const editorPreviewKey = 'pagewise:note-preview-mode:v1';
const editorModeKey = 'pagewise:note-editor-mode:v2';
const threadLabel = (thread: Discussion, locale: Locale = 'zh-CN') => thread.messages.some(message => message.role === 'user')
  ? discussionTitle(thread, locale)
  : translate(locale, '第 {page} 页 · {title}', {page: thread.page, title: thread.text && thread.text !== '按页提问' ? thread.text.slice(0, 60) : translate(locale, '笔记对话')});

function displayNoteTitle(title: string | undefined, t: (key: string) => string): string {
  return !title || title === '未命名笔记' ? t('未命名笔记') : title;
}

function NoteNumberField({number, takenNumbers, onSave}: {number: number; takenNumbers: ReadonlySet<number>; onSave: (value: number) => void}) {
  const {t} = useLocale();
  const digits = noteNumber(number).slice(1);
  const [draft, setDraft] = useState(digits);
  const [errorMsg, setErrorMsg] = useState('');
  const errorId = useId();

  return <div className="nl-number-control">
    <label className="nl-number-field" title={t('编辑编号')}>
      <span aria-hidden="true">#</span>
      <input aria-label={t('笔记编号')} aria-describedby={errorMsg ? errorId : undefined}
        type="text" inputMode="numeric" autoComplete="off" spellCheck={false}
        style={{width: Math.min(9, Math.max(3, draft.length)) + 'ch'}} value={draft}
        onFocus={event => event.currentTarget.select()}
        onChange={event => { setDraft(event.target.value); setErrorMsg(''); }}
        onBlur={event => {
          const raw = event.currentTarget.value;
          const value = Number(raw);
          if (!/^\d{1,9}$/.test(raw) || value < 1) {
            setErrorMsg('笔记编号须为 1 到 999999999 的整数。');
            setDraft(digits);
          } else if (value !== number && takenNumbers.has(value)) {
            setErrorMsg('已有相同编号的笔记，请换一个编号。');
            setDraft(digits);
          } else {
            setErrorMsg('');
            setDraft(noteNumber(value).slice(1));
            if (value !== number) onSave(value);
          }
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
          event.preventDefault();
          if (event.key === 'Escape') {
            event.stopPropagation();
            event.currentTarget.value = digits;
            setErrorMsg('');
          }
          event.currentTarget.blur();
        }}/>
      <Pencil size={12} aria-hidden="true"/>
    </label>
    {errorMsg && <small id={errorId} role="alert">{t(errorMsg)}</small>}
  </div>;
}

export default function Notebook({
  visible, full, panelHost, docs, threads, projects, currentSource, view, inserts, retryInsertId,
  onInsertResult, onNotesChange, onExpand, onClose, onOpenSource, onExportGuide, onModeChange,
  topicCards = [], insights = null, onPracticeCluster, onOpenSample, modelLabel, getNoteAiRequestParams,
}: NotebookProps) {
  const { t, locale } = useLocale();
  const [store, setStore] = useState<Store>({});
  const storeRef = useRef<Store>({});
  const changeStore = useCallback((update: (value: Store) => Store) => {
    const next = update(storeRef.current);
    storeRef.current = next;
    setStore(next);
  }, []);
  const [loaded, setLoaded] = useState(false), [loading, setLoading] = useState(false), [loadError, setLoadError] = useState('');
  const loadingRef = useRef(false), mounted = useRef(true);
  const [project, setProject] = useState(view.project ?? ''), [threadId, setThreadId] = useState(view.threadId ?? ''), [query, setQuery] = useState('');
  const [activeId, selectNoteId] = useState(view.noteId ?? ''), [mobileEditing, setMobileEditing] = useState(!!view.noteId);
  const [surfaceMode, setSurfaceModeState] = useState<NotebookSurfaceMode>(view.mode ?? 'document');
  const setSurfaceMode = useCallback((next: NotebookSurfaceMode) => {
    setSurfaceModeState(next);
    onModeChange?.(next);
  }, [onModeChange]);
  const [wikiHistory, setWikiHistory] = useState<string[]>([]);
  const setActiveId = useCallback((id: string) => {
    setWikiHistory([]);
    selectNoteId(id);
  }, []);
  const [editorMode, setEditorMode] = useState<NotebookEditorMode>('edit');
  const changeEditorMode = useCallback((next: NotebookEditorMode) => {
    setEditorMode(next);
    try {
      localStorage.setItem(editorModeKey, next);
      localStorage.setItem(editorPreviewKey, next === 'preview' ? '1' : '0');
    } catch {}
  }, []);
  useEffect(() => {
    let frame = 0;
    try {
      const savedMode = localStorage.getItem(editorModeKey);
      if (savedMode === 'edit' || savedMode === 'split' || savedMode === 'preview') {
        if (savedMode !== 'edit') frame = requestAnimationFrame(() => setEditorMode(savedMode));
      } else if (localStorage.getItem(editorPreviewKey) === '1') {
        frame = requestAnimationFrame(() => setEditorMode('preview'));
      }
    } catch {}
    return () => cancelAnimationFrame(frame);
  }, []);
  const [creating, setCreating] = useState(false), [operationError, setOperationError] = useState('');
  const [canRetryOperation, setCanRetryOperation] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [prevView, setPrevView] = useState(view);
  if (prevView !== view) {
    const nextState = resolveNotebookViewTransition(prevView, view, {
      project, threadId, query, activeId, mobileEditing, surfaceMode,
    });
    setPrevView(view);
    setProject(nextState.project);
    setThreadId(nextState.threadId);
    setQuery(nextState.query);
    if (activeId !== nextState.activeId) setActiveId(nextState.activeId);
    setMobileEditing(nextState.mobileEditing);
    setSurfaceModeState(nextState.surfaceMode);
  }
  const saving = useRef(new Set<string>());
  const manualCreate = useRef<{id: string; title: string; body: string; sources: NoteSourceInput[]} | null>(null);
  const [queueTick, setQueueTick] = useState(0);
  const processing = useRef(false), processed = useRef(new Set<number>()), failed = useRef(new Set<number>());
  const [sourceProject, setSourceProject] = useState(''), [sourceDoc, setSourceDoc] = useState(''), [sourceThread, setSourceThread] = useState('');
  const [sourceError, setSourceError] = useState('');
  const sourceDialog = useRef<HTMLDialogElement>(null), deleteDialog = useRef<HTMLDialogElement>(null);
  const connectDialog = useRef<HTMLDialogElement>(null), synthDialog = useRef<HTMLDialogElement>(null);
  const [removing, setRemoving] = useState<StudyNote | null>(null), [deleting, setDeleting] = useState(false);
  const indexHost = useRef<HTMLElement>(null);
  const backToList = useRef<HTMLButtonElement>(null);
  const focusAfterSwitch = useRef<'list' | 'editor' | null>(null);
  const sourcesId = useId();
  const viewSwitchGroupId = useId();
  const [sourcesOpen, setSourcesOpen] = useState(true);

  // Knowledge network persisted edges + AI enrich state
  const [memoryTopicEdges, setMemoryTopicEdges] = useState<MemoryTopicEdge[]>([]);
  const [persistedEdges, setPersistedEdges] = useState<PersistedNoteEdge[]>([]);
  const [enriching, setEnriching] = useState(false);
  const [enrichError, setEnrichError] = useState('');
  const [connectTargetId, setConnectTargetId] = useState('');
  const [connectRelation, setConnectRelation] = useState<PersistedEdgeRelation>('manual');
  const [connectRationale, setConnectRationale] = useState('');
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectError, setConnectError] = useState('');

  // Quick tag editor
  const [tagDraft, setTagDraft] = useState('');

  // Synthesis dialog state
  const [synthThreadId, setSynthThreadId] = useState('');
  const [synthProject, setSynthProject] = useState('');
  const [synthStyle, setSynthStyle] = useState<NoteSynthesisStyle>('structured');
  const [synthBusy, setSynthBusy] = useState(false);
  const [synthError, setSynthError] = useState('');

  useEffect(() => {
    const compact = window.matchMedia('(max-width: 767px)');
    const sync = () => setSourcesOpen(!compact.matches);
    sync();
    compact.addEventListener('change', sync);
    return () => compact.removeEventListener('change', sync);
  }, []);
  useLayoutEffect(() => {
    const target = focusAfterSwitch.current;
    focusAfterSwitch.current = null;
    if (target === 'editor') backToList.current?.focus();
    if (target === 'list') {
      const index = indexHost.current;
      (index?.querySelector<HTMLElement>('[aria-current="page"]') ?? index?.querySelector<HTMLInputElement>('input[type="search"]'))?.focus();
    }
  }, [mobileEditing]);

  useEffect(() => {mounted.current = true; return () => {mounted.current = false;};}, []);

  const loadGraphEdges = useCallback(async () => {
    try {
      const data = await noteRequest<{persistedEdges: PersistedNoteEdge[]; memoryTopicEdges: MemoryTopicEdge[]}>('/graph?edgesOnly=1');
      if (mounted.current && Array.isArray(data.persistedEdges)) {
        setPersistedEdges(data.persistedEdges);
        setMemoryTopicEdges(data.memoryTopicEdges);
      }
    } catch (error) {
      // Pre-0010 DB (503 schema_migration_required) gracefully keeps deterministic Layer A graph alive.
      if (error instanceof NoteApiError && error.code === 'schema_migration_required') return;
      if (mounted.current) setOperationError((error as Error).message);
    }
  }, []);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    await Promise.resolve();
    if (!mounted.current) { loadingRef.current = false; return; }
    setLoading(true); setLoadError('');
    const startedAt = Date.now();
    try {
      const {notes} = await noteRequest<{notes: StudyNote[]}>();
      if (!mounted.current) return;
      changeStore(previous => {
        const next: Store = {};
        for (const note of notes) next[note.id] = previous[note.id]?.status !== undefined && previous[note.id].status !== 'saved'
          ? previous[note.id] : savedNoteEntry(note);
        for (const [id, entry] of Object.entries(previous)) {
          if (next[id]) continue;
          if (entry.saved.createdAt >= startedAt) next[id] = entry;
          else if (entry.status !== 'saved') next[id] = {...entry, status: 'conflict', error: '这条笔记已在其他窗口删除。请导出当前编辑。'};
        }
        return next;
      });
      setLoaded(true);
      void loadGraphEdges();
    } catch (error) {if (mounted.current) setLoadError((error as Error).message);}
    finally {loadingRef.current = false; if (mounted.current) setLoading(false);}
  }, [changeStore, loadGraphEdges]);
  useEffect(() => {
    const timer = setTimeout(() => {void load();}, 0);
    return () => clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {void load();}, 0);
    const refresh = () => {void load();};
    window.addEventListener('focus', refresh);
    return () => {clearTimeout(timer); window.removeEventListener('focus', refresh);};
  }, [visible, load]);
  useEffect(() => {onNotesChange(Object.values(store).map(entry => entry.note));}, [store, onNotesChange]);

  const save = useCallback(async (id: string) => {
    const entry = storeRef.current[id];
    if (!entry || saving.current.has(id) || entry.status === 'saved' || entry.status === 'conflict') return;
    saving.current.add(id);
    const pending = entry.pending ?? {note: entry.note, version: entry.version, revision: entry.saved.revision, requestId: crypto.randomUUID()};
    changeStore(previous => ({...previous, [id]: {...previous[id], pending, status: 'saving', error: undefined}}));
    try {
      const {note} = await noteRequest<{note: StudyNote}>(`/${encodeURIComponent(id)}`, {
        title: pending.note.title, number: pending.note.number, body: pending.note.body,
        sources: pending.note.sources, revision: pending.revision, requestId: pending.requestId,
        ...(pending.note.origin ? {origin: pending.note.origin} : {}),
        ...(pending.note.summary !== undefined ? {summary: pending.note.summary} : {}),
        ...(pending.note.tags !== undefined ? {tags: pending.note.tags} : {}),
      });
      if (!mounted.current) return;
      changeStore(previous => previous[id] ? {...previous, [id]: completeNoteSave(previous[id], pending, note)} : previous);
      window.dispatchEvent(new Event('pagewise:credits-changed'));
    } catch (error) {
      if (!mounted.current) return;
      const failure = error as NoteApiError;
      if (failure.code === 'note_number_taken') {
        setOperationError(failure.message);
        changeStore(previous => {
          const cur = previous[id];
          if (!cur) return previous;
          const keepNewerNumber = cur.note.number !== pending.note.number;
          const reverted = keepNewerNumber ? cur.note : { ...cur.note, number: cur.saved.number };
          const stillDirty = reverted.title !== cur.saved.title
            || reverted.number !== cur.saved.number
            || reverted.body !== cur.saved.body
            || (reverted.summary ?? '') !== (cur.saved.summary ?? '')
            || (reverted.origin ?? '') !== (cur.saved.origin ?? '')
            || JSON.stringify(reverted.tags ?? []) !== JSON.stringify(cur.saved.tags ?? [])
            || JSON.stringify(reverted.sources ?? []) !== JSON.stringify(cur.saved.sources ?? []);
          return {
            ...previous,
            [id]: {
              ...cur,
              note: reverted,
              status: stillDirty ? 'dirty' : 'saved',
              error: undefined,
              pending: undefined,
            },
          };
        });
        return;
      }
      changeStore(previous => previous[id] ? {...previous, [id]: {
        ...previous[id], status: failure.code === 'note_changed' || failure.status === 404 ? 'conflict' : 'error',
        error: failure.message,
        pending: failure.status >= 400 && failure.status < 500 ? undefined : pending,
      }} : previous);
    } finally {saving.current.delete(id);}
  }, [changeStore]);
  useEffect(() => {
    const timers = Object.values(store).filter(entry => entry.status === 'dirty')
      .map(entry => setTimeout(() => {void save(entry.note.id);}, 600));
    return () => timers.forEach(clearTimeout);
  }, [store, save]);
  useEffect(() => {
    if (!Object.values(store).some(entry => entry.status !== 'saved') && !inserts.some(item => !processed.current.has(item.id))) return;
    const warn = (event: BeforeUnloadEvent) => {event.preventDefault(); event.returnValue = '';};
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [store, inserts, queueTick]);

  const acceptCreated = useCallback((note: StudyNote) => {
    changeStore(previous => previous[note.id] && previous[note.id].status !== 'saved' ? previous : {...previous, [note.id]: savedNoteEntry(note)});
    setActiveId(note.id); setMobileEditing(true); setQuery('');
    setProject(previous => !previous || note.sources.some(source => source.project === previous) ? previous : '');
    setThreadId(previous => !previous || note.sources.some(source => source.threadId === previous) ? previous : '');
    setOperationError('');
    window.dispatchEvent(new Event('pagewise:credits-changed'));
  }, [changeStore, setActiveId]);
  // An append lands on the server against the note's saved text. A local draft
  // typed meanwhile is kept, marked for merge, and can never overwrite it.
  const acceptAppended = useCallback((note: StudyNote) => {
    changeStore(previous => {
      const entry = previous[note.id];
      if (!entry || entry.status === 'saved') return {...previous, [note.id]: savedNoteEntry(note)};
      return {...previous, [note.id]: {...entry, saved: note, pending: undefined, status: 'conflict',
        error: '云端已更新，当前有未保存内容，请先导出备份再刷新。'}};
    });
    setOperationError('');
    window.dispatchEvent(new Event('pagewise:credits-changed'));
  }, [changeStore]);
  useEffect(() => {
    if (retryInsertId === null || !failed.current.delete(retryInsertId)) return;
    setOperationError('');
    setQueueTick(value => value + 1);
  }, [retryInsertId]);
  useEffect(() => {
    // Do not block note creation/append behind initial GET /notes completion (UX P0-04):
    // a failed initial list load must never leave NoteSaveDialog stuck in saveBusy.
    if (processing.current) return;
    const item = inserts.find(insert => !processed.current.has(insert.id) && !failed.current.has(insert.id));
    if (!item) return;
    processing.current = true;
    const mode = notebookInsertMode(item);
    onInsertResult({id: item.id, noteId: item.noteId, mode, status: 'saving'});
    const request = notebookInsertRequest(item);
    noteRequest<{note: StudyNote}>(request.path, request.body)
      .then(({note}) => {
        if (!mounted.current) return;
        processed.current.add(item.id);
        if (mode === 'append') acceptAppended(note); else acceptCreated(note);
        onInsertResult({id: item.id, noteId: note.id, mode, noteTitle: note.title, noteNumber: note.number, status: 'saved'});
      }).catch(error => {
        if (!mounted.current) return;
        failed.current.add(item.id); setOperationError(error.message); setCanRetryOperation(true);
        onInsertResult({id: item.id, noteId: item.noteId, mode, status: 'error', error: error.message});
      }).finally(() => {processing.current = false; if (mounted.current) setQueueTick(value => value + 1);});
  }, [inserts, queueTick, acceptCreated, acceptAppended, onInsertResult]);

  const notes = useMemo(() => Object.values(store).map(entry => entry.note), [store]);
  const filtered = matchingNotes(notes, {project, threadId, query});
  const entry = store[activeId] ?? (filtered[0] ? store[filtered[0].id] : undefined);
  const note = entry?.note;
  const allProjects = [...new Set([...projects, ...notes.flatMap(item => item.sources.map(source => source.project))])];
  const ownedCourses = useMemo(
    () => new Set([...projects, ...docs.map(doc => doc.course)].filter(Boolean)),
    [projects, docs],
  );
  const scopeThreads = threads.filter(thread => !thread.id.startsWith('draft-') &&
    (!project || docs.some(doc => doc.id === thread.docId && doc.course === project)));
  const displaySources = (note?.sources ?? []).map(source => {
    const doc = docs.find(item => item.id === source.docId);
    const thread = threads.find(item => item.id === source.threadId);
    return {...source, ...(doc ? {project: doc.course, documentName: doc.name} : {}),
      available: source.available && (!source.docId || !!doc) && (!source.threadId || !!thread)};
  });

  const docCourseById = useMemo(() => new Map(docs.map(doc => [doc.id, doc.course])), [docs]);
  const threadCourseById = useMemo(() => {
    const map = new Map<string, string>();
    for (const th of threads) {
      const course = docCourseById.get(th.docId);
      if (course) map.set(th.id, course);
    }
    return map;
  }, [threads, docCourseById]);

  // Attach inferred course onto each TopicCard for strict cross-course isolation (UX P1-09)
  const scopedTopicCards = useMemo<ScopedTopicCard[]>(() => topicCards.map(card => {
    const existingCourse = (card as ScopedTopicCard).course?.trim();
    if (existingCourse) return { ...card, course: existingCourse };
    let inferred = '';
    for (const ev of card.evidence) {
      if (ev.documentId && docCourseById.has(ev.documentId)) {
        inferred = docCourseById.get(ev.documentId)!;
        break;
      }
      if (ev.threadId && threadCourseById.has(ev.threadId)) {
        inferred = threadCourseById.get(ev.threadId)!;
        break;
      }
    }
    return inferred ? { ...card, course: inferred } : card;
  }), [topicCards, docCourseById, threadCourseById]);

  // Live deterministic + persisted knowledge network for local backlinks & full/split canvas
  const fullGraph = useMemo(
    () => buildNoteGraph(notes, { topics: scopedTopicCards, persistedEdges, memoryTopicEdges, insights, docCourseById }),
    [notes, scopedTopicCards, persistedEdges, memoryTopicEdges, insights, docCourseById],
  );

  const quickInsertNotes = useMemo(
    () => notes
      .filter(item => item.id !== note?.id)
      .sort((a, b) => b.updatedAt - a.updatedAt),
    [notes, note?.id],
  );

  const previousWikiId = wikiHistory.findLast(id => store[id] && id !== note?.id);
  const previousWikiNote = previousWikiId && store[previousWikiId].note;

  function edit(change: Partial<StudyNote>) {
    if (!note) return;
    changeStore(previous => ({...previous, [note.id]: editNoteEntry(previous[note.id], change)}));
  }
  async function create() {
    if (creating || !loaded) return;
    const chosenThread = scopeThreads.find(thread => thread.id === threadId);
    const chosenDoc = chosenThread ? docs.find(doc => doc.id === chosenThread.docId) : undefined;
    const scopedCurrentSource = currentSource && ownedCourses.has(currentSource.project) ? currentSource : undefined;
    const sources = full
      ? chosenDoc && chosenThread
        ? [currentNoteSource(chosenDoc, chosenThread)]
        : project && ownedCourses.has(project)
          ? [{project}]
          : []
      : scopedCurrentSource ? [scopedCurrentSource] : [];
    const attempt = manualCreate.current ?? {id: crypto.randomUUID(), title: '未命名笔记', body: '', sources};
    manualCreate.current = attempt; setCreating(true); setOperationError('');
    try {
      const {note: created} = await noteRequest<{note: StudyNote}>('', attempt);
      if (mounted.current) {
        acceptCreated(created);
        if (editorMode === 'preview') changeEditorMode('edit');
        manualCreate.current = null;
        setCanRetryOperation(failed.current.size > 0);
        if (full && surfaceMode === 'graph') setSurfaceMode('split');
      }
    } catch (error) {
      if (mounted.current) {
        if (error instanceof NoteApiError && error.status >= 400 && error.status < 500) manualCreate.current = null;
        setOperationError((error as Error).message);
        setCanRetryOperation(!!manualCreate.current || failed.current.size > 0);
      }
    }
    finally {if (mounted.current) setCreating(false);}
  }
  async function reloadSaved() {
    if (!note || reloading) return;
    const id = note.id;
    const capturedVersion = storeRef.current[id]?.version ?? 0;
    setReloading(true);
    try {
      const {note: saved} = await noteRequest<{note: StudyNote}>(`/${encodeURIComponent(id)}`);
      if (!mounted.current) return;
      changeStore(previous => {
        const current = previous[id];
        if (!current) return previous;
        return {...previous, [id]: completeNoteReload(current, capturedVersion, saved)};
      });
    } catch (error) {if (mounted.current) setOperationError((error as Error).message);}
    finally {if (mounted.current) setReloading(false);}
  }
  function openSources() {
    const candidate = currentSource?.project || project;
    setSourceProject(candidate && projects.includes(candidate) ? candidate : projects[0] ?? '');
    setSourceDoc(''); setSourceThread(''); setSourceError('');
    sourceDialog.current?.showModal();
  }
  function addCurrentSource() {
    if (!note || !currentSource) return;
    const key = noteSourceKey(currentSource);
    if (note.sources.some(source => source.key === key)) return;
    if (note.sources.length >= 50) {setOperationError('每条笔记最多关联 50 个来源。'); return;}
    const doc = docs.find(item => item.id === currentSource.docId);
    const thread = threads.find(item => item.id === currentSource.threadId);
    edit({sources: [...note.sources, {key, ...currentSource, available: true,
        ...(doc ? {documentName: doc.name} : {}), ...(thread ? {discussionTitle: threadLabel(thread)} : {})}]});
  }
  function addSource(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!note || !sourceProject) return;
    const thread = threads.find(item => item.id === sourceThread);
    const doc = docs.find(item => item.id === (thread?.docId ?? sourceDoc));
    const input: NoteSourceInput = {project: sourceProject, ...(doc ? {docId: doc.id} : {}),
      ...(thread ? {threadId: thread.id, page: thread.page} : {})};
    const key = noteSourceKey(input);
    if (note.sources.some(source => source.key === key)) {setSourceError('这条笔记已经关联了该来源。'); return;}
    if (note.sources.length >= 50) {setSourceError('每条笔记最多关联 50 个来源。'); return;}
    edit({sources: [...note.sources, {key, ...input, available: true,
      ...(doc ? {documentName: doc.name} : {}), ...(thread ? {discussionTitle: threadLabel(thread)} : {})}]});
    sourceDialog.current?.close();
  }
  async function deleteNote(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!removing || deleting || saving.current.has(removing.id)) return;
    setDeleting(true); setOperationError('');
    try {
      await noteRequest(`/${encodeURIComponent(removing.id)}`, undefined, 'DELETE').catch(error => {
        if (!(error instanceof NoteApiError) || error.status !== 404) throw error;
      });
      changeStore(previous => {const next = {...previous}; delete next[removing.id]; return next;});
      setPersistedEdges(prev => prev.filter(edge => edge.sourceNoteId !== removing.id && edge.targetNoteId !== removing.id));
      if (activeId === removing.id) setActiveId('');
      setMobileEditing(false); deleteDialog.current?.close(); setRemoving(null);
    } catch (error) {setOperationError((error as Error).message);}
    finally {setDeleting(false);}
  }
  function retryOperations() {
    failed.current.clear(); setQueueTick(value => value + 1); setOperationError(''); setCanRetryOperation(false);
    if (manualCreate.current) void create();
  }

  // Persisted edge operations
  const handleCreateEdge = useCallback(async (input: {
    sourceNoteId: string;
    targetNoteId: string;
    relation: PersistedEdgeRelation;
    label?: string;
    rationale?: string;
  }) => {
    const { edge } = await noteRequest<{ edge: PersistedNoteEdge }>('/graph/edges', input);
    if (!mounted.current) return;
    setPersistedEdges(prev => {
      const next = prev.filter(item => item.id !== edge.id);
      next.push(edge);
      return next;
    });
  }, []);

  const handleDeleteEdge = useCallback(async (edgeId: string) => {
    await noteRequest(`/graph/edges/${encodeURIComponent(edgeId)}`, undefined, 'DELETE');
    if (!mounted.current) return;
    setPersistedEdges(prev => prev.filter(item => item.id !== edgeId));
  }, []);

  const handleDiscoverLinks = useCallback(async (targetProject: string) => {
    if (enriching) return;
    setEnriching(true);
    setEnrichError('');
    try {
      const scopedNotes = targetProject
        ? notes.filter(n => n.sources.some(s => s.project === targetProject))
        : notes;
      if (scopedNotes.length < 2) return;
      const aiParams = (await getNoteAiRequestParams?.()) ?? {};
      const { edges } = await noteRequest<{ edges: PersistedNoteEdge[] }>('/graph/enrich', {
        project: targetProject || undefined,
        requestId: crypto.randomUUID(),
        ...aiParams,
      });
      if (mounted.current && Array.isArray(edges)) {
        setPersistedEdges(prev => {
          const map = new Map(prev.map(e => [e.id, e]));
          for (const edge of edges) map.set(edge.id, edge);
          return [...map.values()];
        });
        window.dispatchEvent(new Event('pagewise:credits-changed'));
      }
    } catch (error) {
      if (mounted.current) setEnrichError((error as Error).message || 'AI 关联发现失败，请稍后重试。');
    } finally {
      if (mounted.current) setEnriching(false);
    }
  }, [enriching, notes, getNoteAiRequestParams]);

  function openQuickConnect() {
    if (!note) return;
    const candidate = notes.find(n => n.id !== note.id)?.id ?? '';
    setConnectTargetId(candidate);
    setConnectRelation('manual');
    setConnectRationale('');
    setConnectError('');
    connectDialog.current?.showModal();
  }

  async function submitQuickConnect(event: React.FormEvent) {
    event.preventDefault();
    if (!note || !connectTargetId || connectBusy) return;
    setConnectBusy(true);
    setConnectError('');
    try {
      await handleCreateEdge({
        sourceNoteId: note.id,
        targetNoteId: connectTargetId,
        relation: connectRelation,
        label: NOTE_GRAPH_RELATION_LABELS[connectRelation],
        rationale: connectRationale.trim() || undefined,
      });
      connectDialog.current?.close();
    } catch (error) {
      setConnectError((error as Error).message || '建立关联失败。');
    } finally {
      setConnectBusy(false);
    }
  }

  function openSynthDialog() {
    const defaultProj = currentSource?.project || project || allProjects[0] || '';
    const candidateThreadId = currentSource?.threadId || threadId || '';
    const candidateCourse = candidateThreadId ? threadCourseById.get(candidateThreadId) : undefined;
    const defaultThread = candidateThreadId && (!defaultProj || !candidateCourse || candidateCourse === defaultProj)
      ? candidateThreadId
      : (threads.find(th => !th.id.startsWith('draft-') && (!defaultProj || docCourseById.get(th.docId) === defaultProj))?.id || '');
    setSynthProject(defaultProj);
    setSynthThreadId(defaultThread);
    setSynthStyle('structured');
    setSynthError('');
    synthDialog.current?.showModal();
  }

  function buildDialogSynthInput(): NoteSynthesisInput {
    const chosenThreadRaw = threads.find(th => th.id === synthThreadId);
    const chosenDocRaw = chosenThreadRaw ? docs.find(d => d.id === chosenThreadRaw.docId) : undefined;
    // Strict cross-course isolation (UX P1-09): ignore stale thread if user switched to a different course.
    const threadMatchesProject = !synthProject || !chosenDocRaw || chosenDocRaw.course === synthProject;
    const chosenThread = threadMatchesProject ? chosenThreadRaw : undefined;
    const chosenDoc = threadMatchesProject ? chosenDocRaw : undefined;
    const proj = synthProject || chosenDoc?.course || allProjects[0] || '学习笔记';
    const reviewWeaknesses = scopedTopicCards
      .filter(card => card.stage === 'review' && (!proj || !card.course || card.course === proj))
      .slice(0, 8)
      .map(card => ({ topic: card.topic, detail: card.evidence[0]?.detail ?? '' }));
    const messages = chosenThread
      ? chosenThread.messages.map(m => ({ role: m.role, content: m.content, page: m.page ?? chosenThread.page }))
      : [];
    const sources: NoteSourceInput[] = chosenDoc && chosenThread
      ? [currentNoteSource(chosenDoc, chosenThread)]
      : proj ? [{ project: proj }] : [];
    return {
      project: proj,
      ...(chosenDoc ? { docId: chosenDoc.id, documentName: chosenDoc.name } : {}),
      ...(chosenThread && !chosenThread.id.startsWith('draft-') ? { threadId: chosenThread.id } : {}),
      style: synthStyle,
      messages,
      weaknesses: reviewWeaknesses,
      sources,
    };
  }

  async function saveSynthesizedDraft(draft: SynthesizedNoteDraft) {
    const validSources = draft.sources.filter(src => src.project && allProjects.includes(src.project));
    const { note: created } = await noteRequest<{ note: StudyNote }>('', {
      id: crypto.randomUUID(),
      title: draft.title,
      body: draft.body,
      origin: draft.origin,
      summary: draft.summary,
      tags: draft.tags,
      sources: validSources,
    });
    if (!mounted.current) return;
    acceptCreated(created);
    if (full && surfaceMode === 'graph') setSurfaceMode('split');
    synthDialog.current?.close();
  }

  async function runSynthesis(mode: 'deterministic' | 'ai') {
    if (synthBusy || !loaded) return;
    setSynthBusy(true);
    setSynthError('');
    try {
      const synthInput = buildDialogSynthInput();
      let draft: SynthesizedNoteDraft;
      if (mode === 'deterministic') {
        draft = synthesizeNoteDeterministic(synthInput);
      } else {
        const aiParams = (await getNoteAiRequestParams?.({ style: synthInput.style, rawLength: (synthInput.rawText ?? '').length })) ?? {};
        const res = await noteRequest<{ draft: SynthesizedNoteDraft }>('/synthesize', {
          project: synthInput.project,
          docId: synthInput.docId,
          threadId: synthInput.threadId,
          style: synthInput.style,
          messages: synthInput.messages,
          weaknesses: synthInput.weaknesses,
          sources: synthInput.sources,
          requestId: crypto.randomUUID(),
          ...aiParams,
        });
        draft = res.draft;
      }
      await saveSynthesizedDraft(draft);
    } catch (error) {
      if (mounted.current) setSynthError((error as Error).message || '笔记提炼失败，请稍后重试。');
    } finally {
      if (mounted.current) setSynthBusy(false);
    }
  }

  function addTag(raw: string) {
    if (!note) return;
    const clean = raw.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!clean) return;
    const existing = note.tags ?? [];
    if (existing.some(tItem => tItem.toLocaleLowerCase() === clean.toLocaleLowerCase()) || existing.length >= 20) {
      setTagDraft('');
      return;
    }
    edit({ tags: [...existing, clean] });
    setTagDraft('');
  }

  const sourceDocs = docs.filter(doc => doc.course === sourceProject);
  const sourceThreads = threads.filter(thread => !thread.id.startsWith('draft-') &&
    sourceDocs.some(doc => doc.id === thread.docId) && (!sourceDoc || thread.docId === sourceDoc));
  const synthThreads = threads.filter(thread => !thread.id.startsWith('draft-') &&
    (!synthProject || docCourseById.get(thread.docId) === synthProject));

  function noteList() {
    const showFilters = !loaded || notes.length > 0 || Boolean(query || project || threadId);
    return <>
      {showFilters && (
        <>
          <label className="nl-search"><Search size={16}/><input type="search" aria-label={t("搜索笔记")} placeholder={t("搜索编号、标题或正文")} value={query} onChange={event => setQuery(event.target.value)}/></label>
          <div className="nl-filters">
            <select aria-label={t("按项目筛选笔记")} value={project} onChange={event => {setProject(event.target.value); setThreadId(''); setActiveId(''); setMobileEditing(false);}}>
              <option value="">{t("全部项目")}</option>{allProjects.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
            <select aria-label={t("按对话筛选笔记")} value={threadId} onChange={event => {setThreadId(event.target.value); setActiveId(''); setMobileEditing(false);}}>
              <option value="">{t("全部对话")}</option>{scopeThreads.map(thread => <option key={thread.id} value={thread.id}>{threadLabel(thread, locale)}</option>)}
              {threadId && !scopeThreads.some(thread => thread.id === threadId) && <option value={threadId}>{t("原对话已删除")}</option>}
            </select>
          </div>
          <p className="nl-count" role="status">
            {locale === 'en'
              ? `${filtered.length} ${filtered.length === 1 ? 'note' : 'notes'}${loading ? ', syncing…' : ''}`
              : t("{0} 条笔记{1}", { 0: filtered.length, 1: loading ? t('，正在同步…') : '' })}
          </p>
        </>
      )}
      <nav className="nl-note-list" aria-label={t("笔记列表")}>{filtered.map(item => {
        const discussions = new Set(item.sources.flatMap(source => source.threadId ? [source.threadId] : [])).size;
        return <button type="button" key={item.id} className="nl-note" aria-current={note?.id === item.id ? 'page' : undefined}
          onClick={() => {
            if (full && window.matchMedia('(max-width: 767px)').matches) focusAfterSwitch.current = 'editor';
            setActiveId(item.id); setMobileEditing(true);
          }}>
          <span className="nl-note-heading"><span className="nl-number">{noteNumber(item.number)}</span><strong>{displayNoteTitle(item.title, t)}</strong>
            {item.origin === 'auto_refined' && <span className="nl-origin-pill">{t("精炼")}</span>}
            {store[item.id].status !== 'saved' && <span className="nl-unsaved" data-status={store[item.id].status} aria-label={t(saveLabels[store[item.id].status])}/>}</span>
          <span className="nl-note-excerpt">{item.summary || noteExcerpt(item.body) || t("还没有正文")}</span>
          <small>{[...new Set(item.sources.map(source => source.project))].join('、') || t("独立笔记")}
            {discussions > 0 && t(" · {0} 个对话", {0: discussions})}</small>
        </button>;
      })}</nav>
      {loaded && !filtered.length && (
        <div className="nl-list-empty">
          <NotebookPen size={26} aria-hidden="true"/>
          <p>{notes.length ? t("没有匹配的笔记") : t("还没有笔记")}</p>
          {!notes.length && !full && (
            <small>{t("划选讲义文字存入笔记，或点击上方新建。")}</small>
          )}
          {(query || project || threadId) && (
            <button type="button" className="nl-clear-filters" onClick={() => {
              setQuery(''); setProject(''); setThreadId('');
            }}>{t("查看全部笔记")}</button>
          )}
        </div>
      )}
    </>;
  }

  function renderNoteDocument() {
    if (!entry || !note) {
      return full && loaded ? (
        <div className="nl-document-empty">
          <div className="nl-empty-art" aria-hidden="true">
            <svg viewBox="0 0 220 132" width="220" height="132" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="0.5" y="0.5" width="219" height="131" rx="9.5" stroke="currentColor" strokeOpacity="0.14"/>
              <line x1="68" y1="0" x2="68" y2="132" stroke="currentColor" strokeOpacity="0.1"/>
              <line x1="16" y1="26" x2="52" y2="26" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.5"/>
              <line x1="16" y1="42" x2="46" y2="42" stroke="currentColor" strokeOpacity="0.14"/>
              <line x1="16" y1="56" x2="50" y2="56" stroke="currentColor" strokeOpacity="0.14"/>
              <line x1="16" y1="70" x2="40" y2="70" stroke="currentColor" strokeOpacity="0.12"/>
              <circle cx="20" cy="96" r="2.5" className="nl-empty-accent"/>
              <line x1="28" y1="96" x2="52" y2="96" stroke="currentColor" strokeOpacity="0.16"/>
              <line x1="88" y1="30" x2="142" y2="30" stroke="currentColor" strokeOpacity="0.32" strokeWidth="2"/>
              <line x1="88" y1="48" x2="196" y2="48" stroke="currentColor" strokeOpacity="0.16"/>
              <line x1="88" y1="62" x2="184" y2="62" stroke="currentColor" strokeOpacity="0.16"/>
              <line x1="88" y1="76" x2="160" y2="76" stroke="currentColor" strokeOpacity="0.14"/>
              <line x1="88" y1="96" x2="196" y2="96" stroke="currentColor" strokeOpacity="0.08"/>
              <rect x="88" y="106" width="38" height="10" rx="2" stroke="currentColor" strokeOpacity="0.18"/>
              <rect x="134" y="106" width="46" height="10" rx="2" stroke="currentColor" strokeOpacity="0.12"/>
            </svg>
          </div>
          <h2>{t("把思考留在笔记里")}</h2>
          <p>{t("选择一条笔记继续写，或点击上方「新建笔记」。")}<br/>{t("笔记可以关联来自不同项目的对话。")}</p>
        </div>
      ) : null;
    }
    return <article className="nl-document">
      <div className="nl-document-header">
        {full && surfaceMode === 'document' && <button ref={backToList} type="button" className="nl-back-list" onClick={() => {
          focusAfterSwitch.current = 'list'; setMobileEditing(false);
        }}><ChevronLeft size={17}/>{t("笔记列表")}</button>}
        {previousWikiNote && <button className="nl-wiki-back" type="button"
          title={t('返回笔记')} onClick={() => {
            setWikiHistory(history => history.slice(0, history.lastIndexOf(previousWikiNote.id)));
            selectNoteId(previousWikiNote.id);
          }}>
          <ChevronLeft size={14}/><span>{noteNumber(previousWikiNote.number)} {displayNoteTitle(previousWikiNote.title, t)}</span>
        </button>}
        <NoteNumberField
          key={`${note.id}:${note.number}`}
          number={note.number}
          takenNumbers={new Set(notes.filter(item => item.id !== note.id).map(item => item.number))}
          onSave={number => edit({number})}
        />
        {note.origin === 'auto_refined' && <span className="nl-origin-pill is-header">{t("精炼笔记")}</span>}
        <button type="button" className="nl-delete" aria-label={t("删除这条笔记")} disabled={entry.status === 'saving'}
          onClick={() => {setRemoving(note); deleteDialog.current?.showModal();}}><Trash2 size={16}/></button>
      </div>
      <input className="nl-note-title" aria-label={t("笔记标题")} placeholder={t("未命名笔记")} maxLength={120} readOnly={reloading} value={locale === 'en' && note.title === '未命名笔记' ? '' : note.title} onChange={event => edit({title: event.target.value})}/>
      <NotebookEditor key={note.id} body={note.body} title={note.title} number={note.number}
        saving={entry.status === 'saving'} status={entry.error ?? saveLabels[entry.status]} blocked={entry.status === 'conflict'}
        editorMode={editorMode} onEditorModeChange={changeEditorMode}
        allowSplit={full && surfaceMode === 'document'}
        quickInsertNotes={quickInsertNotes}
        onOpenWikiLink={id => {
          setWikiHistory(history => [...history, note.id]);
          selectNoteId(id);
          setMobileEditing(true);
        }}
        onChange={body => edit({body})} onReload={() => {void reloadSaved();}} reloading={reloading}/>
      {entry.status === 'error' && <button type="button" className="nl-retry-save" onClick={() => {void save(note.id);}}>{t("重试保存")}</button>}
      <div className="nl-meta-footer">
        <div className="nl-tags-row" aria-label={t("笔记标签")}>
          <Tag size={13} aria-hidden="true" className="nl-tags-icon"/>
          {(note.tags ?? []).map(tag => (
            <span key={tag} className="nl-tag-chip">
              {tag}
              <button type="button" aria-label={t("移除标签：{0}", { 0: tag })}
                onClick={() => edit({ tags: (note.tags ?? []).filter(item => item !== tag) })}><X size={11} aria-hidden="true"/></button>
            </span>
          ))}
          <input
            className="nl-tag-input"
            type="text"
            maxLength={40}
            aria-label={t("添加笔记标签")}
            placeholder={t("+ 标签")}
            value={tagDraft}
            onChange={e => setTagDraft(e.target.value)}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Escape') {
                setTagDraft('');
                e.currentTarget.blur();
                return;
              }
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                addTag(tagDraft);
              }
            }}
          />
        </div>
        <div className="nl-sources">
          <button className="nl-source-toggle" type="button" aria-expanded={sourcesOpen} aria-controls={sourcesId} onClick={() => setSourcesOpen(!sourcesOpen)}>
            <Link2 size={14}/>{t("关联来源")} · {displaySources.length}<ChevronDown size={14} aria-hidden="true"/>
          </button>
          <div id={sourcesId} hidden={!sourcesOpen}>
            {displaySources.length > 0 && <ul>{displaySources.map(source => {
              const page = source.page !== undefined ? t('第 {page} 页', {page: source.page}) : undefined;
              const name = source.documentName ?? (source.docId ? t('资料') : t('整个项目'));
              const label = [source.project, name, source.discussionTitle, page].filter(Boolean).join(' · ');
              return <li key={source.key}>
                <button type="button" className="nl-source-link" disabled={!source.available || !source.docId} title={label}
                  onClick={() => onOpenSource(source)}>{source.threadId ? <MessageSquare size={14}/> : <FileText size={14}/>}
                  <span><strong>{source.project}</strong>{page && <b className="nl-source-page">{page}</b>}
                    <span>{name}</span>{source.discussionTitle && <small>{source.discussionTitle}</small>}
                    {!source.available && <small>{t("来源已删除，笔记仍保留")}</small>}
                  </span>
                </button>
                <button type="button" className="nl-source-remove" aria-label={t("移除关联：{0}", {0: label})}
                  onClick={() => edit({sources: note.sources.filter(item => item.key !== source.key)})}><X size={14}/></button>
              </li>;
            })}</ul>}
            <div className="nl-sources-heading">
              {currentSource?.threadId && !note.sources.some(source => source.key === noteSourceKey(currentSource)) && <button type="button" onClick={addCurrentSource}><MessageSquare size={14}/>{t("关联当前对话")}</button>}
              <button type="button" onClick={openSources}><Plus size={14}/>{t("关联项目或对话")}</button>
            </div>
          </div>
        </div>
        {surfaceMode !== 'split' && (
          <Suspense fallback={null}>
            <NoteLocalGraphDrawer
              noteId={note.id}
              graph={fullGraph}
              onSelectNote={id => { setActiveId(id); setMobileEditing(true); }}
              onQuickConnect={openQuickConnect}
              onOpenNetwork={() => {
                if (full) setSurfaceMode('graph');
                else {
                  setSurfaceMode('graph');
                  onExpand(note.id);
                }
              }}
            />
          </Suspense>
        )}
      </div>
    </article>;
  }

  const content = <section className={`notebook-library ${full ? 'nl-full' : 'nl-compact'} ${mobileEditing ? 'nl-editing' : ''} ${full ? `nl-mode-${surfaceMode}` : ''}`}
    hidden={!visible} aria-label={t("学习笔记本")}>
    <header className="nl-header">
      {!full && <div className="nl-header-brand"><NotebookPen size={21}/><h1>{t("笔记本")}</h1></div>}
      {full && (
        <div className="nl-header-nav">
          <SpringLayoutGroup id={viewSwitchGroupId}>
            <div
              className="nl-view-switch"
              role="group"
              aria-label={locale === 'en' ? 'Notebook view' : '笔记本视图'}
            >
              <button type="button" aria-pressed={surfaceMode === 'document'} onClick={() => switchNotebookMode(() => setSurfaceMode('document'))}>
                {surfaceMode === 'document' && <SpringPill layoutId={`${viewSwitchGroupId}-pill`} className="nl-view-pill" />}
                <FileText size={14} aria-hidden="true"/><span>{t("笔记")}</span>
              </button>
              <button type="button" aria-pressed={surfaceMode === 'graph'} onMouseEnter={() => { void loadNoteGraph(); }} onClick={() => switchNotebookMode(() => setSurfaceMode('graph'))}>
                {surfaceMode === 'graph' && <SpringPill layoutId={`${viewSwitchGroupId}-pill`} className="nl-view-pill" />}
                <Network size={14} aria-hidden="true"/><span>{t("知识网络")}</span>
              </button>
              <button type="button" className="nl-split-btn" aria-pressed={surfaceMode === 'split'} onMouseEnter={() => { void loadNoteGraph(); }} onClick={() => switchNotebookMode(() => setSurfaceMode('split'))}>
                {surfaceMode === 'split' && <SpringPill layoutId={`${viewSwitchGroupId}-pill`} className="nl-view-pill" />}
                <Columns2 size={14} aria-hidden="true"/>
                <span>{locale === 'en' ? 'Notes + Graph' : '笔记 + 星图'}</span>
              </button>
            </div>
          </SpringLayoutGroup>
          <details className="nl-more-menu">
            <summary aria-label={t('更多笔记操作')} title={t('更多笔记操作')}>
              <MoreHorizontal size={16} aria-hidden="true"/>
              <span>{t('更多')}</span>
            </summary>
            <div className="nl-more-popover" role="menu">
              <button type="button" role="menuitem" className="nl-synth-trigger" disabled={!loaded} onClick={event => {
                const menu = event.currentTarget.closest('details');
                if (menu) menu.open = false;
                openSynthDialog();
              }}>
                <Sparkles size={14} aria-hidden="true"/><span>{t("提炼笔记")}</span>
              </button>
              {onExportGuide && (
                <button type="button" role="menuitem" className="nl-synth-trigger" disabled={!loaded} onClick={event => {
                  const menu = event.currentTarget.closest('details');
                  if (menu) menu.open = false;
                  onExportGuide(project || undefined);
                }}>
                  <Download size={14} aria-hidden="true"/><span>{t("导出讲义")}</span>
                </button>
              )}
            </div>
          </details>
        </div>
      )}
      <div className="nl-header-actions">
        {full ? (
          currentSource ? (
            <button type="button" className="nl-return-doc" onClick={onClose}>
              <BookOpen size={15}/>
              <span>{t("返回讲义")}</span>
            </button>
          ) : null
        ) : <button type="button" onClick={() => onExpand(note?.id)}>{t("全部笔记本")}</button>}
        <button type="button" className="nl-create" disabled={!loaded || creating} onClick={() => {void create();}}><Plus size={15}/><span>{creating ? t("创建中…") : t("新建笔记")}</span></button>
      </div>
    </header>
    {loadError && <div className="nl-error" role="alert"><span>{t(loadError)}</span><button type="button" disabled={loading} onClick={() => {void load();}}>{t("重新读取")}</button></div>}
    {operationError && <div className="nl-error" role="alert"><span>{t(operationError)}</span>
      {canRetryOperation?<button type="button" disabled={creating} onClick={retryOperations}>{t("重试")}</button>:<button type="button" onClick={()=>{setOperationError(''); setCanRetryOperation(false);}}>{t("关闭")}</button>}</div>}
    {!loaded && !loadError && <p className="nl-loading" role="status">{t("正在读取笔记本…")}</p>}
    <div className="nl-body">
      {full && surfaceMode === 'graph' ? (
        <Suspense fallback={<p className="nl-loading" role="status">{t("正在载入知识网络…")}</p>}>
          <NoteGraphView
            notes={notes}
            persistedEdges={persistedEdges}
            memoryTopicEdges={memoryTopicEdges}
            topicCards={scopedTopicCards}
            insights={insights}
            docCourseById={docCourseById}
            projects={allProjects}
            initialProject={project}
            selectedNoteId={note?.id ?? activeId}
            enriching={enriching}
            enrichError={enrichError}
            creatingNote={creating}
            onCreateNote={() => { void create(); }}
            onOpenSample={onOpenSample}
            onPracticeCluster={onPracticeCluster}
            onSelectNote={id => setActiveId(id)}
            onOpenNote={id => { setActiveId(id); setMobileEditing(true); setSurfaceMode('document'); }}
            onCreateEdge={handleCreateEdge}
            onDeleteEdge={handleDeleteEdge}
            onDiscoverLinks={handleDiscoverLinks}
            onDismissError={() => setEnrichError('')}
          />
        </Suspense>
      ) : full && surfaceMode === 'split' ? (
        <div className="nl-split-pane">
          <div className="nl-split-graph">
            <Suspense fallback={<p className="nl-loading" role="status">{t("正在载入知识网络…")}</p>}>
              <NoteGraphView
                notes={notes}
                persistedEdges={persistedEdges}
                memoryTopicEdges={memoryTopicEdges}
                topicCards={scopedTopicCards}
                insights={insights}
                docCourseById={docCourseById}
                projects={allProjects}
                initialProject={project}
                selectedNoteId={note?.id ?? activeId}
                compactPreview
                enriching={enriching}
                enrichError={enrichError}
                creatingNote={creating}
                onCreateNote={() => { void create(); }}
                onOpenSample={onOpenSample}
                onPracticeCluster={onPracticeCluster}
                onSelectNote={id => { setActiveId(id); setMobileEditing(true); }}
                onOpenNote={id => { setActiveId(id); setMobileEditing(true); }}
                onCreateEdge={handleCreateEdge}
                onDeleteEdge={handleDeleteEdge}
                onDiscoverLinks={handleDiscoverLinks}
                onDismissError={() => setEnrichError('')}
              />
            </Suspense>
          </div>
          <NotebookDivider storageKey="pagewise:nb-graph-split-ratio:v1" minPanePx={320}/>
          <div className="nl-split-editor">
            {renderNoteDocument()}
          </div>
        </div>
      ) : (
        <>
          {full ? (
            <aside className="nl-index" ref={indexHost}>{noteList()}</aside>
          ) : note ? (
            <details className="nl-switcher">
              <summary><FileText size={15}/><span>{displayNoteTitle(note.title, t)}</span><small>{t("{0} 条", { 0: notes.length })}</small></summary>
              <div className="nl-index">{noteList()}</div>
            </details>
          ) : (
            <div className="nl-index nl-index-fill">{noteList()}</div>
          )}
          {renderNoteDocument()}
        </>
      )}
    </div>
    <dialog className="nl-dialog" ref={sourceDialog} aria-modal="true" aria-labelledby="note-source-title"
      onClick={e => { if (e.target === e.currentTarget) sourceDialog.current?.close(); }}>
      <form onSubmit={addSource}><h2 id="note-source-title">{t("关联项目或对话")}</h2><p>{t("选择来源，同一条笔记可以关联多个项目。")}</p>
        <label>{t("项目")}<select required value={sourceProject} onChange={event => {setSourceProject(event.target.value); setSourceDoc(''); setSourceThread('');}}>
          <option value="" disabled>{t("选择项目")}</option>{projects.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
        <label>{t("资料")}<select value={sourceDoc} onChange={event => {setSourceDoc(event.target.value); setSourceThread('');}}><option value="">{t("整个项目")}</option>{sourceDocs.map(doc => <option key={doc.id} value={doc.id}>{doc.name}</option>)}</select></label>
        <label>{t("对话")}<select value={sourceThread} onChange={event => setSourceThread(event.target.value)}><option value="">{t("仅关联项目或资料")}</option>{sourceThreads.map(thread => <option key={thread.id} value={thread.id}>{threadLabel(thread, locale)}</option>)}</select></label>
        {!projects.length && <p>{t("先新建项目或导入资料，即可关联来源。")}</p>}
        {sourceError && <p className="nl-error" role="alert">{sourceError}</p>}
        <div className="nl-dialog-actions"><button type="button" onClick={() => sourceDialog.current?.close()}>{t("取消")}</button><button type="submit" disabled={!sourceProject}><Link2 size={15}/>{t("添加关联")}</button></div>
      </form>
    </dialog>
    <dialog className="nl-dialog" ref={connectDialog} aria-modal="true" aria-labelledby="note-connect-title"
      onCancel={e => { if (connectBusy) e.preventDefault(); }}
      onClick={e => { if (e.target === e.currentTarget && !connectBusy) connectDialog.current?.close(); }}>
      <form onSubmit={submitQuickConnect}>
        <h2 id="note-connect-title">{t("关联其他笔记")}</h2>
        <p>{t("为当前笔记建立明确的语义连接，它会立即呈现在知识网络中。")}</p>
        <label>{t("目标笔记")}
          <select required value={connectTargetId} onChange={e => setConnectTargetId(e.target.value)}>
            <option value="" disabled>{t("选择要关联的笔记")}</option>
            {notes.filter(item => item.id !== note?.id).map(item => (
              <option key={item.id} value={item.id}>{`${noteNumber(item.number)} ${displayNoteTitle(item.title, t)}`}</option>
            ))}
          </select>
        </label>
        <label>{t("关联关系")}
          <select value={connectRelation} onChange={e => setConnectRelation(e.target.value as PersistedEdgeRelation)}>
            {NOTE_EDGE_RELATIONS.map(rel => (
              <option key={rel} value={rel}>{t(NOTE_GRAPH_RELATION_LABELS[rel])}</option>
            ))}
          </select>
        </label>
        <label>{t("关联说明（可选）")}
          <input className="nl-dialog-input" type="text" maxLength={200} placeholder={t("例如：先修定理 / 易混淆辨析")} value={connectRationale} onChange={e => setConnectRationale(e.target.value)}/>
        </label>
        {connectError && <p className="nl-error" role="alert">{t(connectError)}</p>}
        <div className="nl-dialog-actions">
          <button type="button" disabled={connectBusy} onClick={() => connectDialog.current?.close()}>{t("取消")}</button>
          <button type="submit" disabled={connectBusy || !connectTargetId}><Link2 size={15}/>{connectBusy ? t("保存中…") : t("建立关联")}</button>
        </div>
      </form>
    </dialog>
    <dialog className="nl-dialog" ref={synthDialog} aria-modal="true" aria-labelledby="note-synth-title"
      onCancel={e => { if (synthBusy) e.preventDefault(); }}
      onClick={e => { if (e.target === e.currentTarget && !synthBusy) synthDialog.current?.close(); }}>
      <form onSubmit={e => { e.preventDefault(); void runSynthesis('ai'); }}>
        <h2 id="note-synth-title">{t("提炼精炼笔记")}</h2>
        <p>{t("把讨论、高亮和薄弱点整理为一篇结构化笔记，并关联原文页码。")}</p>
        <label>{t("来源项目")}
          <select value={synthProject} onChange={e => {
            const nextProj = e.target.value;
            setSynthProject(nextProj);
            if (nextProj && synthThreadId && threadCourseById.get(synthThreadId) !== nextProj) {
              setSynthThreadId('');
            }
          }}>
            <option value="">{t("自动识别项目")}</option>
            {allProjects.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label>{t("来源讨论（可选）")}
          <select value={synthThreadId} onChange={e => setSynthThreadId(e.target.value)}>
            <option value="">{t("仅按项目薄弱点整理")}</option>
            {synthThreads.map(th => <option key={th.id} value={th.id}>{threadLabel(th, locale)}</option>)}
          </select>
        </label>
        <label>{t("笔记风格")}
          <select value={synthStyle} onChange={e => setSynthStyle(e.target.value as NoteSynthesisStyle)}>
            {NOTE_SYNTHESIS_STYLES.map(st => <option key={st} value={st}>{t(NOTE_SYNTHESIS_STYLE_LABELS[st])}</option>)}
          </select>
        </label>
        {modelLabel && <p className="nl-synth-model">{t("当前模型：{0}", { 0: modelLabel })}</p>}
        {synthError && <p className="nl-error" role="alert">{t(synthError)}</p>}
        <div className="nl-dialog-actions nl-synth-actions">
          <button type="button" disabled={synthBusy} onClick={() => synthDialog.current?.close()}>{t("取消")}</button>
          <button type="button" disabled={synthBusy} onClick={() => { void runSynthesis('deterministic'); }}>
            <ListTree size={15} aria-hidden="true"/>{t("零成本结构化整理")}
          </button>
          <button type="submit" disabled={synthBusy}>
            <Sparkles size={14} aria-hidden="true"/>{synthBusy ? t("正在提炼…") : t("AI 精炼笔记")}
          </button>
        </div>
      </form>
    </dialog>
    <dialog className="nl-dialog" ref={deleteDialog} aria-modal="true" aria-labelledby="note-delete-title"
      onCancel={event => {if (deleting) event.preventDefault();}}
      onClick={e => { if (e.target === e.currentTarget && !deleting) deleteDialog.current?.close(); }}>
      <form onSubmit={deleteNote}><h2 id="note-delete-title">{t("删除笔记")}</h2><p>{t("确认删除 {0}？", { 0: removing ? `${noteNumber(removing.number)}「${removing.title || t('未命名笔记')}」` : (locale === 'en' ? 'this note' : '这条笔记') })}</p><p>{t("删除后无法恢复，来源项目和对话会保留。")}</p>
        {operationError && <p className="nl-error" role="alert">{operationError}</p>}
        <div className="nl-dialog-actions"><button type="button" disabled={deleting} onClick={() => deleteDialog.current?.close()}>{t("取消")}</button><button type="submit" className="nl-danger" disabled={deleting}>{deleting ? t("删除中…") : t("删除笔记")}</button></div>
      </form>
    </dialog>
  </section>;
  return full ? content : panelHost ? createPortal(content, panelHost) : null;
}
