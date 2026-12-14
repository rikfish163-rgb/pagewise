export const CHUNK_RELOAD_STORAGE_KEY = 'pagewise:chunk-reload-at';
export const CHUNK_RELOAD_COOLDOWN_MS = 30_000;

const DYNAMIC_IMPORT_ERROR_PATTERNS = [
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /Unable to preload CSS for/i,
  /Loading (?:CSS )?chunk [\w-]+ failed/i,
  /ChunkLoadError/i,
];

function extractErrorMessage(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) {
    return `${error.name} ${error.message}`;
  }
  if (typeof error === 'object') {
    const obj = error as { name?: unknown; message?: unknown; reason?: unknown };
    const parts = [
      typeof obj.name === 'string' ? obj.name : '',
      typeof obj.message === 'string' ? obj.message : '',
      obj.reason ? extractErrorMessage(obj.reason) : '',
    ].filter(Boolean);
    return parts.join(' ');
  }
  return '';
}

/**
 * Returns true only for stale JS/CSS chunk or ES dynamic import failures after a deployment.
 * Deliberately ignores generic API fetch errors (`TypeError: Failed to fetch`) so offline API calls never trigger reloads.
 */
export function isDynamicImportError(error: unknown): boolean {
  const msg = extractErrorMessage(error);
  if (!msg) return false;
  return DYNAMIC_IMPORT_ERROR_PATTERNS.some((pattern) => pattern.test(msg));
}

export type ChunkReloadDeps = {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  now?: () => number;
  reload?: () => void;
  cooldownMs?: number;
};

/**
 * Reloads the page at most once per cooldown window (guarded by sessionStorage) when a stale chunk error occurs.
 * Returns true if a reload was triggered, false otherwise.
 */
export function recoverFromChunkError(error: unknown, deps: ChunkReloadDeps = {}): boolean {
  if (!isDynamicImportError(error)) return false;

  const storage =
    deps.storage !== undefined
      ? deps.storage
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.sessionStorage;
            } catch {
              return null;
            }
          })()
        : null;

  const now = deps.now ? deps.now() : Date.now();
  const cooldownMs = deps.cooldownMs ?? CHUNK_RELOAD_COOLDOWN_MS;

  if (storage) {
    try {
      const prevRaw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
      const prevTs = prevRaw ? Number(prevRaw) : Number.NaN;
      if (Number.isFinite(prevTs) && now - prevTs >= 0 && now - prevTs < cooldownMs) {
        return false;
      }
      storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    } catch {
      // If sessionStorage is blocked (e.g. strict privacy mode), refuse to auto-reload to guarantee no loop.
      return false;
    }
  } else if (deps.storage === undefined) {
    return false;
  }

  const reload =
    deps.reload
    ?? (typeof window !== 'undefined' ? () => window.location.reload() : undefined);
  if (!reload) return false;

  reload();
  return true;
}

/**
 * Wraps a dynamic `import(...)` call so stale chunk failures caught by local try/catch blocks
 * still trigger one clean reload instead of surfacing a broken chunk URL.
 */
export function withChunkReload<T>(loader: () => Promise<T>, deps?: ChunkReloadDeps): Promise<T> {
  return loader().catch((error) => {
    if (recoverFromChunkError(error, deps)) {
      return new Promise<T>(() => {
        /* page is reloading */
      });
    }
    throw error;
  });
}

type EventTargetLike = {
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
};

/**
 * Registers global window handlers (`vite:preloadError`, `unhandledrejection`, `error`)
 * to recover once from stale dynamically imported modules across deployments.
 */
export function installChunkReloadHandlers(
  target: EventTargetLike | undefined = typeof window !== 'undefined' ? window : undefined,
  deps?: ChunkReloadDeps,
): () => void {
  if (!target) return () => {};

  const onPreloadError = (event: Event) => {
    const preloadEvent = event as Event & { payload?: unknown; detail?: unknown };
    const payload = preloadEvent.payload ?? preloadEvent.detail;
    const candidate = payload ?? new Error('Failed to fetch dynamically imported module');
    if (recoverFromChunkError(candidate, deps)) {
      event.preventDefault();
    }
  };

  const onUnhandledRejection = (event: Event) => {
    const reason = (event as PromiseRejectionEvent).reason;
    if (recoverFromChunkError(reason, deps)) {
      event.preventDefault();
    }
  };

  const onError = (event: Event) => {
    const errEvent = event as ErrorEvent;
    const candidate = errEvent.error ?? errEvent.message;
    if (recoverFromChunkError(candidate, deps)) {
      event.preventDefault();
    }
  };

  target.addEventListener('vite:preloadError', onPreloadError);
  target.addEventListener('unhandledrejection', onUnhandledRejection);
  target.addEventListener('error', onError);

  return () => {
    target.removeEventListener('vite:preloadError', onPreloadError);
    target.removeEventListener('unhandledrejection', onUnhandledRejection);
    target.removeEventListener('error', onError);
  };
}
