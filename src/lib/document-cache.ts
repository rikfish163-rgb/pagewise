/**
 * Two-tier bounded LRU cache (L1 in-memory + L2 IndexedDB) for recently viewed
 * PDF/PPTX bytes and parsed PPTX decks, plus coalesced hover prefetching for
 * instant document switching and cross-reload zero-latency opens.
 */

const MAX_BYTE_ENTRIES = 8;
const MAX_TOTAL_BYTES = 96 * 1024 * 1024;
const MAX_DECK_ENTRIES = 4;

const IDB_NAME = 'pagewise-doc-cache-v1';
const IDB_STORE = 'docs';
const IDB_MAX_ENTRIES = 12;
const IDB_MAX_BYTES = 128 * 1024 * 1024;

type StoredDocRecord = {
  url: string;
  bytes: ArrayBuffer;
  size: number;
  updatedAt: number;
};

const byteCache = new Map<string, ArrayBuffer>();
// Deleted document IDs are never reused. Late PDF/PPTX work can outlive the reader.
const deletedUrls = new Set<string>();
const inflightBytes = new Map<string, Promise<ArrayBuffer>>();
const deckCache = new Map<string, unknown>();
let totalCachedBytes = 0;
let idbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          const store = db.createObjectStore(IDB_STORE, { keyPath: 'url' });
          store.createIndex('updatedAt', 'updatedAt');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function readIdbBytes(url: string): Promise<ArrayBuffer | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise<ArrayBuffer | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(url);
      req.onsuccess = () => {
        const record = req.result as StoredDocRecord | undefined;
        if (!record?.bytes || record.bytes.byteLength === 0) {
          resolve(null);
          return;
        }
        try {
          store.put({ ...record, updatedAt: Date.now() });
        } catch {
          // Best-effort LRU touch.
        }
        resolve(record.bytes);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIdbBytes(url: string, bytes: ArrayBuffer): Promise<void> {
  if (bytes.byteLength === 0 || bytes.byteLength > IDB_MAX_BYTES) return;
  const db = await openCacheDb();
  if (!db || deletedUrls.has(url)) return;
  try {
    const copy = bytes.slice(0);
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put({ url, bytes: copy, size: copy.byteLength, updatedAt: Date.now() } satisfies StoredDocRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as StoredDocRecord[]).sort((a, b) => a.updatedAt - b.updatedAt);
        let total = rows.reduce((sum, item) => sum + (item.size || item.bytes?.byteLength || 0), 0);
        let count = rows.length;
        for (const row of rows) {
          if (count <= IDB_MAX_ENTRIES && total <= IDB_MAX_BYTES) break;
          if (row.url === url) continue;
          store.delete(row.url);
          total -= row.size || row.bytes?.byteLength || 0;
          count -= 1;
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

async function deleteIdbBytes(url: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(url);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Best-effort eviction.
  }
}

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

export async function getCachedDocumentBytesAsync(url: string): Promise<ArrayBuffer | null> {
  const mem = getCachedDocumentBytes(url);
  if (mem) return mem;
  if (!url || deletedUrls.has(url)) return null;
  const persisted = await readIdbBytes(url);
  if (persisted && !deletedUrls.has(url)) {
    setCachedDocumentBytesMemoryOnly(url, persisted);
    return persisted;
  }
  return null;
}

function setCachedDocumentBytesMemoryOnly(url: string, bytes: ArrayBuffer): void {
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

export function setCachedDocumentBytes(url: string, bytes: ArrayBuffer): void {
  if (!url || deletedUrls.has(url) || bytes.byteLength === 0 || bytes.byteLength > MAX_TOTAL_BYTES) return;
  setCachedDocumentBytesMemoryOnly(url, bytes);
  void writeIdbBytes(url, bytes);
}

export async function fetchDocumentBytesCached(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  if (deletedUrls.has(url)) throw new DOMException('Document deleted', 'AbortError');
  const cached = getCachedDocumentBytes(url);
  if (cached) return cached;

  let pending = inflightBytes.get(url);
  if (!pending) {
    pending = (async () => {
      const persisted = await getCachedDocumentBytesAsync(url);
      if (deletedUrls.has(url)) throw new DOMException('Document deleted', 'AbortError');
      if (persisted) return persisted;
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`读取文件失败（${response.status}）`);
      const bytes = await response.arrayBuffer();
      setCachedDocumentBytes(url, bytes);
      return bytes;
    })().finally(() => {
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
  if (!url || deletedUrls.has(url) || byteCache.has(url) || inflightBytes.has(url)) return;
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
  if (!url || deletedUrls.has(url)) return;
  deckCache.delete(url);
  deckCache.set(url, deck);
  while (deckCache.size > MAX_DECK_ENTRIES) {
    const oldestKey = deckCache.keys().next().value;
    if (!oldestKey) break;
    deckCache.delete(oldestKey);
  }
}

export function evictCachedDocument(url: string): void {
  deletedUrls.add(url);
  const prev = byteCache.get(url);
  if (prev) {
    totalCachedBytes = Math.max(0, totalCachedBytes - prev.byteLength);
    byteCache.delete(url);
  }
  deckCache.delete(url);
  void deleteIdbBytes(url);
}
