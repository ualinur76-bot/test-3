'use client';
import { money } from '@/lib/messages';
import type { Zone } from '@/lib/types';
import { useApp } from './Providers';
export function ZonePicker({ zones }: { zones: Zone[] }) {
  const { t, x, site, cart, setCart } = useApp(); const z = cart.type === 'delivery' ? zones.find((y) => y.id === cart.zoneId) : null;
  const v = cart.type === 'pickup' ? 'pickup' : (z?.id ?? '');
  return <div className="zpick"><label htmlFor="zp">{t('heroZone')}</label><select id="zp" value={v} onChange={(e) => (e.target.value === 'pickup' ? setCart({ type: 'pickup', zoneId: null }) : setCart({ type: 'delivery', zoneId: Number(e.target.value) || null }))}><option value="">{t('heroPick')}</option>{zones.map((y) => <option key={y.id} value={y.id}>{x(y.name)}</option>)}<option value="pickup">{t('pickupOpt')}</option></select>
    <p aria-live="polite">{cart.type === 'pickup' ? t('pickupSummary', { address: x(site.site.address) }) : z ? t(z.free_from != null ? 'zoneSummary' : 'zoneSummaryNoFree', { fee: money(z.fee), free: money(z.free_from ?? 0), eta: z.eta_min }) : t('heroHint')}</p></div>;
}
