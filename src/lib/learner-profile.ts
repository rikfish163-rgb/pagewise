import { stripSourceLinks } from './daily-digest.ts';
import { isQuickAskTemplate, lowInformationQuestion } from './workspace-model.ts';
import {
  estimateContractTokens,
  MAX_LEARNER_PROFILE_TOKENS,
  type LearnerCognitiveSlots,
  type LearnerInteractionSignal,
  type LearnerProfileState,
} from './v3-contract.ts';

export { MAX_LEARNER_PROFILE_TOKENS };
export type { LearnerProfileState, LearnerInteractionSignal, LearnerCognitiveSlots };
// Count ordinary recall and focus without inferring a teaching preference from them.
export type StudySignal = LearnerInteractionSignal | { kind: 'flashcard_good' | 'focus_completed' };
export const DEFAULT_LEARNER_SLOTS: LearnerCognitiveSlots = {
  rigorPreference: 56,
  proofVsIntuitionWeight: 50,
  stepGranularity: 'balanced',
  socraticTolerance: 48,
  crossCourseBlindSpots: [],
  noteFormattingStyle: 'structured_outline',
};

const clamp = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(value)));
const clean = (value: unknown, max = 90) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';

export function learnerProfileInstructionText(
  state: Pick<LearnerProfileState, 'slots' | 'directives' | 'summary'>,
): string {
  return [
    `Learner profile: ${state.summary}`,
    `rigor=${state.slots.rigorPreference}; intuition=${state.slots.proofVsIntuitionWeight}; steps=${state.slots.stepGranularity}; socratic=${state.slots.socraticTolerance}; notes=${state.slots.noteFormattingStyle}`,
    'Directives:',
    ...state.directives.map((item) => `- ${item}`),
    ...(state.slots.crossCourseBlindSpots.length
      ? ['Cross-course blind spots:', ...state.slots.crossCourseBlindSpots.map((item) => `- ${item}`)]
      : []),
  ].join('\n');
}

export function estimateProfileTokens(
  state: Pick<LearnerProfileState, 'slots' | 'directives' | 'summary'>,
): number {
  return estimateContractTokens(learnerProfileInstructionText(state));
}

export function createLearnerProfileState(owner: string, now = Date.now()): LearnerProfileState {
  const state: LearnerProfileState = {
    owner,
    slots: { ...DEFAULT_LEARNER_SLOTS, crossCourseBlindSpots: [] },
    directives: [],
    summary: '偏好仍在建立中，按清晰、可验证的步骤讲解。',
    tokenCount: 0,
    tokenBudget: MAX_LEARNER_PROFILE_TOKENS,
    interactionCount: 0,
    version: 1,
    updatedAt: now,
  };
  state.directives = generateDirectives(state.slots);
  state.tokenCount = estimateProfileTokens(state);
  return state;
}

function slotDirection(value: number, low: string, high: string): string {
  return value >= 68 ? high : value <= 35 ? low : '保持适度平衡';
}

export function generateDirectives(slots: LearnerCognitiveSlots): string[] {
  const directives = [
    `讲解严谨度${slotDirection(slots.rigorPreference, '以直觉切入', '先给定义、假设与证明')}`,
    `在符号推导与物理直觉之间${slotDirection(slots.proofVsIntuitionWeight, '优先符号推导', '优先图像、例子和直觉')}`,
    slots.stepGranularity === 'micro_steps'
      ? '把关键推导拆成更细的步骤，并在转折处解释原因'
      : slots.stepGranularity === 'compact'
        ? '先给短结论，再补最必要的依据'
        : '步骤详略适中，关键处补充依据',
    slots.socraticTolerance >= 65 ? '可先用追问引导，再给出完整答案' : '减少连续追问，必要时直接给出下一步',
    `笔记采用${({ structured_outline: '结构化提纲', cornell_qa: '康奈尔问答', formula_sheet: '公式清单', concise_bullets: '精炼要点' } as Record<string, string>)[slots.noteFormattingStyle]}格式`,
  ];
  return directives;
}

