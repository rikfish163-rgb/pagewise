import {
  estimateContractTokens,
  MAX_SKILL_RULE_TOKENS,
  type CourseSkillState,
  type DisciplineFamily,
  type SkillMistakeRule,
} from './v3-contract.ts';
import { isQuickAskTemplate } from './workspace-model.ts';

export type CourseSkillId =
  | 'stem_first_principles'
  | 'stem_waveform_counterexample'
  | 'cs_systems_trace'
  | 'circuits_hardware_analysis'
  | 'econ_mgmt_modeling'
  | 'humanities_medical_recall'
  | 'research_paper_reading'
  | 'exam_cram_distiller';

export type CourseSkillFeedback = {
  signal: 'helpful' | 'unhelpful' | 'reask' | 'note_adopted' | 'mistake_recorded';
  pattern?: string;
  excerpt?: string;
  ruleId?: string;
};

export type CourseSkillRecommendation = {
  skillId: CourseSkillId;
  discipline: DisciplineFamily;
  title: string;
  confidence: number;
  rationale: string;
  scores: Array<{ skillId: CourseSkillId; score: number }>;
};

type SkillTemplate = Pick<CourseSkillState, 'discipline' | 'title' | 'description' | 'baseDirectives'> & {
  skillId: CourseSkillId;
  keywords: string[];
  markers: string[];
};

