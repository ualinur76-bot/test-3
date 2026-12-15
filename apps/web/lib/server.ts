import 'server-only';
import { unstable_cache } from 'next/cache';
import { notFound } from 'next/navigation';
import { LOCALES, type Locale } from './messages';
const API = process.env.API_URL ?? 'http://127.0.0.1:4000';
export const APP_URL = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');
const EMBED = Boolean(process.env.VERCEL || process.env.EMBED_API);
async function direct(path: string): Promise<{ status: number; body: string }> {
  const r = await (await import('@qamyr/api')).call({ method: 'GET', url: `/api${path}`, ip: '127.0.0.1' });
  // Ошибку сервера не кэшируем
  if (r.status !== 200 && r.status !== 404) throw new Error(`API ${path}: ${r.status}`);
  return { status: r.status, body: r.body.toString('utf8') };
}
const cached = (seconds: number) => unstable_cache(direct, ['api'], { revalidate: seconds });
export async function load<T>(path: string, revalidate = 20): Promise<T> {
  if (EMBED) {
    const r = await (revalidate ? cached(revalidate)(path) : direct(path));
    if (r.status === 404) notFound();
    return JSON.parse(r.body);
  }
  const r = await fetch(`${API}/api${path}`, revalidate ? { next: { revalidate } } : { cache: 'no-store' });
  if (r.status === 404) notFound();
  if (!r.ok) throw new Error(`API ${path}: ${r.status}`);
  return r.json();
}
export async function getLocale(params: Promise<{ locale: string }>): Promise<Locale> { const { locale } = await params; if (!LOCALES.includes(locale as Locale)) notFound(); return locale as Locale; }
/** Заголовок, описание, канонический адрес, hreflang и Open Graph для страницы */
export function meta(l: Locale, path: string, title: string, description: string, image?: string, index = true) {
  const og = image ? (image.startsWith('http') ? `${image}?w=1200&h=630&fit=crop&q=75&fm=jpg` : `${APP_URL}${image}`) : undefined;
  return { title, description, alternates: { canonical: `${APP_URL}/${l}${path}`, languages: { ...Object.fromEntries(LOCALES.map((x) => [x, `${APP_URL}/${x}${path}`])), 'x-default': `${APP_URL}/ru${path}` } },
    openGraph: { title, description, url: `${APP_URL}/${l}${path}`, type: 'website' as const, locale: { ru: 'ru_KZ', kk: 'kk_KZ', en: 'en_US' }[l], images: og ? [og] : undefined }, twitter: { card: 'summary_large_image' as const }, robots: index ? undefined : { index: false, follow: false } };
}
export const jsonLd = (o: unknown) => ({ __html: JSON.stringify(o).replace(/</g, '\\u003c') });
