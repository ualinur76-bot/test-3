import type { MetadataRoute } from 'next';
import { LOCALES } from '@/lib/messages';
import { APP_URL, load } from '@/lib/server';
import type { Product, Site } from '@/lib/types';
export const dynamic = 'force-dynamic';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [s, p] = await Promise.all([load<Site>('/site'), load<Product[]>('/products')]);
  const paths = ['', '/menu', '/builder', '/promotions', '/contacts', ...s.categories.filter((c) => c.count).map((c) => `/menu/${c.slug}`), ...p.map((x) => `/product/${x.slug}`)];
  return paths.flatMap((x) => LOCALES.map((l) => ({ url: `${APP_URL}/${l}${x}`, changeFrequency: 'daily' as const, priority: x === '' ? 1 : 0.7, alternates: { languages: Object.fromEntries(LOCALES.map((k) => [k, `${APP_URL}/${k}${x}`])) } })));
}
