import type { Metadata } from 'next';
import Link from 'next/link';
import { Img } from '@/components/Img';
import { Card, Countdown } from '@/components/Product';
import { makeT } from '@/lib/messages';
import { getLocale, load, meta } from '@/lib/server';
import type { Product, Promotion } from '@/lib/types';
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await getLocale(params); const t = makeT(l); return meta(l, '/promotions', t('promosPage'), t('promosTitle')); }
export default async function Page({ params }: P) {
  const l = await getLocale(params); const t = makeT(l); const [promos, sale, combos] = await Promise.all([load<Promotion[]>('/promotions'), load<Product[]>('/products?promo=1'), load<Product[]>('/products?category=combo')]);
  return <div className="wrap page"><h1>{t('promosPage')}</h1>{promos.length ? <div className="promos big">{promos.map((p) => <article key={p.id} className="promo"><Img src={p.image} alt="" ratio={1.2} sizes="(max-width:700px) 100vw, 420px" /><div>{p.percent > 0 && <b className="pct">-{p.percent}%</b>}<h2>{p.title[l]}</h2><p>{p.description[l]}</p>{p.ends_at && <Countdown to={p.ends_at} />}{p.percent > 0 && <Link className="btn sm" href={`/${l}/menu?promo=1`}>{t('seeItems')}</Link>}</div></article>)}</div> : <p className="note">{t('promosEmpty')}</p>}
    {sale.length > 0 && <section className="sec"><h2>{t('onSale')}</h2><div className="grid">{sale.map((p) => <Card key={p.id} p={p} />)}</div></section>}{combos.length > 0 && <section className="sec"><h2>{t('combosTitle')}</h2><div className="grid">{combos.map((p) => <Card key={p.id} p={p} />)}</div></section>}</div>;
}
