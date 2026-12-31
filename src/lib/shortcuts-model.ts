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
  { id: 'reader-shelf-toggle', category: 'reader', keys: ['⌘/Ctrl', '\\'], label: '折叠 / 展开资料库书架' },
  { id: 'reader-focus-ask', category: 'reader', keys: ['/'], label: '聚焦页边提问输入框' },
  { id: 'fc-flip', category: 'flashcard', keys: ['Space'], label: '闪卡自测：翻转查看答案' },
  { id: 'fc-rate', category: 'flashcard', keys: ['1', '2', '3', '4'], label: '闪卡自评：1 忘记 / 2 吃力 / 3 良好 / 4 轻松' },
] as const;

export const SINGLE_KEY_SHORTCUTS_STORAGE_KEY = 'pagewise:disable-single-key-shortcuts';
export const SINGLE_KEY_SHORTCUTS_EVENT = 'pagewise:shortcuts-changed';

let sessionSingleKeyDisabled: boolean | undefined;

export function isSingleKeyShortcutsDisabled(): boolean {
  if (sessionSingleKeyDisabled !== undefined) return sessionSingleKeyDisabled;
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSingleKeyShortcutsDisabled(disabled: boolean): void {
  sessionSingleKeyDisabled = disabled;
  if (typeof window === 'undefined') return;
  try {
    if (disabled) window.localStorage.setItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY, '1');
    else window.localStorage.removeItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY);
    sessionSingleKeyDisabled = undefined;
  } catch {
    // Keep session-only state when storage is restricted.
  }
  window.dispatchEvent(new Event(SINGLE_KEY_SHORTCUTS_EVENT));
}

export function subscribeSingleKeyShortcuts(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SINGLE_KEY_SHORTCUTS_STORAGE_KEY) listener();
  };
  window.addEventListener(SINGLE_KEY_SHORTCUTS_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SINGLE_KEY_SHORTCUTS_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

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

/**
 * Returns true when an actual open modal dialog or non-`<dialog>` modal overlay
 * is active, ignoring closed native `<dialog aria-modal="true">` elements.
 */
export function hasOpenModalDialog(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('dialog[open], [aria-modal="true"]:not(dialog)'));
}
