export type SyncNote = {
  id: string;
  title: string;
  body: string;
  revision: number;
  course: string;
  page: number;
  deepLink: string;
  filename: string;
};
export function exportObsidianMarkdown(note: SyncNote, links: string[], weaknesses: string[], baseHash: string) {
  const header = [
    '---',
    'pagewise_note_id: ' + JSON.stringify(note.id),
    'pagewise_revision: ' + note.revision,
    'pagewise_base_hash: ' + JSON.stringify(baseHash),
    'pagewise_course: ' + JSON.stringify(note.course),
    'pagewise_deep_link: ' + JSON.stringify(note.deepLink),
    '---',
    '# ' + note.title.replace(/[\r\n]+/g, ' '),
    ...(note.page ? ['> [!cite] [回跳原页 P' + note.page + '](' + note.deepLink + ')'] : []),
    ...links.map((link) => '- [[' + link + ']]'),
    ...weaknesses.map((item) => '> [!warning] ' + item.replace(/\s+/g, ' ')),
    '<!-- pagewise:body -->',
  ];
  return header.join('\n') + '\n' + note.body + '\n';
}

export function parseObsidianMarkdownUpdate(markdown: string) {
  const text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const front = /^---\n([\s\S]+?)\n---\n/.exec(text);
  if (!front) throw new Error('Missing Pagewise metadata');
  const fields = new Map<string, string>();
  for (const line of front[1].split('\n')) {
    const match = /^pagewise_(\w+):\s*(.*)$/.exec(line);
    if (match) {
      const value = match[2].trim();
      fields.set(match[1], value.startsWith('"') ? JSON.parse(value) : value.replace(/^'(.*)'$/, '$1'));
    }
  }
  const noteId = fields.get('note_id'),
    course = fields.get('course'),
    revision = Number(fields.get('revision'));
  const rest = text.slice(front[0].length);
  const marker = '<!-- pagewise:body -->\n';
  const boundary = rest.indexOf(marker);
  if (
    typeof noteId !== 'string' ||
    !noteId ||
    typeof course !== 'string' ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    boundary < 0
  )
    throw new Error('Invalid Pagewise metadata or missing body marker');
  const title = /^# (.*)$/m.exec(rest.slice(0, boundary))?.[1];
  if (title === undefined || title.length > 120) throw new Error('Missing or invalid note title');
  return {
    noteId,
    course,
    revision,
    title,
    baseHash: fields.get('base_hash'),
    deepLink: fields.get('deep_link'),
    body: rest.slice(boundary + marker.length).replace(/\n$/, ''),
  };
}

