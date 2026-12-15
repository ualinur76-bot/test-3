import type { Metadata } from 'next';
import { AddressCheck } from '@/components/AddressCheck';
import { makeT, money } from '@/lib/messages';
import { getLocale, load, meta } from '@/lib/server';
import type { Site, Zone } from '@/lib/types';
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await getLocale(params); const t = makeT(l); const { site } = await load<Site>('/site'); return meta(l, '/contacts', `${t('contactsTitle')}, ${site.city[l]}`, `${site.city[l]}, ${site.address[l]}. ${site.phone}`); }
export default async function Page({ params }: P) {
  const l = await getLocale(params); const t = makeT(l); const [{ site: s }, zones, slots] = await Promise.all([load<Site>('/site'), load<Zone[]>('/delivery/zones'), load<{ leadMinutes: number }>('/delivery/slots?type=pickup')]);
  const net = [['WhatsApp', s.whatsapp], ['Telegram', s.telegram], ['Instagram', s.instagram]].filter((x) => x[1]);
  return <div className="wrap page"><h1>{t('contactsTitle')}</h1><dl className="cgrid"><div><dt>{t('addressL')}</dt><dd>{s.city[l]}, {s.address[l]}</dd></div><div><dt>{t('phone')}</dt><dd><a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`}>{s.phone}</a></dd></div><div><dt>{t('email')}</dt><dd><a href={`mailto:${s.email}`}>{s.email}</a></dd></div><div><dt>{t('hoursL')}</dt><dd>{t('daily', { a: s.hours.open, b: s.hours.close })}</dd></div>{net.length > 0 && <div><dt>{t('social')}</dt><dd>{net.map(([n, u]) => <a key={n} href={u} target="_blank" rel="noreferrer">{n} </a>)}</dd></div>}<div><dt>{t('pickupT')}</dt><dd className="sm">{t('pickupText', { n: slots.leadMinutes })}</dd></div></dl>
    <section className="sec"><h2>{t('mapTitle')}</h2><AddressCheck zones={zones} /></section>
    <section className="sec"><h2>{t('deliveryTitle')}</h2><table className="ztab"><thead><tr><th>{t('district')}</th><th>{t('price')}</th><th>{t('freeFrom')}</th><th>{t('minOrder')}</th><th>{t('time')}</th></tr></thead><tbody>{zones.map((z) => <tr key={z.id}><td>{z.name[l]}</td><td>{z.fee ? money(z.fee) : t('free')}</td><td>{z.free_from != null ? money(z.free_from) : ''}</td><td>{money(z.min_order)}</td><td>{z.eta_min} {t('min')}</td></tr>)}</tbody></table></section></div>;
}
