import type { Metadata } from 'next';
import Link from 'next/link';
import { ZonePicker } from '@/components/ZonePicker';
import { Img } from '@/components/Img';
import { Card, Countdown, Stars } from '@/components/Product';
import { makeT, money, ty } from '@/lib/messages';
import { APP_URL, getLocale, jsonLd, load, meta } from '@/lib/server';
import type { Banner, Product, Promotion, Review, Site, Zone } from '@/lib/types';
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await getLocale(params); const [{ site }, b] = await Promise.all([load<Site>('/site'), load<Banner[]>('/banners')]); const m = meta(l, '', `${site.name}: ${site.description[l]}`, b[0]?.subtitle[l] || site.description[l], b[0]?.image); return { ...m, title: { absolute: m.title } }; }
export default async function Home({ params }: P) {
  const l = await getLocale(params); const t = makeT(l); const href = (p: string) => `/${l}${p}`;
  const [s, banners, zones, featured, combos, promos, reviews] = await Promise.all([load<Site>('/site'), load<Banner[]>('/banners'), load<Zone[]>('/delivery/zones'), load<Product[]>('/products?featured=1'), load<Product[]>('/products?category=combo'), load<Promotion[]>('/promotions'), load<Review[]>('/reviews/latest')]);
  const b = banners[0]; const cats = s.categories.filter((c) => !c.parent_id && c.count > 0 && c.slug !== 'pizza' && c.slug !== 'combo'); const lv = s.loyalty.levels.map((x) => x.percent);
  const ld = { '@context': 'https://schema.org', '@type': 'Restaurant', name: s.site.name, url: `${APP_URL}/${l}`, telephone: s.site.phone, email: s.site.email, servesCuisine: 'Pizza', priceRange: '₸₸', image: b?.image, hasMenu: `${APP_URL}/${l}/menu`, address: { '@type': 'PostalAddress', streetAddress: s.site.address[l], addressLocality: s.site.city[l], addressCountry: 'KZ' }, geo: { '@type': 'GeoCoordinates', latitude: s.site.lat, longitude: s.site.lng }, openingHours: `Mo-Su ${s.site.hours.open}-${s.site.hours.close}` };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(ld)} />
      {b && <section className="hero"><Img src={b.image} alt="" eager sizes="100vw" /><div className="wrap"><div className="hero-t"><h1>{ty(b.title[l])}</h1>{b.subtitle[l] && <p>{ty(b.subtitle[l])}</p>}<Link className="btn big" href={href(b.link)}>{b.button[l]}</Link></div></div></section>}
      <div className="wrap"><ZonePicker zones={zones} /></div>
      {featured.length > 0 && <section className="wrap sec"><div className="sec-h"><h2>{t('popularTitle')}</h2><Link className="more" href={href('/menu')}>{t('popularMore')}</Link></div><div className="grid">{featured.slice(0, 8).map((p) => <Card key={p.id} p={p} />)}</div></section>}
      {promos.length > 0 && <section className="pink"><div className="wrap sec"><div className="sec-h"><h2>{t('promosTitle')}</h2><Link className="more" href={href('/promotions')}>{t('allPromos')}</Link></div><div className="promos">{promos.slice(0, 2).map((p) => <Link key={p.id} className="promo" href={href('/promotions')}><Img src={p.image} alt="" ratio={1.2} sizes="(max-width:700px) 40vw, 300px" /><div>{p.percent > 0 && <b className="pct">-{p.percent}%</b>}<h3>{ty(p.title[l])}</h3><p>{ty(p.description[l])}</p>{p.ends_at && <Countdown to={p.ends_at} />}</div></Link>)}</div></div></section>}
      {combos.length > 0 && <section className="wrap sec"><h2>{t('combosTitle')}</h2><div className="combos">{combos.slice(0, 3).map((c) => <Link key={c.id} href={href(`/product/${c.slug}`)} className="combo"><Img src={c.image} alt="" sizes="(max-width:800px) 100vw, 640px" /><div><h3>{c.name[l]}</h3><p>{ty(c.description[l])}</p><b>{money(c.price)}</b></div></Link>)}</div></section>}
      <section className="dark"><div className="wrap why"><Img src="https://images.unsplash.com/photo-1537734796389-e1fc293cf856" alt="" ratio={0.9} sizes="(max-width:900px) 100vw, 560px" /><div><h2>{t('whyTitle')}</h2><dl>{([1, 2, 3, 4] as const).filter((n) => n < 4 || s.loyalty.enabled).map((n) => <div key={n}><dt>{t(`why${n}t`)}</dt><dd>{t(`why${n}`, { a: Math.min(...lv), b: Math.max(...lv) })}</dd></div>)}</dl><Link className="btn" href={href('/builder')}>{t('whyCta')}</Link></div></div></section>
      {cats.length > 0 && <section className="wrap sec"><h2>{t('catsTitle')}</h2><div className="cats">{cats.map((c) => <Link key={c.id} href={href(`/menu/${c.slug}`)}><Img src={c.image} alt="" ratio={1} sizes="(max-width:700px) 45vw, 300px" /><span>{c.name[l]}</span></Link>)}</div></section>}
      <section className="wrap sec revs"><h2>{t('reviewsTitle')}</h2>{reviews.length ? <div className="rev-grid">{reviews.slice(0, 3).map((r) => <blockquote key={r.id}><Stars v={r.rating} /><p>{r.text}</p><footer>{r.author}, <Link href={href(`/product/${r.slug}`)}>{r.product[l]}</Link></footer></blockquote>)}</div> : <div className="rev-empty"><p>{t('reviewsEmpty')}</p><Link className="btn soft" href={href('/menu')}>{t('reviewsCta')}</Link></div>}</section>
      <section className="wrap sec deliv"><div><h2>{t('deliveryTitle')}</h2><table className="ztab"><thead><tr><th>{t('district')}</th><th>{t('price')}</th><th>{t('freeFrom')}</th><th>{t('time')}</th></tr></thead><tbody>{zones.map((z) => <tr key={z.id}><td>{z.name[l]}</td><td>{z.fee ? money(z.fee) : t('free')}</td><td>{z.free_from != null ? money(z.free_from) : ''}</td><td>{z.eta_min} {t('min')}</td></tr>)}</tbody></table><Link className="btn" href={href('/contacts')}>{t('checkAddress')}</Link></div><Img src="https://images.unsplash.com/photo-1526367790999-0150786686a2" alt="" sizes="(max-width:900px) 100vw, 560px" /></section>
    </>
  );
}