function normalizeSlots(slots: LearnerCognitiveSlots): LearnerCognitiveSlots {
  return {
    rigorPreference: clamp(slots.rigorPreference),
    proofVsIntuitionWeight: clamp(slots.proofVsIntuitionWeight),
    stepGranularity: ['compact', 'balanced', 'micro_steps'].includes(slots.stepGranularity)
      ? slots.stepGranularity
      : 'balanced',
    socraticTolerance: clamp(slots.socraticTolerance),
    crossCourseBlindSpots: [
      ...new Set(slots.crossCourseBlindSpots.map((item) => clean(item, 50)).filter(Boolean)),
    ].slice(0, 4),
    noteFormattingStyle: ['structured_outline', 'cornell_qa', 'formula_sheet', 'concise_bullets'].includes(
      slots.noteFormattingStyle,
    )
      ? slots.noteFormattingStyle
      : 'structured_outline',
  };
}

function updateEma(value: number, target: number, amount = 0.12): number {
  return clamp(value + (target - value) * amount);
}

function signalToTopic(signal: LearnerInteractionSignal): string | null {
  const raw = clean(stripSourceLinks(signal.topic ?? ''), 42)
    .replace(/^[*#>\-\s`]+|[*`]+$/g, '')
    .trim();
  if (raw && isQuickAskTemplate(raw)) return null;
  if (raw && !lowInformationQuestion(raw)) {
    if (/^(?:边界|范围|条件|boundary)$/i.test(raw)) return '适用条件与边界';
    if (/^(?:单位|量纲|units?)$/i.test(raw)) return '单位与量纲';
    if (/^(?:因果|机制|cause)$/i.test(raw)) return '因果方向';
    if (/^(?:符号|变量|定义|definition)$/i.test(raw)) return '符号与定义';
    return raw;
  }
  return signal.kind === 'followup_why' ? '推理步骤的依据' : '主动回忆';
}

function mergeBlindSpots(previous: string[], signals: StudySignal[]): string[] {
  const candidates = [...previous];
  for (const signal of signals) {
    if (signal.kind === 'flashcard_lapse' || signal.kind === 'followup_why') {
      const topic = signalToTopic(signal);
      if (topic) candidates.unshift(`${topic}需要再次辨析`);
    }
  }
  const out: string[] = [];
  for (const value of candidates) {
    const normalized = clean(value);
    if (
      !normalized ||
      out.some((item) => item === normalized || item.includes(normalized) || normalized.includes(item))
    )
      continue;
    out.push(normalized);
    if (out.length === 4) break;
  }
  return out;
}

function applySignal(slots: LearnerCognitiveSlots, signal: StudySignal): LearnerCognitiveSlots {
  const next = { ...slots, crossCourseBlindSpots: [...slots.crossCourseBlindSpots] };
  switch (signal.kind) {
    case 'followup_intuition':
      next.proofVsIntuitionWeight = updateEma(next.proofVsIntuitionWeight, 100, 0.16);
      break;
    case 'followup_rigor':
      next.rigorPreference = updateEma(next.rigorPreference, 100, 0.15);
      next.proofVsIntuitionWeight = updateEma(next.proofVsIntuitionWeight, 20, 0.08);
      break;
    case 'followup_why':
      next.rigorPreference = updateEma(next.rigorPreference, 78, 0.1);
      next.stepGranularity = next.stepGranularity === 'compact' ? 'balanced' : 'micro_steps';
      break;
    case 'figure_dwell':
      next.proofVsIntuitionWeight = updateEma(
        next.proofVsIntuitionWeight,
        75,
        Math.min(0.12, (signal.dwellSeconds ?? 20) / 250),
      );
      break;
    case 'note_edit':
      // Formula work and explicit proofs give stronger evidence for formal explanations.
      if (/[=∑∫]|证明|推导|\bproof\b/i.test(stripSourceLinks(signal.excerpt ?? ''))) {
        next.rigorPreference = updateEma(next.rigorPreference, 85, 0.08);
        next.proofVsIntuitionWeight = updateEma(next.proofVsIntuitionWeight, 20, 0.06);
      }
      if (signal.noteStyleHint) next.noteFormattingStyle = signal.noteStyleHint;
      break;
    case 'flashcard_lapse':
      next.rigorPreference = updateEma(next.rigorPreference, 68, 0.06);
      break;
    case 'flashcard_easy':
      next.socraticTolerance = updateEma(next.socraticTolerance, 65, 0.06);
      break;
    case 'socratic_accepted':
      next.socraticTolerance = updateEma(next.socraticTolerance, 82, 0.14);
      break;
    case 'socratic_skipped':
      next.socraticTolerance = updateEma(next.socraticTolerance, 22, 0.14);
      break;
  }
  return normalizeSlots(next);
}

function compactToBudget(state: LearnerProfileState): LearnerProfileState {
  const next = { ...state, slots: normalizeSlots(state.slots), directives: [...state.directives] };
  next.tokenCount = estimateProfileTokens(next);
  while (next.tokenCount > MAX_LEARNER_PROFILE_TOKENS && next.directives.length) {
    next.directives.pop();
    next.tokenCount = estimateProfileTokens(next);
  }
  while (next.tokenCount > MAX_LEARNER_PROFILE_TOKENS && next.slots.crossCourseBlindSpots.length) {
    next.slots.crossCourseBlindSpots.pop();
    next.tokenCount = estimateProfileTokens(next);
  }
  return next;
}

export function distillLearnerProfile(
  current: LearnerProfileState | null,
  signals: StudySignal | StudySignal[],
  now = Date.now(),
): LearnerProfileState {
  const base = current
    ? {
        ...current,
        slots: { ...current.slots, crossCourseBlindSpots: [...current.slots.crossCourseBlindSpots] },
        directives: [...current.directives],
      }
    : createLearnerProfileState('unknown', now);
  const list = Array.isArray(signals) ? signals : [signals];
  let slots = normalizeSlots(base.slots);
  for (const signal of list) slots = applySignal(slots, signal);
  const next: LearnerProfileState = {
    ...base,
    slots,
    interactionCount: base.interactionCount + list.length,
    version: base.version + 1,
    updatedAt: now,
    summary: `偏好${slots.stepGranularity === 'micro_steps' ? '微步骤' : slots.stepGranularity === 'compact' ? '紧凑' : '平衡'}讲解，${slots.proofVsIntuitionWeight >= 65 ? '重视直觉联系' : '重视形式推导'}。`,
    directives: generateDirectives(slots),
  };
  next.slots.crossCourseBlindSpots = mergeBlindSpots(base.slots.crossCourseBlindSpots, list);

  return compactToBudget(next);
}

export function applyLearnerProfileOverride(
  current: LearnerProfileState,
  patch: Partial<LearnerCognitiveSlots>,
  now = Date.now(),
): LearnerProfileState {
  const slots = normalizeSlots({
    ...current.slots,
    ...patch,
    crossCourseBlindSpots: patch.crossCourseBlindSpots ?? current.slots.crossCourseBlindSpots,
  });
  return compactToBudget({
    ...current,
    slots,
    directives: generateDirectives(slots),
    summary: `手动调整为${slots.stepGranularity === 'micro_steps' ? '微步骤' : slots.stepGranularity === 'compact' ? '紧凑' : '平衡'}讲解偏好。`,
    version: current.version + 1,
    updatedAt: now,
  });
}

export function resetLearnerProfile(owner: string, now = Date.now()): LearnerProfileState {
  return createLearnerProfileState(owner, now);
}
