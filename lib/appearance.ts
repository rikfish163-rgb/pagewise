export const appearanceCookie = 'pagewise-appearance';

export const fontLabels = {
  sans: '系统黑体',
  google: 'Google Sans',
  serif: '思源宋体',
  wenkai: '霞鹜文楷',
} as const;

export const accentLabels = {
  clay: '陶红',
  blue: '墨蓝',
  pine: '松绿',
  plum: '梅紫',
  amber: '琥珀',
  slate: '铅墨',
} as const;

export const backgroundLabels = {
  paper: '宣纸微纹',
  linen: '暖亚麻',
  mist: '晨雾灰蓝',
  sage: '松影书桌',
  dusk: '暮色柔光',
  grid: '方格稿纸',
  custom: '自定义壁纸',
} as const;

export const surfaceLabels = {
  balanced: '均衡通透',
  crisp: '高对比实底',
  frosted: '磨砂玻璃',
} as const;

export type Typeface = keyof typeof fontLabels | 'local';
export type Accent = keyof typeof accentLabels;
export type BackgroundPreset = keyof typeof backgroundLabels;
export type SurfaceStyle = keyof typeof surfaceLabels;
export type BackgroundMotion = 'on' | 'off';

export const defaultBackground: BackgroundPreset = 'paper';
export const defaultSurface: SurfaceStyle = 'balanced';
export const defaultMotion: BackgroundMotion = 'on';

export type Appearance = {
  font: Typeface;
  accent: Accent;
  localFont: string;
  background?: BackgroundPreset;
  surface?: SurfaceStyle;
  motion?: BackgroundMotion;
};

export type ResolvedAppearance = {
  font: Typeface;
  accent: Accent;
  localFont: string;
  background: BackgroundPreset;
  surface: SurfaceStyle;
  motion: BackgroundMotion;
};

export const defaultAppearance: Appearance = { font: 'sans', accent: 'clay', localFont: '' };

export function localFontName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const name = value.trim();
  return name.length <= 80 && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._()-]*$/u.test(name) ? name : '';
}

export function normalizeAppearance(input: unknown): Appearance {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return defaultAppearance;
  const value = input as Record<string, unknown>;
  const localFont = localFontName(value.localFont);
  const font: Typeface = value.font === 'local' && localFont
    ? 'local'
    : typeof value.font === 'string' && Object.hasOwn(fontLabels, value.font)
      ? (value.font as keyof typeof fontLabels)
      : defaultAppearance.font;
  const accent: Accent = typeof value.accent === 'string' && Object.hasOwn(accentLabels, value.accent)
    ? (value.accent as Accent)
    : defaultAppearance.accent;

  const result: Appearance = { font, accent, localFont };

  if (
    typeof value.background === 'string' &&
    Object.hasOwn(backgroundLabels, value.background) &&
    value.background !== defaultBackground
  ) {
    result.background = value.background as BackgroundPreset;
  }

  if (
    typeof value.surface === 'string' &&
    Object.hasOwn(surfaceLabels, value.surface) &&
    value.surface !== defaultSurface
  ) {
    result.surface = value.surface as SurfaceStyle;
  }

  if (value.motion === 'off') {
    result.motion = 'off';
  }

  return result;
}

export function resolvedAppearance(appearance: Appearance): ResolvedAppearance {
  return {
    font: appearance.font,
    accent: appearance.accent,
    localFont: appearance.localFont,
    background: appearance.background ?? defaultBackground,
    surface: appearance.surface ?? defaultSurface,
    motion: appearance.motion ?? defaultMotion,
  };
}

export function readAppearance(cookie: string | undefined): Appearance {
  if (!cookie) return defaultAppearance;
  try {
    // Request cookies may already be decoded. document.cookie keeps the encoded value.
    const value = JSON.parse(cookie.startsWith('{') ? cookie : decodeURIComponent(cookie));
    return normalizeAppearance(value);
  } catch {
    return defaultAppearance;
  }
}

export function serializeAppearance(appearance: Appearance): string {
  return encodeURIComponent(JSON.stringify(normalizeAppearance(appearance)));
}
