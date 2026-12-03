export const WALLPAPER_DB_NAME = 'pagewise-appearance-v1';
export const WALLPAPER_STORE_NAME = 'wallpapers';
export const WALLPAPER_ACTIVE_KEY = 'active';

export const WALLPAPER_MAX_INPUT_BYTES = 12 * 1024 * 1024; // 12 MiB
export const WALLPAPER_MAX_STORED_BYTES = Math.round(2.5 * 1024 * 1024); // 2.5 MiB
export const WALLPAPER_MAX_EDGE = 2560;

export const WALLPAPER_DIM_RANGE = { min: 0.15, max: 0.75, default: 0.36 } as const;
export const WALLPAPER_BLUR_RANGE = { min: 0, max: 24, default: 4 } as const;

export type WallpaperFit = 'cover' | 'contain';

export type WallpaperSettings = {
  dim: number;
  blur: number;
  fit: WallpaperFit;
};

export type WallpaperMeta = WallpaperSettings & {
  name: string;
  width: number;
  height: number;
  size: number;
  mimeType: string;
  luminance?: number;
  updatedAt: number;
};

export type StoredWallpaper = {
  blob: Blob;
  meta: WallpaperMeta;
};

export const defaultWallpaperSettings: WallpaperSettings = {
  dim: WALLPAPER_DIM_RANGE.default,
  blur: WALLPAPER_BLUR_RANGE.default,
  fit: 'cover',
};

export function clampWallpaperDim(value: unknown, fallback: number = WALLPAPER_DIM_RANGE.default): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(WALLPAPER_DIM_RANGE.max, Math.max(WALLPAPER_DIM_RANGE.min, num));
  return Math.round(clamped * 100) / 100;
}

export function clampWallpaperBlur(value: unknown, fallback: number = WALLPAPER_BLUR_RANGE.default): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(WALLPAPER_BLUR_RANGE.max, Math.max(WALLPAPER_BLUR_RANGE.min, num)));
}

export function normalizeWallpaperFit(value: unknown, fallback: WallpaperFit = 'cover'): WallpaperFit {
  return value === 'contain' || value === 'cover' ? value : fallback;
}

export function normalizeWallpaperSettings(
  patch?: Partial<WallpaperSettings>,
  base: WallpaperSettings = defaultWallpaperSettings,
): WallpaperSettings {
  return {
    dim: patch?.dim !== undefined ? clampWallpaperDim(patch.dim, base.dim) : clampWallpaperDim(base.dim),
    blur: patch?.blur !== undefined ? clampWallpaperBlur(patch.blur, base.blur) : clampWallpaperBlur(base.blur),
    fit: patch?.fit !== undefined ? normalizeWallpaperFit(patch.fit, base.fit) : normalizeWallpaperFit(base.fit),
  };
}

export function computeTargetDimensions(
  width: number,
  height: number,
  maxEdge: number = WALLPAPER_MAX_EDGE,
): { width: number; height: number } {
  const safeW = Number.isFinite(width) && width > 0 ? Math.round(width) : 1;
  const safeH = Number.isFinite(height) && height > 0 ? Math.round(height) : 1;
  const limit = Number.isFinite(maxEdge) && maxEdge >= 64 ? Math.round(maxEdge) : WALLPAPER_MAX_EDGE;
  const longest = Math.max(safeW, safeH);
  if (longest <= limit) return { width: safeW, height: safeH };
  const scale = limit / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

export function recommendedDimForLuminance(
  luminance: number | undefined,
  theme: 'light' | 'dark',
): number {
  if (typeof luminance !== 'number' || !Number.isFinite(luminance)) {
    return WALLPAPER_DIM_RANGE.default;
  }
  const lum = Math.min(1, Math.max(0, luminance));
  if (theme === 'dark' && lum > 0.58) return clampWallpaperDim(0.54);
  if (theme === 'light' && lum < 0.36) return clampWallpaperDim(0.52);
  return WALLPAPER_DIM_RANGE.default;
}

export function validateWallpaperFile(file: {
  type?: string;
  size?: number;
  name?: string;
}): { ok: true } | { ok: false; error: string } {
  const mime = typeof file.type === 'string' ? file.type.trim().toLowerCase() : '';
  if (!mime.startsWith('image/') || mime === 'image/svg+xml') {
    return { ok: false, error: '请选择 PNG、JPG、WebP 或 AVIF 格式的图片。' };
  }
  const size = typeof file.size === 'number' ? file.size : 0;
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, error: '所选图片文件为空，请重新选择。' };
  }
  if (size > WALLPAPER_MAX_INPUT_BYTES) {
    return { ok: false, error: '图片体积超过 12 MiB 上限，请压缩后再上传。' };
  }
  return { ok: true };
}

