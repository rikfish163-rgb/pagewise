import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { cookies } from 'next/headers';
import './globals.css';
import '@fontsource-variable/noto-serif-sc/index.css';
import '@fontsource-variable/google-sans/wght.css';
import '@fontsource-variable/google-sans/wght-italic.css';
import './absolutely-fonts.css';
import ThemeProvider from '@/components/ThemeProvider';
import LocaleProvider from '@/components/LocaleProvider';
import { localeCookieName, resolveLocale, translate } from '@/lib/i18n';
import { appearanceCookie, readAppearance, resolvedAppearance } from '@/lib/appearance';
import './workspace-theme.css';
import './design-presets.css';

export async function generateMetadata(): Promise<Metadata> {
  const locale = resolveLocale((await cookies()).get(localeCookieName)?.value);
  return {
    title: translate(locale, '页边 · 学习阅读器'),
    description: translate(locale, '在课件和论文中划词、框图、提问，回看同一门课的讨论。'),
    icons: { icon: '/favicon.svg' },
  };
}

const initializeTheme = `
  (() => {
    let theme;
    try { theme = localStorage.getItem('pagewise:theme'); } catch {}
    document.documentElement.dataset.theme = theme === 'light' || theme === 'dark'
      ? theme
      : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  })();
`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const jar = await cookies();
  const locale = resolveLocale(jar.get(localeCookieName)?.value);
  const appearance = readAppearance(jar.get(appearanceCookie)?.value);
  const resolved = resolvedAppearance(appearance);
  const localStyle = resolved.localFont
    ? ({ '--local-typeface': JSON.stringify(resolved.localFont) } as CSSProperties)
    : undefined;

  return (
    <html
      lang={locale}
      data-typeface={resolved.font}
      data-accent={resolved.accent}
      data-style={resolved.style}
      data-background={resolved.background}
      data-surface={resolved.surface}
      data-background-motion={resolved.motion}
      style={localStyle}
      suppressHydrationWarning
    >
      <head>
        {resolved.font === 'sans' && (
          <link
            rel="preload"
            href="/fonts/inter/InterVariable.woff2"
            as="font"
            type="font/woff2"
            crossOrigin="anonymous"
          />
        )}
        {resolved.font === 'figtree' && (
          <link
            rel="preload"
            href="/fonts/absolutely/Figtree-400.ttf"
            as="font"
            type="font/ttf"
            crossOrigin="anonymous"
          />
        )}
        <script dangerouslySetInnerHTML={{ __html: initializeTheme }} />
      </head>
      <body>
        <LocaleProvider initialLocale={locale}>
          <ThemeProvider initialAppearance={appearance}>{children}</ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
