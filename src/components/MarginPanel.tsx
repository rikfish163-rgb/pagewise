'use client';

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { AnimatePresence, m } from 'motion/react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  NotebookPen,
  Paperclip,
  PencilLine,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useLocale } from './LocaleProvider';
import { SpringLayoutGroup, SpringPill, SpringUnderline } from './SpringPill';
import { resolveMotionTransition, SPRING_GENTLE } from '../lib/motion-tokens';
import { showToast } from './GentleToast';
import { noteNumber, type NotebookInsertResult, type StudyNote } from '@/lib/notebook-model';
import type { Evidence } from '@/lib/learning-memory';
import type { TutorSettings } from '@/lib/tutor-models';
import type { PublicProfile } from './PersonalApi';
import type { ProjectMemoryProps } from './ProjectMemory';
import { TutorControls, type TutorAvailability } from './TutorControls';
import PersonalModelPicker from './PersonalModelPicker';
import PagewiseLogo from './PagewiseLogo';
import PagewiseThinking from './PagewiseThinking';
import {
  buildMultimodalPresetPrompt,
  MULTIMODAL_CROP_PRESETS,
  type MultimodalPresetId,
} from '@/lib/multimodal-presets';
import {
  discussionTitle,
  discussionTopic,
  latestQuestionTime,
  questionTime,
  selectionLabel,
  type Discussion,
  type Selection,
  type StudyDoc,
} from '@/lib/workspace-model';
import {
  deduplicateDisplaySources,
  MAX_MESSAGE_SOURCES,
  messageSources,
} from '@/lib/workspace-sources';
import {
  citationText,
  restoreAnswerCitation,
  type DraftCitation,
  type WorkspaceDraft,
} from '@/lib/workspace-drafts';

const loadProjectMemory = () => import('./ProjectMemory');
const loadMarkdownAnswer = () => import('./MarkdownAnswerView');

const ProjectMemory = lazy(loadProjectMemory);
const MarkdownAnswer = lazy(loadMarkdownAnswer);

export type CitationItem = DraftCitation & { attachmentId: string };

export type MarginStoppedAsk = {
  question: string;
  baseIndex: number;
  citations: CitationItem[];
  signature: string;
  requestId: string;
  sentPaid: boolean;
};

export type MarginFailedAsk = {
  question: string;
  sent: boolean;
  baseIndex: number;
  citations: CitationItem[];
};

export type TutorVibeId = 'intuition' | 'rigorous' | 'socratic';

export type TutorVibePatch = {
  rigorPreference: number;
  proofVsIntuitionWeight: number;
  socraticTolerance: number;
  stepGranularity: 'compact' | 'balanced' | 'micro_steps';
};

export const TUTOR_VIBE_PRESETS: ReadonlyArray<{
  id: TutorVibeId;
  label: string;
  shortcut: string;
  description: string;
  patch: TutorVibePatch;
}> = [
  {
    id: 'intuition',
    label: '直觉',
    shortcut: 'Alt+1',
    description: '先讲清物理直觉与图像，再补公式',
    patch: {
      rigorPreference: 30,
      proofVsIntuitionWeight: 25,
      socraticTolerance: 40,
      stepGranularity: 'balanced',
    },
  },
  {
    id: 'rigorous',
    label: '严谨',
    shortcut: 'Alt+2',
    description: '逐步推导定理条件、边界与证明细节',
    patch: {
      rigorPreference: 85,
      proofVsIntuitionWeight: 85,
      socraticTolerance: 35,
      stepGranularity: 'micro_steps',
    },
  },
  {
    id: 'socratic',
    label: '引导',
    shortcut: 'Alt+3',
    description: '先抛关键小问，带你一步步自己推出答案',
    patch: {
      rigorPreference: 55,
      proofVsIntuitionWeight: 50,
      socraticTolerance: 85,
      stepGranularity: 'balanced',
    },
  },
];

export function buildTutorVibePatch(vibe: TutorVibeId): TutorVibePatch {
  const found = TUTOR_VIBE_PRESETS.find((item) => item.id === vibe) ?? TUTOR_VIBE_PRESETS[0];
  return { ...found.patch };
}

const TUTOR_VIBE_STORAGE_KEY = 'pagewise:tutor-vibe';

function isTutorVibeId(value: unknown): value is TutorVibeId {
  return value === 'intuition' || value === 'rigorous' || value === 'socratic';
}

function readStoredVibe(): TutorVibeId | null {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(TUTOR_VIBE_STORAGE_KEY) : null;
    return isTutorVibeId(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredVibe(nextVibe: TutorVibeId): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(TUTOR_VIBE_STORAGE_KEY, nextVibe);
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function inferTutorVibeFromSlots(slots: {
  rigorPreference?: unknown;
  proofVsIntuitionWeight?: unknown;
  socraticTolerance?: unknown;
} | null | undefined): TutorVibeId | null {
  if (!slots) return null;
  const rigor = typeof slots.rigorPreference === 'number' ? slots.rigorPreference : null;
  const proof = typeof slots.proofVsIntuitionWeight === 'number' ? slots.proofVsIntuitionWeight : null;
  const socratic = typeof slots.socraticTolerance === 'number' ? slots.socraticTolerance : null;
  if (socratic !== null && socratic >= 70) return 'socratic';
  if (rigor !== null && proof !== null && rigor >= 70 && proof >= 65) return 'rigorous';
  if (rigor !== null && proof !== null && rigor <= 40 && proof <= 40) return 'intuition';
  return null;
}

type SlashCommand = {
  id: 'summary' | 'quiz' | 'verify';
  cmd: string;
  label: string;
  hint: string;
};

const SLASH_COMMANDS: readonly SlashCommand[] = [
  { id: 'summary', cmd: '/summary', label: '梳理本页', hint: '提炼当前页核心概念与公式脉络' },
  { id: 'quiz', cmd: '/quiz', label: '考考我', hint: '围绕当前页出一道小测题先作答' },
  { id: 'verify', cmd: '/verify', label: '变式自测', hint: '20 秒无提示检验是否真懂' },
];

const MOBILE_QUERY = '(max-width: 767px)';
function subscribeMobile(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener?.('change', callback);
  return () => mql.removeEventListener?.('change', callback);
}
function getMobileSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(MOBILE_QUERY).matches;
}

const iconPaths: Record<string, string> = {
  plus: 'M12 5v14M5 12h14',
  send: 'm5 12 7-7 7 7M12 5v15',
  file: 'M14 3H5v18h14V8zM14 3v6h5M8 13h8M8 17h5',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  chevron: 'm9 5 7 7-7 7',
  chat: 'M4 4h16v13H9l-5 4zM8 9h8M8 13h5',
};

function MarginIcon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={iconPaths[name] || iconPaths.file} />
    </svg>
  );
}

function CitationLocation({ source, onLocate, className }: {
  source: DraftCitation; onLocate: (source: DraftCitation) => void; className?: string;
}) {
  const { t } = useLocale();
  const answer = source.kind === 'answer';
  const text = citationText(source);
  const label = answer ? t('回答') : 'P' + source.page;
  return <button type="button" className={className} title={text}
    disabled={answer && source.answerIndex === undefined}
    aria-label={!answer && text ? t('定位第 {0} 页：{1}', { 0: source.page, 1: text }) : undefined}
    onClick={() => onLocate(source)}>
    <small>{answer && source.answerIndex !== undefined ? t('{0} · 第 {1} 页', { 0: label, 1: source.page }) : label}</small>{text && <span>{text}</span>}
  </button>;
}

export function CitationChips({ items, disabled, notice, onLocate, onRemove, onPreview }: {
  items: CitationItem[]; disabled: boolean; notice?: string;
  onLocate: (item: DraftCitation) => void; onRemove: (attachmentId: string) => void; onPreview: (item: Selection) => void;
}) {
  const { t } = useLocale();
  if (!items.length && !notice) return null;
  return <>
    {items.some(item => !!item.image) && <div className="screenshot-attachments" aria-label={t("截图附件")}>{items.map(item => item.image ? <figure key={item.attachmentId}>
      <button type="button" className="screenshot-preview" onClick={() => onPreview(item)} aria-label={t("预览第 {0} 页截图", { 0: item.page })}><img src={item.image} alt="" /><figcaption>{t("第 {0} 页", { 0: item.page })}</figcaption></button>
      <button type="button" className="screenshot-remove" disabled={disabled} onClick={() => item.attachmentId && onRemove(item.attachmentId)} aria-label={t("删除第 {0} 页截图", { 0: item.page })}>×</button>
    </figure> : null)}</div>}
    {items.map(item => !item.image ? <div className="citation-chip" key={item.attachmentId}>
      <CitationLocation source={item} className="citation-locate" onLocate={onLocate} />
      <button type="button" className="citation-remove" disabled={disabled} onClick={() => onRemove(item.attachmentId)} aria-label={t("移除引用：{0}", { 0: citationText(item) })}>×</button>
    </div> : null)}
    {notice && <p className="citation-notice" role="status">{t(notice)}</p>}
  </>;
}

