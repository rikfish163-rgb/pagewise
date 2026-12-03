'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  appearanceCookie,
  defaultAppearance,
  normalizeAppearance,
  readAppearance,
  resolvedAppearance,
  serializeAppearance,
  type Appearance,
  type ResolvedAppearance,
} from '../lib/appearance';
import {
  clearWallpaper,
  loadWallpaper,
  normalizeWallpaperSettings,
  saveWallpaper,
  updateWallpaperSettings,
  type WallpaperMeta,
  type WallpaperSettings,
} from '../lib/wallpaper-store';

export type ThemeChoice = 'system' | 'light' | 'dark';

export type ThemeContextValue = {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  resolvedTheme: 'light' | 'dark';
  appearance: Appearance;
  resolved: ResolvedAppearance;
  setAppearance: (changes: Partial<Appearance>) => void;
  resetAppearance: () => void;
  wallpaperMeta: WallpaperMeta | null;
  wallpaperUrl: string | null;
  wallpaperLoading: boolean;
  wallpaperError: string;
  uploadWallpaper: (file: File, opts?: Partial<WallpaperSettings>) => Promise<WallpaperMeta>;
  updateWallpaper: (patch: Partial<WallpaperSettings>) => Promise<WallpaperMeta | null>;
  removeWallpaper: (opts?: { resetBackground?: boolean }) => Promise<void>;
};

const defaultContextValue: ThemeContextValue = {
  theme: 'system',
  setTheme: () => {},
  resolvedTheme: 'light',
  appearance: defaultAppearance,
  resolved: resolvedAppearance(defaultAppearance),
  setAppearance: () => {},
  resetAppearance: () => {},
  wallpaperMeta: null,
  wallpaperUrl: null,
  wallpaperLoading: false,
  wallpaperError: '',
  uploadWallpaper: async () => {
    throw new Error('ThemeProvider is not mounted.');
  },
  updateWallpaper: async () => null,
  removeWallpaper: async () => {},
};

const ThemeContext = createContext<ThemeContextValue>(defaultContextValue);
let sessionTheme: ThemeChoice | undefined;

function subscribeTheme(change: () => void) {
  window.addEventListener('pagewise:theme-changed', change);
  window.addEventListener('storage', change);
  return () => {
    window.removeEventListener('pagewise:theme-changed', change);
    window.removeEventListener('storage', change);
  };
}

