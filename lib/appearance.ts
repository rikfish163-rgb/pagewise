export const appearanceCookie = 'pagewise-appearance';

export const backgroundLabels = {
  paper: '柔和',
  white: '纯白',
  black: '纯黑',
} as const;

export type BackgroundPreset = keyof typeof backgroundLabels;
export type BackgroundMotion = 'on' | 'off';

export const defaultBackground: BackgroundPreset = 'paper';
export const defaultMotion: BackgroundMotion = 'on';

export type Appearance = {
  background?: BackgroundPreset;
  motion?: BackgroundMotion;
};

export type ResolvedAppearance = {
  background: BackgroundPreset;
  motion: BackgroundMotion;
};

export const defaultAppearance: Appearance = {
  background: defaultBackground,
  motion: defaultMotion,
};

export function normalizeAppearance(input: unknown): Appearance {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ...defaultAppearance };
  }
  const value = input as Record<string, unknown>;
  const result: Appearance = {};

  if (
    typeof value.background === 'string' &&
    Object.hasOwn(backgroundLabels, value.background) &&
    value.background !== defaultBackground
  ) {
    result.background = value.background as BackgroundPreset;
  }

  if (value.motion === 'on' || value.motion === 'off') {
    result.motion = value.motion;
  }

  return result;
}

export function resolvedAppearance(appearance: Appearance): ResolvedAppearance {
  return {
    background: appearance.background ?? defaultBackground,
    motion: appearance.motion ?? defaultMotion,
  };
}

export function readAppearance(cookie: string | undefined): Appearance {
  if (!cookie) return defaultAppearance;
  try {
    const value = JSON.parse(cookie.startsWith('{') ? cookie : decodeURIComponent(cookie));
    return normalizeAppearance(value);
  } catch {
    return defaultAppearance;
  }
}

export function serializeAppearance(appearance: Appearance): string {
  return encodeURIComponent(JSON.stringify(normalizeAppearance(appearance)));
}
