import { stripSourceLinks } from './daily-digest.ts';
import type { NoteSynthesisStyle } from './note-synthesis.ts';
import { isQuickAskTemplate, lowInformationQuestion } from './workspace-model.ts';
import {
  estimateContractTokens,
  MAX_LEARNER_PROFILE_TOKENS,
  type LearnerCognitiveSlots,
  type LearnerErrorCategory,
  type LearnerInteractionSignal,
  type LearnerProfileState,
} from './v3-contract.ts';

export { MAX_LEARNER_PROFILE_TOKENS };
export type { LearnerProfileState, LearnerInteractionSignal, LearnerCognitiveSlots, LearnerErrorCategory };
// Count ordinary recall and focus without inferring a teaching preference from them.
export type StudySignal = LearnerInteractionSignal | { kind: 'flashcard_good' | 'focus_completed' };
export const DEFAULT_LEARNER_SLOTS: LearnerCognitiveSlots = {
  rigorPreference: 50,
  proofVsIntuitionWeight: 50,
  stepGranularity: 'balanced',
  socraticTolerance: 50,
  crossCourseBlindSpots: [],
  noteFormattingStyle: 'structured_outline',
};

export type UniversityTutorPreset = {
  id: string;
  label: string;
  labelEn: string;
  courses: string;
  coursesEn: string;
  patch: Pick<
    LearnerCognitiveSlots,
    'rigorPreference' | 'proofVsIntuitionWeight' | 'stepGranularity' | 'socraticTolerance' | 'customPreference'
  >;
};

/**
 * Built-in tutoring presets distilled from mainstream Chinese 985/211 university curricula:
 * STEM derivations, CS/Systems labs, Econ/Finance models, Medical/Humanities PBL,
 * 3-pass research paper reading, and finals sprint review.
 */
export const UNIVERSITY_TUTOR_PRESETS: readonly UniversityTutorPreset[] = [
  {
    id: 'stem_chalkboard',
    label: '理工·板书推导',
    labelEn: 'STEM · Stepwise Proof',
    courses: '高数 / 线代 / 概统 / 大物 / 信号',
    coursesEn: 'Calculus / Linear Algebra / Physics / Signals',
    patch: {
      rigorPreference: 84,
      proofVsIntuitionWeight: 38,
      stepGranularity: 'micro_steps',
      socraticTolerance: 42,
      customPreference: '按理工板书风格逐步推导，不跳过中间变形，标注每步定理、假设与边界条件，最后用小算例验算。',
    },
  },
  {
    id: 'cs_systems_lab',
    label: '计算机·算法与系统',
    labelEn: 'CS · Systems & Algo',
    courses: '数据结构 / OS / 计网 / 机器学习',
    coursesEn: 'DSA / OS / Networks / ML',
    patch: {
      rigorPreference: 72,
      proofVsIntuitionWeight: 56,
      stepGranularity: 'balanced',
      socraticTolerance: 50,
      customPreference: '结合状态转移、内存与并发不变量及复杂度分析讲解，顺带排查空输入、溢出和边界反例。',
    },
  },
  {
    id: 'econ_finance_model',
    label: '经管金融·模型案例',
    labelEn: 'Econ · Models & Cases',
    courses: '宏微观 / 计量 / 公司金融 / 运筹',
    coursesEn: 'Econ / Econometrics / Finance / OR',
    patch: {
      rigorPreference: 66,
      proofVsIntuitionWeight: 68,
      stepGranularity: 'balanced',
      socraticTolerance: 48,
      customPreference: '先讲清经济直觉与前提假设，再推一阶条件与核心模型，最后结合现实政策或市场案例对照辨析。',
    },
  },
  {
    id: 'med_humanities_pbl',
    label: '医学/文史·机制思辨',
    labelEn: 'Med & Hum · Mechanism',
    courses: '生理病理 / 临床PBL / 法学 / 文史哲',
    coursesEn: 'Medicine / Law / History / Philosophy',
    patch: {
      rigorPreference: 58,
      proofVsIntuitionWeight: 72,
      stepGranularity: 'balanced',
      socraticTolerance: 62,
      customPreference: '按机制因果链、鉴别对比表和原文证据组织讲解，结尾用简短主动回忆题帮助串联记忆。',
    },
  },
  {
    id: 'research_3pass',
    label: '科研精读·三遍拆论文',
    labelEn: 'Research · 3-Pass Paper',
    courses: '顶会论文 / 组会研讨 / 文献综述',
    coursesEn: 'Papers / Seminars / Literature Review',
    patch: {
      rigorPreference: 76,
      proofVsIntuitionWeight: 54,
      stepGranularity: 'compact',
      socraticTolerance: 55,
      customPreference: '按三遍读论文法拆解：先抓问题定义与核心贡献，再拆方法创新与关键公式，最后审视实验假设与局限。',
    },
  },
  {
    id: 'finals_sprint',
    label: '期末冲刺·高频考点',
    labelEn: 'Finals · Exam Sprint',
    courses: '考前突击 / 题型模板 / 真题复盘',
    coursesEn: 'Exam Prep / Question Patterns / Traps',
    patch: {
      rigorPreference: 52,
      proofVsIntuitionWeight: 62,
      stepGranularity: 'compact',
      socraticTolerance: 30,
      customPreference: '结论先行，直接提炼高频考点、题型触发信号、解题模板与易错陷阱，少寒暄多给避坑清单。',
    },
  },
];