function readTheme(): ThemeChoice {
  if (sessionTheme) return sessionTheme;
  try {
    const stored = window.localStorage.getItem('pagewise:theme');
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}

function serverTheme(): ThemeChoice {
  return 'system';
}

function applyWallpaperCss(url: string | null, meta: WallpaperMeta | null, active: boolean) {
  const root = document.documentElement;
  if (active && url && meta) {
    root.style.setProperty('--custom-wallpaper-image', `url("${url}")`);
    root.style.setProperty('--wallpaper-dim', String(meta.dim));
    root.style.setProperty('--wallpaper-blur', `${meta.blur}px`);
    root.style.setProperty('--wallpaper-fit', meta.fit);
    root.dataset.wallpaperReady = 'true';
  } else {
    root.style.removeProperty('--custom-wallpaper-image');
    root.style.removeProperty('--wallpaper-dim');
    root.style.removeProperty('--wallpaper-blur');
    root.style.removeProperty('--wallpaper-fit');
    delete root.dataset.wallpaperReady;
  }
}

export function useTheme() {
  return useContext(ThemeContext);
}

export default function ThemeProvider({
  children,
  initialAppearance = defaultAppearance,
}: {
  children: React.ReactNode;
  initialAppearance?: Appearance;
}) {
  const [appearance, updateAppearance] = useState<Appearance>(() => normalizeAppearance(initialAppearance));
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');
  const [wallpaperMeta, setWallpaperMeta] = useState<WallpaperMeta | null>(null);
  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(null);
  const [wallpaperLoading, setWallpaperLoading] = useState(false);
  const [wallpaperError, setWallpaperError] = useState('');

  const current = useRef<Appearance>(normalizeAppearance(initialAppearance));
  const objectUrlRef = useRef<string | null>(null);
  const wallpaperMetaRef = useRef<WallpaperMeta | null>(null);
  const pendingPatchRef = useRef<Promise<unknown>>(Promise.resolve());

  const theme = useSyncExternalStore(subscribeTheme, readTheme, serverTheme);
  const resolved = useMemo(() => resolvedAppearance(appearance), [appearance]);

  const setTheme = useCallback((next: ThemeChoice) => {
    try {
      window.localStorage.setItem('pagewise:theme', next);
      sessionTheme = undefined;
    } catch {
      sessionTheme = next;
    }
    window.dispatchEvent(new Event('pagewise:theme-changed'));
  }, []);

  const replaceWallpaperBlob = useCallback((blob: Blob | null, meta: WallpaperMeta | null) => {
    const prevUrl = objectUrlRef.current;
    const nextUrl = blob ? URL.createObjectURL(blob) : null;
    objectUrlRef.current = nextUrl;
    wallpaperMetaRef.current = meta;
    setWallpaperUrl(nextUrl);
    setWallpaperMeta(meta);
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
    }
    return nextUrl;
  }, []);

  const apply = useCallback((nextInput: Appearance) => {
    const next = normalizeAppearance(nextInput);
    const res = resolvedAppearance(next);
    current.current = next;
    const root = document.documentElement;
    root.dataset.typeface = res.font;
    root.dataset.accent = res.accent;
    root.dataset.style = res.style;
    root.dataset.background = res.background;
    root.dataset.surface = res.surface;
    root.dataset.backgroundMotion = res.motion;
    if (res.localFont) root.style.setProperty('--local-typeface', JSON.stringify(res.localFont));
    else root.style.removeProperty('--local-typeface');
    try {
      window.localStorage.setItem('pagewise:background-motion', res.motion);
    } catch {
      /* Ignore storage quota/privacy mode errors. */
    }
    applyWallpaperCss(objectUrlRef.current, wallpaperMetaRef.current, res.background === 'custom');
    updateAppearance(next);
  }, []);

  const setAppearance = useCallback(
    (changes: Partial<Appearance>) => {
      const next = normalizeAppearance({ ...current.current, ...changes });
      apply(next);
      try {
        document.cookie = `${appearanceCookie}=${serializeAppearance(next)}; Path=/; Max-Age=31536000; SameSite=Lax`;
      } catch {
        /* Keep the current tab usable when persistent storage is blocked. */
      }
    },
    [apply],
  );

  const resetAppearance = useCallback(() => {
    setAppearance(defaultAppearance);
    setTheme('system');
  }, [setAppearance, setTheme]);

  // Ensure all canonical <html> appearance attributes stay synced across SSR hydration and client updates.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.typeface = resolved.font;
    root.dataset.accent = resolved.accent;
    root.dataset.style = resolved.style;
    root.dataset.background = resolved.background;
    root.dataset.surface = resolved.surface;
    root.dataset.backgroundMotion = resolved.motion;
    if (resolved.localFont) {
      root.style.setProperty('--local-typeface', JSON.stringify(resolved.localFont));
    } else {
      root.style.removeProperty('--local-typeface');
    }
  }, [resolved]);

  // Keep DOM wallpaper CSS properties synced whenever background mode or wallpaper state changes.
  useEffect(() => {
    applyWallpaperCss(wallpaperUrl, wallpaperMeta, resolved.background === 'custom');
  }, [wallpaperUrl, wallpaperMeta, resolved.background]);

  // Load any stored local wallpaper from IndexedDB on mount and cleanly revoke object URL on unmount.
  useEffect(() => {
    let cancelled = false;
    void loadWallpaper()
      .then(stored => {
        if (cancelled) return;
        if (stored) {
          replaceWallpaperBlob(stored.blob, stored.meta);
        } else {
          replaceWallpaperBlob(null, null);
        }
      })
      .catch(() => {
        if (!cancelled) replaceWallpaperBlob(null, null);
      });

    return () => {
      cancelled = true;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [replaceWallpaperBlob]);

  const uploadWallpaper = useCallback(
    async (file: File, opts?: Partial<WallpaperSettings>) => {
      setWallpaperLoading(true);
      setWallpaperError('');
      try {
        const saved = await saveWallpaper(file, { ...opts, theme: resolvedTheme });
        replaceWallpaperBlob(saved.blob, saved.meta);
        setAppearance({ background: 'custom' });
        return saved.meta;
      } catch (err) {
        const message = err instanceof Error ? err.message : '壁纸保存失败，请重试。';
        setWallpaperError(message);
        throw err;
      } finally {
        setWallpaperLoading(false);
      }
    },
    [replaceWallpaperBlob, resolvedTheme, setAppearance],
  );

  const updateWallpaper = useCallback(async (patch: Partial<WallpaperSettings>) => {
    const existing = wallpaperMetaRef.current;
    if (!existing) return null;
    const nextSettings = normalizeWallpaperSettings(patch, existing);
    const optimistic: WallpaperMeta = {
      ...existing,
      ...nextSettings,
      updatedAt: Date.now(),
    };
    wallpaperMetaRef.current = optimistic;
    setWallpaperMeta(optimistic);
    applyWallpaperCss(
      objectUrlRef.current,
      optimistic,
      resolvedAppearance(current.current).background === 'custom',
    );

    const run = pendingPatchRef.current.then(() => updateWallpaperSettings(nextSettings));
    pendingPatchRef.current = run.catch(() => null);
    const saved = await run;
    if (saved) {
      // Only update ref/state if no newer optimistic update superseded this write.
      if (wallpaperMetaRef.current?.updatedAt === optimistic.updatedAt) {
        wallpaperMetaRef.current = saved;
        setWallpaperMeta(saved);
      }
    }
    return saved ?? optimistic;
  }, []);

  const removeWallpaper = useCallback(
    async (opts?: { resetBackground?: boolean }) => {
      setWallpaperError('');
      await clearWallpaper();
      replaceWallpaperBlob(null, null);
      applyWallpaperCss(null, null, false);
      if (opts?.resetBackground !== false && resolvedAppearance(current.current).background === 'custom') {
        setAppearance({ background: 'paper' });
      }
    },
    [replaceWallpaperBlob, setAppearance],
  );

  useEffect(() => {
    function sync() {
      if (document.hidden) return;
      try {
        const entry = document.cookie.split('; ').find(item => item.startsWith(appearanceCookie + '='));
        if (entry) apply(readAppearance(entry.slice(appearanceCookie.length + 1)));
      } catch {
        /* The server-rendered preference is already applied. */
      }
    }
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pageshow', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pageshow', sync);
    };
  }, [apply]);

  useEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)');
    const syncTheme = () => {
      const choice = readTheme();
      const effective: 'light' | 'dark' = choice === 'system' ? (system.matches ? 'dark' : 'light') : choice;
      document.documentElement.dataset.theme = effective;
      setResolvedTheme(effective);
    };
    syncTheme();
    if (theme !== 'system') return;
    system.addEventListener('change', syncTheme);
    return () => system.removeEventListener('change', syncTheme);
  }, [theme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme,
      resolvedTheme,
      appearance,
      resolved,
      setAppearance,
      resetAppearance,
      wallpaperMeta,
      wallpaperUrl,
      wallpaperLoading,
      wallpaperError,
      uploadWallpaper,
      updateWallpaper,
      removeWallpaper,
    }),
    [
      theme,
      setTheme,
      resolvedTheme,
      appearance,
      resolved,
      setAppearance,
      resetAppearance,
      wallpaperMeta,
      wallpaperUrl,
      wallpaperLoading,
      wallpaperError,
      uploadWallpaper,
      updateWallpaper,
      removeWallpaper,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
