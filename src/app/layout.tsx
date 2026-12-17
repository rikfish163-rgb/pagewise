import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import './globals.css';
import '@fontsource-variable/google-sans/index.css';
import '@fontsource-variable/noto-serif-sc/index.css';
import './absolutely-fonts.css';
import ThemeProvider from '@/components/ThemeProvider';
import LocaleProvider from '@/components/LocaleProvider';
import ChunkReloadGuard from '@/components/ChunkReloadGuard';
import { localeCookieName, resolveLocale, translate } from '@/lib/i18n';
import { appearanceCookie, readAppearance, resolvedAppearance } from '@/lib/appearance';
import './workspace-theme.css';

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

  return (
    <html
      lang={locale}
      data-background={resolved.background}
      data-background-motion={resolved.motion}
      suppressHydrationWarning
    >
      <head>
        <link
          rel="preload"
          href="/fonts/inter/InterVariable.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <script dangerouslySetInnerHTML={{ __html: initializeTheme }} />
      </head>
      <body>
        <ChunkReloadGuard />
        <LocaleProvider initialLocale={locale}>
          <ThemeProvider initialAppearance={appearance}>{children}</ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
