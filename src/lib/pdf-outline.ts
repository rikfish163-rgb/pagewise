import { translate, type Locale } from './i18n.ts';

export type OutlineItem = {
  id: string;
  title: string;
  page: number;
  depth: number;
  children: OutlineItem[];
};

export type FlatOutlineEntry = {
  id: string;
  title: string;
  page: number;
  depth: number;
};

type RawPdfOutlineNode = {
  title?: string;
  dest?: string | unknown[] | null;
  items?: RawPdfOutlineNode[];
};

type PdfOutlineSource = {
  numPages: number;
  getOutline: () => Promise<RawPdfOutlineNode[] | null>;
  getDestination: (id: string) => Promise<unknown[] | null>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PDFDocumentProxy expects its internal RefProxy object.
  getPageIndex: (ref: any) => Promise<number>;
};

async function resolveDestPage(pdf: PdfOutlineSource, dest: string | unknown[] | null | undefined): Promise<number | null> {
  if (!dest) return null;
  try {
    const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
    if (!Array.isArray(explicit) || !explicit.length) return null;
    const ref = explicit[0];
    if (typeof ref === 'number' && Number.isInteger(ref)) {
      return Math.max(1, Math.min(pdf.numPages, ref + 1));
    }
    if (ref && typeof ref === 'object') {
      const idx = await pdf.getPageIndex(ref);
      if (Number.isInteger(idx) && idx >= 0) {
        return Math.max(1, Math.min(pdf.numPages, idx + 1));
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Extracts nested PDF bookmark outline items and resolves destination page numbers.
 * Never throws: returns an empty array if the PDF has no embedded bookmarks.
 */
export async function extractPdfOutline(pdf: PdfOutlineSource, maxItems = 250): Promise<OutlineItem[]> {
  let raw: RawPdfOutlineNode[] | null = null;
  try {
    raw = await pdf.getOutline();
  } catch {
    return [];
  }
  if (!Array.isArray(raw) || !raw.length) return [];

  const walk = async (
    nodes: readonly RawPdfOutlineNode[], depth: number, prefix: string, budget: { remaining: number }, level: number,
  ): Promise<OutlineItem[]> => {
    const out: OutlineItem[] = [];
    for (let i = 0; i < nodes.length && budget.remaining > 0; i += 1) {
      const node = nodes[i];
      const title = (node.title ?? '').replace(/\s+/g, ' ').trim();
      const id = `${prefix}-${i}`;
      const items = level < 4 && Array.isArray(node.items) ? node.items : [];
      if (!title) {
        out.push(...await walk(items, depth, id, budget, level + 1));
        continue;
      }
      const resolvedPage = await resolveDestPage(pdf, node.dest);
      budget.remaining -= 1;
      // A container without a destination can inherit a child's page even in the last slot.
      const onlyResolvePage = !budget.remaining && resolvedPage === null;
      const children = await walk(items, depth + 1, id, onlyResolvePage ? { remaining: 1 } : budget, level + 1);
      const page = resolvedPage ?? children[0]?.page ?? null;
      if (page === null) {
        budget.remaining += 1;
        continue;
      }
      out.push({ id, title, page, depth, children: onlyResolvePage ? [] : children });
    }
    return out;
  };

  return walk(raw, 0, 'toc', { remaining: Math.floor(maxItems) }, 0);
}

/**
 * Generates clean page-range section landmarks when a PDF/PPTX lacks embedded TOC bookmarks.
 */
export function buildFallbackPageOutline(pageCount: number, locale: Locale = 'zh-CN', chunkSize = 5): OutlineItem[] {
  if (!Number.isInteger(pageCount) || pageCount <= 0) return [];
  const step = pageCount <= 12 ? 3 : pageCount <= 40 ? chunkSize : 10;
  const out: OutlineItem[] = [];
  for (let start = 1; start <= pageCount; start += step) {
    const end = Math.min(pageCount, start + step - 1);
    const title = start === end
      ? translate(locale, '第 {0} 页', { 0: start })
      : translate(locale, '第 {0}–{1} 页', { 0: start, 1: end });
    out.push({
      id: `chunk-${start}`,
      title,
      page: start,
      depth: 0,
      children: [],
    });
  }
  return out;
}

export function flattenOutline(items: readonly OutlineItem[]): FlatOutlineEntry[] {
  const out: FlatOutlineEntry[] = [];
  const visit = (list: readonly OutlineItem[]) => {
    for (const item of list) {
      out.push({ id: item.id, title: item.title, page: item.page, depth: item.depth });
      if (item.children.length) visit(item.children);
    }
  };
  visit(items);
  return out;
}

export function filterOutlineEntries(entries: readonly FlatOutlineEntry[], query: string): FlatOutlineEntry[] {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return [...entries];
  return entries.filter(item =>
    item.title.toLocaleLowerCase().includes(term) || String(item.page).includes(term));
}

export function findActiveOutlineId(entries: readonly FlatOutlineEntry[], currentPage: number): string | null {
  let active: FlatOutlineEntry | null = null;
  for (const item of entries) {
    if (item.page <= currentPage) {
      if (!active || item.page >= active.page) active = item;
    }
  }
  return active?.id ?? entries[0]?.id ?? null;
}
