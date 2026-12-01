'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { appearanceCookie, defaultAppearance, readAppearance, type Appearance } from '../lib/appearance';

type ThemeChoice = 'system' | 'light' | 'dark';
const ThemeContext = createContext<{
  theme: ThemeChoice; setTheme: (theme: ThemeChoice) => void;
  appearance: Appearance; setAppearance: (changes: Partial<Appearance>) => void;
}>({ theme: 'system', setTheme: () => {}, appearance: defaultAppearance, setAppearance: () => {} });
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
  } catch { return 'system'; }
}

function serverTheme(): ThemeChoice { return 'system'; }

export function useTheme() {
  return useContext(ThemeContext);
}

export default function ThemeProvider({ children, initialAppearance = defaultAppearance }: { children: React.ReactNode; initialAppearance?: Appearance }) {
  const [appearance, updateAppearance] = useState(initialAppearance);
  const current = useRef(initialAppearance);
  const theme = useSyncExternalStore(subscribeTheme, readTheme, serverTheme);
  const setTheme = useCallback((next: ThemeChoice) => {
    try { window.localStorage.setItem('pagewise:theme', next); sessionTheme = undefined; }
    catch { sessionTheme = next; }
    window.dispatchEvent(new Event('pagewise:theme-changed'));
  }, []);

  const apply = useCallback((next: Appearance) => {
    current.current = next;
    const root = document.documentElement;
    root.dataset.typeface = next.font;
    root.dataset.accent = next.accent;
    if (next.localFont) root.style.setProperty('--local-typeface', JSON.stringify(next.localFont));
    else root.style.removeProperty('--local-typeface');
    updateAppearance(next);
  }, []);

  const setAppearance = useCallback((changes: Partial<Appearance>) => {
    const next = { ...current.current, ...changes };
    apply(next);
    try { document.cookie = `${appearanceCookie}=${encodeURIComponent(JSON.stringify(next))}; Path=/; Max-Age=31536000; SameSite=Lax`; }
    catch { /* Keep the current tab usable when persistent storage is blocked. */ }
  }, [apply]);

  useEffect(() => {
    function sync() {
      if (document.hidden) return;
      try {
        const entry = document.cookie.split('; ').find(item => item.startsWith(appearanceCookie + '='));
        if (entry) apply(readAppearance(entry.slice(appearanceCookie.length + 1)));
      } catch { /* The server-rendered preference is already applied. */ }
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
    const apply = () => {
      const choice = readTheme();
      document.documentElement.dataset.theme = choice === 'system' ? (system.matches ? 'dark' : 'light') : choice;
    };
    apply();
    if (theme !== 'system') return;
    system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [theme]);

  const value = useMemo(() => ({ theme, setTheme, appearance, setAppearance }), [theme, setTheme, appearance, setAppearance]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
