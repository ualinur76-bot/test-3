import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Catalog } from '@/components/Catalog';
import { makeT } from '@/lib/messages';
import { APP_URL, getLocale, jsonLd, load, meta } from '@/lib/server';
import type { Product, Site } from '@/lib/types';
type P = { params: Promise<{ locale: string; cat?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const find = async (p: P['params']) => { const { cat } = await p; const s = await load<Site>('/site'); if (cat && cat.length > 1) notFound(); const c = cat ? s.categories.find((x) => x.slug === cat[0]) : undefined; if (cat && !c) notFound(); return { s, c }; };
export async function generateMetadata({ params, searchParams }: P): Promise<Metadata> { const l = await getLocale(params); const { s, c } = await find(params); const t = makeT(l); const title = c ? c.name[l] : t('menuTitle'); return meta(l, `/menu${c ? `/${c.slug}` : ''}`, `${title}, ${s.site.city[l]}`, `${title}. ${s.site.description[l]}`, c?.image ?? undefined, !Object.keys(await searchParams).length); }
export default async function Menu({ params, searchParams }: P) {
  const l = await getLocale(params); const { s, c } = await find(params); const sp = await searchParams; const q = new URLSearchParams();
  for (const k of ['q', 'sort', 'stock', 'promo']) if (typeof sp[k] === 'string' && sp[k]) q.set(k, (sp[k] as string).slice(0, 80));
  for (const k of ['min', 'max']) if (/^\d{1,7}$/.test(String(sp[k] ?? ''))) q.set(k, String(sp[k]));
  if (!['popular', 'cheap', 'expensive', 'rating', 'new'].includes(q.get('sort') ?? '')) q.delete('sort'); for (const k of ['stock', 'promo']) if (q.get(k) !== '1') q.delete(k);
  const state = Object.fromEntries(q); if (c) q.set('category', c.slug);
  const items = await load<Product[]>(`/products?${q}`, q.has('q') ? 0 : 20);
  const ld = { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: items.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.name[l], url: `${APP_URL}/${l}/product/${p.slug}` })) };
  return <><script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(ld)} /><Catalog items={items} cats={s.categories} cat={c ?? null} state={state} /></>;
}
