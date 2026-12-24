import type { PageHighlightBadge } from '../lib/v4-memory-contract.ts';

export type PageRenderState = 'loading' | 'error' | 'empty-text' | 'ready';

export function pageRenderState(input: { busy: boolean; error: string; hasText: boolean }): PageRenderState {
  if (input.busy) return 'loading';
  if (input.error) return 'error';
  return input.hasText ? 'ready' : 'empty-text';
}

export function annotationsVisible(state: PageRenderState) {
  return state === 'ready' || state === 'empty-text';
}

export function pageWeakness(badges: readonly PageHighlightBadge[] | undefined, docId: string, page: number) {
  let weakest: PageHighlightBadge | undefined;
  for (const badge of badges ?? []) {
    if (badge.docId !== docId || badge.page !== page || (badge.band !== 'weak' && badge.band !== 'shaky')) continue;
    if (!weakest || badge.retrievabilityPct < weakest.retrievabilityPct) weakest = badge;
  }
  return weakest;
}