/** Per-round evidence under an answer. Legacy rounds name their own question page. */
export function AnswerSources({ sources, legacy, onLocate }: { sources: DraftCitation[]; legacy: boolean; onLocate: (source: DraftCitation) => void }) {
  const { t } = useLocale();
  const visibleSources = deduplicateDisplaySources(sources);
  if (!visibleSources.length) return null;
  const list = <div className="answer-sources" aria-label={legacy ? t("本轮起点页") : t("本轮引用页")}>
    <span>{legacy ? t("本轮起点") : t("本轮引用")}</span>
    {visibleSources.map((source, index) => <CitationLocation key={`${source.page}-${index}`} source={source} onLocate={onLocate} />)}
  </div>;
  return visibleSources.length > 6 ? <details className="answer-source-details"><summary>{t('查看 {count} 项引用', { count: visibleSources.length })}</summary>{list}</details> : list;
}

export type MarginPanelProps = {
  discussionOverlay: boolean;
  mobilePanel: boolean;
  showPagePrompts: boolean;
  tab: 'discussions' | 'memory' | 'note';
  showMemoryTab?: boolean;
  panelTabsGroupId: string;
  reducedMotion: boolean;
  panelHost: RefObject<HTMLElement | null>;
  panelClose: RefObject<HTMLButtonElement | null>;
  setNotePanelHost: (node: HTMLDivElement | null) => void;
  page: number;
  doc: StudyDoc;
  onSetTab: (tab: 'discussions' | 'memory' | 'note') => void;
  onOpenMemoryTab: () => void;
  onPreloadNotebook: () => void;
  onOpenMarginNotes: (noteId?: string, filterThread?: boolean) => void;
  onCloseDiscussion: () => void;
  onDiscussionKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  memoryProps: ProjectMemoryProps;
  items: Discussion[];
  threads: Discussion[];
  thread: Discussion;
  existing: Discussion | undefined;
  active: string;
  pending: Record<string, boolean>;
  currentPending: boolean;
  threadSearch: string;
  onThreadSearchChange: (value: string) => void;
  onNewQuestion: () => void;
  onOpenThread: (discussion: Discussion, sourcePage?: number) => void;
  onRequestRemoveThread: (target: { kind: 'thread'; id: string; name: string }) => void;
  hasAnswer: boolean;
  conversationNotes: StudyNote[];
  creatingConversationNote: boolean;
  cropPending: boolean;
  onSaveDiscussion: () => void;
  onCreateConversationNote: () => void;
  onOpenNotebook: () => void;
  visibleDocDrafts: WorkspaceDraft[];
  needsDraftImages: boolean;
  croppedImageCount: number;
  draftLabel: (draft: WorkspaceDraft) => string;
  draftBusy: (threadId: string) => boolean;
  onOpenDraft: (draft: WorkspaceDraft) => void;
  onRequestDeleteDraft: (draft: WorkspaceDraft) => void;
  onDismissMissingDraftImages: () => void;
  isPracticeDraft: boolean;
  canReturnToReading: boolean;
  onReturnToReading: () => void;
  onExitToHome: () => void;
  onConversationScroll: (atBottom: boolean) => void;
  bottom: RefObject<HTMLDivElement | null>;
  unseenReply: boolean;
  onJumpToLatestReply: () => void;
  primaryImage?: string;
  primaryTextVisible: boolean;
  citations: CitationItem[];
  onLocateSource: (item: StudyDoc, sourcePage: number) => void;
  onRemovePrimaryImage: () => void;
  ready: boolean;
  creditBlocked: boolean;
  onAsk: (value?: string, options?: {
    replaceFromIndex?: number;
    keepComposer?: boolean;
    retryCitations?: CitationItem[];
    retrySourcePage?: number;
    reuseRequestId?: string;
  }) => Promise<void> | void;
  editingMessage: { threadId: string; index: number; text: string } | null;
  onEditingMessageChange: (next: { threadId: string; index: number; text: string } | null) => void;
  onStartInlineEdit: (index: number, content: string) => void;
  onSubmitInlineEdit: () => void;
  copiedMsgKey: string | null;
  onCopyChatText: (msgKey: string, content: string) => void;
  onSelectAnswerQuote: (container: HTMLElement, answerIndex: number) => void;
  onLocateCitation: (source: DraftCitation) => void;
  onSaveAnswerToNote: (answerIndex: number) => void;
  onRegenerateAnswer: (answerIndex: number) => void;
  onRegenerateFromUserIndex: (userIndex: number) => void;
  onOpenMemorySource: (source: Pick<Evidence, 'threadId' | 'page'>) => void;
  activeModelLabel: string;
  onStopAsk: (targetId?: string) => void;
  stoppedAsk?: MarginStoppedAsk;
  threadError?: string;
  failedAsk?: MarginFailedAsk;
  replayQuestion: boolean;
  materialPlanError?: string;
  onBeginEditInComposer: (targetId: string, text: string, replaceFromIndex: number, restoreCitations?: CitationItem[]) => void;
  showNoteFeedback: boolean;
  latestInsertId: number | null;
  latestNoteResult?: NotebookInsertResult;
  onDismissNoteFeedback: (insertId: number) => void;
  onUndoNoteInsert?: (noteId: string) => void;
  onRefineNote?: (noteId: string) => void;
  onDraftPageQuestion: (practice: boolean) => void;
  composerEdit: { threadId: string; replaceFromIndex: number } | null;
  onCancelComposerEdit: () => void;
  handPicked: number;
  automaticMaterials?: string;
  canToggleScopePage: boolean;
  effectiveScopePage?: number;
  savedOriginPage?: number;
  onSwitchDraftReferencePage: (targetPage: number, rememberOrigin?: number) => void;
  onAddImageAttachments: (files: File[], pasted?: boolean) => Promise<void> | void;
  manualItems: CitationItem[];
  citationNotice: string;
  onRemoveMaterial: (attachmentId: string) => void;
  onPreviewImage: (preview: { src: string; page: number }) => void;
  quote: { threadId: string; answerIndex: number; page: number; text: string } | null;
  onAddAnswerQuote: () => void;
  hasExcerpts: boolean;
  onSaveExcerpts: () => void;
  personal: PublicProfile | null;
  personalModel?: string;
  sourceLabel: string;
  creditSummary: string;
  priceLabel: string;
  freeQuestion: boolean;
  creditsError: string;
  creditsLoading: boolean;
  onRefreshCredits: () => void;
  insufficientCredits: boolean;
  onOpenModelSource: () => void;
  onOpenProviderSettings?: () => void;
  questionInput: RefObject<HTMLTextAreaElement | null>;
  question: string;
  onQuestionChange: (value: string) => void;
  onChoosePersonalModel: (model: string) => void;
  settings: TutorSettings;
  onChangeSettings: (value: TutorSettings, persist?: boolean) => void;
  displayAvailability: TutorAvailability;
  hasAttachmentReads: boolean;
};