const TEMPLATES: Record<CourseSkillId, SkillTemplate> = {
  stem_first_principles: {
    skillId: 'stem_first_principles',
    discipline: 'stem_derivation',
    title: '数理与工科推导',
    description: '从定义、假设、量纲和边界条件逐步推导，覆盖高数、线代、物理、信号、电路与工科基础。',
    baseDirectives: [
      '先写定义与已知量，再说明每一步变形的依据。',
      '检查量纲、适用条件、初始条件和极限行为。',
      '同时给出几何或物理直觉，最后用一个反算例验证。',
    ],
    keywords: [
      '微积分',
      '高等数学',
      '高数',
      '数学分析',
      '线性代数',
      '线代',
      '概率论',
      '数理统计',
      '复变函数',
      '微分方程',
      '大学物理',
      '物理',
      '力学',
      '理论力学',
      '材料力学',
      '流体力学',
      '量子力学',
      '热力学',
      '统计物理',
      '电动力学',
      '电磁学',
      '光学',
      '核物理',
      '聚变',
      '核聚变',
      '等离子体',
      '托卡马克',
      '核工程',
      '化学',
      '无机化学',
      '有机化学',
      '物理化学',
      '材料科学',
      '自动控制',
      '控制原理',
      '机器学习',
      '梯度',
      '积分',
      '导数',
      '矩阵',
      '特征值',
      '信号与系统',
      '傅里叶',
      '拉普拉斯',
      '采样',
      '混叠',
      '奈奎斯特',
      '频谱',
      '波形',
      '收敛域',
      '稳定性',
      '带宽',
      '离散时间',
      '电路',
      '电阻',
      '电容',
      '电感',
      'KCL',
      'KVL',
      '戴维南',
      '诺顿',
      '小信号',
      '放大器',
      '时序',
      '传播延迟',
      '晶体管',
      '公式',
      '定理',
      'derive',
      'gradient',
      'matrix',
      'calculus',
      'linear algebra',
      'machine learning',
      'physics',
      'quantum',
      'fusion',
      'plasma',
      'tokamak',
      'thermodynamics',
      'mechanics',
      'optics',
      'chemistry',
      'probability',
      'statistics',
      'aliasing',
      'nyquist',
      'convergence',
      'spectrum',
      'circuit',
    ],
    markers: ['∫', '∑', '∂', '∇', 'λ', '∏', '∞', 'Ω', '聚变', '等离子体', '量子', '热力学', '方程', '采样定理', '频谱', '波形', 'Hz', 'f_s', 'f_max', 'VCC', 'GND', 'Vin', 'Vout', 'v_out', 'v_in', 'I=', 'R=', 'C=', 'L='],
  },
  stem_waveform_counterexample: {
    skillId: 'stem_waveform_counterexample',
    discipline: 'stem_derivation',
    title: '波形、频谱与边界辨析',
    description: '围绕采样、混叠、收敛域和稳定性，比较波形、频谱、边界与反例，避免只背结论。',
    baseDirectives: [
      '先画时域与频域对象，标出采样频率、带宽和边界。',
      '分别检查严格不等式、等号和欠采样时会发生什么。',
      '给出一个最小数值反例，并说明结论成立所需假设。',
    ],
    keywords: [
      '采样',
      '混叠',
      '奈奎斯特',
      '频谱',
      '波形',
      '收敛域',
      '稳定性',
      '带宽',
      '离散时间',
      'aliasing',
      'nyquist',
      'convergence',
      'spectrum',
    ],
    markers: ['采样定理', 'sin(', 'cos(', '频谱', '波形', 'Hz', 'f_s', 'f_max'],
  },
  cs_systems_trace: {
    skillId: 'cs_systems_trace',
    discipline: 'cs_systems',
    title: '算法与系统逐步推演',
    description: '逐状态追踪算法、内存和并发不变量，覆盖复杂度、边界输入、溢出与竞态。',
    baseDirectives: [
      '先列状态、循环不变量和每次迭代的变化。',
      '分别计算时间、空间复杂度，并检查空、负数、重复和溢出输入。',
      '并发题标出共享状态、锁顺序、可见性和线性化点。',
    ],
    keywords: [
      '计算机系统',
      '操作系统',
      '计算机网络',
      '计网',
      '编译原理',
      '数据库',
      '软件工程',
      '分布式系统',
      '人工智能',
      '深度学习',
      '强化学习',
      '大模型',
      '神经网络',
      'data structures',
      'operating systems',
      'computer networks',
      'database',
      'compiler',
      'distributed',
      'deep learning',
      'reinforcement learning',
      'llm',
      'transformer',
      'memory',
      'concurrency',
      '算法',
      '数据结构',
      '复杂度',
      '并发',
      '线程',
      '内存',
      '锁',
      '递归',
      '堆',
      '栈',
      '溢出',
      '竞态',
      'algorithm',
      'complexity',
      'mutex',
      'thread',
      'race',
    ],
    markers: ['{', '}', '=>', 'while', 'for (', 'nullptr', 'O(', 'mutex', 'volatile'],
  },
  circuits_hardware_analysis: {
    skillId: 'circuits_hardware_analysis',
    discipline: 'circuits_hardware',
    title: '电路与硬件模型分析',
    description: '用 KVL/KCL、戴维南等效、小信号模型和时序约束解释电路与数字硬件行为。',
    baseDirectives: [
      '先画节点与参考方向，明确 KCL/KVL、电源极性和单位。',
      '区分直流工作点、小信号增益、负载和频率响应。',
      '数字时序同时检查 setup、hold、传播延迟与最坏情况。',
    ],
    keywords: [
      '电路',
      '电阻',
      '电容',
      '电感',
      'KCL',
      'KVL',
      '戴维南',
      '诺顿',
      '小信号',
      '放大器',
      '时序',
      'setup',
      'hold',
      '传播延迟',
      '晶体管',
      'circuit',
    ],
    markers: ['Ω', 'VCC', 'GND', 'Vin', 'Vout', 'v_out', 'v_in', 'I=', 'R=', 'C=', 'L=', '⊕'],
  },
  econ_mgmt_modeling: {
    skillId: 'econ_mgmt_modeling',
    discipline: 'general_academic',
    title: '经管金融·模型与案例',
    description: '先阐明经济直觉与前提假设，再推导一阶条件与计量/估值模型，结合政策和市场案例对比辨析。',
    baseDirectives: [
      '先说清经济含义与模型假设，再推导均衡或最优化一阶条件。',
      '区分内生性、因果识别与相关性，指明模型在现实中的失效边界。',
      '用真实市场、财报或政策案例对照核心结论，避免死背曲线。',
    ],
    keywords: [
      '宏观经济',
      '微观经济',
      '经济学',
      '计量经济',
      '公司金融',
      '金融学',
      '金融工程',
      '货币银行',
      '证券投资',
      '国际金融',
      '财务管理',
      '会计学',
      '管理学',
      '运筹学',
      '市场营销',
      '博弈论',
      '纳什均衡',
      '效用函数',
      '边际效用',
      '供需均衡',
      '资产定价',
      'CAPM',
      'NPV',
      'OLS',
      '回归分析',
      '内生性',
      'economics',
      'econometrics',
      'microeconomics',
      'macroeconomics',
      'corporate finance',
      'accounting',
      'finance',
    ],
    markers: ['均衡', '边际', '弹性', '折现', '内生性', 'NPV', 'CAPM', 'OLS'],
  },
  humanities_medical_recall: {
    skillId: 'humanities_medical_recall',
    discipline: 'humanities_medical',
    title: '概念关联与主动回忆',
    description: '把概念放入机制因果、鉴别诊断或论证网络，用主动回忆和考纲对照建立可迁移结构。',
    baseDirectives: [
      '先用自己的话定义，再连接原因、表现、证据和反例。',
      '医学内容按机制、鉴别诊断、检查和处理优先级组织。',
      '人文内容区分原文证据、作者立场、历史语境和可争议解释。',
    ],
    keywords: [
      '医学',
      '临床',
      '病理',
      '诊断',
      '鉴别',
      '症状',
      '药理',
      '解剖',
      '生理',
      '免疫',
      '生物',
      '分子生物',
      '神经科学',
      '心理学',
      '法学',
      '刑法',
      '民法',
      '宪法',
      '行政法',
      '法理',
      '历史',
      '哲学',
      '文学',
      '社会学',
      '政治学',
      '传播学',
      '新闻学',
      '教育学',
      '语言学',
      '论证',
      '语境',
      '考纲',
      'diagnosis',
      'mechanism',
      'biology',
      'medicine',
      'psychology',
      'jurisprudence',
      'philosophy',
      'sociology',
    ],
    markers: ['鉴别诊断', '病因', '证据', '原文', '作者', '症状'],
  },
  research_paper_reading: {
    skillId: 'research_paper_reading',
    discipline: 'general_academic',
    title: '科研精读·三遍拆论文',
    description: '按三遍读论文法拆解顶会论文与文献综述：提炼研究问题、核心创新、实验消融与方法局限性。',
    baseDirectives: [
      '先概括论文要解决的痛点、核心假设与相对前人的关键增量。',
      '精读方法部分时对齐公式、算法流程与图表结论，拆清每个模块作用。',
      '批判性审视消融实验、评估基准与失效边界，提出可延展的思考问题。',
    ],
    keywords: [
      'abstract',
      'ablation',
      'benchmark',
      'baseline',
      'methodology',
      'related work',
      'preprint',
      'arxiv',
      'paper',
      'rlvr',
      'ieee',
      'acm',
      'springer',
      'nature',
      'science',
      'experiment',
      'evaluation',
      '消融实验',
      '论文',
      '论文精读',
      '文献综述',
      '研究贡献',
      '实验设置',
      '顶会',
    ],
    markers: ['Abstract', 'Ablation', 'Table 1', 'Figure 1', 'arXiv', '消融实验'],
  },
  exam_cram_distiller: {
    skillId: 'exam_cram_distiller',
    discipline: 'general_academic',
    title: '考前重点与易错梳理',
    description: '把章节压缩成可复习的考点、触发条件、易错对比和最小自测题，保持依据可追溯。',
    baseDirectives: [
      '每个考点只保留定义、触发条件、一个例子和一个易错点。',
      '把相近概念做成两列表格，突出判别信号和边界条件。',
      '结尾给出由易到难的短题，并要求先回忆再查看答案。',
    ],
    keywords: [
      '考试',
      '考前',
      '复习',
      '重点',
      '高频',
      '易错',
      '冲刺',
      '期末',
      '考纲',
      '题型',
      'summary',
      'exam',
      'review',
      'cram',
    ],
    markers: ['重点', '易错', '高频', '考纲', '题型'],
  },
};

