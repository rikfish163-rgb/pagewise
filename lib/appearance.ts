export const appearanceCookie = 'pagewise-appearance';

export const fontLabels = {
  sans: '系统黑体',
  google: 'Google Sans',
  figtree: 'Figtree',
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
  white: '纯白',
  black: '纯黑',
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

export const styleLabels = {
  apple: 'Apple · 静谧白',
  linear: 'Linear · 深夜轨道',
  claude: 'Claude · 安静纸面',
  spotify: 'Spotify · 沉浸绿',
  stripe: 'Stripe · 彩虹金融',
  ferrari: 'Ferrari · 竞速红',
  airbnb: 'Airbnb · 柔和旅居',
  nvidia: 'NVIDIA · 荧光工程',
  cursor: 'Cursor · 工具灰',
  starbucks: 'Starbucks · 森林金',
} as const;

export const styleDescriptions = {
  apple: '留白、克制、像一张被擦亮的白纸',
  linear: '深色轨道、细边框、为高频工作压缩层级',
  claude: '纸张、衬线、温和陶土色与长阅读节奏',
  spotify: '暗色沉浸、荧光绿、把关键动作推到前景',
  stripe: '冷白底、蓝紫渐变、轻盈但有金融工具的秩序',
  ferrari: '黑红对比、硬朗边角、明确而快速的动作反馈',
  airbnb: '珊瑚粉、柔和圆角、让项目与资料更有亲和力',
  nvidia: '黑底网格、酸绿标记、偏工程化的紧凑信息密度',
  cursor: '暖灰纸面、橙色提示、像一张干净的工作台',
  starbucks: '深森林绿、奶油白、金色点缀与慢速阅读氛围',
} as const;

export const styleOptions = [
  { value: 'apple', accent: 'blue', font: 'sans', background: 'paper', surface: 'crisp' },
  { value: 'linear', accent: 'slate', font: 'google', background: 'dusk', surface: 'crisp' },
  { value: 'claude', accent: 'clay', font: 'serif', background: 'linen', surface: 'balanced' },
  { value: 'spotify', accent: 'pine', font: 'google', background: 'dusk', surface: 'crisp' },
  { value: 'stripe', accent: 'plum', font: 'figtree', background: 'mist', surface: 'frosted' },
  { value: 'ferrari', accent: 'clay', font: 'figtree', background: 'paper', surface: 'crisp' },
  { value: 'airbnb', accent: 'plum', font: 'figtree', background: 'paper', surface: 'balanced' },
  { value: 'nvidia', accent: 'pine', font: 'sans', background: 'grid', surface: 'crisp' },
  { value: 'cursor', accent: 'amber', font: 'figtree', background: 'paper', surface: 'balanced' },
  { value: 'starbucks', accent: 'pine', font: 'serif', background: 'sage', surface: 'balanced' },
] as const;

export type Typeface = keyof typeof fontLabels | 'local';
export type Accent = keyof typeof accentLabels;
export type BackgroundPreset = keyof typeof backgroundLabels;
export type SurfaceStyle = keyof typeof surfaceLabels;
export type StylePreset = keyof typeof styleLabels;
export type BackgroundMotion = 'on' | 'off';

const baseBackground: BackgroundPreset = 'paper';
export const defaultBackground: BackgroundPreset = 'paper';
export const defaultSurface: SurfaceStyle = 'balanced';
export const defaultMotion: BackgroundMotion = 'on';
export const defaultStyle: StylePreset = 'apple';
// A first visit, a missing cookie and an unreadable cookie all start from one complete style.
// Legacy cookies without a style keep their own font and accent, and resolvedAppearance adds
// only the style's background and material. A single invalid field falls back to this base so
// it never rewrites the other saved fields.
const baseAppearance: Appearance = { font: 'sans', accent: 'blue', localFont: '' };

const defaultStyleOption = styleOptions.find(option => option.value === defaultStyle)!;
export const defaultAppearance: Appearance = {
  ...baseAppearance,
  style: defaultStyle,
  accent: defaultStyleOption.accent,
  font: defaultStyleOption.font,
  background: defaultStyleOption.background,
  surface: defaultStyleOption.surface,
  motion: defaultMotion,
};

export type Appearance = {
  font: Typeface;
  accent: Accent;
  localFont: string;
  style?: StylePreset;
  background?: BackgroundPreset;
  surface?: SurfaceStyle;
  motion?: BackgroundMotion;
};

export type ResolvedAppearance = {
  font: Typeface;
  accent: Accent;
  localFont: string;
  style: StylePreset;
  background: BackgroundPreset;
  surface: SurfaceStyle;
  motion: BackgroundMotion;
};

export function localFontName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const name = value.trim();
  return name.length <= 80 && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._()-]*$/u.test(name) ? name : '';
}

export function normalizeAppearance(input: unknown): Appearance {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ...defaultAppearance };
  const value = input as Record<string, unknown>;
  const localFont = localFontName(value.localFont);
  const font: Typeface = value.font === 'local' && localFont
    ? 'local'
    : typeof value.font === 'string' && Object.hasOwn(fontLabels, value.font)
      ? (value.font as keyof typeof fontLabels)
      : baseAppearance.font;
  const accent: Accent = typeof value.accent === 'string' && Object.hasOwn(accentLabels, value.accent)
    ? (value.accent as Accent)
    : baseAppearance.accent;

  const result: Appearance = { font, accent, localFont };

  if (typeof value.style === 'string' && Object.hasOwn(styleLabels, value.style)) {
    result.style = value.style as StylePreset;
  }

  if (
    typeof value.background === 'string' &&
    Object.hasOwn(backgroundLabels, value.background) &&
    value.background !== baseBackground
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

  if (value.motion === 'on' || value.motion === 'off') {
    result.motion = value.motion;
  }

  return result;
}

export function resolvedAppearance(appearance: Appearance): ResolvedAppearance {
  const style = appearance.style ?? defaultStyle;
  const preset = styleOptions.find(option => option.value === style)!;
  return {
    font: appearance.font,
    accent: appearance.accent,
    localFont: appearance.localFont,
    style,
    background: appearance.background ?? preset.background,
    surface: appearance.surface ?? preset.surface,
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
