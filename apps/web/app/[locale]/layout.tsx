import '@fontsource/fira-sans-extra-condensed/800.css';
import '@fontsource/fira-sans-extra-condensed/900.css';
import '@fontsource-variable/onest';
import '../globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Fab, Footer, Header, TabBar } from '@/components/Chrome';
import { Providers } from '@/components/Providers';
import { APP_URL, getLocale, load } from '@/lib/server';
import type { Site } from '@/lib/types';
export const dynamic = 'force-dynamic';
export const viewport: Viewport = { themeColor: '#ffffff', width: 'device-width', initialScale: 1, viewportFit: 'cover' };
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await getLocale(params); const { site } = await load<Site>('/site'); return { metadataBase: new URL(APP_URL), title: { default: `${site.name}: ${site.description[l]}`, template: `%s | ${site.name}` }, description: site.description[l], applicationName: site.name, openGraph: { siteName: site.name } }; }
export default async function Layout({ children, params }: P & { children: ReactNode }) {
  const l = await getLocale(params); const site = await load<Site>('/site');
  return <html lang={l}><body><Providers locale={l} site={site}><Header /><main id="main">{children}</main><Footer /><Fab /><TabBar /></Providers></body></html>;
}