type RichText = {
  type?: string;
  plain_text?: string;
  href?: string | null;
  text?: { content: string; link?: { url: string } | null };
  annotations?: { bold?: boolean; italic?: boolean; code?: boolean; strikethrough?: boolean };
};
type Content = { rich_text?: RichText[]; language?: string; expression?: string };
export type NotionBlock = {
  id?: string;
  object?: 'block';
  type: string;
  has_children?: boolean;
  paragraph?: Content;
  bulleted_list_item?: Content;
  equation?: Content;
  code?: Content;
  callout?: Content;
};
export function richText(value: string, url?: string): RichText[] {
  const parts = value.match(/[\s\S]{1,1900}/gu) ?? [];
  if (parts.length > 100) throw new RangeError('Paragraph exceeds Notion limit');
  return parts.map((content) => ({ type: 'text', text: { content, ...(url ? { link: { url } } : {}) } }));
}
export function noteToNotionBlocks(note: Pick<SyncNote, 'body' | 'page' | 'deepLink'>): NotionBlock[] {
  const blocks: NotionBlock[] = [
    {
      object: 'block',
      type: 'callout',
      callout: { rich_text: richText(note.page ? '回跳原页 P' + note.page : '打开笔记本', note.deepLink) },
    },
  ];
  const lines = note.body.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^```([\w+-]*)$/.exec(line);
    if (fence && lines.indexOf('```', i + 1) > i) {
      const end = lines.indexOf('```', i + 1);
      const language =
        ({ js: 'javascript', ts: 'typescript', py: 'python', sh: 'shell' } as Record<string, string>)[fence[1]] ??
        (fence[1] || 'plain text');
      blocks.push({
        object: 'block',
        type: 'code',
        code: { language, rich_text: richText(lines.slice(i + 1, end).join('\n')) },
      });
      i = end;
    } else if (/^\$\$.+\$\$$/.test(line)) {
      blocks.push({ object: 'block', type: 'equation', equation: { expression: line.slice(2, -2) } });
    } else if (line.startsWith('- ')) {
      blocks.push({
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: { rich_text: richText(line.slice(2)) },
      });
    } else blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: richText(line) } });
  }
  return blocks;
}
export function notionContent(block: NotionBlock): Content {
  const content = block[block.type as keyof NotionBlock];
  if (!content || typeof content !== 'object' || block.has_children)
    throw new Error('Unsupported or nested Notion block');
  return content;
}
function renderText(part: RichText) {
  let text = part.plain_text ?? part.text?.content ?? '';
  if (part.annotations?.code) text = '`' + text + '`';
  if (part.annotations?.bold) text = '**' + text + '**';
  if (part.annotations?.italic) text = '*' + text + '*';
  if (part.annotations?.strikethrough) text = '~~' + text + '~~';
  const url = part.href ?? part.text?.link?.url;
  return url && /^https?:\/\//.test(url) ? '[' + text + '](' + url + ')' : text;
}
export function notionBlocksToMarkdown(blocks: NotionBlock[]) {
  return blocks
    .map((block, i) => {
      const content = notionContent(block);
      const value = (content.rich_text ?? []).map(renderText).join('');
      switch (block.type) {
        case 'callout':
          return !i && /^\[?(?:回跳原页 P\d+|打开笔记本)/.test(value) ? null : '> [!note] ' + value;
        case 'equation':
          return '$$' + content.expression + '$$';
        case 'bulleted_list_item':
          return '- ' + value;
        case 'code': {
          const language = content.language ?? '';
          const alias =
            (
              { javascript: 'js', typescript: 'ts', python: 'py', shell: 'sh', 'plain text': '' } as Record<
                string,
                string
              >
            )[language] ?? language;
          return '```' + alias + '\n' + value + '\n```';
        }
        case 'paragraph':
          return value;
        default:
          throw new Error('Unsupported Notion block');
      }
    })
    .filter((v) => v !== null)
    .join('\n');
}

export async function digest(body: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function contentHash(title: string, body: string) {
  return digest(JSON.stringify([title.replace(/[\r\n]+/g, ' '), body.replace(/\r\n?/g, '\n')]));
}

// Keep vault-only YAML and material added above the managed body when updating a local file.
export function refreshObsidianMarkdown(original: string, fresh: string) {
  const old = original.replace(/\r\n?/g, '\n');
  const front = /^\uFEFF?---\n([\s\S]+?)\n---\n/.exec(old);
  if (!front) throw new Error('Missing Pagewise metadata');
  const extra = front[1]
    .split('\n')
    .filter((line) => !/^pagewise_(?:note_id|course|revision|deep_link|base_hash):/.test(line));
  const marker = '<!-- pagewise:body -->';
  const custom = old
    .slice(front[0].length, old.indexOf(marker))
    .split('\n')
    .filter((line) => !/^# |^> \[!cite\] \[回跳原页 P|^- \[\[Pagewise-|^> \[!warning\] /.test(line));
  const output = fresh
    .replace(/^---\n/, () => ['---', ...extra, ''].join('\n'))
    .replace(marker, () => custom.join('\n') + marker);
  return original.includes('\r\n') ? output.replace(/\r?\n/g, '\r\n') : output;
}
