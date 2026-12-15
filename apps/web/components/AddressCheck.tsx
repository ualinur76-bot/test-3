'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import type { Zone } from '@/lib/types';
import { ZoneMap } from './Map';
import { useApp } from './Providers';
export function AddressCheck({ zones }: { zones: Zone[] }) {
  const { t, x, site, setCart, err } = useApp(); const [pt, setPt] = useState<{ lat: number; lng: number } | null>(null); const [res, setRes] = useState<{ ok: boolean; m: string } | null>(null); const [street, setStreet] = useState(''); const [house, setHouse] = useState('');
  const run = async (b: object) => { try { const r = await api('/delivery/check', { body: b }); setPt({ lat: r.lat, lng: r.lng }); setRes(r.zone ? { ok: true, m: t('mapOk', { zone: x(r.zone.name) }) } : { ok: false, m: t('mapNo') }); if (r.zone) setCart({ type: 'delivery', zoneId: r.zone.id }); } catch (e) { setRes({ ok: false, m: err(e) }); } };
  return <>{site.features.geocoder && <form className="adr" onSubmit={(e) => { e.preventDefault(); void run({ street, house }); }}><label className="f"><span>{t('street')}</span><input required minLength={2} value={street} onChange={(e) => setStreet(e.target.value)} /></label><label className="f"><span>{t('house')}</span><input required value={house} onChange={(e) => setHouse(e.target.value)} /></label><button className="btn">{t('check')}</button></form>}<p className={`mres ${res ? (res.ok ? 'ok' : 'no') : ''}`} aria-live="polite">{res?.m ?? ''}</p><ZoneMap zones={zones} point={pt} onPick={(p) => void run(p)} /></>;
}
