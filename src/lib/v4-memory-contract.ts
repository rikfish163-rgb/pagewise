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
  /** True only when the learner has study history AND nothing is due today (v5: never true for a fresh account). */
  allCaughtUp: boolean;
  urgentTopicsCount: number;
  estimatedMinutes: number;
  overallMasteryPct: number;
  pendingSignalsCount: number;
  /** v5: whether any study history exists (active topics or reviewed flashcards). Optional for pre-v5 payloads. */
  hasStudyHistory?: boolean;
  /** v5: count of flashcard review logs contributing to study history. */
  reviewedFlashcardsCount?: number;
};

export type MemoryInsightsResponse = {
  generatedAt: number;
  course?: string | null;
  summary: MemoryInsightsSummary;
  todayQueue: TodayReviewItem[];
  extraRecommended: TodayReviewItem[];
  pageHighlights: PageHighlightBadge[];
  /** v5: zero-pressure default budget in minutes. Never defaults to 25. */
  recommendedBudget?: AutoPilotBudgetMinutes;
};

/* ==================== v5 Auto-Pilot Flow & Lumen Contract (Phase-0 frozen) ==================== */

export type AutoPilotBudgetMinutes = 3 | 10 | 25;

/**
 * Lumen Ring semantic state. Exactly one per view; derived by `lib/lumen-state.ts`.
 * - empty_onboarding: zero documents -> the Ring is NOT rendered.
 * - loading: insights not yet available -> neutral moon ring, no arc, no number.
 * - needs_repair (warm) > due_retain (cool solid) > cold_start_probe (cool dashed) > all_caught_up (aurora, static).
 * - offline / error: insights request failed -> neutral ring + flat text.
 */
export type LumenState =
  | 'empty_onboarding'
  | 'loading'
  | 'needs_repair'
  | 'due_retain'
  | 'cold_start_probe'
  | 'all_caught_up'
  | 'offline';

export type AutoPilotStepKind = 'prereq_warmup' | 'repair_quiz' | 'retain_card' | 'cold_probe';

export type AutoPilotFlowStep = {
  /** Stable id: unique within one plan; used for frozenStepIds and session exclusion. */
  id: string;
  kind: AutoPilotStepKind;
  course: string;
  topicKey?: string;
  topic?: string;
  docId?: string;
  page?: number;
  cardId?: string;
  estimatedSeconds: number;
  /** One-line human reason (no BKT/FSRS jargon). */
  reason: string;
  sourceDeepLink?: string;
  /** For prereq_warmup: the downstream repair step it unlocks. */
  unlocksStepId?: string;
};

export type AutoPilotFlowPlan = {
  budgetMinutes: AutoPilotBudgetMinutes | 'all';
  courseScope: string | null;
  docIdScope: string | null;
  steps: AutoPilotFlowStep[];
  /** Ordered candidates used to backfill when a step is dismissed mid-flow. */
  overflowPool: AutoPilotFlowStep[];
  totalEstimatedSeconds: number;
  /** True when built without insights (offline / request failed). */
  offline: boolean;
};

/** Single launch contract for Ring / star-cluster / document badge entry points (fixes Codex Bug1/Bug3). */
export type FlowLaunchRequest = {
  course?: string | null;
  docId?: string | null;
  topicKeys?: string[];
  budgetMinutes?: AutoPilotBudgetMinutes | 'all';
  /** Hard cap on number of cards/steps, independent of minutes (fixes Codex Bug2). */
  cardLimit?: number;
  entryStepId?: string;
};

export type DrawerKind = 'memory' | 'review-list' | 'skill' | 'profile' | 'digest' | 'tools';

export type DrawerState = {
  kind: DrawerKind;
  payload?: Record<string, unknown>;
} | null;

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
  onLaunchFlow?: (req: FlowLaunchRequest) => void;
  focusActive?: boolean;
  todayStudySeconds?: number;
  onOpenDigest?: () => void;
  onOpenReviewList?: (course?: string | null) => void;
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
  cardLimit?: number | null;
  budgetMinutes?: AutoPilotBudgetMinutes | 'all';
  topicKeys?: readonly string[];
  onMasteryDelta?: (delta: TopicMasteryDelta) => void;
  onSessionComplete?: () => void;
};