export function isWallpaperStoreSupported(): boolean {
  return typeof window !== 'undefined' && typeof indexedDB !== 'undefined';
}

function openWallpaperDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isWallpaperStoreSupported()) {
      reject(new Error('当前浏览器不支持本地壁纸存储。'));
      return;
    }
    const request = indexedDB.open(WALLPAPER_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(WALLPAPER_STORE_NAME)) {
        db.createObjectStore(WALLPAPER_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本地壁纸数据库。'));
  });
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('本地壁纸读写失败。'));
  });
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('本地壁纸保存失败。'));
    tx.onabort = () => reject(tx.error ?? new Error('本地壁纸保存已中止。'));
  });
}

function sanitizeFileName(name: string | undefined): string {
  const trimmed = (name ?? '').trim();
  return trimmed ? trimmed.slice(0, 120) : 'wallpaper';
}

function normalizeStoredRecord(raw: unknown): StoredWallpaper | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as { blob?: unknown; meta?: Record<string, unknown> };
  if (!(record.blob instanceof Blob) || !record.meta || typeof record.meta !== 'object') {
    return null;
  }
  const m = record.meta;
  const settings = normalizeWallpaperSettings({
    dim: typeof m.dim === 'number' ? m.dim : undefined,
    blur: typeof m.blur === 'number' ? m.blur : undefined,
    fit: m.fit === 'contain' || m.fit === 'cover' ? m.fit : undefined,
  });
  return {
    blob: record.blob,
    meta: {
      ...settings,
      name: sanitizeFileName(typeof m.name === 'string' ? m.name : undefined),
      width: typeof m.width === 'number' && Number.isFinite(m.width) && m.width > 0 ? Math.round(m.width) : 0,
      height: typeof m.height === 'number' && Number.isFinite(m.height) && m.height > 0 ? Math.round(m.height) : 0,
      size: record.blob.size,
      mimeType: record.blob.type || (typeof m.mimeType === 'string' ? m.mimeType : 'image/webp'),
      luminance: typeof m.luminance === 'number' && Number.isFinite(m.luminance) ? m.luminance : undefined,
      updatedAt: typeof m.updatedAt === 'number' && Number.isFinite(m.updatedAt) ? m.updatedAt : Date.now(),
    },
  };
}

