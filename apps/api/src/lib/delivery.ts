import { config } from '../config.js';
import { getSetting, one, type Q } from '../db.js';

export interface Zone { id: number; name: any; fee: number; free_from: number | null; min_order: number; eta_min: number; polygon: [number, number][] }
export function inPolygon(lat: number, lng: number, poly: [number, number][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i]!, [yj, xj] = poly[j]!;
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export const zones = (q: Q) => q.query<Zone>('SELECT id,name,fee,free_from,min_order,eta_min,polygon FROM delivery_zones WHERE active ORDER BY sort,id');
export async function zoneAt(q: Q, lat: number, lng: number) { return (await zones(q)).find((z) => z.polygon.length > 2 && inPolygon(lat, lng, z.polygon)) ?? null; }

/** Смещение часового пояса магазина в минутах */
function tzOffset(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: config.TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - d.getTime()) / 60000);
}
const minutes = (s: string) => { const [h, m] = s.split(':').map(Number); return h! * 60 + m!; };

export interface Slots { openNow: boolean; leadMinutes: number; days: { date: string; slots: string[] }[] }
/** Доступные интервалы на сегодня и завтра с учётом графика, подготовки и загрузки кухни */
export async function getSlots(q: Q, type: 'delivery' | 'pickup', zoneEta: number | null, now = new Date()): Promise<Slots> {
  const site = await getSetting(q, 'site'); const cfg = await getSetting(q, 'orders');
  const off = tzOffset(now);
  const open = minutes(site.hours.open); let close = minutes(site.hours.close); if (close <= open) close += 1440;
  const lead = type === 'pickup' ? cfg.pickupMinutes : Math.max(cfg.leadMinutes, zoneEta ?? 0);
  const local = new Date(now.getTime() + off * 60000);
  const dayStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const minuteNow = (local.getTime() - dayStart) / 60000;
  const openNow = (minuteNow >= open && minuteNow + lead <= close) || (close > 1440 && minuteNow + 1440 + lead <= close);
  const busy = new Map((await q.query(`SELECT scheduled_for, count(*)::int n FROM orders WHERE scheduled_for >= $1 AND status<>'cancelled' GROUP BY 1`, [now])).map((r: any) => [new Date(r.scheduled_for).getTime(), r.n]));
  const days = [0, 1].map((d) => {
    const base = dayStart + d * 864e5; const slots: string[] = [];
    for (let m = open + cfg.slotMinutes; m <= close; m += cfg.slotMinutes) {
      const t = base + m * 60000 - off * 60000;
      if (t < now.getTime() + lead * 60000) continue;
      if ((busy.get(t) ?? 0) >= cfg.maxPerSlot) continue;
      slots.push(new Date(t).toISOString());
    }
    return { date: new Date(base).toISOString().slice(0, 10), slots };
  }).filter((d) => d.slots.length);
  return { openNow, leadMinutes: lead, days };
}

const cache = new Map<string, { lat: number; lng: number } | null>();
/** Поиск адреса через сервис, совместимый с Nominatim. Включается переменной GEOCODER_URL */
export async function geocode(q: Q, street: string, house: string) {
  if (!config.GEOCODER_URL) return undefined;
  const city = (await getSetting(q, 'site')).city.ru;
  const key = `${city}, ${street} ${house}`.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  const url = new URL(config.GEOCODER_URL);
  url.search = new URLSearchParams({ q: `${city}, ${street} ${house}`, format: 'jsonv2', limit: '1' }).toString();
  const r = await fetch(url, { headers: { 'user-agent': `pizzeria-site (${config.GEOCODER_CONTACT ?? config.APP_URL})` }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) return undefined;
  const hit = ((await r.json()) as any[])[0];
  const v = hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null;
  if (cache.size > 5000) cache.clear();
  cache.set(key, v);
  return v;
}
