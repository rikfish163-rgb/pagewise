import { z } from 'zod';

/* ==================== Dangerous TeX Primitive Guard ==================== */

const DANGEROUS_TEX_PATTERN =
  /\\(?:write18|immediate|openin|openout|read|closein|closeout|input|include|catcode|csname|endcsname|def|edef|gdef|xdef|let|special|directlua|luaexec|shellescape|pdfliteral)\b/gi;

export function sanitizeLatexBody(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(DANGEROUS_TEX_PATTERN, (match) => `\\text{${match.slice(1)}}`)
    .trim();
}

export function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json|JSON)?\s*\n([\s\S]*?)\n```\s*$/m.exec(trimmed);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

/**
 * Repairs common LLM JSON syntax flaws when embedding LaTeX math inside JSON strings:
 * - Unescaped single backslashes for TeX commands (\alpha, \epsilon, \sum, \, , \{, etc.)
 * - Ambiguous single escapes preceding TeX command words (\frac, \bar, \begin, \text, \theta, \tau, \right, \rho, \nabla)
 * - Raw control newlines/tabs inside JSON string literals
 * - Trailing commas before } or ] outside strings
 */
export function repairLatexJson(raw: string): string {
  const src = stripJsonCodeFence(raw);
  let out = '';
  let inString = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (!inString) {
      if (ch === '"') {
        inString = true;
        out += ch;
        continue;
      }
      if (ch === ',') {
        // Drop trailing comma before closing } or ] outside strings
        let j = i + 1;
        while (j < src.length && /\s/.test(src[j])) j++;
        if (src[j] === '}' || src[j] === ']') {
          continue;
        }
      }
      out += ch;
      continue;
    }

    // Inside JSON string literal
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }
    if (ch === '\n') {
      out += '\\n';
      continue;
    }
    if (ch === '\r') {
      out += '\\r';
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      continue;
    }
    if (ch === '\\') {
      const next = src[i + 1];
      if (next === undefined) {
        out += '\\\\';
        continue;
      }
      if (next === '\\' || next === '"' || next === '/') {
        out += '\\' + next;
        i += 1;
        continue;
      }
      if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
        out += src.slice(i, i + 6);
        i += 5;
        continue;
      }
      if (next === 'n' || next === 'r' || next === 't' || next === 'b' || next === 'f') {
        // Distinguish real JSON escapes (\n before prose) from unescaped LaTeX commands (\frac, \bar, \begin, \text, \right, \nabla)
        const tail = src.slice(i + 2, i + 16);
        const looksLikeLatexCommand =
          ((next === 'f' || next === 'b') && /^[a-zA-Z]/.test(tail))
          || (next === 't'
            && /^(?:ext(?:bf|it|rm|tt|sf|sc|style)?|heta|au|imes|ilde|riangle|frac|binom|iny|hick|hin|o|op|an|anh)\b/.test(tail))
          || (next === 'r' && /^(?:ight|ho|angle|ceil|floor|ef|eg|m|e|es)\b/.test(tail))
          || (next === 'n'
            && /^(?:abla|eq|e|u|ot|i|ewline|orm|limits|mid|less|gtr|subset|supset|approx|cong|sim|equiv|parallel|perp|vdash|models|exists)\b/.test(tail));
        if (looksLikeLatexCommand) {
          out += '\\\\' + next;
          i += 1;
          continue;
        }
        out += '\\' + next;
        i += 1;
        continue;
      }
      // Any other single backslash inside JSON string (e.g. \alpha, \sigma, \left, \, , \{) is invalid JSON -> double-escape it
      out += '\\\\' + next;
      i += 1;
      continue;
    }
    out += ch;
  }

  return out;
}

export function parseRelaxedLatexJson(raw: string): unknown {
  const cleaned = stripJsonCodeFence(raw);
  const repaired = repairLatexJson(cleaned);
  try {
    return JSON.parse(repaired);
  } catch {
    return JSON.parse(cleaned);
  }
}

/* ==================== 1. Formula OCR Contract ==================== */

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .optional();

export const formulaOcrItemSchema = z.object({
  id: z
    .string()
    .trim()
    .max(64)
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : 'f1')),
  label: optionalTrimmedString(120),
  latex: z.string().trim().min(1).max(4000),
  display: z
    .boolean()
    .nullish()
    .transform((v) => v ?? true),
  uncertainty: z
    .array(z.string().trim().max(200))
    .max(8)
    .nullish()
    .transform((v) => v ?? []),
});

export const formulaOcrResultSchema = z.object({
  formulas: z.array(formulaOcrItemSchema).min(1).max(16),
  notes: optionalTrimmedString(600),
});

export type FormulaOcrItem = z.infer<typeof formulaOcrItemSchema>;
export type FormulaOcrResult = z.infer<typeof formulaOcrResultSchema>;

export function normalizeFormulaLatex(raw: string): string {
  let s = sanitizeLatexBody(raw);
  if (s.startsWith('$$') && s.endsWith('$$') && s.length > 4) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith('\\[') && s.endsWith('\\]') && s.length > 4) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith('$') && s.endsWith('$') && s.length > 2 && !s.slice(1, -1).includes('$')) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

/* ==================== 2. Standard LaTeX Handout Contract ==================== */

export const handoutBlockSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('paragraph'),
    text: z.string().trim().min(1).max(4000),
  }),
  z.object({
    kind: z.literal('math'),
    latex: z.string().trim().min(1).max(3000),
    label: optionalTrimmedString(80),
  }),
  z.object({
    kind: z.literal('callout'),
    variant: z
      .enum(['definition', 'theorem', 'example', 'note', 'proof'])
      .nullish()
      .transform((v) => v ?? 'note'),
    title: optionalTrimmedString(160),
    body: z.string().trim().min(1).max(4000),
  }),
  z.object({
    kind: z.literal('list'),
    ordered: z
      .boolean()
      .nullish()
      .transform((v) => v ?? false),
    items: z.array(z.string().trim().min(1).max(1000)).min(1).max(24),
  }),
  z.object({
    kind: z.literal('table'),
    headers: z.array(z.string().trim().max(200)).min(1).max(8),
    rows: z.array(z.array(z.string().trim().max(400)).min(1).max(8)).min(1).max(20),
  }),
]);

export const handoutSectionSchema = z.object({
  heading: z.string().trim().min(1).max(200),
  sourcePages: z
    .array(z.coerce.number().int().min(1).max(2000))
    .max(20)
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .optional(),
  blocks: z.array(handoutBlockSchema).min(1).max(30),
});

export const standardHandoutSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: optionalTrimmedString(240),
  course: optionalTrimmedString(120),
  summary: optionalTrimmedString(1200),
  language: z
    .enum(['zh', 'en'])
    .nullish()
    .transform((v) => v ?? 'zh'),
  sections: z.array(handoutSectionSchema).min(1).max(24),
});

export type HandoutBlock = z.infer<typeof handoutBlockSchema>;
export type HandoutSection = z.infer<typeof handoutSectionSchema>;
export type StandardHandoutDoc = z.infer<typeof standardHandoutSchema>;

/* ==================== 3. Smart Exam Generator Contract ==================== */

export const examQuestionTypeSchema = z.enum(['single', 'blank', 'calculation', 'short', 'proof']);
export type ExamQuestionType = z.infer<typeof examQuestionTypeSchema>;

export const examPresetSchema = z.enum(['cn_university', 'en_university']);
export type ExamPreset = z.infer<typeof examPresetSchema>;

export const examRubricStepSchema = z.object({
  step: z.string().trim().min(1).max(300),
  points: z.coerce.number().min(0).max(100),
});

export const examQuestionSchema = z.object({
  id: z
    .string()
    .trim()
    .max(64)
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : 'q1')),
  type: examQuestionTypeSchema,
  points: z.coerce
    .number()
    .min(1)
    .max(100)
    .transform((n) => Math.max(1, Math.round(n))),
  difficulty: z.coerce
    .number()
    .min(1)
    .max(5)
    .nullish()
    .transform((n) => (n == null ? 3 : Math.min(5, Math.max(1, Math.round(n))))),
  stem: z.string().trim().min(1).max(3000),
  options: z
    .array(z.string().trim().min(1).max(500))
    .max(6)
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .optional(),
  answer: z.string().trim().min(1).max(3000),
  explanation: z.string().trim().min(1).max(4000),
  rubric: z
    .array(examRubricStepSchema)
    .max(10)
    .nullish()
    .transform((v) => v ?? []),
  sourcePages: z
    .array(z.coerce.number().int().min(1).max(2000))
    .max(12)
    .nullish()
    .transform((v) => v ?? []),
  sourceDocName: optionalTrimmedString(200),
  blankLines: z.coerce
    .number()
    .int()
    .min(0)
    .max(24)
    .nullish()
    .transform((v) => (v == null ? undefined : v))
    .optional(),
});

export const examSectionSchema = z.object({
  title: z.string().trim().min(1).max(160),
  type: examQuestionTypeSchema,
  instructions: optionalTrimmedString(300),
  questions: z.array(examQuestionSchema).min(1).max(30),
});

export const examPaperSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: optionalTrimmedString(200),
  course: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((v) => v ?? ''),
  term: optionalTrimmedString(120),
  paperCode: z
    .enum(['A', 'B', 'C'])
    .nullish()
    .transform((v) => v ?? 'A'),
  preset: examPresetSchema.nullish().transform((v) => v ?? 'cn_university'),
  closedBook: z
    .boolean()
    .nullish()
    .transform((v) => v ?? true),
  showSealLine: z
    .boolean()
    .nullish()
    .transform((v) => v ?? true),
  durationMinutes: z.coerce
    .number()
    .int()
    .min(15)
    .max(300)
    .nullish()
    .transform((v) => v ?? 120),
  totalPoints: z.coerce
    .number()
    .int()
    .min(10)
    .max(300)
    .nullish()
    .transform((v) => v ?? 100),
  sections: z.array(examSectionSchema).min(1).max(8),
});

export type ExamRubricStep = z.infer<typeof examRubricStepSchema>;
export type ExamQuestion = z.infer<typeof examQuestionSchema>;
export type ExamSection = z.infer<typeof examSectionSchema>;
export type ExamPaper = z.infer<typeof examPaperSchema>;

export type StoredExamPaperSummary = {
  id: string;
  course: string;
  title: string;
  preset: ExamPreset;
  totalPoints: number;
  durationMinutes: number;
  questionCount: number;
  createdAt: number;
  updatedAt: number;
};

export type StoredExamPaper = StoredExamPaperSummary & {
  paper: ExamPaper;
  texBlank: string;
  texSolution: string;
  sourceDocIds: string[];
};

export type ExamSourcePage = {
  docName?: string;
  page: number;
  text: string;
  imageDataUrl?: string;
  truncated?: boolean;
};

// Share the actual model input budget with the client preview. Keep space for later documents.
export function examCoverage(pages: ExamSourcePage[]) {
  const usable = pages.filter(p => p.text.trim() || p.imageDataUrl);
  const headers = usable.map(p => '=== ' + (p.docName || '课程讲义') + ' · P.' + p.page + ' ===\n');
  let remaining = 18000 - headers.join('\n\n').length;
  let imageSlots = 6;
  const included = usable.map((p, index) => {
    const text = p.text.trim().slice(0, Math.floor(remaining / (usable.length - index)));
    remaining -= text.length;
    const imageDataUrl = p.imageDataUrl && imageSlots-- > 0 ? p.imageDataUrl : undefined;
    return { ...p, text, imageDataUrl, truncated: !!p.truncated || text.length < p.text.trim().length,
      header: headers[index] };
  }).filter(p => p.text || p.imageDataUrl);
  return {
    included,
    omitted: pages.length - included.length,
    text: included.map(p => p.header + p.text).join('\n\n'),
    images: included.flatMap(p => p.imageDataUrl ? [p.imageDataUrl] : []),
  };
}

function allocatePoints(items: {points:number}[], total: number, minimum: number) {
  const sum = items.reduce((n, item) => n + item.points, 0);
  if (sum === total) return;
  if (!sum || total < items.length * minimum) throw new Error('分值不足或评分细则无有效分值。');
  let assigned = 0, weight = 0;
  items.forEach((item, i) => {
    weight += item.points;
    const end = Math.min(total - (items.length - i - 1) * minimum,
      Math.max(assigned + minimum, Math.round(total * weight / sum)));
    item.points = end - assigned;
    assigned = end;
  });
}

/**
 * Reconciles question points so the sum across all sections strictly equals totalPoints,
 * guarantees unique sequential IDs, and sanitizes dangerous TeX primitives.
 */
export function normalizeExamPaper(raw: ExamPaper, targetTotalPoints?: number): ExamPaper {
  const desiredTotal = targetTotalPoints && targetTotalPoints >= 10 ? targetTotalPoints : raw.totalPoints;
  let seq = 1;
  const sections: ExamSection[] = raw.sections.map((section) => ({
    ...section,
    title: sanitizeLatexBody(section.title),
    instructions: section.instructions ? sanitizeLatexBody(section.instructions) : undefined,
    questions: section.questions.map((q) => {
      const id = `q${seq++}`;
      const isLongForm = q.type === 'proof' || q.type === 'calculation' || q.type === 'short';
      const blankLines = isLongForm
        ? (q.blankLines && q.blankLines >= 1
            ? q.blankLines
            : q.type === 'proof' ? 9 : q.type === 'calculation' ? 7 : 5)
        : (q.blankLines ?? 0);
      return {
        ...q,
        id,
        stem: sanitizeLatexBody(q.stem),
        options: q.options?.map((opt) => sanitizeLatexBody(opt)),
        answer: sanitizeLatexBody(q.answer),
        explanation: sanitizeLatexBody(q.explanation),
        rubric: q.rubric.map((r) => ({ ...r, step: sanitizeLatexBody(r.step) })),
        blankLines,
      };
    }),
  }));

  const allQuestions = sections.flatMap((s) => s.questions);
  const totalPoints = desiredTotal;
  allocatePoints(allQuestions, totalPoints, 1);
  for (const question of allQuestions) {
    if (question.rubric.length) allocatePoints(question.rubric, question.points, 0);
    else question.rubric = [{step: raw.preset === 'en_university' ? 'Correct answer' : '答案正确', points: question.points}];
  }

  return {
    ...raw,
    title: sanitizeLatexBody(raw.title),
    subtitle: raw.subtitle ? sanitizeLatexBody(raw.subtitle) : undefined,
    course: sanitizeLatexBody(raw.course),
    totalPoints,
    sections,
  };
}

/**
 * Strips answers, explanations, and grading rubrics to produce a guaranteed answer-free blank exam projection.
 */
export function stripExamAnswers(paper: ExamPaper): Omit<ExamPaper, 'sections'> & {
  sections: Array<Omit<ExamSection, 'questions'> & {
    questions: Array<Omit<ExamQuestion, 'answer' | 'explanation' | 'rubric'>>;
  }>;
} {
  return {
    ...paper,
    sections: paper.sections.map((section) => ({
      title: section.title,
      type: section.type,
      instructions: section.instructions,
      questions: section.questions.map((q) => ({
      id: q.id,
      type: q.type,
      points: q.points,
      difficulty: q.difficulty,
      stem: q.stem,
      ...(q.options ? { options: q.options } : {}),
      sourcePages: q.sourcePages,
      ...(q.sourceDocName ? { sourceDocName: q.sourceDocName } : {}),
      ...(q.blankLines !== undefined ? { blankLines: q.blankLines } : {}),
    })),
    })),
  };
}

export function sumExamPoints(paper: ExamPaper): number {
  return paper.sections.reduce(
    (secSum, sec) => secSum + sec.questions.reduce((qSum, q) => qSum + q.points, 0),
    0,
  );
}
