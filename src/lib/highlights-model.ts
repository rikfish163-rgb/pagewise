export const HIGHLIGHT_COLORS = ['amber', 'coral', 'sage', 'sky', 'lavender'] as const;
export type HighlightColor = typeof HIGHLIGHT_COLORS[number];

/** Everyday 2-tone UI subset (keeps all 5 DB/API colors readable and compatible). */
export const SIMPLE_HIGHLIGHT_COLORS = ['amber', 'coral'] as const;
export type SimpleHighlightColor = typeof SIMPLE_HIGHLIGHT_COLORS[number];

export const SIMPLE_HIGHLIGHT_LABELS: Record<SimpleHighlightColor, string> = {
  amber: '重点高亮',
  coral: '疑问标记',
};

export const HIGHLIGHT_PALETTE_COLORS = [
  'amber',
  'terracotta',
  'coral',
  'rose',
  'sage',
  'teal',
  'sky',
  'lavender',
] as const;
export type HighlightPaletteColor = typeof HIGHLIGHT_PALETTE_COLORS[number];

export const HIGHLIGHT_PEN_TYPES = ['highlight', 'underline', 'squiggly', 'strike', 'freehand'] as const;
export type HighlightPenType = typeof HIGHLIGHT_PEN_TYPES[number];

export const HIGHLIGHT_STROKE_WIDTHS = ['thin', 'medium', 'thick'] as const;
export type HighlightStrokeWidth = typeof HIGHLIGHT_STROKE_WIDTHS[number];

export type HighlightStyle = {
  penType: HighlightPenType;
  strokeWidth: HighlightStrokeWidth;
  paletteColor: HighlightPaletteColor;
  /** Normalized [x, y] polyline vertices in [0, 1] for freehand ink strokes */
  points?: Array<[number, number]>;
};

export const HIGHLIGHT_KINDS = ['text', 'area'] as const;
export type HighlightKind = typeof HIGHLIGHT_KINDS[number];

export type NormalizedRect = [number, number, number, number];

export type StudyHighlight = {
  id: string;
  docId: string;
  page: number;
  kind: HighlightKind;
  color: HighlightColor;
  style?: HighlightStyle;
  quote?: string;
  prefix?: string;
  suffix?: string;
  rects: NormalizedRect[];
  annotation?: string;
  threadId?: string;
  noteId?: string;
  createdAt: number;
  updatedAt: number;
};

export type HighlightCreateInput = {
  id?: string;
  docId: string;
  page: number;
  kind?: HighlightKind;
  color?: HighlightColor;
  style?: HighlightStyle;
  quote?: string;
  prefix?: string;
  suffix?: string;
  rects: NormalizedRect[];
  annotation?: string;
  threadId?: string;
  noteId?: string;
};

export type HighlightUpdateInput = {
  color?: HighlightColor;
  style?: HighlightStyle | null;
  annotation?: string | null;
  threadId?: string | null;
  noteId?: string | null;
  rects?: NormalizedRect[];
};

export const HIGHLIGHT_COLOR_LABELS: Record<HighlightColor, string> = {
  amber: '核心概念',
  coral: '疑难卡点',
  sage: '证明与例题',
  sky: '定义与公式',
  lavender: '拓展与关联',
};

export const HIGHLIGHT_PALETTE_LABELS: Record<HighlightPaletteColor, string> = {
  amber: '琥珀黄',
  terracotta: '赤陶橙',
  coral: '珊瑚红',
  rose: '玫瑰粉',
  sage: '鼠尾草绿',
  teal: '青瓷绿',
  sky: '晴空蓝',
  lavender: '丁香紫',
};

export const HIGHLIGHT_PEN_LABELS: Record<HighlightPenType, string> = {
  highlight: '荧光高亮',
  underline: '直线下划线',
  squiggly: '波浪划线',
  strike: '删除线',
  freehand: '自由划线笔',
};

export const HIGHLIGHT_STROKE_LABELS: Record<HighlightStrokeWidth, string> = {
  thin: '细',
  medium: '中',
  thick: '粗',
};

