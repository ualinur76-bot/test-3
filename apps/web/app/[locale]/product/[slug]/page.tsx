import type { Metadata } from 'next';
import { Img } from '@/components/Img';
import { Card, ProductView, ReviewForm, Stars } from '@/components/Product';
import { makeT } from '@/lib/messages';
import { APP_URL, getLocale, jsonLd, load, meta } from '@/lib/server';
import type { Options, Product } from '@/lib/types';
type P = { params: Promise<{ locale: string; slug: string }> };
const get = async (p: P['params']) => load<Product>(`/products/${encodeURIComponent((await p).slug)}`);
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await getLocale(params); const p = await get(params); return meta(l, `/product/${p.slug}`, p.name[l], p.description[l], p.image); }
export default async function ProductPage({ params }: P) {
  const l = await getLocale(params); const t = makeT(l); const [p, opts, side] = await Promise.all([get(params), load<Options>('/options'), load<Product[]>('/products?category=snacks')]);
  const extra = side.filter((s) => s.in_stock && s.id !== p.id).slice(0, 4);
  const ld: any = { '@context': 'https://schema.org', '@type': 'Product', name: p.name[l], description: p.description[l], image: p.image, offers: { '@type': 'Offer', priceCurrency: 'KZT', price: p.price, url: `${APP_URL}/${l}/product/${p.slug}`, availability: `https://schema.org/${p.in_stock ? 'InStock' : 'OutOfStock'}` } };
  if (p.rating_count > 0) ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: p.rating_avg, reviewCount: p.rating_count };
  return (
    <div className="wrap page"><script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(ld)} /><ProductView key={p.id} p={p} opts={opts} />
      <section className="sec revs"><h2>{t('reviews')}</h2><div className="rv"><div>{p.reviews!.length ? p.reviews!.map((r) => <article key={r.id} className="r1"><header><b>{r.author}</b><Stars v={r.rating} /><time dateTime={r.created_at}>{new Date(r.created_at).toLocaleDateString(l === 'en' ? 'en-GB' : l === 'kk' ? 'kk-KZ' : 'ru-RU')}</time></header>{r.text && <p>{r.text}</p>}{r.photo && <Img src={r.photo} alt="" />}{r.reply && <p className="note"><b>{t('reply')}:</b> {r.reply}</p>}</article>) : <p>{t('noReviews')}</p>}</div><ReviewForm id={p.id} /></div></section>
      {extra.length > 0 && <section className="sec"><h2>{t('alsoTitle')}</h2><div className="grid">{extra.map((s) => <Card key={s.id} p={s} />)}</div></section>}</div>
  );
}
