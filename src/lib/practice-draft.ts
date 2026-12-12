import { extractCleanTopic, isQuickAskTemplate, lowInformationQuestion } from './workspace-model.ts';

const PRACTICE_WRAPPER_PATTERNS: readonly RegExp[] = [
  /^请(?:根据第\s*\d+\s*页)?围绕「(.+?)」(?:给我)?出一道[^。]*自测题/,
  /^Based on page \d+,\s*give me a practice question about\s*[“"](.+?)[”"]/i,
  /^Give me a targeted diagnostic practice question on\s*[“"](.+?)[”"]/i,
  /^复述笔记\s*#?\d+\s*「(.+?)」的核心要点与推导$/,
  /^关于「(.+?)」[：:]\s*如何避免以下误区/,
  /^请用自己的话复述核心主题「(.+?)」/,
  /^请(?:推导或解释|解读图表|对比辨析|解释并翻译|解释概念|结合原图推导)[：:]\s*(.+)$/,
  /^(?:Derive or explain|Explain diagram|Compare concepts|Explain & translate|Explain concept):\s*(.+)$/i,
];

/** Unwraps nested self-test / flashcard prompt wrappers to recover the underlying concept. */
export function stripPracticeWrapper(text: string): string {
  let current = text.trim().replace(/\s+/g, ' ');
  for (let depth = 0; depth < 4 && current; depth += 1) {
    let matched = false;
    for (const pattern of PRACTICE_WRAPPER_PATTERNS) {
      const hit = pattern.exec(current);
      if (hit?.[1]?.trim()) {
        current = hit[1].trim();
        matched = true;
        break;
      }
    }
    if (!matched) break;
  }
  return current;
}

/** A self-test names the stable topic, never a bare follow-up marker or nested quick-ask template. */
export function practicePrompt(topic: string, question?: string): string {
  const unwrappedTopic = stripPracticeWrapper(topic);
  const cleanTopic = isQuickAskTemplate(unwrappedTopic)
    ? extractCleanTopic(unwrappedTopic)
    : (unwrappedTopic || topic.trim());

  const unwrappedLatest = stripPracticeWrapper(question ?? '');
  const latest = isQuickAskTemplate(unwrappedLatest) ? '' : unwrappedLatest;
  const check = latest && !lowInformationQuestion(latest) && latest !== cleanTopic
    ? `，检查我对「${latest.slice(0, 60)}」的理解`
    : '';
  return `请围绕「${cleanTopic}」给我一道自测题${check}。先只出题，不要给答案；等我作答后再给提示与解析。`;
}

export function buildPracticeDraft(topic: string, question?: string): string {
  return practicePrompt(topic, question);
}
