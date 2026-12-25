import 'katex/dist/katex.min.css';
import './markdown-answer.css';
import { renderMarkdown } from '../lib/markdown';

export default function MarkdownAnswer({ content, reveal = false }: { content: string; reveal?: boolean }) {
  return (
    <div
      className={reveal ? 'markdown-answer is-revealing' : 'markdown-answer'}
      dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }}
    />
  );
}
