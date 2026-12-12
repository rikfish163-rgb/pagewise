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
import { spring } from 'motion';
import { SPRING_CHECKMARK, SPRING_DRAWER, SPRING_SPOTLIGHT, SPRING_TACTILE, runViewTransition } from '../lib/motion-tokens';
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

export function reconcileThemeChange(
  nextTheme: ThemeChoice,
  currentAppearance: Appearance,
): { theme: ThemeChoice; appearance?: Appearance } {
  const currentBg = resolvedAppearance(currentAppearance).background;
  if (
    (nextTheme === 'dark' && currentBg === 'white')
    || (nextTheme === 'light' && currentBg === 'black')
    || (nextTheme === 'system' && (currentBg === 'white' || currentBg === 'black'))
  ) {
    return {
      theme: nextTheme,
      appearance: normalizeAppearance({ ...currentAppearance, background: 'paper' }),
    };
  }
  return { theme: nextTheme };
}

export function reconcileAppearanceChange(
  changes: Partial<Appearance>,
  currentAppearance: Appearance,
): { appearance: Appearance; theme?: ThemeChoice } {
  const next = normalizeAppearance({ ...currentAppearance, ...changes });
  const nextBg = resolvedAppearance(next).background;
  if (changes.background === 'white' && nextBg === 'white') {
    return { appearance: next, theme: 'light' };
  }
  if (changes.background === 'black' && nextBg === 'black') {
    return { appearance: next, theme: 'dark' };
  }
  return { appearance: next };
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
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(appearance.background === 'black' ? 'dark' : 'light');
  const current = useRef<Appearance>(normalizeAppearance(initialAppearance));

  const theme = useSyncExternalStore(subscribeTheme, readTheme, serverTheme);
  const resolved = useMemo(() => resolvedAppearance(appearance), [appearance]);

  // Sample once. Native CSS can then play the same springs on non-React controls.
  useEffect(() => {
    if (!window.CSS?.supports('animation-timing-function', 'linear(0, 1)')) return;
    const style = document.documentElement.style;
    for (const [name, preset] of Object.entries({
      tactile: SPRING_TACTILE, drawer: SPRING_DRAWER, spotlight: SPRING_SPOTLIGHT, checkmark: SPRING_CHECKMARK,
    })) {
      style.setProperty(`--pw-spring-${name}`, String(spring({ ...preset, keyframes: [0, 1] })));
    }
  }, []);

  const persistTheme = useCallback((next: ThemeChoice) => {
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
    try {
      window.localStorage.setItem('pagewise:background-motion', res.motion);
    } catch {
      /* Ignore storage quota/privacy mode errors. */
    }
    updateAppearance(next);
  }, []);

  const persistAppearance = useCallback((nextInput: Appearance) => {
    const next = normalizeAppearance(nextInput);
    apply(next);
    try {
      document.cookie = `${appearanceCookie}=${serializeAppearance(next)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    } catch {
      /* Keep the current tab usable when persistent storage is blocked. */
    }
  }, [apply]);

  const setTheme = useCallback((next: ThemeChoice) => {
    const reconciled = reconcileThemeChange(next, current.current);
    if (reconciled.appearance) persistAppearance(reconciled.appearance);
    persistTheme(reconciled.theme);
  }, [persistAppearance, persistTheme]);

  const setAppearance = useCallback(
    (changes: Partial<Appearance>) => {
      const reconciled = reconcileAppearanceChange(changes, current.current);
      persistAppearance(reconciled.appearance);
      if (reconciled.theme) persistTheme(reconciled.theme);
    },
    [persistAppearance, persistTheme],
  );

  const resetAppearance = useCallback(() => {
    persistAppearance(defaultAppearance);
    persistTheme('system');
  }, [persistAppearance, persistTheme]);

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
    const root = document.documentElement;
    let revision = 0;
    const syncTheme = () => {
      const request = ++revision;
      const choice = readTheme();
      const effective: 'light' | 'dark' = resolved.background === 'black' ? 'dark'
        : resolved.background === 'white' ? 'light'
        : choice === 'system' ? (system.matches ? 'dark' : 'light') : choice;
      const update = () => {
        if (request !== revision) return;
        root.dataset.theme = effective;
        root.dataset.background = resolved.background;
        root.dataset.backgroundMotion = resolved.motion;
        setResolvedTheme(effective);
      };
      if (root.dataset.theme === effective && root.dataset.background === resolved.background) update();
      else runViewTransition(update);
    };
    syncTheme();
    if (theme === 'system') system.addEventListener('change', syncTheme);
    return () => {
      revision++;
      system.removeEventListener('change', syncTheme);
    };
  }, [theme, resolved.background, resolved.motion]);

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
