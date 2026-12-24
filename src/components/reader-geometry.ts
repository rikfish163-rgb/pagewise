export type Rect = [number, number, number, number];
const clamp = (v: number) => Math.max(0, Math.min(1, v));
export function normalizedRect(a: number[], b: number[], box: {left: number; top: number; width: number; height: number}): Rect | null {
  if (!box.width || !box.height) return null;
  const x1 = clamp((Math.min(a[0], b[0]) - box.left) / box.width);
  const y1 = clamp((Math.min(a[1], b[1]) - box.top) / box.height);
  const x2 = clamp((Math.max(a[0], b[0]) - box.left) / box.width);
  const y2 = clamp((Math.max(a[1], b[1]) - box.top) / box.height);
  if ((x2-x1)*box.width < 3 || (y2-y1)*box.height < 3) return null;
  return [x1,y1,x2-x1,y2-y1];
}
export function pixelRect(rect: number[], width: number, height: number): Rect {
  const x = Math.floor(clamp(rect[0]) * width), y = Math.floor(clamp(rect[1]) * height);
  return [x, y, Math.max(1, Math.ceil(Math.min(1-clamp(rect[0]), rect[2])*width)), Math.max(1, Math.ceil(Math.min(1-clamp(rect[1]), rect[3])*height))];
}
export function pageWithin(page: number, count: number) { return Math.max(1, Math.min(Math.max(1,count), Math.floor(page) || 1)); }

// Compare with the workspace's raw page, even when the visible page was already clamped.
export function syncReaderPage(requested: number, count: number, workspacePage: number, onPage: (page: number) => void) {
  const page = pageWithin(requested, count);
  if (count > 0 && page !== workspacePage) onPage(page);
  return page;
}

export type TextRunBounds = {left: number; right: number; top: number; bottom: number};
export type PageBoxBounds = {left: number; top: number; width: number; height: number};
export type ClientRectLike = {left: number; top: number; right: number; bottom: number; width: number; height: number};

const round5 = (v: number) => Math.round(v * 100000) / 100000;

function encloses(outer: Rect, inner: Rect, eps = 0.004): boolean {
  return (
    inner[0] >= outer[0] - eps &&
    inner[1] >= outer[1] - eps &&
    inner[0] + inner[2] <= outer[0] + outer[2] + eps &&
    inner[1] + inner[3] <= outer[1] + outer[3] + eps
  );
}

/**
 * Convert DOM Range client rects into clean, merged, per-line normalized [0..1] rects.
 * Filters zero-area and multi-line wrapper rects, merges horizontally adjacent/overlapping
 * runs on the same line, and caps the output at `maxRects` (default 64).
 */
