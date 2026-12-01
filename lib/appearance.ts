export const appearanceCookie = 'pagewise-appearance';

export const fontLabels = {
  serif: '思源宋体',
  google: 'Google Sans',
  sans: '系统黑体',
  wenkai: '霞鹜文楷',
} as const;

export const accentLabels = { clay: '陶红', blue: '墨蓝', pine: '松绿', plum: '梅紫' } as const;
export type Typeface = keyof typeof fontLabels | 'local';
export type Accent = keyof typeof accentLabels;
export type Appearance = { font: Typeface; accent: Accent; localFont: string };
export const defaultAppearance: Appearance = { font: 'serif', accent: 'clay', localFont: '' };

export function localFontName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const name = value.trim();
  return name.length <= 80 && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._()-]*$/u.test(name) ? name : '';
}

export function readAppearance(cookie: string | undefined): Appearance {
  if (!cookie) return defaultAppearance;
  try {
    // Request cookies may already be decoded. document.cookie keeps the encoded value.
    const value = JSON.parse(cookie.startsWith('{') ? cookie : decodeURIComponent(cookie));
    if (!value || typeof value !== 'object') return defaultAppearance;
    const localFont = localFontName(value.localFont);
    const font: Typeface = value.font === 'local' && localFont ? 'local'
      : typeof value.font === 'string' && Object.hasOwn(fontLabels, value.font) ? value.font : defaultAppearance.font;
    const accent: Accent = typeof value.accent === 'string' && Object.hasOwn(accentLabels, value.accent) ? value.accent : 'clay';
    return { font, accent, localFont };
  } catch {
    return defaultAppearance;
  }
}
