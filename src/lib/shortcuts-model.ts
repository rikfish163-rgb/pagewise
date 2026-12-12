export type ShortcutCategory = 'global' | 'reader' | 'flashcard';

export type ShortcutDefinition = {
  id: string;
  category: ShortcutCategory;
  keys: string[];
  label: string;
};

export const STUDY_SHORTCUTS: readonly ShortcutDefinition[] = [
  { id: 'cmd-palette', category: 'global', keys: ['⌘/Ctrl', 'K'], label: '打开全局命令与搜索面板' },
  { id: 'shortcut-help', category: 'global', keys: ['?'], label: '查看快捷键速查表' },
  { id: 'esc-close', category: 'global', keys: ['Esc'], label: '关闭弹窗或取消当前选区' },
  { id: 'reader-prev-next', category: 'reader', keys: ['←', '→'], label: '上一页 / 下一页' },
  { id: 'reader-zoom-in', category: 'reader', keys: ['+', '='], label: '放大' },
  { id: 'reader-zoom-out', category: 'reader', keys: ['-'], label: '缩小' },
  { id: 'reader-zoom-reset', category: 'reader', keys: ['0'], label: '重置缩放' },
  { id: 'reader-crop', category: 'reader', keys: ['C'], label: '切换「选文字 / 框选图片」模式' },
  { id: 'reader-outline', category: 'reader', keys: ['O'], label: '打开 / 收起文档章节大纲' },
  { id: 'reader-focus-ask', category: 'reader', keys: ['/'], label: '聚焦页边提问输入框' },
  { id: 'fc-flip', category: 'flashcard', keys: ['Space'], label: '闪卡自测：翻转查看答案' },
  { id: 'fc-rate', category: 'flashcard', keys: ['1', '2', '3'], label: '闪卡自评：1 遗忘 / 2 模糊 / 3 掌握' },
] as const;

export function parsePageJumpQuery(query: string, maxPages: number): number | null {
  if (!Number.isInteger(maxPages) || maxPages <= 0) return null;
  const trimmed = query.trim();
  const match = trimmed.match(/^(?:p\.?\s*|page\s*|第\s*)(\d{1,5})(?:\s*页)?$/i);
  if (!match) return null;
  const page = Number(match[1]);
  if (!Number.isSafeInteger(page) || page < 1 || page > maxPages) return null;
  return page;
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { isContentEditable?: boolean; tagName?: string; closest?: (sel: string) => unknown };
  if (el.isContentEditable) return true;
  if (typeof el.tagName === 'string' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName.toUpperCase())) return true;
  if (typeof el.closest === 'function' && el.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]')) return true;
  return false;
}