export function paletteToBaseColor(palette: HighlightPaletteColor): HighlightColor {
  switch (palette) {
    case 'amber':
    case 'terracotta':
      return 'amber';
    case 'coral':
    case 'rose':
      return 'coral';
    case 'sage':
    case 'teal':
      return 'sage';
    case 'sky':
      return 'sky';
    case 'lavender':
      return 'lavender';
  }
}

export const MAX_HIGHLIGHT_RECTS = 64;
export const MAX_HIGHLIGHT_POINTS = 256;
export const MAX_HIGHLIGHT_QUOTE_LENGTH = 4000;
export const MAX_HIGHLIGHT_CONTEXT_LENGTH = 120;
export const MAX_HIGHLIGHT_ANNOTATION_LENGTH = 4000;

export function isHighlightColor(value: unknown): value is HighlightColor {
  return typeof value === 'string' && (HIGHLIGHT_COLORS as readonly string[]).includes(value);
}

export function isHighlightPaletteColor(value: unknown): value is HighlightPaletteColor {
  return typeof value === 'string' && (HIGHLIGHT_PALETTE_COLORS as readonly string[]).includes(value);
}

export function isHighlightPenType(value: unknown): value is HighlightPenType {
  return typeof value === 'string' && (HIGHLIGHT_PEN_TYPES as readonly string[]).includes(value);
}

export function isHighlightStrokeWidth(value: unknown): value is HighlightStrokeWidth {
  return typeof value === 'string' && (HIGHLIGHT_STROKE_WIDTHS as readonly string[]).includes(value);
}

export function isHighlightKind(value: unknown): value is HighlightKind {
  return typeof value === 'string' && (HIGHLIGHT_KINDS as readonly string[]).includes(value);
}

export function sanitizeHighlightStyle(value: unknown, fallbackColor: HighlightColor = 'amber'): HighlightStyle | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const penType: HighlightPenType = isHighlightPenType(raw.penType) ? raw.penType : 'highlight';
  const strokeWidth: HighlightStrokeWidth = isHighlightStrokeWidth(raw.strokeWidth) ? raw.strokeWidth : 'medium';
  const paletteColor: HighlightPaletteColor = isHighlightPaletteColor(raw.paletteColor)
    ? raw.paletteColor
    : fallbackColor;
  let points: Array<[number, number]> | undefined;
  if (Array.isArray(raw.points) && raw.points.length >= 2) {
    const valid: Array<[number, number]> = [];
    const step = raw.points.length > MAX_HIGHLIGHT_POINTS ? raw.points.length / MAX_HIGHLIGHT_POINTS : 1;
    for (let i = 0; i < raw.points.length && valid.length < MAX_HIGHLIGHT_POINTS; i += step) {
      const pt = raw.points[Math.floor(i)];
      if (
        Array.isArray(pt) &&
        pt.length === 2 &&
        typeof pt[0] === 'number' &&
        typeof pt[1] === 'number' &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1])
      ) {
        const clamp01 = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 10000) / 10000;
        valid.push([clamp01(pt[0]), clamp01(pt[1])]);
      }
    }
    if (valid.length >= 2) points = valid;
  }
  return {
    penType,
    strokeWidth,
    paletteColor,
    ...(points ? { points } : {}),
  };
}

export function isValidNormalizedRect(value: unknown): value is NormalizedRect {
  if (!Array.isArray(value) || value.length !== 4) return false;
  const [x, y, w, h] = value;
  if (
    typeof x !== 'number' || typeof y !== 'number' || typeof w !== 'number' || typeof h !== 'number' ||
    !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)
  ) return false;
  return x >= 0 && y >= 0 && x <= 1 && y <= 1 && w > 0 && h > 0 && w <= 1 && h <= 1 &&
    x + w <= 1.0001 && y + h <= 1.0001;
}

