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

export type ThemeChoice = 'system' | 'light' | 'dark';

export type ThemeContextValue = {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  resolvedTheme: 'light' | 'dark';
  appearance: Appearance;
  resolved: ResolvedAppearance;
  setAppearance: (changes: Partial<Appearance>) => void;
  resetAppearance: () => void;
};

const defaultContextValue: ThemeContextValue = {
  theme: 'system',
  setTheme: () => {},
  resolvedTheme: 'light',
  appearance: defaultAppearance,
  resolved: resolvedAppearance(defaultAppearance),
  setAppearance: () => {},
  resetAppearance: () => {},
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
  const current = useRef<Appearance>(normalizeAppearance(initialAppearance));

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

  const apply = useCallback((nextInput: Appearance) => {
    const next = normalizeAppearance(nextInput);
    const res = resolvedAppearance(next);
    current.current = next;
    const root = document.documentElement;
    root.dataset.background = res.background;
    root.dataset.backgroundMotion = res.motion;
    try {
      window.localStorage.setItem('pagewise:background-motion', res.motion);
    } catch {
      /* Ignore storage quota/privacy mode errors. */
    }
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

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.background = resolved.background;
    root.dataset.backgroundMotion = resolved.motion;
  }, [resolved]);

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
    }),
    [theme, setTheme, resolvedTheme, appearance, resolved, setAppearance, resetAppearance],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
