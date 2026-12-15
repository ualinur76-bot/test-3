'use client';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, codeOf } from '@/lib/client';
import { errKey, makeT, money, ty, type I18n, type Key, type Locale, type T } from '@/lib/messages';
import type { CartItem, Quote, Site, User } from '@/lib/types';

interface Saved { items: CartItem[]; promoCode: string; type: 'delivery' | 'pickup'; zoneId: number | null; useBonus: boolean }
const EMPTY: Saved = { items: [], promoCode: '', type: 'delivery', zoneId: null, useBonus: false };
interface Ctx {
  l: Locale; t: T; x: (v: I18n | null | undefined) => string; href: (p: string) => string; site: Site; err: (e: unknown) => string;
  user: User | null | undefined; refreshUser: () => Promise<User | null>; toggleFav: (id: number) => void;
  cart: Saved; setCart: (p: Partial<Saved>) => void; addItem: (i: CartItem) => void; setQty: (i: number, q: number) => void; count: number; quote: Quote | null; quoting: boolean; reloadQuote: () => void; ready: boolean;
  toast: (m: string, action?: { label: string; href: string }) => void;
}
const C = createContext<Ctx>(null!);
export const useApp = () => useContext(C);
const keyOf = ({ qty: _q, ...i }: CartItem) => JSON.stringify({ ...i, add: [...i.add].sort(), ...('remove' in i ? { remove: [...i.remove].sort() } : {}) });
const read = (): Saved => { try { const s = JSON.parse(localStorage.getItem('cart.v1') ?? 'null'); return s && Array.isArray(s.items) ? { ...EMPTY, ...s } : EMPTY; } catch { return EMPTY; } };

export function Providers({ locale: l, site, children }: { locale: Locale; site: Site; children: ReactNode }) {
  const router = useRouter(); const path = usePathname();
  const t = useMemo(() => makeT(l), [l]);
  const x = useCallback((v: I18n | null | undefined) => ty(v?.[l] || v?.ru || ''), [l]);
  const href = useCallback((p: string) => `/${l}${p === '/' ? '' : p}`, [l]);
  const err = useCallback((e: unknown) => { const c = codeOf(e); const d = (e as any)?.data; return t(errKey(c), { sum: money(d?.min ?? 0) }); }, [t]);

  const [user, setUser] = useState<User | null | undefined>(undefined);
  const refreshUser = useCallback(async () => { try { const u = (await api('/auth/me')).user; setUser(u); return u; } catch { setUser((p) => p ?? null); return null; } }, []);
  useEffect(() => { void refreshUser(); }, [refreshUser]);

  const [toastState, setToast] = useState<{ m: string; a?: { label: string; href: string }; k: number } | null>(null);
  const toast = useCallback((m: string, a?: { label: string; href: string }) => setToast({ m, a, k: Date.now() }), []);
  useEffect(() => { if (!toastState) return; const h = setTimeout(() => setToast(null), 4000); return () => clearTimeout(h); }, [toastState]);

  const toggleFav = useCallback((id: number) => {
    if (!user) { router.push(`/${l}/login?next=${encodeURIComponent(path)}`); return; }
    const on = user.favorites.includes(id);
    setUser({ ...user, favorites: on ? user.favorites.filter((f) => f !== id) : [...user.favorites, id] });
    api(`/account/favorites/${id}`, { method: on ? 'DELETE' : 'PUT' }).catch((e) => { toast(err(e)); void refreshUser(); });
  }, [user, l, path, router, toast, err, refreshUser]);

  const [cart, setState] = useState<Saved>(EMPTY); const [ready, setReady] = useState(false);
  useEffect(() => { setState(read()); setReady(true); const f = (e: StorageEvent) => { if (e.key === 'cart.v1') setState(read()); }; addEventListener('storage', f); return () => removeEventListener('storage', f); }, []);
  useEffect(() => { if (ready) try { localStorage.setItem('cart.v1', JSON.stringify(cart)); } catch { /* приватный режим */ } }, [cart, ready]);
  const setCart = useCallback((p: Partial<Saved>) => setState((s) => ({ ...s, ...p })), []);
  const addItem = useCallback((i: CartItem) => setState((s) => { const n = s.items.findIndex((y) => keyOf(y) === keyOf(i)); return { ...s, items: n < 0 ? [...s.items, i] : s.items.map((y, j) => (j === n ? { ...y, qty: Math.min(50, y.qty + i.qty) } : y)) }; }), []);
  const setQty = useCallback((i: number, q: number) => setState((s) => ({ ...s, items: q < 1 ? s.items.filter((_, j) => j !== i) : s.items.map((y, j) => (j === i ? { ...y, qty: Math.min(50, q) } : y)) })), []);

  const [quote, setQuote] = useState<Quote | null>(null); const [quoting, setQuoting] = useState(false); const [bump, setBump] = useState(0); const seq = useRef(0);
  const reloadQuote = useCallback(() => setBump((b) => b + 1), []);
  useEffect(() => {
    if (!ready) return; const n = ++seq.current;
    if (!cart.items.length) { setQuote(null); setQuoting(false); return; }
    setQuoting(true);
    const h = setTimeout(async () => {
      try {
        const q = await api<Quote>('/cart/quote', { body: { items: cart.items, promoCode: cart.promoCode || null, type: cart.type, zoneId: cart.zoneId, useBonus: cart.useBonus ? 1e7 : 0 } });
        if (n === seq.current) setQuote(q);
      } catch (e) { if (n === seq.current) { if (codeOf(e) === 'zone_unavailable') setCart({ zoneId: null }); else if (codeOf(e) === 'validation') setState((s) => ({ ...s, items: [] })); } } finally { if (n === seq.current) setQuoting(false); }
    }, 180);
    return () => clearTimeout(h);
  }, [cart, ready, bump, user?.id, setCart]);
  const count = cart.items.reduce((s, i) => s + i.qty, 0);

  return (
    <C.Provider value={{ l, t, x, href, site, err, user, refreshUser, toggleFav, cart, setCart, addItem, setQty, count, quote, quoting, reloadQuote, ready, toast }}>
      {children}
      <div className="toast-zone" role="status" aria-live="polite">{toastState && <div className="toast" key={toastState.k}><span>{toastState.m}</span>{toastState.a && <a href={toastState.a.href} onClick={(e) => { e.preventDefault(); router.push(toastState.a!.href); setToast(null); }}>{toastState.a.label}</a>}</div>}</div>
    </C.Provider>
  );
}
export type { Key };