export default function MarginPanel({
  discussionOverlay,
  mobilePanel,
  showPagePrompts,
  tab,
  showMemoryTab = false,
  panelTabsGroupId,
  reducedMotion,
  panelHost,
  panelClose,
  setNotePanelHost,
  page,
  doc,
  onSetTab,
  onOpenMemoryTab,
  onPreloadNotebook,
  onOpenMarginNotes,
  onCloseDiscussion,
  onDiscussionKeyDown,
  memoryProps,
  items,
  threads,
  thread,
  existing,
  active,
  pending,
  currentPending,
  threadSearch,
  onThreadSearchChange,
  onNewQuestion,
  onOpenThread,
  onRequestRemoveThread,
  hasAnswer,
  conversationNotes,
  creatingConversationNote,
  cropPending,
  onSaveDiscussion,
  onCreateConversationNote,
  onOpenNotebook,
  visibleDocDrafts,
  needsDraftImages,
  croppedImageCount,
  draftLabel,
  draftBusy,
  onOpenDraft,
  onRequestDeleteDraft,
  onDismissMissingDraftImages,
  isPracticeDraft,
  canReturnToReading,
  onReturnToReading,
  onExitToHome,
  onConversationScroll,
  bottom,
  unseenReply,
  onJumpToLatestReply,
  primaryImage,
  primaryTextVisible,
  citations,
  onLocateSource,
  onRemovePrimaryImage,
  ready,
  creditBlocked,
  onAsk,
  editingMessage,
  onEditingMessageChange,
  onStartInlineEdit,
  onSubmitInlineEdit,
  copiedMsgKey,
  onCopyChatText,
  onSelectAnswerQuote,
  onLocateCitation,
  onSaveAnswerToNote,
  onRegenerateAnswer,
  onRegenerateFromUserIndex,
  onOpenMemorySource,
  activeModelLabel,
  onStopAsk,
  stoppedAsk,
  threadError,
  failedAsk,
  replayQuestion,
  materialPlanError,
  onBeginEditInComposer,
  showNoteFeedback,
  latestInsertId,
  latestNoteResult,
  onDismissNoteFeedback,
  onUndoNoteInsert,
  onRefineNote,
  onDraftPageQuestion,
  composerEdit,
  onCancelComposerEdit,
  handPicked,
  automaticMaterials,
  canToggleScopePage,
  effectiveScopePage,
  savedOriginPage,
  onSwitchDraftReferencePage,
  onAddImageAttachments,
  manualItems,
  citationNotice,
  onRemoveMaterial,
  onPreviewImage,
  quote,
  onAddAnswerQuote,
  hasExcerpts,
  onSaveExcerpts,
  personal,
  personalModel,
  sourceLabel,
  creditSummary,
  priceLabel,
  freeQuestion,
  creditsError,
  creditsLoading,
  onRefreshCredits,
  insufficientCredits,
  onOpenModelSource,
  onOpenProviderSettings,
  questionInput,
  question,
  onQuestionChange,
  onChoosePersonalModel,
  settings,
  onChangeSettings,
  displayAvailability,
  hasAttachmentReads,
}: MarginPanelProps) {
  const { t, locale } = useLocale();
  const isMobile = useSyncExternalStore(subscribeMobile, getMobileSnapshot, () => false);
  const vibeGroupId = useId();
  const conversationRef = useRef<HTMLDivElement>(null);
  const noteTabRef = useRef<HTMLButtonElement>(null);
  const historyPickerRef = useRef<HTMLDivElement>(null);
  const historyTriggerRef = useRef<HTMLButtonElement>(null);
  const vibePopoverRef = useRef<HTMLDivElement>(null);
  const scopePopoverRef = useRef<HTMLDivElement>(null);

  const [vibe, setVibe] = useState<TutorVibeId>('intuition');
  const [vibeSaving, setVibeSaving] = useState(false);
  const vibeTouchedRef = useRef(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [vibeOpen, setVibeOpen] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);

  // Track newly arrived assistant answers for staggered reveal + WAAPI FLIP citation dot.
  const assistantCount = useMemo(
    () => thread.messages.reduce((sum, msg) => sum + (msg.role === 'assistant' ? 1 : 0), 0),
    [thread.messages],
  );
  const prevThreadIdRef = useRef(active);
  const prevAssistantCountRef = useRef(assistantCount);
  const [freshAnswerIndex, setFreshAnswerIndex] = useState<number | null>(null);

  useLayoutEffect(() => {
    const sameThread = prevThreadIdRef.current === active;
    const prevCount = prevAssistantCountRef.current;
    prevThreadIdRef.current = active;
    prevAssistantCountRef.current = assistantCount;

    if (!sameThread) {
      setFreshAnswerIndex(null);
      return;
    }
    if (assistantCount <= prevCount) return;

    let newestIdx = -1;
    for (let idx = thread.messages.length - 1; idx >= 0; idx--) {
      if (thread.messages[idx].role === 'assistant') {
        newestIdx = idx;
        break;
      }
    }
    if (newestIdx < 0) return;
    setFreshAnswerIndex(newestIdx);

    const container = conversationRef.current;
    if (!container) return;
    const msgEl = container.querySelector<HTMLElement>(`.assistant-message[data-answer-index="${newestIdx}"]`);
    const targetBtn = msgEl?.querySelector<HTMLElement>('.answer-sources button');
    if (!msgEl || !targetBtn) return;

    if (reducedMotion || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') {
      targetBtn.classList.add('is-lumen-landed');
      const timer = window.setTimeout(() => targetBtn.classList.remove('is-lumen-landed'), 240);
      return () => window.clearTimeout(timer);
    }

    const containerRect = container.getBoundingClientRect();
    const answerBox = msgEl.querySelector<HTMLElement>('.markdown-answer')?.getBoundingClientRect() ?? msgEl.getBoundingClientRect();
    const targetRect = targetBtn.getBoundingClientRect();
    if (!answerBox.width || !targetRect.width) return;

    const startX = answerBox.left - containerRect.left + 8;
    const startY = answerBox.bottom - containerRect.top + container.scrollTop - 10;
    const endX = targetRect.left - containerRect.left + targetRect.width / 2;
    const endY = targetRect.top - containerRect.top + container.scrollTop + targetRect.height / 2;

    const dot = document.createElement('span');
    dot.className = 'pw-citation-flip-dot';
    dot.setAttribute('aria-hidden', 'true');
    dot.style.left = `${startX}px`;
    dot.style.top = `${startY}px`;
    container.appendChild(dot);

    const anim = dot.animate(
      [
        { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 0.95 },
        { transform: `translate3d(${endX - startX}px, ${endY - startY}px, 0) scale(0.75)`, opacity: 0.15 },
      ],
      { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    let highlightTimer: number | null = null;
    const cleanup = () => {
      dot.remove();
      targetBtn.classList.add('is-lumen-landed');
      highlightTimer = window.setTimeout(() => targetBtn.classList.remove('is-lumen-landed'), 240);
    };
    anim.onfinish = cleanup;
    return () => {
      anim.cancel();
      dot.remove();
      if (highlightTimer !== null) window.clearTimeout(highlightTimer);
      targetBtn.classList.remove('is-lumen-landed');
    };
  }, [active, assistantCount, reducedMotion, thread.messages]);

  // Save First, Refine Optional — GentleToast + in-place Note tab L1 bounce (zero particles crossing paper)
  const toastedInsertRef = useRef<string>('');
  useEffect(() => {
    if (!showNoteFeedback || latestInsertId === null || !latestNoteResult) return;
    const key = `${latestInsertId}:${latestNoteResult.status}`;
    if (toastedInsertRef.current === key) return;
    if (latestNoteResult.status === 'saved') {
      toastedInsertRef.current = key;
      const savedNoteId = latestNoteResult.noteId;
      const noteTabEl = noteTabRef.current;
      let bounceTimer: number | null = null;
      if (noteTabEl && !reducedMotion) {
        noteTabEl.classList.remove('is-note-bouncing');
        void noteTabEl.offsetWidth;
        noteTabEl.classList.add('is-note-bouncing');
        bounceTimer = window.setTimeout(() => noteTabEl.classList.remove('is-note-bouncing'), 260);
      }
      const actions = [
        {
          id: 'view-note',
          label: t('查看笔记'),
          slot: 'custom' as const,
          onClick: () => {
            onOpenMarginNotes(savedNoteId, false);
            onDismissNoteFeedback(latestInsertId);
          },
        },
        ...(onRefineNote && savedNoteId
          ? [{
              id: 'refine-note',
              label: t('AI 润色'),
              slot: 'custom' as const,
              onClick: () => onRefineNote(savedNoteId),
            }]
          : []),
        ...(onUndoNoteInsert && savedNoteId
          ? [{
              id: 'undo-note',
              label: t('撤销'),
              slot: 'undo' as const,
              onClick: () => {
                onUndoNoteInsert(savedNoteId);
                onDismissNoteFeedback(latestInsertId);
              },
            }]
          : []),
      ];
      showToast({
        id: `margin-note-${latestInsertId}`,
        tone: 'success',
        durationMs: 5000,
        message: t('已存入笔记'),
        actions,
      });
      return () => {
        if (bounceTimer !== null) window.clearTimeout(bounceTimer);
        noteTabEl?.classList.remove('is-note-bouncing');
      };
    }
    if (latestNoteResult.status === 'error') {
      toastedInsertRef.current = key;
      showToast({
        id: `margin-note-${latestInsertId}`,
        tone: 'error',
        message: t('笔记未保存：{0}', { 0: latestNoteResult.error }),
        actions: [
          {
            id: 'retry-note',
            label: t('打开笔记本重试'),
            slot: 'retry',
            onClick: () => onOpenMarginNotes(undefined, false),
          },
          {
            id: 'copy-note-fallback',
            label: t('复制原文'),
            slot: 'copy',
            onClick: () => {
              const latestAssistant = [...thread.messages].reverse().find((msg) => msg.role === 'assistant');
              if (latestAssistant && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(latestAssistant.content).catch(() => {});
              }
            },
          },
        ],
      });
    }
  }, [
    latestInsertId,
    latestNoteResult,
    onDismissNoteFeedback,
    onOpenMarginNotes,
    onRefineNote,
    onUndoNoteInsert,
    reducedMotion,
    showNoteFeedback,
    t,
    thread.messages,
  ]);

  // Hydrate persisted tutor vibe from /api/study/profile with localStorage fallback (SSR-safe & async)
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    fetch('/api/study/profile', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() as Promise<{ profile?: { slots?: { rigorPreference?: number; proofVsIntuitionWeight?: number; socraticTolerance?: number } } }> : null))
      .then((data) => {
        if (cancelled || vibeTouchedRef.current) return;
        const resolved = inferTutorVibeFromSlots(data?.profile?.slots) ?? readStoredVibe();
        if (resolved) {
          setVibe(resolved);
          writeStoredVibe(resolved);
        }
      })
      .catch(() => {
        if (cancelled || vibeTouchedRef.current) return;
        const stored = readStoredVibe();
        if (stored) setVibe(stored);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  // Partial 4-slot PATCH /api/study/profile (never overwrites crossCourseBlindSpots or customPreference)
  const applyVibe = useCallback(async (nextVibe: TutorVibeId) => {
    vibeTouchedRef.current = true;
    setVibe(nextVibe);
    writeStoredVibe(nextVibe);
    setVibeSaving(true);
    try {
      await fetch('/api/study/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildTutorVibePatch(nextVibe)),
      });
    } catch {
      // Preference update is best-effort and never blocks asking a question.
    } finally {
      setVibeSaving(false);
    }
  }, []);

  // Close history dropdown when switching away from discussions tab
  const [prevTab, setPrevTab] = useState(tab);
  if (prevTab !== tab) {
    setPrevTab(tab);
    if (tab !== 'discussions' && historyOpen) setHistoryOpen(false);
  }

  // Close popovers and history menu on outside click or Escape
  useEffect(() => {
    if (!historyOpen && !vibeOpen && !scopeOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (historyOpen && historyPickerRef.current && !historyPickerRef.current.contains(target)) {
        setHistoryOpen(false);
      }
      if (
        vibeOpen &&
        vibePopoverRef.current &&
        !vibePopoverRef.current.contains(target) &&
        !(target instanceof Element && target.closest('.composer-model-list, .composer-model-positioner'))
      ) {
        setVibeOpen(false);
      }
      if (scopeOpen && scopePopoverRef.current && !scopePopoverRef.current.contains(target)) {
        setScopeOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (historyOpen) {
          event.preventDefault();
          event.stopPropagation();
          setHistoryOpen(false);
          historyTriggerRef.current?.focus({ preventScroll: true });
        }
        if (vibeOpen || scopeOpen) {
          event.preventDefault();
          event.stopPropagation();
          setVibeOpen(false);
          setScopeOpen(false);
        }
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [historyOpen, vibeOpen, scopeOpen]);

  // Alt+1 / Alt+2 / Alt+3 switches vibe tiers anywhere inside the margin panel.
  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      if (event.key === '1') {
        event.preventDefault();
        void applyVibe('intuition');
        return;
      }
      if (event.key === '2') {
        event.preventDefault();
        void applyVibe('rigorous');
        return;
      }
      if (event.key === '3') {
        event.preventDefault();
        void applyVibe('socratic');
        return;
      }
    }
    onDiscussionKeyDown(event);
  };

  // Slash command matching
  const slashQuery = question.startsWith('/') && !question.includes('\n') && question.length <= 16
    ? question.slice(1).trim().toLowerCase()
    : null;
  const matchedSlash = useMemo(() => {
    if (slashQuery === null) return [];
    return SLASH_COMMANDS.filter(
      (item) =>
        !slashQuery ||
        item.cmd.slice(1).includes(slashQuery) ||
        item.label.toLowerCase().includes(slashQuery),
    );
  }, [slashQuery]);

  const executeSlashCommand = (cmd: SlashCommand) => {
    onQuestionChange('');
    setSlashIndex(0);
    if (cmd.id === 'summary') {
      onDraftPageQuestion(false);
    } else if (cmd.id === 'quiz') {
      onDraftPageQuestion(true);
    } else {
      onQuestionChange(t('请围绕第 {page} 页最核心的易错点，给我出 1 道 20 秒无提示变式验真题。', { page }));
      questionInput.current?.focus();
    }
  };

  const activeVibeMeta = TUTOR_VIBE_PRESETS.find((item) => item.id === vibe) ?? TUTOR_VIBE_PRESETS[0];
  const scopePageNumber = effectiveScopePage ?? page;
  const hasMaterialTray = handPicked > 0 || Boolean(citationNotice) || Boolean(materialPlanError) || quote?.threadId === active || hasExcerpts;
  const showQuickChipsStrip = !currentPending && thread.messages.length === 0 && !isPracticeDraft;
  const showMemoryTabBtn = showMemoryTab || tab === 'memory';
  const popoverSurfaceClass = isMobile ? 'composer-popover--solid' : 'pw-glass-2';
  const openProviderSettings = onOpenProviderSettings ?? onOpenModelSource;
  const missingDraftPage = visibleDocDrafts.find((draft) => draft.threadId === active)?.selection?.page ?? thread.page;
  const readiness = useMemo<{
    message: string;
    action?: 'model' | 'credits' | 'reload';
    quiet?: boolean;
  } | null>(() => {
    if (materialPlanError) {
      return { message: t(materialPlanError) };
    }
    if (needsDraftImages) {
      return {
        message: locale === 'en'
          ? `One screenshot is unavailable for reference page ${missingDraftPage}. Add a new capture or remove the missing screenshot.`
          : `有 1 张截图已失效（参考第 ${missingDraftPage} 页）。请重新框选，或移除失效截图。`,
      };
    }
    if (cropPending) {
      return {
        message: locale === 'en' ? 'The screenshot is still being processed. Please wait a moment.' : '截图正在处理，请稍候。',
      };
    }
    if (hasAttachmentReads) {
      return {
        message: locale === 'en' ? 'The attached image is still loading. Please wait a moment.' : '图片附件仍在读取，请稍候。',
      };
    }
    if (!freeQuestion && creditsError) {
      return { message: creditsError, action: 'reload' };
    }
    if (!(replayQuestion && failedAsk?.sent) && (insufficientCredits || (creditBlocked && !creditsLoading))) {
      return {
        message: locale === 'en'
          ? 'Your study credits are insufficient. Save notes to earn credits or switch to a personal route.'
          : '学习额度不足，整理笔记可领取额度或切换个人线路',
        action: 'credits',
      };
    }
    if (!(replayQuestion && failedAsk?.sent) && creditBlocked && creditsLoading) {
      return {
        message: locale === 'en' ? 'Checking your study credit balance…' : '正在读取学习额度，请稍候…',
      };
    }
    if (!ready) {
      if (personal && primaryImage) {
        return {
          message: locale === 'en'
            ? 'This personal model has not been verified for image questions. Test it in model settings or switch models.'
            : '当前自带模型尚未验证看图能力，请在模型来源中测试或切换模型。',
          action: 'model',
        };
      }
      if (displayAvailability.status === 'loading') {
        return {
          message: locale === 'en' ? 'Checking available tutor models…' : '正在查询可用助教模型，请稍候…',
        };
      }
      return {
        message: locale === 'en'
          ? 'Connect a model when you want AI answers. Highlights and notes work right away.'
          : '划词高亮与笔记可直接用；AI 提问需先接入模型',
        action: 'model',
        quiet: true,
      };
    }
    return null;
  }, [
    creditBlocked,
    creditsError,
    creditsLoading,
    cropPending,
    displayAvailability.status,
    freeQuestion,
    hasAttachmentReads,
    insufficientCredits,
    locale,
    materialPlanError,
    missingDraftPage,
    needsDraftImages,
    personal,
    primaryImage,
    ready,
    replayQuestion,
    failedAsk?.sent,
    t,
  ]);
  const canSendQuestion = Boolean(question.trim()) && !readiness && !(creditBlocked && !(replayQuestion && failedAsk?.sent));
  const popoverExit = reducedMotion
    ? { opacity: 0, transition: { duration: 0 } }
    : { opacity: 0, y: 4, scale: 0.98, transition: { duration: 0.13, ease: [0.4, 0, 1, 1] as const } };
  const historyExit = reducedMotion
    ? { opacity: 0, transition: { duration: 0 } }
    : { opacity: 0, y: -4, scale: 0.97, transition: { duration: 0.14, ease: [0.4, 0, 1, 1] as const } };

  return <>
    {discussionOverlay && <button className="discussion-backdrop" type="button" tabIndex={-1} aria-label={t("返回讲义")} onClick={onCloseDiscussion} />}
    <aside id="discussion-panel" ref={panelHost} role={discussionOverlay ? 'dialog' : undefined} aria-modal={discussionOverlay || undefined}
      aria-label={t("页边讨论")} data-empty-question={showPagePrompts}
      className={`margin-panel ${mobilePanel ? 'is-open' : ''}`} onKeyDown={handlePanelKeyDown}>
      <div className="margin-header margin-header--compact">
        <SpringLayoutGroup id={panelTabsGroupId}>
          <div className="panel-tabs" role="group" aria-label={t("阅读侧栏")}>
            <button className={tab === 'discussions' ? 'active' : ''} aria-pressed={tab === 'discussions'} onClick={() => onSetTab('discussions')}>
              {t("伴读")}{items.length > 0 && <span>{items.length}</span>}
              {tab === 'discussions' && <SpringUnderline layoutId={`${panelTabsGroupId}-underline`} className="panel-tab-indicator" />}
            </button>
            {showMemoryTabBtn && (
              <button className={tab === 'memory' ? 'active' : ''} aria-pressed={tab === 'memory'} onMouseEnter={() => { void loadProjectMemory(); }} onClick={onOpenMemoryTab}>
                {t("项目记忆")}
                {tab === 'memory' && <SpringUnderline layoutId={`${panelTabsGroupId}-underline`} className="panel-tab-indicator" />}
              </button>
            )}
            <button
              ref={noteTabRef}
              className={tab === 'note' ? 'active' : ''}
              aria-pressed={tab === 'note'}
              onMouseEnter={onPreloadNotebook}
              onClick={() => onOpenMarginNotes(undefined, false)}
            >
              {t("笔记")}{conversationNotes.length > 0 && <span>{conversationNotes.length}</span>}
              {tab === 'note' && <SpringUnderline layoutId={`${panelTabsGroupId}-underline`} className="panel-tab-indicator" />}
            </button>
          </div>
        </SpringLayoutGroup>

        {tab === 'discussions' && (
          <div className="thread-strip" data-layout="inline">
            <button type="button" className="thread-add" aria-label={t("新建讨论")} title={t("新建讨论")} onClick={() => { setHistoryOpen(false); onNewQuestion(); }}>
              <MarginIcon name="plus" size={13} />
              <span>{t("新建")}</span>
            </button>
            <div
              className={`thread-picker${historyOpen ? ' is-open' : ''}`}
              ref={historyPickerRef}
              onKeyDown={e => {
                if (e.key === 'Escape' && historyOpen) {
                  e.preventDefault();
                  e.stopPropagation();
                  setHistoryOpen(false);
                  historyTriggerRef.current?.focus({ preventScroll: true });
                }
              }}
            >
              <button
                ref={historyTriggerRef}
                type="button"
                className="thread-picker-trigger"
                aria-expanded={historyOpen}
                aria-haspopup="menu"
                title={existing ? discussionTopic(existing) : t("历史对话与草稿")}
                onClick={() => {
                  setHistoryOpen(open => !open);
                  setVibeOpen(false);
                  setScopeOpen(false);
                }}
              >
                <span>{t("历史")}</span>
                {visibleDocDrafts.length > 0 && <i className="thread-draft-dot" aria-label={t("{0} 条未发送草稿", { 0: visibleDocDrafts.length })} />}
                <MarginIcon name="chevron" size={12} />
              </button>
              <AnimatePresence initial={false}>
                {historyOpen && (
                  <m.div
                    key="thread-options-menu"
                    className="thread-options pw-glass-2"
                    role="menu"
                    aria-label={t("历史对话")}
                    initial={reducedMotion ? false : { opacity: 0, y: -4, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={historyExit}
                    transition={resolveMotionTransition(SPRING_GENTLE, reducedMotion)}
                  >
                    {visibleDocDrafts.length > 0 && (
                      <div className="thread-picker-drafts" role="group" aria-label={t("未发送草稿")}>
                        <span className="thread-picker-section-label">{t("未发送草稿")}</span>
                        {visibleDocDrafts.map(draft => {
                          const current = draft.threadId === active;
                          const name = draftLabel(draft);
                          const label = current ? t('当前草稿 · {name}', { name }) : name;
                          return (
                            <div className="thread-picker-draft-row" key={draft.threadId}>
                              {current ? (
                                <span className="thread-picker-draft-name" aria-current="true" title={name}>{label}</span>
                              ) : (
                                <button type="button" className="thread-picker-draft-btn" title={name} onClick={() => {
                                  setHistoryOpen(false);
                                  onOpenDraft(draft);
                                }}>
                                  {label}{draft.imageLost ? t(' · 缺少图片') : ''}
                                </button>
                              )}
                              <button type="button" className="thread-picker-draft-del" aria-haspopup="dialog" disabled={draftBusy(draft.threadId)}
                                aria-label={t('删除草稿「{name}」', { name })} onClick={() => { setHistoryOpen(false); onRequestDeleteDraft(draft); }}>
                                <X size={12} aria-hidden="true" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {items.length > 0 && <label className="thread-search-label"><Search size={14} /><input aria-label={t("搜索历史讨论")} placeholder={t("搜索问题或页码")} value={threadSearch} onChange={event => onThreadSearchChange(event.target.value)} /></label>}
                    {[...items].sort((a, b) => latestQuestionTime(b) - latestQuestionTime(a)).filter(item => !threadSearch.trim() || (`${discussionTitle(item)} ${item.page} ${item.messages.map(message => message.content).join(' ')}`).toLocaleLowerCase().includes(threadSearch.trim().toLocaleLowerCase())).map(discussion => <button type="button" key={discussion.id} title={discussionTitle(discussion, locale)} aria-current={active === discussion.id} onClick={() => { setHistoryOpen(false); historyTriggerRef.current?.focus({ preventScroll: true }); onOpenThread(discussion); }}>{t("{0}{1} · 第 {2} 页", { 0: pending[discussion.id] ? t('回答中 · ') : '', 1: discussionTopic(discussion), 2: discussion.page })}</button>)}
                    {items.length === 0 && visibleDocDrafts.length === 0 && <p className="thread-search-empty">{t("暂无历史讨论，先发起一次提问吧")}</p>}
                    {items.length > 0 && !items.some(item => !threadSearch.trim() || (`${discussionTitle(item)} ${item.page} ${item.messages.map(message => message.content).join(' ')}`).toLocaleLowerCase().includes(threadSearch.trim().toLocaleLowerCase())) && <p className="thread-search-empty">{t("没有匹配的讨论")}</p>}
                    {(hasAnswer || conversationNotes.length > 0) && (
                      <div className="thread-picker-note-actions">
                        <span className="thread-picker-section-label">{t("对话笔记{0}", { 0: conversationNotes.length ? ` · ${conversationNotes.length}` : '' })}</span>
                        {hasAnswer && <button type="button" onClick={() => { setHistoryOpen(false); onSaveDiscussion(); }}>{t("保存整段对话")}</button>}
                        <button type="button" disabled={creatingConversationNote || currentPending || cropPending} onClick={() => { setHistoryOpen(false); onCreateConversationNote(); }}>{creatingConversationNote ? t("创建中…") : t("新建笔记")}</button>
                        <button type="button" disabled={thread.id.startsWith('draft-')} onClick={() => { setHistoryOpen(false); onOpenNotebook(); }}>{t("关联已有笔记")}</button>
                        {conversationNotes.slice(0, 3).map(note => (
                          <button type="button" key={note.id} onClick={() => { setHistoryOpen(false); onOpenMarginNotes(note.id); }}>
                            {noteNumber(note.number)} {note.title}
                          </button>
                        ))}
                      </div>
                    )}
                  </m.div>
                )}
              </AnimatePresence>
            </div>
            {existing && !active.startsWith('draft-') && (
              <button className="icon-button thread-delete-btn" aria-label={t("删除当前讨论")} disabled={currentPending} onClick={() => thread && onRequestRemoveThread({ kind: 'thread', id: thread.id, name: selectionLabel(thread) })}>
                <MarginIcon name="trash" size={14} />
              </button>
            )}
          </div>
        )}

        <button ref={panelClose} className="reader-return-button" type="button" aria-label={t("返回第 {0} 页", { 0: page })} onClick={onCloseDiscussion}><BookOpen size={15} aria-hidden="true" /><span className="reader-return-full">{t("返回讲义")}</span><span className="reader-return-short" aria-hidden="true">{t("阅读")}</span></button>
      </div>

      <div className="note-panel-slot" ref={setNotePanelHost} hidden={tab !== 'note'} />
      <AnimatePresence initial={false} mode="wait">
      {tab === 'note' ? null : (
        <m.div
          key={tab}
          className="margin-panel-stage"
          initial={reducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion
            ? { opacity: 0, transition: { duration: 0 } }
            : { opacity: 0, y: -3, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] } }}
          transition={resolveMotionTransition(SPRING_GENTLE, reducedMotion)}
        >
          {tab === 'memory' ? (
            <Suspense fallback={<p className="nl-loading" role="status">{t("正在载入项目记忆…")}</p>}>
              <ProjectMemory key={memoryProps.course} {...memoryProps} />
            </Suspense>
          ) : (
            <>
              {needsDraftImages && (
                <div className="unsent-drafts unsent-drafts--missing" role="status">
                  <p className="citation-notice">
                    {locale === 'en'
                      ? `One screenshot is unavailable (reference page ${missingDraftPage}).`
                      : `有 1 张截图已失效（参考第 ${missingDraftPage} 页）。`}
                  </p>
                  <button type="button" onClick={onDismissMissingDraftImages}>
                    {croppedImageCount
                      ? (locale === 'en' ? 'Replace with the new screenshot' : '用新截图替换')
                      : (locale === 'en' ? 'Remove missing screenshot' : '移除失效截图')}
                  </button>
                </div>
              )}

              <AnimatePresence initial={false}>
                {isPracticeDraft && (
                  <m.div
                    key="practice-draft-banner"
                    className="practice-draft"
                    role="status"
                    initial={reducedMotion ? false : { opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reducedMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] } }}
                    transition={resolveMotionTransition(SPRING_GENTLE, reducedMotion)}
                  >
                    <strong><Sparkles size={13} aria-hidden="true" />{t("变式自测")}</strong>
                    <button type="button" onClick={() => { if (canReturnToReading) onReturnToReading(); else onExitToHome(); }}>{t("返回复习")}</button>
                  </m.div>
                )}
              </AnimatePresence>

              {showPagePrompts && (
                <div className="discussion-empty">
                  <span className="discussion-empty-badge" aria-hidden="true"><PagewiseLogo size={28} /></span>
                  <h2>{t("从第 {page} 页开始", { page })}</h2>
                  <p>{t("划选讲义或直接输入你的疑问")}</p>
                </div>
              )}

              <div ref={conversationRef} className="conversation" role="region" aria-label={t("讨论正文")} tabIndex={0} onScroll={event => { const view = event.currentTarget; onConversationScroll(view.scrollHeight - view.clientHeight - view.scrollTop <= 28); }}>
                {primaryImage && (
                  <div className="selected-passage">
                    <div>
                      <span>{t("第 {0} 页 · 图像选区", { 0: thread.page })}</span>
                      <button className="text-button" onClick={() => onLocateSource(doc, thread.page)}>{t("定位原文")}<MarginIcon name="chevron" size={12} /></button>
                      <button type="button" className="image-remove" disabled={currentPending} onClick={onRemovePrimaryImage} aria-label={t("移除首次框选的图片")} title={t("移除图片")}>×</button>
                    </div>
                    <img src={primaryImage} alt={t("第 {0} 页框选内容", { 0: thread.page })} />
                  </div>
                )}

                {isPracticeDraft && thread.messages.length === 0 && !currentPending && !threadError && (
                  <m.section
                    key="practice-focus-card"
                    className="practice-focus-card"
                    aria-label={t("变式自测")}
                    initial={reducedMotion ? false : { opacity: 0, y: 8, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={resolveMotionTransition(SPRING_GENTLE, reducedMotion)}
                  >
                    <div className="practice-focus-card__eyebrow">
                      <span className="practice-focus-card__badge">
                        <Sparkles size={12} aria-hidden="true" />
                        {t("针对性巩固")}
                      </span>
                      <span className="practice-focus-card__page">{t("第 {page} 页", { page: thread.page })}</span>
                    </div>
                    <h3 className="practice-focus-card__title">{t("变式自测")}</h3>
                    <p className="practice-focus-card__desc">{t("20 秒无提示检验是否真懂")}</p>
                    {question.trim() && (
                      <p className="practice-focus-card__prompt" title={question.trim()}>
                        {question.trim()}
                      </p>
                    )}
                    <div className="practice-focus-card__actions">
                      <button
                        type="button"
                        className="practice-focus-card__cta"
                        disabled={!canSendQuestion}
                        onClick={() => { void onAsk(); }}
                      >
                        <Sparkles size={13} aria-hidden="true" />
                        <span>{t("开始")}</span>
                      </button>
                      <button
                        type="button"
                        className="practice-focus-card__secondary"
                        onClick={() => onLocateSource(doc, thread.page)}
                      >
                        <BookOpen size={13} aria-hidden="true" />
                        <span>{t("定位原文")}</span>
                      </button>
                    </div>
                  </m.section>
                )}

                {!threadError && thread.messages.length === 0 && (primaryImage || citations.length > 0 || primaryTextVisible) && (
                  <div className="start-discussion">
                    <p>{t("这段内容，你想弄懂什么？")}</p>
                    <div className="quick-actions">
                      <button aria-describedby="question-price" disabled={currentPending || Boolean(readiness)} onClick={() => onAsk(t('请结合讲义上下文，解释这个选区的内容，并给出直观例子。'))}>{t("解释一下")}</button>
                      <button aria-describedby="question-price" disabled={currentPending || Boolean(readiness)} onClick={() => onAsk(t('请把选区内容翻译成中文；如果原文已经是中文，请翻译成英文。保留公式与术语。'))}>{t("翻译选区")}</button>
                    </div>
                    {readiness && <p className="quick-question-price" role="status">{readiness.message}</p>}
                    <div className="ws-multimodal-chips">
                      {MULTIMODAL_CROP_PRESETS.filter((p): p is typeof p & { kind: 'ask'; id: Exclude<MultimodalPresetId, 'save_figure_card'> } => p.kind === 'ask').map(preset => (
                        <button key={preset.id} type="button" className="ws-multimodal-chip" aria-describedby="question-price" disabled={currentPending || Boolean(readiness)} onClick={() => void onAsk(buildMultimodalPresetPrompt(preset.id, thread.page, locale))}>
                          {t(preset.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {thread.messages.map((msg, i) => {
                  const isEditingThis = msg.role === 'user' && editingMessage?.threadId === active && editingMessage.index === i;
                  const msgCopyKey = `${active}-${msg.role}-${i}`;
                  const isCopied = copiedMsgKey === msgCopyKey;
                  const shouldReveal = msg.role === 'assistant' && i === freshAnswerIndex && !reducedMotion;
                  return (
                    <m.div
                      className={`message ${msg.role === 'user' ? 'user-message' : 'assistant-message'}`}
                      key={`${active}-${i}-${msg.role}`}
                      initial={reducedMotion ? false : { opacity: 0, y: 7 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={resolveMotionTransition(SPRING_GENTLE, reducedMotion)}
                      data-answer-index={msg.role === 'assistant' ? i : undefined}
                      tabIndex={msg.role === 'assistant' ? -1 : undefined}
                    >
                      <span className="message-label">
                        {msg.role === 'user'
                          ? [t('我的问题'), questionTime(msg.createdAt, locale)].filter(Boolean).join(' · ')
                          : <span className="pw-assistant-brand"><PagewiseLogo size={15} /><span>Pagewise</span></span>}
                      </span>
                      {msg.role === 'assistant' ? (
                        <>
                          <div onMouseUp={e => onSelectAnswerQuote(e.currentTarget, i)}>
                            <Suspense fallback={<div className="markdown-answer markdown-answer--raw">{msg.content}</div>}>
                              <MarkdownAnswer content={msg.content} reveal={shouldReveal} />
                            </Suspense>
                          </div>
                          <AnswerSources
                            sources={messageSources(msg, doc.id, thread.messages[i - 1]?.page).map(source => source.kind === 'answer' ? restoreAnswerCitation(source, thread, i) : source)}
                            legacy={!msg.sources?.length}
                            onLocate={onLocateCitation}
                          />
                          <div className="ws-answer-actions">
                            <button type="button" className="save-answer" onClick={() => onSaveAnswerToNote(i)}>
                              <NotebookPen size={14} />{t("存入笔记")}
                            </button>
                            <button type="button" className="ws-msg-action" disabled={currentPending || needsDraftImages || !ready || creditBlocked} title={t("重新生成本条回答")} onClick={() => onRegenerateAnswer(i)}>
                              <RotateCcw size={13} aria-hidden="true" />{t("重新生成")}
                            </button>
                            <button type="button" className="ws-msg-action" title={isCopied ? t("已复制") : t("复制回答")} onClick={() => onCopyChatText(msgCopyKey, msg.content)}>
                              {isCopied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}{isCopied ? t("已复制") : t("复制")}
                            </button>
                          </div>
                          {!!msg.memorySources?.length && (
                            <div className="references">
                              <span>{t("参考的学习主题")}</span>
                              {msg.memorySources.map(source => (
                                <button type="button" key={source.topic} onClick={() => onOpenMemorySource(source)}>
                                  {t("{0} · 第 {1} 页", { 0: source.topic, 1: source.page })}
                                </button>
                              ))}
                              <button
                                type="button"
                                className="ws-verify-check-btn"
                                disabled={currentPending || needsDraftImages || !ready || creditBlocked}
                                title={t("做一道小测确认掌握")}
                                onClick={() => {
                                  const topic = msg.memorySources?.[0]?.topic ?? t('当前概念');
                                  void onAsk(t('请围绕「{0}」给我出 1 道 20 秒无提示检验题，不要先给提示，等我回答后再判分。', { 0: topic }));
                                }}
                              >
                                <Sparkles size={12} aria-hidden="true" />
                                <span>{t("1 题验真")}</span>
                              </button>
                            </div>
                          )}
                        </>
                      ) : isEditingThis ? (
                        <div className="user-inline-editor">
                          <textarea
                            aria-label={t("编辑问题")}
                            autoFocus
                            rows={3}
                            value={editingMessage.text}
                            onChange={e => onEditingMessageChange(editingMessage ? { ...editingMessage, text: e.target.value } : null)}
                            onKeyDown={event => {
                              if (event.key === 'Escape') { event.preventDefault(); onEditingMessageChange(null); return; }
                              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); onSubmitInlineEdit(); }
                            }}
                          />
                          <div className="user-inline-editor-actions">
                            <button type="button" className="thread-action-pill" onClick={() => onEditingMessageChange(null)}>{t("取消")}</button>
                            <button type="button" className="thread-action-pill is-primary" disabled={!editingMessage.text.trim() || currentPending || !ready || creditBlocked} onClick={onSubmitInlineEdit}>{t("保存并重发")}</button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div>{msg.content}</div>
                          <div className="user-message-actions" aria-label={t("消息操作")}>
                            <button type="button" disabled={currentPending} title={t("重新编辑再发")} onClick={() => onStartInlineEdit(i, msg.content)}>
                              <PencilLine size={12.5} aria-hidden="true" /><span>{t("编辑")}</span>
                            </button>
                            {thread.messages[i + 1]?.role !== 'assistant' && (
                              <button type="button" disabled={currentPending || needsDraftImages || !ready || creditBlocked} title={t("重发此问题")} onClick={() => onRegenerateFromUserIndex(i)}>
                                <RotateCcw size={12.5} aria-hidden="true" /><span>{t("重发")}</span>
                              </button>
                            )}
                            <button type="button" title={isCopied ? t("已复制") : t("复制问题")} onClick={() => onCopyChatText(msgCopyKey, msg.content)}>
                              {isCopied ? <Check size={12.5} aria-hidden="true" /> : <Copy size={12.5} aria-hidden="true" />}<span>{isCopied ? t("已复制") : t("复制")}</span>
                            </button>
                          </div>
                        </>
                      )}
                    </m.div>
                  );
                })}

                <AnimatePresence initial={false}>
                  {currentPending && <PagewiseThinking key="pw-thinking" modelLabel={activeModelLabel} onStop={() => onStopAsk(active)} />}
                </AnimatePresence>

                {!currentPending && stoppedAsk && (
                  <div className="thread-stopped" role="status">
                    <span className="thread-stopped-label">{t("已暂停生成")}</span>
                    <div className="thread-stopped-actions">
                      <button type="button" className="thread-action-pill is-primary" disabled={needsDraftImages || !!materialPlanError || !ready || creditBlocked} onClick={() => { void onAsk(stoppedAsk.question, { replaceFromIndex: stoppedAsk.baseIndex, retryCitations: stoppedAsk.citations, reuseRequestId: stoppedAsk.requestId }); }}>
                        <RotateCcw size={12.5} aria-hidden="true" />{t("重新生成")}
                      </button>
                      <button type="button" className="thread-action-pill" onClick={() => { onBeginEditInComposer(active, stoppedAsk.question, stoppedAsk.baseIndex, stoppedAsk.citations); }}>
                        <PencilLine size={12.5} aria-hidden="true" />{t("编辑再发")}
                      </button>
                    </div>
                  </div>
                )}

                {threadError && (
                  <div className="thread-error" role="alert">
                    <span>{t(threadError)}</span>
                    <div className="thread-error-actions">
                      <button type="button" className="thread-action-pill is-primary" disabled={currentPending || needsDraftImages || !!materialPlanError || !ready || (creditBlocked && !(replayQuestion && failedAsk?.sent))} onClick={() => { if (failedAsk) void onAsk(question.trim() || failedAsk.question, { retryCitations: failedAsk.citations }); else void onAsk(question); }}>
                        {failedAsk && question.trim() && !replayQuestion ? t('发送修改后的问题') : t('重试原问题')}
                      </button>
                      <button type="button" className="thread-action-pill" onClick={() => { if (failedAsk) onBeginEditInComposer(active, failedAsk.question, failedAsk.baseIndex, failedAsk.citations); else questionInput.current?.focus(); }}>
                        {t("重新编辑问题")}
                      </button>
                    </div>
                  </div>
                )}

                {!!thread.refs?.length && (
                  <div className="references">
                    <span>{t("参考了你的课程记忆")}</span>
                    {thread.refs.map(id => {
                      const ref = threads.find(item => item.id === id);
                      return ref ? (
                        <button key={id} onClick={() => onOpenThread(ref)}>
                          <MarginIcon name="chat" size={13} />{t("第 ")}{ref.page}{t(" 页 · ")}{selectionLabel(ref).slice(0, 24)}<MarginIcon name="chevron" size={12} />
                        </button>
                      ) : <span key={id}>{t("历史讨论 {0}", { 0: id.slice(0, 8) })}</span>;
                    })}
                  </div>
                )}
                <div ref={bottom} />
              </div>

              {unseenReply && <button type="button" className="new-reply" onClick={onJumpToLatestReply}>{t("查看新回复")}</button>}

              {showQuickChipsStrip && (
                <div className="composer-quick-chips" role="group" aria-label={t("快捷学习指令")}>
                  <button type="button" title={t("梳理第 {page} 页核心概念", { page })} onClick={() => onDraftPageQuestion(false)}>
                    <BookOpen size={13} aria-hidden="true" /><span>{locale === 'en' ? 'Summarize this page' : '梳理本页要点'}</span>
                  </button>
                  <button type="button" title={t("根据第 {page} 页出题自测", { page })} onClick={() => onDraftPageQuestion(true)}>
                    <PencilLine size={13} aria-hidden="true" /><span>{locale === 'en' ? 'Quiz me on this page' : '本页出题自测'}</span>
                  </button>
                </div>
              )}

              <div className="composer-shell">
                <AnimatePresence initial={false}>
                  {matchedSlash.length > 0 && !currentPending && (
                    <m.div
                      key="composer-slash-menu"
                      className={`composer-slash-menu ${popoverSurfaceClass}`}
                      role="listbox"
                      aria-label={t("快捷指令")}
                      initial={reducedMotion ? false : { opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={popoverExit}
                      transition={resolveMotionTransition(SPRING_GENTLE, reducedMotion)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          onQuestionChange('');
                          questionInput.current?.focus();
                        }
                      }}
                    >
                      {matchedSlash.map((cmd, idx) => (
                        <button
                          key={cmd.id}
                          type="button"
                          role="option"
                          aria-selected={idx === slashIndex}
                          className={`composer-slash-item ${idx === slashIndex ? 'is-active' : ''}`}
                          onMouseDown={(e) => {
                            e.preventDefault();
                          }}
                          onClick={() => {
                            executeSlashCommand(cmd);
                          }}
                        >
                          <strong>{t(cmd.label)}</strong>
                          <span>{t(cmd.hint)}</span>
                          <code>{cmd.cmd}</code>
                        </button>
                      ))}
                    </m.div>
                  )}
                </AnimatePresence>

                <form className={`composer composer--v5 ${currentPending ? 'is-generating' : ''} ${composerEdit?.threadId === active ? 'is-editing' : ''}`} onSubmit={e => { e.preventDefault(); if (currentPending) { onStopAsk(active); return; } void onAsk(); }}>
                  {composerEdit?.threadId === active && (
                    <div className="composer-edit-bar" role="status">
                      <PencilLine size={12.5} aria-hidden="true" />
                      <span>{t("正在修改上一个问题")}</span>
                      <button type="button" onClick={onCancelComposerEdit}>{t("取消")}</button>
                    </div>
                  )}

                  {hasMaterialTray && (
                    <div className="citation-tools composer-materials composer-materials--tray">
                      {materialPlanError && (
                        <div className="material-summary" id="question-materials" role="status" aria-label={t("本轮材料")}>
                          <span className="material-error">{materialPlanError}</span>
                        </div>
                      )}
                      {(handPicked > 0 || citationNotice) && (
                        <div className="citation-list" aria-label={t("本次引用")}>
                          <CitationChips
                            items={manualItems}
                            disabled={currentPending}
                            notice={citationNotice}
                            onLocate={onLocateCitation}
                            onRemove={onRemoveMaterial}
                            onPreview={item => onPreviewImage({ src: item.image!, page: item.page })}
                          />
                        </div>
                      )}
                      {quote?.threadId === active && (
                        <button type="button" className="citation-followup" disabled={currentPending || handPicked >= MAX_MESSAGE_SOURCES} onClick={onAddAnswerQuote}>
                          {t("引用到追问")}
                        </button>
                      )}
                      {hasExcerpts && (
                        <button className="save-excerpt" type="button" title={t('保存所选文字和来源页码')} onClick={onSaveExcerpts}>
                          <NotebookPen size={13} />{t("保存所选文字")}
                        </button>
                      )}
                    </div>
                  )}

                  {readiness && (
                    <div className={`question-price ${readiness.quiet ? 'question-price--quiet' : 'question-price--alert'}`} id="question-price" role="status">
                      <strong>{readiness.message}</strong>
                      {readiness.action === 'model' && (
                        <button type="button" onClick={openProviderSettings}>{t("配置模型来源")}</button>
                      )}
                      {readiness.action === 'credits' && (
                        <>
                          <button type="button" onClick={() => onOpenMarginNotes(undefined, false)}>{t("去记笔记")}</button>
                          <button type="button" onClick={openProviderSettings}>{t("切换线路")}</button>
                        </>
                      )}
                      {readiness.action === 'reload' && (
                        <>
                          <button type="button" disabled={creditsLoading} onClick={onRefreshCredits}>{t("重新读取")}</button>
                          {creditsError.includes('登录') && <a href="/login">{t("登录")}</a>}
                        </>
                      )}
                    </div>
                  )}

                  <label className="sr-only" htmlFor="question">{t("向课件提问")}</label>
                  <textarea
                    ref={questionInput}
                    id="question"
                    aria-label={t("向课件提问")}
                    aria-describedby={hasMaterialTray ? 'question-materials' : undefined}
                    onPaste={event => {
                      const clipboard = event.clipboardData;
                      const files = Array.from(clipboard.files).filter(file => file.type.startsWith('image/'));
                      const images = files.length ? files : Array.from(clipboard.items)
                        .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
                        .flatMap(item => { const file = item.getAsFile(); return file ? [file] : []; });
                      if (!images.length) return;
                      event.preventDefault();
                      void onAddImageAttachments(images, true);
                    }}
                    onKeyDown={event => {
                      if (matchedSlash.length > 0 && !currentPending) {
                        if (event.key === 'ArrowDown') {
                          event.preventDefault();
                          setSlashIndex((i) => (i + 1) % matchedSlash.length);
                          return;
                        }
                        if (event.key === 'ArrowUp') {
                          event.preventDefault();
                          setSlashIndex((i) => (i - 1 + matchedSlash.length) % matchedSlash.length);
                          return;
                        }
                        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          executeSlashCommand(matchedSlash[slashIndex] ?? matchedSlash[0]);
                          return;
                        }
                        if (event.key === 'Escape') {
                          event.preventDefault();
                          onQuestionChange('');
                          return;
                        }
                      }
                      if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                        if (currentPending) {
                          event.preventDefault();
                          onStopAsk(active);
                          return;
                        }
                        if (!discussionOverlay) {
                          event.preventDefault();
                          event.stopPropagation();
                          event.currentTarget.blur();
                          return;
                        }
                      }
                      if (event.key !== 'Enter' || event.shiftKey || event.altKey ||
                        event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                      event.preventDefault();
                      if (currentPending) return;
                      const form = event.currentTarget.form;
                      const send = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
                      if (send && !send.disabled) form?.requestSubmit(send);
                    }}
                    value={question}
                    onChange={e => {
                      onQuestionChange(e.target.value);
                      setSlashIndex(0);
                    }}
                    placeholder={currentPending ? t("可先输入下一条追问，按 Esc 暂停…") : thread.messages.length ? t("继续追问…") : t("针对这一页提问…")}
                    rows={2}
                  />

                  <div className="composer-bottom-bar">
                    <div className="composer-capsule-anchor" ref={scopePopoverRef}>
                      <button
                        type="button"
                        className="composer-capsule"
                        aria-expanded={scopeOpen}
                        aria-label={locale === 'en' ? `Reference: page ${scopePageNumber}` : `参考：第 ${scopePageNumber} 页`}
                        onClick={() => {
                          setScopeOpen((open) => !open);
                          setVibeOpen(false);
                          setHistoryOpen(false);
                        }}
                      >
                        <BookOpen size={13} aria-hidden="true" />
                        <span>{locale === 'en' ? `Reference: page ${scopePageNumber}` : `参考：第 ${scopePageNumber} 页`}</span>
                        {handPicked > 0 && <small className="composer-capsule-badge">+{handPicked}</small>}
                        <ChevronDown size={12} aria-hidden="true" />
                      </button>

                      <AnimatePresence initial={false}>
                        {scopeOpen && (
                          <m.div
                            key="composer-scope-popover"
                            className={`composer-popover composer-scope-popover ${popoverSurfaceClass}`}
                            role="dialog"
                            aria-label={t("本轮参考范围")}
                            initial={reducedMotion ? false : { opacity: 0, y: 6, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={popoverExit}
                            transition={resolveMotionTransition(SPRING_GENTLE, reducedMotion)}
                          >
                            <div className="composer-popover-row">
                              <span className="composer-popover-label">{t("参考范围")}</span>
                              <span className="composer-popover-value">{automaticMaterials || t("第 {page} 页", { page: scopePageNumber })}</span>
                            </div>
                            {canToggleScopePage && (
                              effectiveScopePage && effectiveScopePage !== page ? (
                                <button type="button" className="composer-popover-action" onClick={() => { onSwitchDraftReferencePage(page, effectiveScopePage); setScopeOpen(false); }}>
                                  {t("切到当前第 {page} 页", { page })}
                                </button>
                              ) : savedOriginPage !== undefined && savedOriginPage !== page ? (
                                <button type="button" className="composer-popover-action" onClick={() => { onSwitchDraftReferencePage(savedOriginPage); setScopeOpen(false); }}>
                                  {t("切回原第 {page} 页", { page: savedOriginPage })}
                                </button>
                              ) : null
                            )}
                            <label className="composer-popover-action composer-popover-upload">
                              <Paperclip size={13} aria-hidden="true" />
                              <span>{t("添加图片附件")}</span>
                              <input
                                type="file"
                                multiple
                                accept="image/png,image/jpeg,image/webp"
                                disabled={currentPending}
                                onChange={event => {
                                  const files = Array.from(event.currentTarget.files ?? []);
                                  event.currentTarget.value = '';
                                  setScopeOpen(false);
                                  void onAddImageAttachments(files);
                                }}
                              />
                            </label>
                          </m.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <div className="composer-capsule-anchor" ref={vibePopoverRef}>
                      <button
                        type="button"
                        className="composer-capsule"
                        aria-expanded={vibeOpen}
                        aria-label={t("助教风格与模型：{0}", { 0: t(activeVibeMeta.label) })}
                        onClick={() => {
                          setVibeOpen((open) => !open);
                          setScopeOpen(false);
                          setHistoryOpen(false);
                        }}
                      >
                        <SlidersHorizontal size={12.5} aria-hidden="true" />
                        <span>{t("助教 · {0}", { 0: t(activeVibeMeta.label) })}</span>
                        <ChevronDown size={12} aria-hidden="true" />
                      </button>

                      <AnimatePresence initial={false}>
                        {vibeOpen && (
                          <m.div
                            key="composer-vibe-popover"
                            className={`composer-popover composer-vibe-popover ${popoverSurfaceClass}`}
                            role="dialog"
                            aria-label={t("助教风格与模型")}
                            initial={reducedMotion ? false : { opacity: 0, y: 6, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={popoverExit}
                            transition={resolveMotionTransition(SPRING_GENTLE, reducedMotion)}
                          >
                            <div className="composer-vibe-section">
                              <span className="composer-popover-label">{t("伴学风格")}</span>
                              <SpringLayoutGroup id={vibeGroupId}>
                                <div className="composer-vibe-segmented" role="group" aria-label={t("伴学风格选择")}>
                                  {TUTOR_VIBE_PRESETS.map((preset) => {
                                    const selected = vibe === preset.id;
                                    return (
                                      <button
                                        key={preset.id}
                                        type="button"
                                        className={`composer-vibe-option ${selected ? 'is-active' : ''}`}
                                        aria-pressed={selected}
                                        disabled={vibeSaving}
                                        title={`${t(preset.description)} (${preset.shortcut})`}
                                        onClick={() => void applyVibe(preset.id)}
                                      >
                                        {selected && <SpringPill layoutId={`${vibeGroupId}-pill`} className="composer-vibe-pill-bg" />}
                                        <span className="composer-vibe-option-text">{t(preset.label)}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </SpringLayoutGroup>
                              <small className="composer-vibe-desc">
                                {t(activeVibeMeta.description)} · {activeVibeMeta.shortcut}
                              </small>
                            </div>

                            <div className="composer-vibe-section composer-vibe-model">
                              <span className="composer-vibe-model-label">{locale === 'en' ? 'Model' : '模型'}</span>
                              {personal && personalModel ? (
                                <PersonalModelPicker
                                  profile={personal}
                                  model={personalModel}
                                  choose={onChoosePersonalModel}
                                  image={!!primaryImage || citations.some(c => !!c.image)}
                                />
                              ) : (
                                <TutorControls
                                  value={settings}
                                  onChange={onChangeSettings}
                                  availability={displayAvailability}
                                  onOpenModelSource={onOpenModelSource}
                                />
                              )}
                            </div>

                            <div className="composer-vibe-footer">
                              <button
                                type="button"
                                className="composer-source-pill"
                                data-source={personal ? 'personal' : 'site'}
                                onClick={() => {
                                  setVibeOpen(false);
                                  onOpenModelSource();
                                }}
                              >
                                <i className="composer-source-dot" aria-hidden="true" />
                                <span>{sourceLabel}</span>
                              </button>
                              {(creditSummary || priceLabel) && (
                                <span className="composer-vibe-credits">
                                  {[creditSummary, priceLabel ? t(priceLabel) : ''].filter(Boolean).join(' · ')}
                                </span>
                              )}
                            </div>
                          </m.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <div className="composer-actions">
                      {currentPending ? (
                        <button title={t("停止生成 (Esc)")} className="send-button is-stop" aria-label={t("停止生成")} type="button" onClick={() => onStopAsk(active)}>
                          <Square size={11} fill="currentColor" strokeWidth={0} aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          title={t("发送问题")}
                          className="send-button"
                          disabled={!canSendQuestion}
                          aria-label={t("发送问题")}
                          type="submit"
                        >
                          <MarginIcon name="send" size={17} />
                        </button>
                      )}
                    </div>
                  </div>
                </form>
              </div>
            </>
          )}
        </m.div>
      )}
      </AnimatePresence>
    </aside>
  </>;
}
