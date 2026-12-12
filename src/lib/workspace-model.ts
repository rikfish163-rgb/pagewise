import { type Locale } from './i18n.ts';

import type {MemorySourceRef} from './learning-memory';
import type { TutorProcessing } from './tutor-models';
export type Selection = { page: number; text?: string; image?: string; rect?: number[] };
/**
 * Evidence for one answer round. An overview starts at its first evidence page.
 * answerIndex is the zero-based position in the original thread.messages array.
 */
export type MessageSource = {
  docId: string;
  page: number;
  text?: string;
  rect?: number[];
} & (
  | {kind?: 'selection' | 'page' | 'attachment'; answerIndex?: never; pages?: never}
  | {kind: 'answer'; answerIndex?: number; pages?: never}
  | {kind: 'overview'; pages: number[]; text?: never; rect?: never; answerIndex?: never}
);
export type Message = { page?:number; role: string; content: string; createdAt?: number; processing?: TutorProcessing; memorySources?:MemorySourceRef[]; sources?:MessageSource[] };
export type Discussion = Selection & { id: string; docId: string; createdAt?: number; messages: Message[]; refs?: string[]; mastered?: string[] };
export type StudyDoc = { id: string; name: string; kind: 'pdf' | 'pptx'; course: string; pinned?:number; visited?:number };
export function dismissSelection<T extends {id:string}>(threads:T[],id:string,pending:boolean,draft:string):T[] {
  return id.startsWith('draft-') && !pending && !draft.trim() ? threads.filter(t=>t.id!==id) : threads;
}
export function updateThread<T extends {id:string}>(threads:T[],id:string,update:(thread:T)=>T):T[] {
  return threads.map(thread=>thread.id===id?update(thread):thread);
}
export function documentThreads<T extends {docId:string}>(threads:T[],docId:string):T[] {
  return threads.filter(thread=>thread.docId===docId);
}
export function selectionLabel(selection:Selection):string {
  return selection.text?.trim() || (selection.image ? `第 ${selection.page} 页 · 框选区域` : `第 ${selection.page} 页 · 自由提问`);
}

