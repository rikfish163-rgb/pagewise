/**
 * Bounded in-memory LRU cache for recently viewed PDF/PPTX bytes and parsed
 * PPTX decks, plus coalesced hover prefetching for instant document switching.
 */

const MAX_BYTE_ENTRIES = 6;
const MAX_TOTAL_BYTES = 48 * 1024 * 1024;
const MAX_DECK_ENTRIES = 4;

const byteCache = new Map<string, ArrayBuffer>();
const inflightBytes = new Map<string, Promise<ArrayBuffer>>();
const deckCache = new Map<string, unknown>();
let totalCachedBytes = 0;

function touchBytes(url: string, bytes: ArrayBuffer) {
  byteCache.delete(url);
  byteCache.set(url, bytes);
}

function trimByteCache() {
  while (byteCache.size > MAX_BYTE_ENTRIES || totalCachedBytes > MAX_TOTAL_BYTES) {
    const oldest = byteCache.entries().next().value;
    if (!oldest) break;
    const [key, buf] = oldest;
    byteCache.delete(key);
    totalCachedBytes = Math.max(0, totalCachedBytes - buf.byteLength);
  }
}

export function getCachedDocumentBytes(url: string): ArrayBuffer | null {
  const hit = byteCache.get(url);
  if (!hit) return null;
  touchBytes(url, hit);
  return hit;
}

export function setCachedDocumentBytes(url: string, bytes: ArrayBuffer): void {
  if (!url || bytes.byteLength === 0 || bytes.byteLength > MAX_TOTAL_BYTES) return;
  const prev = byteCache.get(url);
  if (prev) {
    totalCachedBytes = Math.max(0, totalCachedBytes - prev.byteLength);
    byteCache.delete(url);
  }
  byteCache.set(url, bytes);
  totalCachedBytes += bytes.byteLength;
  trimByteCache();
}

export async function fetchDocumentBytesCached(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const cached = getCachedDocumentBytes(url);
  if (cached) return cached;

  let pending = inflightBytes.get(url);
  if (!pending) {
    pending = fetch(url, { credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`读取文件失败（${response.status}）`);
        const bytes = await response.arrayBuffer();
        setCachedDocumentBytes(url, bytes);
        return bytes;
      })
      .finally(() => {
        inflightBytes.delete(url);
      });
    inflightBytes.set(url, pending);
  }

  if (!signal) return pending;
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    pending!.then(
      (bytes) => {
        signal.removeEventListener('abort', onAbort);
        resolve(bytes);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export function prefetchDocumentBytes(url: string): void {
  if (!url || byteCache.has(url) || inflightBytes.has(url)) return;
  void fetchDocumentBytesCached(url).catch(() => {});
}

export function getCachedPptxDeck<T>(url: string): T | null {
  if (!deckCache.has(url)) return null;
  const hit = deckCache.get(url) as T;
  deckCache.delete(url);
  deckCache.set(url, hit);
  return hit;
}

export function setCachedPptxDeck<T>(url: string, deck: T): void {
  if (!url) return;
  deckCache.delete(url);
  deckCache.set(url, deck);
  while (deckCache.size > MAX_DECK_ENTRIES) {
    const oldestKey = deckCache.keys().next().value;
    if (!oldestKey) break;
    deckCache.delete(oldestKey);
  }
}

export function evictCachedDocument(url: string): void {
  const prev = byteCache.get(url);
  if (prev) {
    totalCachedBytes = Math.max(0, totalCachedBytes - prev.byteLength);
    byteCache.delete(url);
  }
  deckCache.delete(url);
}
