/**
 * Frozen Pagewise v3 cross-module TypeScript contract.
 * Owned by Level 1 Orchestrator; imported by all 4 Astra worktrees.
 */

export const MAX_SKILL_RULE_TOKENS = 420;
export const MAX_LEARNER_PROFILE_TOKENS = 480;
export const EBBINGHAUS_MILESTONE_DAYS = [1, 2, 4, 7, 15, 30] as const;

export type StudyDeepLinkTarget = {
  docId: string;
  page: number;
  threadId?: string;
  highlightId?: string;
  label?: string;
};

export function buildStudyDeepLink(target: StudyDeepLinkTarget, origin = ''): string {
  const params = new URLSearchParams();
  params.set('document', target.docId);
  params.set('page', String(Math.max(1, Math.floor(target.page))));
  if (target.threadId) params.set('thread', target.threadId);
  if (target.highlightId) params.set('highlight', target.highlightId);
  const path = `/?${params.toString()}#reader`;
  return origin ? `${origin.replace(/\/+$/, '')}${path}` : path;
}

/** Deterministic cross-language token estimator used by both Skill and Profile budget guards. */
export function estimateContractTokens(text: string): number {
  const normalized = text.trim();
  if (!normalized) return 0;
  let cjk = 0;
  let latinWords = 0;
  let inLatin = false;
  let punct = 0;
  for (const ch of normalized) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x4e00 && code <= 0x9fff)
      || (code >= 0x3400 && code <= 0x4dbf)
      || (code >= 0x3000 && code <= 0x303f)
      || (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1;
      inLatin = false;
    } else if (/[A-Za-z0-9_']/.test(ch)) {
      if (!inLatin) {
        latinWords += 1;
        inLatin = true;
      }
    } else {
      inLatin = false;
      if (!/\s/.test(ch)) punct += 1;
    }
  }
  return Math.ceil(cjk * 1.15 + latinWords * 1.3 + punct * 0.45);
}

/* ==================== Module 1: E2EE Vault & Gateway ==================== */

export type E2EEVaultEnvelope = {
  version: 1;
  kdf: 'PBKDF2-SHA256';
  kdfIterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
  keyCheck?: string;
  revision: string;
  updatedAt: number;
};

export type GatewayHealthResult = {
  profileId: string;
  protocol: 'chat' | 'responses' | 'anthropic' | 'gemini';
  model: string;
  ok: boolean;
  ttftMs: number | null;
  totalMs: number;
  statusCode?: number;
  circuitState: 'closed' | 'open' | 'half_open';
  message: string;
  checkedAt: number;
};

/* ==================== Module 2: Decoupled Course Skills & Learner Profile ==================== */

export type DisciplineFamily =
  | 'stem_derivation'
  | 'cs_systems'
  | 'circuits_hardware'
  | 'humanities_medical'
  | 'general_academic';

export type SkillMistakeRule = {
  id: string;
  pattern: string;
  heuristic: string;
  weight: number;
  hits: number;
  updatedAt: number;
};

export type CourseSkillState = {
  course: string;
  skillId: string;
  discipline: DisciplineFamily;
  title: string;
  description: string;
  baseDirectives: string[];
  rules: SkillMistakeRule[];
  tokenCount: number;
  tokenBudget: number;
  positiveSignals: number;
  negativeSignals: number;
  version: number;
  autoRecommended: boolean;
  updatedAt: number;
};

export type LearnerErrorCategory = 'concept' | 'derivation' | 'boundary' | 'application' | 'recall';

export type LearnerCognitiveSlots = {
  /** 0 = intuition-first, 100 = formal proof rigor */
  rigorPreference: number;
  /** 0 = pure symbolic proof, 100 = physical/geometric intuition */
  proofVsIntuitionWeight: number;
  /** 'compact' | 'balanced' | 'micro_steps' */
  stepGranularity: 'compact' | 'balanced' | 'micro_steps';
  /** 0 = direct answers, 100 = high Socratic questioning tolerance */
  socraticTolerance: number;
  /** Max 4 concise cross-course recurring blind spots */
  crossCourseBlindSpots: string[];
  /** 'structured_outline' | 'cornell_qa' | 'formula_sheet' | 'concise_bullets' */
  noteFormattingStyle: 'structured_outline' | 'cornell_qa' | 'formula_sheet' | 'concise_bullets';
  /** Optional free-text tutoring preference written by the learner */
  customPreference?: string;
  /** Optional built-in 985/211 university tutoring preset identifier */
  tutoringPresetId?: string;
  /** Cross-course cognitive error fingerprint counts */
  errorTypeCounts?: Partial<Record<LearnerErrorCategory, number>>;
};