export function questionTime(timestamp?: number, locale: Locale = 'zh-CN'): string {
  return timestamp && Number.isFinite(timestamp)
    ? new Intl.DateTimeFormat(locale, {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).format(timestamp)
    : '';
}

const QUICK_ASK_PATTERNS: readonly RegExp[] = [
  /^请结合讲义上下文[，,、\s]*解释(?:这个|该|当前)?选区/,
  /^请把选区内容翻译/,
  /^请逐步推导框选区域中的公式/,
  /^请逐元素解读这张图表/,
  /^请将框选内容与本讲义中容易混淆的相关概念/,
  /^请基于框选区域(?:（第\s*\d+\s*页）|\(第\s*\d+\s*页\))?出一道/,
  /^请梳理(?:第\s*\d+\s*页|本页|这一页|整份讲义)的核心概念/,
  /^请根据(?:第\s*\d+\s*页|本页|这一页)出一道自测题/,
  /^请用直觉和反例解释(?:这个|该|当前|这段|框选)?(?:选区|内容|公式|图表|区域)?[。.?？!！]?$/,
  /^(?:这段内容|这个选区|框选区域)[，,]?(?:怎么理解|是什么意思|请解释|解释一下)[？?。.]?$/,
  /^derive the formula or theorem in the selected region\b/i,
  /^break down the axes, curves, and structure of this chart or diagram\b/i,
  /^compare the selected content against commonly confused concepts\b/i,
  /^create one medium-difficulty exam practice question based on the selected region\b/i,
  /^explain the key ideas on page \d+ and how they relate\b/i,
  /^give me a practice question about page \d+\b/i,
  /^explain this selection(?:\s+in\s+context)?\b/i,
  /^translate this selection\b/i,
];

const GENERIC_HEADING_RE = /^(?:核心要点|关键摘录与批注|关键摘录|总结|小结|概述|简介|直观例子|例子|示例|举例|推导过程|详细推导|推导步骤|逐步拆解|分步拆解|要点总结|步骤|结论|核心结论|前提假设|适用条件|易错边界|易错点|参考答案|解答|解析|分析|翻译|中文翻译|英文翻译|译文|符号说明|符号含义|概念对比|对比辨析|自测题|题目|问题|回答|来源锚点|本轮引用|第一步|第二步|第三步|overview|summary|conclusion|derivation|example|examples|intuition|translation|symbols|assumptions|key takeaways|step\s*\d+)$/i;

/** Detects Pagewise's built-in generic quick-ask prompt templates (ZH & EN). */
export function isQuickAskTemplate(text: string): boolean {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (!normalized) return false;
  return QUICK_ASK_PATTERNS.some(pattern => pattern.test(normalized));
}

/** Truncates text without slicing inside `$...$`, `$$...$$`, `\(...\)`, or `**...**`. */
export function truncateMarkdownSafe(text: string, max = 220): string {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (normalized.length <= max) return normalized;
  const segments = normalized.match(/\$\$[\s\S]*?\$\$|\$[^$\n]+?\$|\\\([\s\S]*?\\\)|\*\*[^*\n]+?\*\*|[^$*\\]+|./g) ?? [];
  let out = '';
  let truncated = false;
  for (const seg of segments) {
    if (out.length + seg.length <= max) {
      out += seg;
      continue;
    }
    const isProtected = seg.startsWith('$') || seg.startsWith('\\(') || seg.startsWith('**');
    if (isProtected) {
      if (out.length === 0 || out.length + seg.length <= max + 64) {
        out += seg;
        continue;
      }
      truncated = true;
      break;
    }
    const remaining = max - out.length;
    if (remaining > 0) {
      let piece = seg.slice(0, remaining);
      const boundary = Math.max(
        piece.lastIndexOf('。'),
        piece.lastIndexOf('；'),
        piece.lastIndexOf('. '),
        piece.lastIndexOf(' '),
      );
      if (boundary >= Math.floor(remaining * 0.65) && remaining - boundary <= 28) {
        piece = piece.slice(0, boundary + (piece[boundary] === ' ' ? 0 : 1));
      }
      out += piece;
    }
    truncated = true;
    break;
  }
  const cleaned = out.replace(/[\s,，、:：;；-]+$/, '').trim();
  if (!truncated && cleaned.length >= normalized.length) return normalized;
  return cleaned ? `${cleaned}…` : normalized.slice(0, max);
}

function quickAskActionTag(question: string): string {
  if (/推导|derive/i.test(question)) return '公式推导';
  if (/图表|示意图|chart|diagram/i.test(question)) return '图解说明';
  if (/对比|辨析|compare/i.test(question)) return '概念对比';
  if (/翻译|translate/i.test(question)) return '选区翻译';
  if (/自测题|practice question/i.test(question)) return '自测练习';
  if (/核心概念|key ideas/i.test(question)) return '核心概念梳理';
  return '概念解释';
}

function cleanCandidatePhrase(raw: string, max = 72): string {
  const cleaned = raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*(?:#{1,6}\s+|[-*+•]\s+|>\s+|\d+[.、)）]\s+|[一二三四五六七八九十]+[、.．]\s+)/, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[：:]\s*$/, '')
    .trim();
  if (!cleaned) return '';
  return truncateMarkdownSafe(cleaned, max);
}

function extractTopicFromAnswer(answer?: string): string {
  if (!answer?.trim()) return '';
  const lines = answer.replace(/\r\n?/g, '\n').split('\n');
  for (const line of lines) {
    const heading = /^#{1,4}\s+(.+)$/.exec(line.trim());
    if (!heading) continue;
    const candidate = cleanCandidatePhrase(heading[1], 60);
    if (candidate.length >= 2 && !GENERIC_HEADING_RE.test(candidate) && !isQuickAskTemplate(candidate)) {
      return candidate;
    }
  }
  const boldMatches = answer.matchAll(/\*\*([^*\n]{2,60})\*\*/g);
  for (const match of boldMatches) {
    const candidate = cleanCandidatePhrase(match[1], 60);
    if (candidate.length >= 2 && !GENERIC_HEADING_RE.test(candidate) && !isQuickAskTemplate(candidate)) {
      return candidate;
    }
  }
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^[-*+]{3,}$/.test(trimmed) || /^```/.test(trimmed)) continue;
    const stripped = cleanCandidatePhrase(
      trimmed.replace(/^(?:好的[，,。！!]?\s*|下面(?:我们)?(?:来)?|这段(?:内容|选区)?(?:主要)?(?:介绍了?|说明了?|讨论了?|展示了?)|这张(?:图|图表)?(?:展示了?|描绘了?)|Sure[,.!]?\s*|Here(?:'s| is)\s+)/i, ''),
      64,
    );
    if (stripped.length >= 4 && !GENERIC_HEADING_RE.test(stripped) && !isQuickAskTemplate(stripped)) {
      const sentenceEnd = stripped.search(/[。！？!?]/);
      return sentenceEnd >= 4 ? stripped.slice(0, sentenceEnd) : stripped;
    }
  }
  return '';
}

/**
 * Extracts a human-readable topic from a user question, stripping built-in quick-ask templates
 * in favor of the selected passage, the first concrete heading/bold term in the answer, or a
 * concise page-anchored fallback.
 */
export function extractCleanTopic(
  question: string,
  selectionText?: string,
  answer?: string,
  page?: number,
): string {
  const cleanedQuestion = question.trim().replace(/\s+/g, ' ');
  if (cleanedQuestion && !isQuickAskTemplate(cleanedQuestion) && !lowInformationQuestion(cleanedQuestion)) {
    return cleanedQuestion;
  }

  const rawSelection = selectionText?.trim();
  if (rawSelection && rawSelection !== '按页提问' && rawSelection !== '自由提问' && !isQuickAskTemplate(rawSelection)) {
    const firstLine = rawSelection
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(line => line.trim())
      .find(line => line.length >= 2);
    const cleanedSelection = cleanCandidatePhrase(firstLine ?? rawSelection, 76);
    if (cleanedSelection) return cleanedSelection;
  }

  const fromAnswer = extractTopicFromAnswer(answer);
  if (fromAnswer) return fromAnswer;

  if (cleanedQuestion && isQuickAskTemplate(cleanedQuestion)) {
    const tag = quickAskActionTag(cleanedQuestion);
    return page && Number.isSafeInteger(page) && page > 0
      ? `第 ${page} 页选区概念 · ${tag}`
      : `选区概念 · ${tag}`;
  }

  return cleanedQuestion;
}

/** Short replies such as "1", "q", "继续", or generic quick-ask templates carry no topic of their own. */
export function lowInformationQuestion(text: string): boolean {
  if (isQuickAskTemplate(text)) return true;
  const words = text.trim().replace(/[\s\p{P}\p{S}]/gu, '');
  if (!words) return true;
  if (/^\d+$/.test(words)) return true;
  if (/^[a-z]{1,2}$/i.test(words)) return true;
  // Answer markers such as "1/q", "1q" or "q2" survive punctuation stripping.
  if (/^\d+[a-z]?$/i.test(words) || /^[a-z]\d+$/i.test(words)) return true;
  return /^(继续|然后呢|为什么|为啥|啥|啥意思|什么意思|嗯|哦|好|可以|是的|不对|再来|下一个|详细点|展开|再说说|懂了|没懂|不懂)$/.test(words);
}

/** The latest substantive question, else the selection or answer concept, else the first question. */
export function discussionTopic(discussion: Discussion): string {
  const questions = discussion.messages
    .filter(message => message.role === 'user')
    .map(message => message.content.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  const substantive = questions.filter(question => !lowInformationQuestion(question));
  if (substantive.length) return substantive.at(-1)!;

  const selection = discussion.text?.trim().replace(/\s+/g, ' ');
  const cleanSelection = selection && selection !== '按页提问' ? selection : undefined;
  const firstQuestion = questions[0];
  const firstAssistant = discussion.messages.find(message => message.role === 'assistant' && message.content.trim())?.content;

  if (firstQuestion && isQuickAskTemplate(firstQuestion)) {
    return extractCleanTopic(firstQuestion, cleanSelection, firstAssistant, discussion.page);
  }
  return cleanSelection
    || firstQuestion
    || '未发送的问题';
}

export function discussionTitle(discussion: Discussion, locale: Locale = 'zh-CN'): string {
  const latestQuestion = discussion.messages.findLast(message => message.role === 'user');
  const time = questionTime(latestQuestion?.createdAt ?? discussion.createdAt, locale);
  const title = discussionTopic(discussion);
  return time ? `${time} · ${title}` : title;
}

export function latestQuestionTime(discussion: Discussion): number {
  return discussion.messages.findLast(message => message.role === 'user')?.createdAt ?? discussion.createdAt ?? 0;
}
