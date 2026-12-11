export const HIGHLIGHT_COLORS = ['amber', 'coral', 'sage', 'sky', 'lavender'] as const;
export type HighlightColor = typeof HIGHLIGHT_COLORS[number];

export const HIGHLIGHT_KINDS = ['text', 'area'] as const;
export type HighlightKind = typeof HIGHLIGHT_KINDS[number];

export type NormalizedRect = [number, number, number, number];

export type StudyHighlight = {
  id: string;
  docId: string;
  page: number;
  kind: HighlightKind;
  color: HighlightColor;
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

export const MAX_HIGHLIGHT_RECTS = 64;
export const MAX_HIGHLIGHT_QUOTE_LENGTH = 4000;
export const MAX_HIGHLIGHT_CONTEXT_LENGTH = 120;
export const MAX_HIGHLIGHT_ANNOTATION_LENGTH = 4000;

export function isHighlightColor(value: unknown): value is HighlightColor {
  return typeof value === 'string' && (HIGHLIGHT_COLORS as readonly string[]).includes(value);
}

export function isHighlightKind(value: unknown): value is HighlightKind {
  return typeof value === 'string' && (HIGHLIGHT_KINDS as readonly string[]).includes(value);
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