export function mergeSelectionRects(
  clientRects: Iterable<ClientRectLike>,
  pageBox: PageBoxBounds,
  maxRects = 64,
): Rect[] {
  if (!pageBox.width || !pageBox.height || maxRects <= 0) return [];

  const candidates: Rect[] = [];
  for (const raw of clientRects) {
    if (!Number.isFinite(raw.left) || !Number.isFinite(raw.top) || !Number.isFinite(raw.right) || !Number.isFinite(raw.bottom)) continue;
    if (raw.width <= 0 || raw.height <= 0) continue;
    const x1 = clamp((raw.left - pageBox.left) / pageBox.width);
    const y1 = clamp((raw.top - pageBox.top) / pageBox.height);
    const x2 = clamp((raw.right - pageBox.left) / pageBox.width);
    const y2 = clamp((raw.bottom - pageBox.top) / pageBox.height);
    const w = x2 - x1;
    const h = y2 - y1;
    if (w * pageBox.width < 1.5 || h * pageBox.height < 1.5) continue;
    candidates.push([x1, y1, w, h]);
  }
  if (!candidates.length) return [];

  // Drop wrapper container rects that enclose multiple lines of finer child rects.
  const filtered = candidates.length < 2
    ? candidates
    : candidates.filter((rect, i) => {
        const children: Rect[] = [];
        for (let j = 0; j < candidates.length; j++) {
          if (i === j) continue;
          const other = candidates[j];
          const areaOther = other[2] * other[3];
          const areaRect = rect[2] * rect[3];
          if (areaOther < areaRect * 0.92 && encloses(rect, other)) {
            children.push(other);
          }
        }
        if (children.length < 2) return true;
        // Wrapper if enclosed children span distinct lines or rect is much taller than enclosed runs.
        let minCy = Infinity, maxCy = -Infinity, maxChildH = 0;
        for (const child of children) {
          const cy = child[1] + child[3] / 2;
          if (cy < minCy) minCy = cy;
          if (cy > maxCy) maxCy = cy;
          if (child[3] > maxChildH) maxChildH = child[3];
        }
        const spansMultipleLines = maxCy - minCy > Math.max(0.008, maxChildH * 0.5);
        const oversizedHeight = maxChildH > 0 && rect[3] > maxChildH * 1.65;
        return !(spansMultipleLines || oversizedHeight);
      });

  const sorted = [...filtered].sort((a, b) => {
    const cyA = a[1] + a[3] / 2;
    const cyB = b[1] + b[3] / 2;
    return cyA !== cyB ? cyA - cyB : a[0] - b[0];
  });

  type LineGroup = { centerY: number; avgH: number; rects: Rect[] };
  const lines: LineGroup[] = [];

  for (const rect of sorted) {
    const cy = rect[1] + rect[3] / 2;
    const h = rect[3];
    let target: LineGroup | undefined;
    for (let i = lines.length - 1; i >= 0; i--) {
      const group = lines[i];
      const minH = Math.min(h, group.avgH);
      const maxH = Math.max(h, group.avgH);
      const centerTol = Math.max(0.006, minH * 0.35);
      if (Math.abs(cy - group.centerY) <= centerTol && minH / maxH >= 0.65) {
        target = group;
        break;
      }
      if (cy - group.centerY > Math.max(0.02, maxH)) break;
    }
    if (target) {
      const n = target.rects.length;
      target.centerY = (target.centerY * n + cy) / (n + 1);
      target.avgH = (target.avgH * n + h) / (n + 1);
      target.rects.push(rect);
    } else {
      lines.push({ centerY: cy, avgH: h, rects: [rect] });
    }
  }

  const merged: Rect[] = [];
  for (const line of lines) {
    line.rects.sort((a, b) => a[0] - b[0]);
    let current = line.rects[0];
    for (let i = 1; i < line.rects.length; i++) {
      const next = line.rects[i];
      const minH = Math.min(current[3], next[3]);
      const gapTolerance = Math.min(0.024, Math.max(0.012, minH * 0.9));
      if (next[0] <= current[0] + current[2] + gapTolerance) {
        const x1 = Math.min(current[0], next[0]);
        const y1 = Math.min(current[1], next[1]);
        const x2 = Math.max(current[0] + current[2], next[0] + next[2]);
        const y2 = Math.max(current[1] + current[3], next[1] + next[3]);
        current = [x1, y1, x2 - x1, y2 - y1];
      } else {
        merged.push(current);
        current = next;
      }
    }
    merged.push(current);
  }

  merged.sort((a, b) => (a[1] !== b[1] ? a[1] - b[1] : a[0] - b[0]));

  return merged.slice(0, maxRects).map(([x, y, w, h]) => {
    const rx = round5(clamp(x));
    const ry = round5(clamp(y));
    const rw = round5(Math.min(1 - rx, clamp(w)));
    const rh = round5(Math.min(1 - ry, clamp(h)));
    return [rx, ry, rw, rh] as Rect;
  }).filter(([, , w, h]) => w > 0 && h > 0);
}

export function rectsBounds(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null;
  let minX = 1, minY = 1, maxX = 0, maxY = 0;
  for (const [x, y, w, h] of rects) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x + w > maxX) maxX = x + w;
    if (y + h > maxY) maxY = y + h;
  }
  const w = round5(clamp(maxX - minX));
  const h = round5(clamp(maxY - minY));
  if (w <= 0 || h <= 0) return null;
  return [round5(clamp(minX)), round5(clamp(minY)), w, h];
}

export function selectionMenuPosition(line: TextRunBounds, viewport: TextRunBounds, menu: {width: number; height: number}) {
  const inset = 4, gap = 8;
  const below = viewport.bottom - line.bottom, above = line.top - viewport.top;
  const y = below >= menu.height + gap + inset || below >= above
    ? line.bottom + gap : line.top - gap - menu.height;
  const x = (line.left + line.right - menu.width) / 2;
  return {
    left: Math.max(viewport.left + inset, Math.min(x, viewport.right - inset - menu.width)),
    top: Math.max(viewport.top + inset, Math.min(y, viewport.bottom - inset - menu.height)),
  };
}

export function nearestTextRun<T extends TextRunBounds>(runs: readonly T[], x: number, y: number): T | undefined {
  let nearest: T | undefined;
  let vertical = Infinity, horizontal = Infinity;
  for (const run of runs) {
    const dy = Math.max(run.top - y, y - run.bottom, 0);
    const dx = Math.max(run.left - x, x - run.right, 0);
    // A far-right or far-left endpoint should stay on the line under the pointer.
    if (dy < vertical || (dy === vertical && dx < horizontal)) {
      nearest = run;
      vertical = dy;
      horizontal = dx;
    }
  }
  return nearest;
}