export function normalizeHighlightRect(rect: NormalizedRect): NormalizedRect {
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const round = (v: number) => Math.round(v * 100000) / 100000;
  const x = round(clamp01(rect[0]));
  const y = round(clamp01(rect[1]));
  const w = round(Math.min(1 - x, clamp01(rect[2])));
  const h = round(Math.min(1 - y, clamp01(rect[3])));
  return [x, y, w, h];
}

export function highlightBounds(rects: readonly NormalizedRect[]): NormalizedRect | null {
  if (!rects.length) return null;
  let minX = 1, minY = 1, maxX = 0, maxY = 0;
  for (const [x, y, w, h] of rects) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x + w > maxX) maxX = x + w;
    if (y + h > maxY) maxY = y + h;
  }
  const width = maxX - minX;
  const height = maxY - minY;
  if (width <= 0 || height <= 0) return null;
  const normalized = normalizeHighlightRect([minX, minY, width, height]);
  return normalized[2] > 0 && normalized[3] > 0 ? normalized : null;
}

export function hitTestHighlights(
  highlights: readonly StudyHighlight[],
  nx: number,
  ny: number,
  pad = 0.003,
): StudyHighlight | undefined {
  let best: StudyHighlight | undefined;
  let bestArea = Infinity;
  for (const h of highlights) {
    for (const [x, y, w, hgt] of h.rects) {
      if (nx >= x - pad && nx <= x + w + pad && ny >= y - pad && ny <= y + hgt + pad) {
        const area = w * hgt;
        if (area < bestArea) {
          bestArea = area;
          best = h;
        }
      }
    }
  }
  return best;
}

export type HighlightAutoFocusToken = {
  targetId: string;
  awaitingPersisted: boolean;
  focusedOptimistic?: boolean;
};

export function createHighlightAutoFocusToken(optimisticId: string): HighlightAutoFocusToken {
  return { targetId: optimisticId, awaitingPersisted: true, focusedOptimistic: false };
}

export function resolveHighlightAutoFocusToken(
  token: HighlightAutoFocusToken | null,
  optimisticId: string,
  savedId: string | null,
): HighlightAutoFocusToken | null {
  if (!token || token.targetId !== optimisticId) return token;
  if (!savedId) return null;
  if (savedId === optimisticId) {
    return token.focusedOptimistic ? null : { targetId: savedId, awaitingPersisted: false, focusedOptimistic: false };
  }
  return { targetId: savedId, awaitingPersisted: false, focusedOptimistic: false };
}

export function consumeHighlightAutoFocusToken(
  token: HighlightAutoFocusToken | null,
  activeId: string,
): HighlightAutoFocusToken | null {
  if (!token || token.targetId !== activeId) return token;
  return token.awaitingPersisted ? { ...token, focusedOptimistic: true } : null;
}

/**
 * Serializes highlight PATCH/DELETE mutations behind an in-flight POST create
 * for the optimistic ID, resolving any optimistic -> persisted ID alias so early
 * autosaves never hit 404 or drop typed annotations.
 */
export type HighlightMutationCoordinator = {
  registerCreate: (optimisticId: string, promise: Promise<StudyHighlight | null>) => void;
  resolveTargetId: (id: string) => Promise<string | null>;
};

export function createHighlightMutationCoordinator(): HighlightMutationCoordinator {
  const pendingCreates = new Map<string, Promise<StudyHighlight | null>>();
  const idAliases = new Map<string, string>();

  return {
    registerCreate(optimisticId, promise) {
      const tracked = promise.then(
        saved => {
          pendingCreates.delete(optimisticId);
          if (saved && saved.id !== optimisticId) {
            idAliases.set(optimisticId, saved.id);
          }
          return saved ?? null;
        },
        () => {
          pendingCreates.delete(optimisticId);
          return null;
        },
      );
      pendingCreates.set(optimisticId, tracked);
    },
    async resolveTargetId(id) {
      const pending = pendingCreates.get(id);
      if (pending) {
        const saved = await pending;
        if (!saved) return null;
        return saved.id;
      }
      return idAliases.get(id) ?? id;
    },
  };
}
