/**
 * Frozen Pagewise v4 cross-module memory, insights & workspace props contract.
 * Owned by Phase-0 (lead-eng); imported read-only by W1-W10 during parallel work.
 */
import type { LearnerErrorCategory } from './v3-contract.ts';

export type MemoryTaskKind = 'repair' | 'probe' | 'retain';
export type MemoryRecommendedAction = 'flashcard' | 'source' | 'drill';
export type MemoryFeedbackAction = 'dismiss_false_positive' | 'confirm_mastered' | 'snooze';
export type MemorySignalSourceKind =
  | 'qa'
  | 'flashcard'
  | 'highlight'
  | 'dwell'
  | 'exam'
  | 'drill'
  | 'feedback';
export type MemorySignalOutcome = 'positive' | 'negative' | 'partial' | 'friction' | 'neutral';
export type MemoryEdgeRelation = 'prerequisite' | 'contrast' | 'extends' | 'applies_to' | 'resolves';
export type MemoryBand = 'weak' | 'shaky' | 'solid' | 'mastered' | 'unverified';

export type TopicMasteryDelta = {
  topicKey: string;
  course?: string;
  prevMasteryPct: number;
  masteryPct: number;
  retrievabilityPct: number;
  band: MemoryBand;
  updatedAt?: number;
};

export type MemoryRootCauseHint = {
  topicKey: string;
  topic: string;
  reason: string;
  confidence: number;
  sourceDeepLink?: string;
};

export type TodayReviewActions = {
  drillPrompt: string;
  sourceDeepLink?: string;
  flashcardFilterKey?: string;
};

export type TodayReviewItem = {
  topicKey: string;
  topic: string;
  course: string;
  taskKind: MemoryTaskKind;
  urgencyScore: number;
  masteryPct: number;
  retrievabilityPct: number;
  confidence: number;
  band: MemoryBand;
  dominantErrorType?: LearnerErrorCategory;
  latestMisconception?: string;
  humanSummary: string;
  estimatedMinutes: number;
  recommendedAction: MemoryRecommendedAction;
  evidenceBadges: string[];
  rootCause?: MemoryRootCauseHint;
  actions: TodayReviewActions;
};

export type PageHighlightBadge = {
  docId: string;
  page: number;
  topicKey: string;
  topic: string;
  course: string;
  band: MemoryBand;
  retrievabilityPct: number;
  reasonShort: string;
  recommendedAction?: MemoryRecommendedAction;
};

export type MemoryInsightsSummary = {
  dueTodayCount: number;
  dueFlashcardsCount: number;
  allCaughtUp: boolean;
  urgentTopicsCount: number;
  estimatedMinutes: number;
  overallMasteryPct: number;
  pendingSignalsCount: number;
};

export type MemoryInsightsResponse = {
  generatedAt: number;
  course?: string | null;
  summary: MemoryInsightsSummary;
  todayQueue: TodayReviewItem[];
  extraRecommended: TodayReviewItem[];
  pageHighlights: PageHighlightBadge[];
};

export type MemoryFeedbackRequest = {
  course: string;
  topicKey: string;
  action: MemoryFeedbackAction;
  note?: string;
  snoozeDays?: number;
};

export type MemoryFeedbackResponse = {
  ok: true;
  delta: TopicMasteryDelta | null;
};

export type MemorySignalInput = {
  course: string;
  topicKey?: string;
  topic?: string;
  docId?: string;
  page?: number;
  threadId?: string;
  turnId?: string;
  sourceKind: MemorySignalSourceKind;
  outcome: MemorySignalOutcome;
  errorType?: LearnerErrorCategory;
  weight?: number;
  dedupeKey: string;
  payload?: Record<string, unknown>;
  occurredAt?: number;
};

export type UploadEntry = {
  tempId: string;
  realId?: string;
  name: string;
  course: string;
  kind: 'pdf' | 'pptx';
  status: 'uploading' | 'synced' | 'error';
  progress?: number;
  error?: string;
};

/* ==================== Frozen Optional Cross-Component Props ==================== */

export type StudyHomeV4Props = {
  insights?: MemoryInsightsResponse | null;
  onMemoryFeedback?: (req: MemoryFeedbackRequest) => Promise<void>;
  onStartTodayReview?: (budgetMinutes?: number) => void;
};

export type ReaderV4Props = {
  pageHighlights?: readonly PageHighlightBadge[];
  onOpenPageWeakness?: (badge: PageHighlightBadge) => void;
};

export type NoteGraphV4Props = {
  insights?: MemoryInsightsResponse | null;
  onPracticeCluster?: (topicKeys: string[]) => void;
};

export type FlashcardSessionV4Props = {
  budgetLimit?: number | null;
  onMasteryDelta?: (delta: TopicMasteryDelta) => void;
};
