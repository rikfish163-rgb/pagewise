import 'katex/dist/katex.min.css';
import './markdown-answer.css';
import { renderMarkdown } from '../lib/markdown';

export default function MarkdownAnswer({ content }: { content: string }) {
  return <div className="markdown-answer" dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }} />;
}
