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
import { appearanceCookie, readAppearance } from '@/lib/appearance';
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

export default async function RootLayout({children}:Readonly<{children:React.ReactNode}>){
  const jar = await cookies();
  const locale = resolveLocale(jar.get(localeCookieName)?.value);
  const appearance = readAppearance(jar.get(appearanceCookie)?.value);
  const localStyle = appearance.localFont ? { '--local-typeface': JSON.stringify(appearance.localFont) } as CSSProperties : undefined;
  return <html lang={locale} data-typeface={appearance.font} data-accent={appearance.accent} style={localStyle} suppressHydrationWarning>
    <head>{appearance.font === 'sans' && <link rel="preload" href="/fonts/inter/InterVariable.woff2" as="font" type="font/woff2" crossOrigin="anonymous"/>}<script dangerouslySetInnerHTML={{__html:initializeTheme}} /></head>
    <body><LocaleProvider initialLocale={locale}><ThemeProvider initialAppearance={appearance}>{children}</ThemeProvider></LocaleProvider></body>
  </html>;
}