async function decodeImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below for formats createImageBitmap cannot decode.
    }
  }
  if (typeof Image === 'undefined' || typeof URL === 'undefined') {
    throw new Error('当前环境无法解析图片。');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取该图片，请尝试其他图片文件。'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function sampleLuminance(source: CanvasImageSource): number | undefined {
  if (typeof document === 'undefined') return undefined;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(source, 0, 0, 16, 16);
    const { data } = ctx.getImageData(0, 0, 16, 16);
    let total = 0;
    const pixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      total += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    }
    return pixels > 0 ? Math.round((total / pixels) * 1000) / 1000 : undefined;
  } catch {
    return undefined;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

async function compressWallpaperFile(file: File): Promise<{
  blob: Blob;
  width: number;
  height: number;
  luminance?: number;
}> {
  const decoded = await decodeImageSource(file);
  try {
    const luminance = sampleLuminance(decoded.source);
    let target = computeTargetDimensions(decoded.width, decoded.height, WALLPAPER_MAX_EDGE);

    if (typeof document === 'undefined') {
      throw new Error('当前环境无法处理图片。');
    }

    const canvas = document.createElement('canvas');
    const mimeCandidates = ['image/webp', 'image/jpeg'];
    const qualities = [0.88, 0.78, 0.66, 0.54];
    const scaleSteps = [1, 0.8, 0.64];

    for (const step of scaleSteps) {
      const w = Math.max(1, Math.round(target.width * step));
      const h = Math.max(1, Math.round(target.height * step));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('浏览器画布初始化失败，无法压缩壁纸。');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(decoded.source, 0, 0, w, h);

      for (const mime of mimeCandidates) {
        for (const quality of qualities) {
          const blob = await canvasToBlob(canvas, mime, quality);
          if (!blob) continue;
          // Some browsers silently fall back to PNG if WebP encoding isn't supported.
          if (mime === 'image/webp' && blob.type !== 'image/webp') break;
          if (blob.size <= WALLPAPER_MAX_STORED_BYTES) {
            return { blob, width: w, height: h, luminance };
          }
        }
      }
      target = { width: w, height: h };
    }

    // Fallback: if original file already fits within 2.5 MiB and dimension limit, store it directly.
    if (file.size <= WALLPAPER_MAX_STORED_BYTES && Math.max(decoded.width, decoded.height) <= WALLPAPER_MAX_EDGE) {
      return { blob: file, width: decoded.width, height: decoded.height, luminance };
    }

    throw new Error('压缩后的图片仍超过 2.5 MiB，请选择分辨率更低或色彩更简洁的图片。');
  } finally {
    decoded.cleanup();
  }
}

export async function loadWallpaper(): Promise<StoredWallpaper | null> {
  if (!isWallpaperStoreSupported()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openWallpaperDb();
    const tx = db.transaction(WALLPAPER_STORE_NAME, 'readonly');
    const store = tx.objectStore(WALLPAPER_STORE_NAME);
    const raw = await idbRequest(store.get(WALLPAPER_ACTIVE_KEY));
    return normalizeStoredRecord(raw);
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function saveWallpaper(
  file: File,
  opts?: Partial<WallpaperSettings> & { theme?: 'light' | 'dark' },
): Promise<StoredWallpaper> {
  const check = validateWallpaperFile(file);
  if (!check.ok) throw new Error(check.error);
  if (!isWallpaperStoreSupported()) {
    throw new Error('当前浏览器不支持本地壁纸存储，请检查隐私模式设置。');
  }

  const compressed = await compressWallpaperFile(file);
  const autoDim = opts?.dim !== undefined
    ? clampWallpaperDim(opts.dim)
    : recommendedDimForLuminance(compressed.luminance, opts?.theme ?? 'light');
  const settings = normalizeWallpaperSettings({
    dim: autoDim,
    blur: opts?.blur,
    fit: opts?.fit,
  });

  const record: StoredWallpaper = {
    blob: compressed.blob,
    meta: {
      ...settings,
      name: sanitizeFileName(file.name),
      width: compressed.width,
      height: compressed.height,
      size: compressed.blob.size,
      mimeType: compressed.blob.type || 'image/webp',
      luminance: compressed.luminance,
      updatedAt: Date.now(),
    },
  };

  let db: IDBDatabase | null = null;
  try {
    db = await openWallpaperDb();
    const tx = db.transaction(WALLPAPER_STORE_NAME, 'readwrite');
    tx.objectStore(WALLPAPER_STORE_NAME).put(record, WALLPAPER_ACTIVE_KEY);
    await idbTransactionDone(tx);
    return record;
  } finally {
    db?.close();
  }
}

export async function updateWallpaperSettings(
  patch: Partial<WallpaperSettings>,
): Promise<WallpaperMeta | null> {
  if (!isWallpaperStoreSupported()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openWallpaperDb();
    const tx = db.transaction(WALLPAPER_STORE_NAME, 'readwrite');
    const store = tx.objectStore(WALLPAPER_STORE_NAME);
    const existing = normalizeStoredRecord(await idbRequest(store.get(WALLPAPER_ACTIVE_KEY)));
    if (!existing) return null;
    const nextSettings = normalizeWallpaperSettings(patch, existing.meta);
    const updated: StoredWallpaper = {
      blob: existing.blob,
      meta: {
        ...existing.meta,
        ...nextSettings,
        updatedAt: Date.now(),
      },
    };
    store.put(updated, WALLPAPER_ACTIVE_KEY);
    await idbTransactionDone(tx);
    return updated.meta;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function clearWallpaper(): Promise<void> {
  if (!isWallpaperStoreSupported()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openWallpaperDb();
    const tx = db.transaction(WALLPAPER_STORE_NAME, 'readwrite');
    tx.objectStore(WALLPAPER_STORE_NAME).delete(WALLPAPER_ACTIVE_KEY);
    await idbTransactionDone(tx);
  } catch {
    // Ignore cleanup failures when storage is unavailable.
  } finally {
    db?.close();
  }
}
