type Turn = { role: string; content: string };
export type MemoryCandidate = { id: string; selection_text: string | null; messages: string };
type Query = { selection?: string | null; question: string };

// UI actions and conversational wording are instructions, not topic evidence.
const boilerplate = /上下文|为什么|讲义|选区|内容|解释|翻译|中文|英文|原文|保留|公式|术语|直观|例子|结合|给出|这个|如果|已经|如何|理解|图中|中的|一下|继续|问题|回答|说明|以及|一个|我们|可以|进行|相关|请|并|的|是|与|和|或|把|成|了|它/g;
const englishBoilerplate = new Set(('the and with for from into onto about above below under over between among through during without within before after this that these those their them they its our your you are was were been being have has had does did not can could would should will may might must also than then when where what which why how all any each other same such more most some only very using used use based given following shown show shows figure figures table tables example examples please explain explanation describe description translate translation understand understanding give keep already original text content context selected selection question answer course lecture').split(' '));
function features(text: string) {
  const normalized = text.normalize('NFKC').toLowerCase().trim();
  const topic = normalized.replace(boilerplate, ' ');
  const grams = new Set<string>();
  const anchors = new Set<string>();
  for (const run of topic.match(/[\p{Script=Han}]+/gu) ?? []) {
    for (let i = 0; i < run.length - 1; i++) grams.add(run.slice(i, i + 2));
    for (let i = 0; i < run.length - 2; i++) anchors.add(run.slice(i, i + 3));
  }
  for (const word of topic.match(/[a-z][a-z0-9_-]{2,}/g) ?? []) {
    if (englishBoilerplate.has(word)) continue;
    grams.add(word); anchors.add(word);
  }
  // This exception is an exact full selection, never a shared substring.
  const shortTerm = /^[\p{Script=Han}]{2}$/u.test(normalized) && topic === normalized ? normalized : undefined;
  return { grams, anchors, shortTerm };
}

/** Conservative lexical retrieval: assistant prose and repeated prompts never score. */
export function retrieveMemories<T extends MemoryCandidate>(query: Query, candidates: T[], limit = 3): T[] {
  const selection = features(query.selection ?? '');
  const evidence = selection.anchors.size || selection.shortTerm ? selection : features(query.question);
  if (!evidence.anchors.size && !evidence.shortTerm) return [];
  return candidates.flatMap(candidate => {
    const messages = JSON.parse(candidate.messages) as Turn[];
    if (!messages.some(message => message.role === 'assistant')) return [];
    // A previous image can have a user-supplied topic even without OCR text.
    // Use its answered question, never model-generated prose or a pending turn.
    const topic = features(candidate.selection_text?.trim() || lastAnsweredQuestion(messages) || '');
    if (evidence.shortTerm) return evidence.shortTerm === topic.shortTerm ? [{candidate,score:3}] : [];
    const sharedAnchors = [...evidence.anchors].filter(term => topic.anchors.has(term)).length;
    const sharedGrams = [...evidence.grams].filter(term => topic.grams.has(term)).length;
    // One isolated Chinese bigram is too weak; require a contiguous concept
    // (3+ Han characters or a full technical word), with meaningful query coverage.
    if (!sharedAnchors || sharedGrams / evidence.grams.size < .2) return [];
    const score = sharedAnchors * 2 + sharedGrams / Math.max(evidence.grams.size, topic.grams.size);
    return [{ candidate, score }];
  }).sort((a, b) => b.score - a.score).slice(0, limit).map(item => item.candidate);
}

/** refs belong to the last completed answer, not an unanswered follow-up. */
export function lastAnsweredQuestion(messages: Turn[]): string | undefined {
  const answer = messages.findLastIndex(message => message.role === 'assistant');
  return answer < 0 ? undefined : messages.slice(0, answer).findLast(message => message.role === 'user')?.content;
}

export function memoryContent(candidate: MemoryCandidate): string {
  const history = JSON.parse(candidate.messages) as Turn[];
  const answer = history.findLastIndex(message => message.role === 'assistant');
  const messages = history.slice(0, answer + 1).slice(-4)
    .map(message => ({ role: message.role, content: message.content.slice(0, 800) }));
  return JSON.stringify({ selection: candidate.selection_text?.slice(0, 2000), messages });
}