export { MAX_SKILL_RULE_TOKENS };
export type { CourseSkillState };
export const GENERAL_TUTOR_DIRECTIVES = [
  '先用一句话说明核心概念，再列出适用条件。',
  '用一个具体例子演示步骤，指出最容易混淆的地方。',
  '最后给一道简短自测题，让我检查自己的理解。',
] as const;
export const COURSE_SKILL_TEMPLATES = TEMPLATES;
export const COURSE_SKILL_IDS = Object.keys(TEMPLATES) as CourseSkillId[];

/**
 * Six universal Chinese university curriculum categories presented in the course tutoring picker.
 * Narrower legacy templates remain in COURSE_SKILL_TEMPLATES for backward compatibility.
 */
export const PRIMARY_COURSE_SKILL_IDS: readonly CourseSkillId[] = [
  'stem_first_principles',
  'cs_systems_trace',
  'econ_mgmt_modeling',
  'humanities_medical_recall',
  'research_paper_reading',
  'exam_cram_distiller',
];

export function mapSkillToPrimaryCategory(skillId: CourseSkillId): CourseSkillId {
  if (skillId === 'stem_waveform_counterexample' || skillId === 'circuits_hardware_analysis') {
    return 'stem_first_principles';
  }
  return skillId;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const clean = (value: unknown, max = 180) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';

export function skillInstructionText(
  state: Pick<CourseSkillState, 'title' | 'description' | 'baseDirectives' | 'rules'>,
): string {
  const directives = state.baseDirectives.map((item) => `- ${item}`).join('\n');
  const rules = state.rules.map((rule) => `- ${rule.pattern}: ${rule.heuristic}`).join('\n');
  return `Course skill: ${state.title}\n${state.description}\nDirectives:\n${directives}${rules ? `\nMistake rules:\n${rules}` : ''}`;
}

export function calculateCourseSkillTokenCount(
  state: Pick<CourseSkillState, 'title' | 'description' | 'baseDirectives' | 'rules'>,
): number {
  return estimateContractTokens(skillInstructionText(state));
}

export function createCourseSkillState(
  course: string,
  skillId: CourseSkillId,
  now = Date.now(),
  autoRecommended = false,
): CourseSkillState {
  const template = TEMPLATES[skillId];
  const state: CourseSkillState = {
    course: course.trim(),
    skillId,
    discipline: template.discipline,
    title: template.title,
    description: template.description,
    baseDirectives: [...template.baseDirectives],
    rules: [],
    tokenCount: 0,
    tokenBudget: MAX_SKILL_RULE_TOKENS,
    positiveSignals: 0,
    negativeSignals: 0,
    version: 1,
    autoRecommended,
    updatedAt: now,
  };
  state.tokenCount = calculateCourseSkillTokenCount(state);
  if (state.tokenCount > MAX_SKILL_RULE_TOKENS) throw new RangeError('Skill template exceeds budget');
  return state;
}

function normalizeRule(rule: Partial<SkillMistakeRule>, now: number, fallbackId: string): SkillMistakeRule {
  return {
    id: clean(rule.id, 80) || fallbackId,
    pattern: clean(rule.pattern, 80) || '重复错误',
    heuristic: clean(rule.heuristic, 220) || '先检查定义、边界条件和反例。',
    weight: clamp(Number.isFinite(rule.weight) ? Number(rule.weight) : 50, 1, 100),
    hits: Math.max(0, Math.floor(Number.isFinite(rule.hits) ? Number(rule.hits) : 1)),
    updatedAt: Number.isFinite(rule.updatedAt) ? Number(rule.updatedAt) : now,
  };
}

function ruleUtility(rule: SkillMistakeRule): number {
  return rule.weight * 0.65 + Math.min(20, rule.hits) * 1.7 + (rule.heuristic.length > 18 ? 5 : 0);
}

export function pruneCourseSkillRules(state: CourseSkillState) {
  const rules = state.rules.map((rule) => normalizeRule(rule, state.updatedAt, rule.id));
  while (rules.length && calculateCourseSkillTokenCount({ ...state, rules }) > MAX_SKILL_RULE_TOKENS) {
    const weakest = [...rules].sort((a, b) => ruleUtility(a) - ruleUtility(b) || a.updatedAt - b.updatedAt)[0];
    rules.splice(rules.indexOf(weakest), 1);
  }
  const next = { ...state, rules, tokenCount: calculateCourseSkillTokenCount({ ...state, rules }) };
  if (next.tokenCount > MAX_SKILL_RULE_TOKENS) throw new RangeError('Skill template exceeds budget');
  return { ...next, pruned: rules.length < state.rules.length };
}

function buildMistakeHeuristic(state: CourseSkillState, pattern: string, excerpt?: string): string {
  const cleanExcerpt = clean(excerpt, 140);
  if (cleanExcerpt && cleanExcerpt !== pattern && !isQuickAskTemplate(cleanExcerpt)) {
    return cleanExcerpt;
  }
  if (/矩阵|转置|逆矩阵|特征值|行列式|线性|向量|维度|雅可比|matrix|jacobian|eigen/i.test(pattern)) {
    return '核对矩阵维度、乘法顺序（AB ≠ BA）与转置规则，并用 2×2 小例子验算。';
  }
  if (/导数|偏导|链式|积分|微分|梯度|极限|级数|收敛|derivative|integral|gradient|chain/i.test(pattern)) {
    return '逐项写出中间变量与求导/积分步骤，核对符号方向与适用条件。';
  }
  if (/采样|混叠|频谱|傅里叶|拉普拉斯|奈奎斯特|nyquist|aliasing|fourier/i.test(pattern)) {
    return '画图核对采样率与带宽边界（严格不等式与等号区别），避免只背结论。';
  }
  if (/复杂度|溢出|空数组|并发|死锁|指针|递归|recursion|overflow|race|concurrency/i.test(pattern)) {
    return '用空输入、单元素、负数与极大值边界样例逐步手推状态变化。';
  }
  const isPhysicsOrUnits =
    state.skillId === 'circuits_hardware_analysis'
    || /物理|力学|电磁|热力学|电路|量纲|单位|速度|加速度|能量|电压|电流|电阻|电容|电感|Hz|Ω|physics|circuit|dimension|unit/i.test(
      `${state.course} ${pattern}`,
    );
  if (isPhysicsOrUnits) {
    return '核对物理量纲、参考方向、初始条件与极限情况。';
  }
  return '复习该概念的定义、适用前提与典型反例。';
}

export function applyCourseSkillFeedback(
  state: CourseSkillState,
  feedback: CourseSkillFeedback,
  now = Date.now(),
) {
  const signal = feedback.signal;
  const rawPattern = clean(feedback.pattern, 80);
  const rawExcerpt = clean(feedback.excerpt, 140);
  const validPattern = rawPattern && !isQuickAskTemplate(rawPattern) ? rawPattern : '';
  const validExcerpt = rawExcerpt && !isQuickAskTemplate(rawExcerpt) ? rawExcerpt : '';

  // Reject raw built-in quick-ask templates when recording a new mistake rule.
  if (signal === 'mistake_recorded' && !feedback.ruleId && !validPattern && !validExcerpt && (rawPattern || rawExcerpt)) {
    return {
      ...state,
      rules: state.rules.map((rule) => ({ ...rule })),
      pruned: false,
    };
  }

  const next: CourseSkillState = {
    ...state,
    rules: state.rules.map((rule) => ({ ...rule })),
    version: state.version + 1,
    updatedAt: now,
  };
  const isPositive = signal === 'helpful' || signal === 'note_adopted';
  if (isPositive) next.positiveSignals += 1;
  else next.negativeSignals += 1;

  const pattern =
    validPattern ||
    clean(validExcerpt, 80) ||
    ({
      helpful: '有效解释',
      note_adopted: '已采纳的笔记结构',
      unhelpful: '解释未命中需求',
      reask: '需要补充步骤',
      mistake_recorded: '重复错因',
    }[signal] ??
      '有效解释');
  const existing = feedback.ruleId
    ? next.rules.find((rule) => rule.id === feedback.ruleId)
    : next.rules.find((rule) => rule.pattern === pattern);
  if (existing) {
    existing.hits += 1;
    existing.updatedAt = now;
    existing.weight = clamp(
      existing.weight + (isPositive ? 5 : signal === 'unhelpful' ? -12 : signal === 'reask' ? -2 : 2),
      1,
      100,
    );
    if (signal === 'reask') existing.heuristic = '补写中间步骤并核对边界，用反例解释失效条件。';
  } else if (signal !== 'helpful' || validPattern) {
    next.rules.push(
      normalizeRule(
        {
          id: `mistake-${now}-${next.version}`,
          pattern,
          heuristic:
            signal === 'mistake_recorded'
              ? buildMistakeHeuristic(next, pattern, validExcerpt)
              : signal === 'reask'
                ? '补写中间步骤并核对边界，用反例解释失效条件。'
                : isPositive
                  ? next.baseDirectives[2]
                  : next.baseDirectives[0],
          weight: signal === 'mistake_recorded' ? 72 : 58,
          hits: 1,
        },
        now,
        `mistake-${now}`,
      ),
    );
  }
  return pruneCourseSkillRules(next);
}

function scoreTemplate(template: SkillTemplate, text: string): number {
  const lower = text.toLocaleLowerCase();
  let score = 0;
  if (template.skillId === 'stem_first_principles') {
    if (/\b(?:v_?out|v_?in|r\d+|vcc)\b/i.test(text)) score += 5;
    const operators = text.match(/[∫∑∂∇^=+*/]|\\(?:frac|int|sum|sqrt)/g)?.length ?? 0;
    score += Math.min(9, Math.floor((80 * operators) / Math.max(text.length, 32)));
  }
  for (const keyword of template.keywords)
    if (lower.includes(keyword.toLocaleLowerCase())) score += keyword.length > 3 ? 3 : 2;
  for (const marker of template.markers) if (lower.includes(marker.toLowerCase())) score += 4;
  return score;
}

export function recommendCourseSkill(input: {
  course?: string;
  documentNames?: string[];
  sampleText?: string;
  chapterHeading?: string;
}): CourseSkillRecommendation {
  const text = [input.course, ...(input.documentNames ?? []), input.sampleText, input.chapterHeading]
    .filter(Boolean)
    .join(' ');
  const scores = PRIMARY_COURSE_SKILL_IDS.map((skillId) => ({
    skillId,
    score: scoreTemplate(TEMPLATES[skillId], text),
  })).sort(
    (a, b) =>
      b.score - a.score ||
      PRIMARY_COURSE_SKILL_IDS.indexOf(a.skillId) - PRIMARY_COURSE_SKILL_IDS.indexOf(b.skillId),
  );
  const top = scores[0];
  const second = scores[1]?.score ?? 0;
  const confidence = top.score
    ? clamp(Math.round(52 + (top.score - second) * 6 + Math.min(top.score, 16)), 55, 99)
    : 32;
  const template = TEMPLATES[top.skillId];
  const matched = [...new Set([...template.keywords, ...template.markers])]
    .filter((keyword) => text.toLowerCase().includes(keyword.toLowerCase()))
    .slice(0, 4);
  if (!matched.length && top.score) matched.push('公式密度');
  return {
    skillId: top.skillId,
    discipline: template.discipline,
    title: template.title,
    confidence,
    rationale: matched.length
      ? `根据课程资料中的「${matched.join('、')}」等内容，推荐「${template.title}」。`
      : `暂未识别出明显学科特征，先用通用的「${template.title}」，后续可随时切换。`,
    scores,
  };
}

export function exportSkillAsJson(state: CourseSkillState): string {
  return JSON.stringify(
    { ...state, tokenCount: calculateCourseSkillTokenCount(state), tokenBudget: MAX_SKILL_RULE_TOKENS },
    null,
    2,
  );
}

export function exportSkillAsMarkdown(state: CourseSkillState): string {
  const frontmatter = [
    '---',
    `name: ${state.skillId.replaceAll('_', '-')}`,
    `description: ${JSON.stringify(state.description)}`,
    `course: ${JSON.stringify(state.course)}`,
    `discipline: ${state.discipline}`,
    `version: ${state.version}`,
    `token_budget: ${MAX_SKILL_RULE_TOKENS}`,
    '---',
    '',
  ].join('\n');
  const directives = state.baseDirectives.map((item) => `- ${item}`).join('\n');
  const mistakes = state.rules.length
    ? state.rules
        .map((rule) => `- **${rule.pattern}** — ${rule.heuristic} (weight ${rule.weight}, hits ${rule.hits})`)
        .join('\n')
    : '- 暂无已记录错因。';
  return `${frontmatter}# ${state.title}\n\n${state.description}\n\n## Directives\n${directives}\n\n## Mistake rules\n${mistakes}\n\n<!-- pagewise-token-count: ${calculateCourseSkillTokenCount(state)} -->\n`;
}

export function templateForSkill(skillId: string): SkillTemplate | undefined {
  return Object.hasOwn(TEMPLATES, skillId) ? TEMPLATES[skillId as CourseSkillId] : undefined;
}