export const NOTE_FORMAT_OPTIONS: ReadonlyArray<{
  value: LearnerCognitiveSlots['noteFormattingStyle'];
  synthesisStyle: NoteSynthesisStyle;
  label: string;
  labelEn: string;
}> = [
  { value: 'structured_outline', synthesisStyle: 'structured', label: '结构化精要', labelEn: 'Structured Essentials' },
  { value: 'formula_sheet', synthesisStyle: 'weakness_review', label: '错题与卡点复盘', labelEn: 'Weakness Review' },
  { value: 'cornell_qa', synthesisStyle: 'feynman', label: '费曼通俗讲解', labelEn: 'Feynman Plain Guide' },
  { value: 'concise_bullets', synthesisStyle: 'flashcards', label: '速记卡', labelEn: 'Flashcard Q&A' },
];

export function noteFormatToSynthesisStyle(
  format?: LearnerCognitiveSlots['noteFormattingStyle'] | null,
): NoteSynthesisStyle {
  return NOTE_FORMAT_OPTIONS.find((item) => item.value === format)?.synthesisStyle ?? 'structured';
}

const ERROR_TYPE_DIRECTIVE_HINTS: Record<LearnerErrorCategory, string> = {
  concept: '概念辨析处容易混淆，主动给出正反例与易混点对照表',
  derivation: '推导过程易跳步，关键变形处写明依据与中间步骤',
  boundary: '边界与成立条件易遗漏，明确标出等号、定义域与前提假设',
  application: '知识迁移到新题型时易卡壳，优先示范建模与拆题思路',
  recall: '公式与核心定义易遗忘，讲解时顺带提示记忆锚点与量纲校验',
};

const VALID_ERROR_CATEGORIES: readonly LearnerErrorCategory[] = [
  'concept',
  'derivation',
  'boundary',
  'application',
  'recall',
];

const clamp = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(value)));
const clean = (value: unknown, max = 90) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';

const PROMPT_PREFIX_RE =
  /^(?:请(?:帮我)?(?:对比辨析|对比|辨析|解释|说明|推导|总结|概括|归纳|梳理|分析|翻译)|对比辨析|帮我(?:对比|解释|总结|概括|梳理)|给我(?:概括|总结|讲讲|解释)|区分一下|请问|为什么|为啥|怎么推导|如何推导|why\s+(?:is|are|does|do|can)\s+|please\s+(?:explain|compare|summarize|derive)\s+)\s*[:：]?\s*/i;

/**
 * Strips conversational/quick-ask prefixes and rejects broken truncated English prose
 * so crossCourseBlindSpots only keeps clean, meaningful concept topics.
 */