export type LearnerProfileState = {
  owner: string;
  slots: LearnerCognitiveSlots;
  directives: string[];
  summary: string;
  tokenCount: number;
  tokenBudget: number;
  interactionCount: number;
  version: number;
  updatedAt: number;
};

export type LearnerInteractionSignal = {
  kind:
    | 'followup_why'
    | 'followup_intuition'
    | 'followup_rigor'
    | 'figure_dwell'
    | 'note_edit'
    | 'flashcard_lapse'
    | 'flashcard_easy'
    | 'socratic_accepted'
    | 'socratic_skipped';
  course?: string;
  topic?: string;
  excerpt?: string;
  dwellSeconds?: number;
  noteStyleHint?: LearnerCognitiveSlots['noteFormattingStyle'];
  errorType?: LearnerErrorCategory;
  timestamp?: number;
};

/* ==================== Module 3: Academic & External Sync MCP ==================== */

export type AcademicMcpToolName =
  | 'course_graph_provenance_query'
  | 'course_graph_provenance_link'
  | 'formula_verifier_check'
  | 'exam_diagnostic_generate'
  | 'exam_diagnostic_grade'
  | 'obsidian_bidirectional_sync'
  | 'notion_bidirectional_sync';

export type McpInvocationResult<T = unknown> = {
  tool: AcademicMcpToolName;
  ok: boolean;
  durationMs: number;
  data?: T;
  error?: string;
};

/* ==================== Module 4: Study Suite (FSRS x Ebbinghaus, Focus, Digest) ==================== */

export type HybridFlashcardRating = 'again' | 'hard' | 'good' | 'easy';

export type HybridCardSchedule = {
  cardId: string;
  course: string;
  docId?: string;
  threadId?: string;
  noteId?: string;
  page?: number;
  front?: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  ebbinghausStep: number;
  forgettingRisk: number;
  ease: number;
  reps: number;
  lapses: number;
  streak: number;
  lastRating?: HybridFlashcardRating;
  lastReviewedAt?: number;
  nextReviewAt: number;
  updatedAt: number;
};

export type FocusModeKind = 'pomodoro' | 'countup';
export type FocusActivityKind =
  | 'page_turn'
  | 'scroll'
  | 'selection'
  | 'ask'
  | 'note_edit'
  | 'flashcard_flip'
  | 'highlight';

export type FocusSessionState = {
  id: string;
  course: string;
  docId?: string;
  mode: FocusModeKind;
  targetMinutes: number;
  activeSeconds: number;
  afkPausedSeconds: number;
  activityEvents: number;
  pagesVisited: number[];
  status: 'active' | 'paused_afk' | 'paused_manual' | 'completed';
  startedAt: number;
  lastActivityAt: number;
  endedAt?: number;
};

export type DailyDigestItem = {
  id: string;
  title: string;
  detail: string;
  course: string;
  page?: number;
  deepLink: string;
};

export type DailyDigestPayload = {
  digestDate: string;
  generatedAt: number;
  pagesReadCount: number;
  validFocusMinutes: number;
  afkPausedMinutes: number;
  conqueredWeakSpots: DailyDigestItem[];
  newTraceableNotes: DailyDigestItem[];
  newFlashcardsCount: number;
  tomorrowDueQueue: DailyDigestItem[];
  subject: string;
  htmlBody: string;
  deepLinkCount: number;
};

export type DevClockState = {
  enabled: boolean;
  realNow: number;
  offsetMs: number;
  logicalNow: number;
  logicalIso: string;
};
