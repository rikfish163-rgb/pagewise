import { discussionTopic, type Discussion, type Message } from './workspace-model.ts';
import { messageSources } from './workspace-sources.ts';

export type NoteLink = (page?: number) => string;

/** Build an environment-agnostic relative deep link to a study document page. */
export function buildNoteSourceLink({
  docId,
  page,
  threadId,
  highlightId,
}: {
  docId: string;
  page?: number;
  threadId?: string;
  highlightId?: string;
}): string {
  const params = new URLSearchParams();
  params.set('document', docId);
  if (page && Number.isSafeInteger(page) && page > 0) params.set('page', String(page));
  if (threadId && !threadId.startsWith('draft-')) params.set('thread', threadId);
  if (highlightId) params.set('highlight', highlightId);
  const href = `/?${params.toString()}#reader`;
  const label = page ? `查看第 ${page} 页原文` : '打开来源讲义';
  return `[${label}](${href})`;
}

/** Provenance for one answered round. Legacy rounds name their own question page. */
export function roundSourceLines(
  message: Message, docId: string, previousPage: number | undefined, link: NoteLink,
): string[] {
  const stored = !!message.sources?.length;
  const sources = messageSources(message, docId, previousPage);
  if (!sources.length) return [];
  return [
    stored ? '#### 本轮引用' : '#### 本轮引用（本轮起点页）',
    ...sources.map(source => `- ${link(source.page)}${source.text ? ` · ${source.text}` : ''}`),
  ];
}

/** Full discussion transcript with each round's actual evidence, not only the conclusion. */
export function discussionNoteBlocks(
  discussion: Discussion, docId: string, {heading, link}: {heading: string; link: NoteLink},
): string[] {
  const blocks = [`## ${heading} · 讨论笔记`, link(discussion.page), `主题：${discussionTopic(discussion)}`];
  discussion.messages.forEach((message, index) => {
    if (message.role === 'user') {
      blocks.push(`### 问题\n\n${message.content}`);
      return;
    }
    blocks.push(`### 回答\n\n${message.content}`);
    blocks.push(...roundSourceLines(message, docId, discussion.messages[index - 1]?.page, link));
  });
  return blocks;
}