export function sanitizeBlindSpotTopic(rawInput: string): string | null {
  let text = clean(stripSourceLinks(rawInput), 80)
    .replace(/^[*#>\-\s`「」"'“”]+|[*`"'“”？?!！。.\s]+$/g, '')
    .trim();
  if (!text) return null;

  // Iteratively strip known prompt prefixes (e.g. "请对比辨析：...")
  for (let i = 0; i < 2; i++) {
    const stripped = text.replace(PROMPT_PREFIX_RE, '').trim();
    if (stripped === text) break;
    text = stripped;
  }
  text = text.replace(/需要再次辨析$/, '').trim();
  if (text.length < 2) return null;
  if (isQuickAskTemplate(text) || lowInformationQuestion(text)) return null;

  // Reject raw English sentence fragments / truncated academic prose (e.g. "Recent RLVR work also allocates supe")
  const cjkCount = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latinWords = text.match(/[A-Za-z][A-Za-z0-9_-]*/g) ?? [];
  if (cjkCount < 2 && latinWords.length >= 4) {
    return null;
  }
  // Reject obvious mid-word truncation at the end of a long mixed string
  if (text.length >= 38 && /[A-Za-z]{2,}$/.test(text) && cjkCount < 4) {
    return null;
  }

  return text.slice(0, 42);
}

export function learnerProfileInstructionText(
  state: Pick<LearnerProfileState, 'slots' | 'directives' | 'summary'>,
): string {
  const customPref = clean(state.slots.customPreference, 200);
  return [
    `Learner profile: ${state.summary}`,
    `rigor=${state.slots.rigorPreference}; intuition=${state.slots.proofVsIntuitionWeight}; steps=${state.slots.stepGranularity}; socratic=${state.slots.socraticTolerance}; notes=${state.slots.noteFormattingStyle}`,
    ...(customPref ? [`Custom tutoring preference (highest priority): ${customPref}`] : []),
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

function slotDirection(value: number, low: string, high: string, middle='保持适度平衡'): string {
  return value >= 68 ? high : value <= 35 ? low : middle;
}

export function learnerStylePreview(slots: LearnerCognitiveSlots): string[] {
  return [
    slotDirection(slots.rigorPreference, '从直觉切入', '先列假设再证明', '解释关键依据'),
    slotDirection(slots.proofVsIntuitionWeight, '侧重符号推导', '多用图像和例子', '推导与举例并重'),
    slots.stepGranularity === 'micro_steps' ? '逐步展开' : slots.stepGranularity === 'compact' ? '先给短结论' : '详略适中',
    slots.socraticTolerance >= 65 ? '先提问再讲解' : '减少连续追问',
  ];
}

export function dominantLearnerErrors(
  counts?: Partial<Record<LearnerErrorCategory, number>>,
  limit = 2,
): LearnerErrorCategory[] {
  if (!counts) return [];
  return VALID_ERROR_CATEGORIES
    .map((key) => ({ key, count: Math.max(0, Math.floor(Number(counts[key] ?? 0))) }))
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((entry) => entry.key);
}

export function generateDirectives(slots: LearnerCognitiveSlots): string[] {
  const noteLabel =
    NOTE_FORMAT_OPTIONS.find((item) => item.value === slots.noteFormattingStyle)?.label ?? '结构化精要';
  const directives = [
    `讲解严谨度${slotDirection(slots.rigorPreference, '以直觉切入', '先给定义、假设与证明')}`,
    `在符号推导与物理直觉之间${slotDirection(slots.proofVsIntuitionWeight, '优先符号推导', '优先图像、例子和直觉')}`,
    slots.stepGranularity === 'micro_steps'
      ? '把关键推导拆成更细的步骤，并在转折处解释原因'
      : slots.stepGranularity === 'compact'
        ? '先给短结论，再补最必要的依据'
        : '步骤详略适中，关键处补充依据',
    slots.socraticTolerance >= 65 ? '可先用追问引导，再给出完整答案' : '减少连续追问，必要时直接给出下一步',
    `默认笔记采用「${noteLabel}」格式`,
  ];
  for (const err of dominantLearnerErrors(slots.errorTypeCounts, 2)) {
    directives.push(ERROR_TYPE_DIRECTIVE_HINTS[err]);
  }
  return directives;
}

function normalizeErrorTypeCounts(
  raw?: Partial<Record<LearnerErrorCategory, number>>,
): Partial<Record<LearnerErrorCategory, number>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Partial<Record<LearnerErrorCategory, number>> = {};
  let hasAny = false;
  for (const key of VALID_ERROR_CATEGORIES) {
    const n = Number(raw[key]);
    if (Number.isFinite(n) && n > 0) {
      out[key] = Math.min(999, Math.floor(n));
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

export function normalizeSlots(slots: LearnerCognitiveSlots): LearnerCognitiveSlots {
  const cleanedSpots: string[] = [];
  for (const rawItem of slots.crossCourseBlindSpots ?? []) {
    const raw = clean(rawItem, 60);
    if (!raw) continue;
    const hadSuffix = raw.endsWith('需要再次辨析');
    const topic = sanitizeBlindSpotTopic(raw);
    if (!topic) continue;
    const finalItem = hadSuffix ? `${topic}需要再次辨析` : topic;
    if (!cleanedSpots.includes(finalItem)) cleanedSpots.push(finalItem);
    if (cleanedSpots.length >= 4) break;
  }

  const customPreference = clean(slots.customPreference, 240);
  const tutoringPresetId = clean(slots.tutoringPresetId, 48);
  const errorTypeCounts = normalizeErrorTypeCounts(slots.errorTypeCounts);

  const normalized: LearnerCognitiveSlots = {
    rigorPreference: clamp(slots.rigorPreference),
    proofVsIntuitionWeight: clamp(slots.proofVsIntuitionWeight),
    stepGranularity: ['compact', 'balanced', 'micro_steps'].includes(slots.stepGranularity)
      ? slots.stepGranularity
      : 'balanced',
    socraticTolerance: clamp(slots.socraticTolerance),
    crossCourseBlindSpots: cleanedSpots,
    noteFormattingStyle: ['structured_outline', 'cornell_qa', 'formula_sheet', 'concise_bullets'].includes(
      slots.noteFormattingStyle,
    )
      ? slots.noteFormattingStyle
      : 'structured_outline',
  };
  if (customPreference) normalized.customPreference = customPreference;
  if (tutoringPresetId && UNIVERSITY_TUTOR_PRESETS.some((p) => p.id === tutoringPresetId)) {
    normalized.tutoringPresetId = tutoringPresetId;
  }
  if (errorTypeCounts) normalized.errorTypeCounts = errorTypeCounts;
  return normalized;
}

function updateEma(value: number, target: number, amount = 0.12): number {
  return clamp(value + (target - value) * amount);
}

function signalToTopic(signal: LearnerInteractionSignal): string | null {
  const raw = clean(stripSourceLinks(signal.topic ?? ''), 64);
  if (raw && isQuickAskTemplate(raw)) return null;
  const sanitized = raw ? sanitizeBlindSpotTopic(raw) : null;
  if (sanitized) {
    if (/^(?:边界|范围|条件|boundary)$/i.test(sanitized)) return '适用条件与边界';
    if (/^(?:单位|量纲|units?)$/i.test(sanitized)) return '单位与量纲';
    if (/^(?:因果|机制|cause)$/i.test(sanitized)) return '因果方向';
    if (/^(?:符号|变量|定义|definition)$/i.test(sanitized)) return '符号与定义';
    return sanitized;
  }
  // If a topic was explicitly supplied and rejected as noise/prose, do not fabricate a generic fallback.
  if (raw) return null;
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
    const hadSuffix = value.endsWith('需要再次辨析');
    const topic = sanitizeBlindSpotTopic(value);
    if (!topic) continue;
    const normalized = hadSuffix ? `${topic}需要再次辨析` : topic;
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
  const next: LearnerCognitiveSlots = {
    ...slots,
    crossCourseBlindSpots: [...slots.crossCourseBlindSpots],
    ...(slots.errorTypeCounts ? { errorTypeCounts: { ...slots.errorTypeCounts } } : {}),
  };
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
  if ('errorType' in signal && signal.errorType && VALID_ERROR_CATEGORIES.includes(signal.errorType)) {
    next.errorTypeCounts = {
      ...(next.errorTypeCounts ?? {}),
      [signal.errorType]: (next.errorTypeCounts?.[signal.errorType] ?? 0) + 1,
    };
  }
  return normalizeSlots(next);
}

export function compactToBudget(state: LearnerProfileState): LearnerProfileState {
  const next = { ...state, slots: normalizeSlots(state.slots), directives: [...state.directives] };
  next.tokenCount = estimateProfileTokens(next);
  while (next.tokenCount > MAX_LEARNER_PROFILE_TOKENS && next.slots.crossCourseBlindSpots.length) {
    next.slots.crossCourseBlindSpots.pop();
    next.tokenCount = estimateProfileTokens(next);
  }
  while (next.tokenCount > MAX_LEARNER_PROFILE_TOKENS && next.directives.length > 1) {
    next.directives.pop();
    next.tokenCount = estimateProfileTokens(next);
  }
  if (next.tokenCount > MAX_LEARNER_PROFILE_TOKENS && next.slots.customPreference) {
    next.slots.customPreference = next.slots.customPreference.slice(0, 100);
    next.tokenCount = estimateProfileTokens(next);
  }
  while (next.tokenCount > MAX_LEARNER_PROFILE_TOKENS && next.directives.length) {
    next.directives.pop();
    next.tokenCount = estimateProfileTokens(next);
  }
  if (next.tokenCount > MAX_LEARNER_PROFILE_TOKENS) throw new RangeError('Learner profile exceeds budget');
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
  const presetLabel = slots.tutoringPresetId
    ? UNIVERSITY_TUTOR_PRESETS.find((p) => p.id === slots.tutoringPresetId)?.label
    : undefined;
  const next: LearnerProfileState = {
    ...base,
    slots,
    interactionCount: base.interactionCount + list.length,
    version: base.version + 1,
    updatedAt: now,
    summary: presetLabel
      ? `采用「${presetLabel}」偏好，${slots.stepGranularity === 'micro_steps' ? '微步骤' : slots.stepGranularity === 'compact' ? '紧凑' : '平衡'}讲解。`
      : `偏好${slots.stepGranularity === 'micro_steps' ? '微步骤' : slots.stepGranularity === 'compact' ? '紧凑' : '平衡'}讲解，${slotDirection(slots.proofVsIntuitionWeight, '重视形式推导', '重视直觉联系', '推导与举例并重')}。`,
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
  const merged: LearnerCognitiveSlots = {
    ...current.slots,
    ...patch,
    crossCourseBlindSpots: patch.crossCourseBlindSpots ?? current.slots.crossCourseBlindSpots,
  };
  if ('customPreference' in patch && !patch.customPreference?.trim()) {
    delete merged.customPreference;
  }
  if ('tutoringPresetId' in patch && !patch.tutoringPresetId?.trim()) {
    delete merged.tutoringPresetId;
  }
  const slots = normalizeSlots(merged);
  const presetLabel = slots.tutoringPresetId
    ? UNIVERSITY_TUTOR_PRESETS.find((p) => p.id === slots.tutoringPresetId)?.label
    : undefined;
  return compactToBudget({
    ...current,
    slots,
    directives: generateDirectives(slots),
    summary: presetLabel
      ? `已选用「${presetLabel}」模板，按${slots.stepGranularity === 'micro_steps' ? '微步骤' : slots.stepGranularity === 'compact' ? '紧凑' : '平衡'}节奏讲解。`
      : `手动调整为${slots.stepGranularity === 'micro_steps' ? '微步骤' : slots.stepGranularity === 'compact' ? '紧凑' : '平衡'}讲解偏好。`,
    version: current.version + 1,
    updatedAt: now,
  });
}

export function resetLearnerProfile(owner: string, now = Date.now()): LearnerProfileState {
  return createLearnerProfileState(owner, now);
}
