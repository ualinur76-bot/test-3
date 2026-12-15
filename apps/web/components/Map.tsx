'use client';
import 'leaflet/dist/leaflet.css';
import type * as L from 'leaflet';
import { useEffect, useRef } from 'react';
import type { Zone } from '@/lib/types';
import { useApp } from './Providers';
/** OpenStreetMap: ключ не нужен. Зоны видны на карте, нажатие ставит точку */
export function ZoneMap({ zones, point, onPick, shop = true }: { zones: Zone[]; point?: { lat: number; lng: number } | null; onPick?: (p: { lat: number; lng: number }) => void; shop?: boolean }) {
  const { site, x, t } = useApp(); const box = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null); const dot = useRef<L.CircleMarker | null>(null); const lib = useRef<typeof L | null>(null); const pick = useRef(onPick); pick.current = onPick;
  useEffect(() => {
    let dead = false;
    void import('leaflet').then((m) => {
      if (dead || !box.current || map.current) return; const Lf = (m as any).default ?? m; lib.current = Lf;
      const mp: L.Map = Lf.map(box.current, { scrollWheelZoom: false }).setView([site.site.lat, site.site.lng], 12); map.current = mp;
      Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap', maxZoom: 19 }).addTo(mp);
      const layers = zones.filter((z) => z.polygon.length > 2).map((z) => { const e = document.createElement('span'); e.textContent = x(z.name); return Lf.polygon(z.polygon, { color: '#cf2a1b', weight: 2, fillOpacity: 0.1 }).bindTooltip(e, { sticky: true }).addTo(mp); });
      if (layers.length) mp.fitBounds(Lf.featureGroup(layers).getBounds(), { padding: [16, 16] });
      if (shop) { const e = document.createElement('span'); e.textContent = site.site.name; Lf.circleMarker([site.site.lat, site.site.lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#2b1223', fillOpacity: 1 }).bindTooltip(e, { permanent: true, direction: 'top', offset: [0, -8] }).addTo(mp); }
      mp.on('click', (e: L.LeafletMouseEvent) => pick.current?.({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }));
      if (point) draw(point);
    });
    return () => { dead = true; map.current?.remove(); map.current = null; dot.current = null; };
  }, []); // eslint-disable-line
  const draw = (p: { lat: number; lng: number }) => { if (!map.current || !lib.current) return; dot.current?.remove(); dot.current = lib.current.circleMarker([p.lat, p.lng], { radius: 10, color: '#fff', weight: 3, fillColor: '#cf2a1b', fillOpacity: 1 }).addTo(map.current); };
  useEffect(() => { if (point) draw(point); }, [point?.lat, point?.lng]); // eslint-disable-line
  return <div className="map" ref={box} role="application" aria-label={t('mapTitle')} />;
}
