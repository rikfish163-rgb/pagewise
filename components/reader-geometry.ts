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

export type TextRunBounds = {left: number; right: number; top: number; bottom: number};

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
