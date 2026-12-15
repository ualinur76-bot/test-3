'use client';
import { ChevronDown, Heart, Home, MessageCircle, Pizza, Search, ShoppingBag, SlidersHorizontal, Tag, User as UserIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import { LOCALES, money, type Locale } from '@/lib/messages';
import { Img } from './Img';
import { useApp } from './Providers';

const LANG: Record<Locale, string> = { ru: 'Рус', kk: 'Қаз', en: 'Eng' };
const LANG_FULL: Record<Locale, string> = { ru: 'Русский', kk: 'Қазақша', en: 'English' };
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const d = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); }; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('pointerdown', d); addEventListener('keydown', k); return () => { removeEventListener('pointerdown', d); removeEventListener('keydown', k); };
  });
  return ref;
}
function Lang() {
  const { l, t, user } = useApp(); const path = usePathname(); const [open, setOpen] = useState(false); const ref = useDismiss(open, () => setOpen(false));
  const pick = (n: Locale) => {
    document.cookie = `locale=${n};path=/;max-age=31536000;samesite=lax`;
    if (user) void api('/account/profile', { method: 'PATCH', body: { locale: n } }).catch(() => {});
    location.href = `/${n}${path.replace(/^\/(ru|kk|en)/, '')}${location.search}`;
  };
  return (
    <div className="lang" ref={ref}>
      <button className="hbtn" aria-label={`${t('language')}: ${LANG_FULL[l]}`} aria-expanded={open} onClick={() => setOpen(!open)}>{LANG[l]}<ChevronDown size={16} /></button>
      {open && <div className="drop">{LOCALES.map((n) => <button key={n} lang={n} aria-current={n === l || undefined} onClick={() => pick(n)}>{LANG_FULL[n]}</button>)}</div>}
    </div>
  );
}
export function SearchBox({ auto, onDone, initial = '' }: { auto?: boolean; onDone?: () => void; initial?: string }) {
  const { t, x, href } = useApp(); const router = useRouter(); const [q, setQ] = useState(initial); const [res, setRes] = useState<any[]>([]); const [open, setOpen] = useState(false); const [act, setAct] = useState(-1); const ref = useDismiss(open, () => setOpen(false));
  useEffect(() => {
    if (q.trim().length < 2 || q === initial) { setRes([]); return; } let live = true;
    const h = setTimeout(() => api<any[]>(`/suggest?q=${encodeURIComponent(q.trim())}`).then((r) => { if (live) { setRes(r); setOpen(true); setAct(-1); } }).catch(() => {}), 160);
    return () => { live = false; clearTimeout(h); };
  }, [q, initial]);
  const go = (u: string) => { setOpen(false); onDone?.(); router.push(u); };
  return (
    <div className="sbox" ref={ref}>
      <form role="search" onSubmit={(e) => { e.preventDefault(); if (act >= 0 && res[act]) go(href(`/product/${res[act].slug}`)); else go(href(q.trim() ? `/menu?q=${encodeURIComponent(q.trim())}` : '/menu')); }}>
        <Search size={20} aria-hidden />
        <input type="search" value={q} autoFocus={auto} placeholder={t('searchPh')} aria-label={t('searchPh')} role="combobox" aria-expanded={open && res.length > 0} aria-controls="sugg" aria-activedescendant={act >= 0 ? `sg${act}` : undefined} autoComplete="off" enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)} onFocus={() => res.length && setOpen(true)} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAct((a) => Math.min(res.length - 1, a + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setAct((a) => Math.max(-1, a - 1)); } }} />
      </form>
      {open && res.length > 0 && <ul className="sugg" id="sugg" role="listbox">{res.map((p, i) => (
        <li key={p.id} id={`sg${i}`} role="option" aria-selected={i === act}><Link href={href(`/product/${p.slug}`)} onClick={() => { setOpen(false); onDone?.(); }} tabIndex={-1}><Img src={p.image} alt="" sizes="56px" ratio={1} /><span><b>{x(p.name)}</b><small>{p.ingredients.map(x).join(', ')}</small></span><em>{p.kind === 'pizza' ? t('from', { sum: money(p.price) }) : money(p.price)}</em></Link></li>))}</ul>}
    </div>
  );
}
export function Header() {
  const { t, href, site, user, count, quote } = useApp(); const path = usePathname(); const [search, setSearch] = useState(false);
  const is = (p: string) => (path.startsWith(href(p)) ? 'page' : undefined);
  useEffect(() => setSearch(false), [path]);
  return (
    <header className="head">
      <a className="skip" href="#main">{t('skip')}</a>
      <div className="wrap head-in">
        <Link className="logo" href={href('/')}>{site.site.name}</Link>
        <nav className="nav" aria-label={t('menu')}><Link href={href('/menu')} aria-current={is('/menu')}>{t('menu')}</Link><Link href={href('/builder')} aria-current={is('/builder')}>{t('builder')}</Link><Link href={href('/promotions')} aria-current={is('/promotions')}>{t('promos')}</Link><Link href={href('/contacts')} aria-current={is('/contacts')}>{t('contactsShort')}</Link></nav>
        <div className="head-r">
          <button className="hbtn icon" aria-label={t('search')} aria-expanded={search} onClick={() => setSearch(!search)}><Search size={22} /></button>
          <Lang />
          <Link className="hbtn desk" href={href(user ? '/account' : '/login')}><UserIcon size={20} />{user ? t('account') : t('signIn')}{user && user.unread > 0 && <i className="dot">{user.unread}</i>}</Link>
          <Link className="cart-btn desk" href={href('/cart')} aria-label={`${t('cart')}: ${count}`}><ShoppingBag size={20} />{count > 0 ? <span>{quote ? money(quote.subtotal - quote.promotionDiscount) : count}</span> : <span>{t('cart')}</span>}</Link>
        </div>
      </div>
      {search && <div className="wrap head-s"><SearchBox auto onDone={() => setSearch(false)} /></div>}
    </header>
  );
}
export function TabBar() {
  const { t, href, user, count } = useApp(); const path = usePathname();
  if (/\/(checkout)$/.test(path)) return null;
  const items = [['/', Home, t('home')], ['/menu', Pizza, t('menu')], ['/promotions', Tag, t('promos')], [user ? '/account' : '/login', UserIcon, t('account')], ['/cart', ShoppingBag, t('cart')]] as const;
  return <nav className="tabs" aria-label={t('menu')}>{items.map(([p, I, s]) => { const on = p === '/' ? path === href('/') : path.startsWith(href(p)); return <Link key={p} href={href(p)} aria-current={on ? 'page' : undefined}><span><I size={22} />{p === '/cart' && count > 0 && <i className="dot">{count}</i>}{p === '/account' && user && user.unread > 0 && <i className="dot">{user.unread}</i>}</span>{s}</Link>; })}</nav>;
}
export function Fab() {
  const { t, site } = useApp(); const path = usePathname(); const [open, setOpen] = useState(false); const ref = useDismiss(open, () => setOpen(false)); const s = site.site; const [low, setLow] = useState(false);
  useEffect(() => { const f = () => setLow(scrollY > 500); f(); addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f); }, []);
  if (/\/(cart|checkout|builder|product)/.test(path)) return null;
  return <div className={`fab${low ? ' low' : ''}`} ref={ref}>{open && <div className="drop">{s.whatsapp && <a href={s.whatsapp} target="_blank" rel="noreferrer">WhatsApp</a>}{s.telegram && <a href={s.telegram} target="_blank" rel="noreferrer">Telegram</a>}<a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`}>{t('call')} {s.phone}</a></div>}<button aria-label={t('askUs')} aria-expanded={open} onClick={() => setOpen(!open)}><MessageCircle size={24} /></button></div>;
}
export function Footer() {
  const { t, x, href, site } = useApp(); const s = site.site;
  return (
    <footer className="foot"><div className="wrap foot-in">
      <div className="foot-a"><Link className="logo" href={href('/')}>{s.name}</Link><p>{x(s.description)}</p></div>
      <div className="foot-b"><a className="foot-tel" href={`tel:${s.phone.replace(/[^\d+]/g, '')}`}>{s.phone}</a><p>{t('daily', { a: s.hours.open, b: s.hours.close })}</p><p>{x(s.city)}, {x(s.address)}</p><a href={`mailto:${s.email}`}>{s.email}</a></div>
      <nav><Link href={href('/menu')}>{t('menu')}</Link><Link href={href('/builder')}>{t('builder')}</Link><Link href={href('/promotions')}>{t('promos')}</Link><Link href={href('/contacts')}>{t('deliveryNav')}</Link><Link href={href('/track')}>{t('track')}</Link></nav>
      <nav><Link href={href('/legal/privacy')}>{t('privacy')}</Link><Link href={href('/legal/consent')}>{t('consentDoc')}</Link><Link href={href('/legal/offer')}>{t('offer')}</Link>{s.instagram && <a href={s.instagram} target="_blank" rel="noreferrer">Instagram</a>}{s.telegram && <a href={s.telegram} target="_blank" rel="noreferrer">Telegram</a>}{s.whatsapp && <a href={s.whatsapp} target="_blank" rel="noreferrer">WhatsApp</a>}</nav>
      {(s.legalName || s.bin) && <p className="foot-legal">{s.legalName}{s.bin && `, БИН ${s.bin}`}</p>}
    </div></footer>
  );
}
export function FavBtn({ id }: { id: number }) {
  const { t, user, toggleFav } = useApp(); const on = !!user?.favorites.includes(id);
  return <button className="fav" aria-pressed={on} aria-label={on ? t('unfav') : t('fav')} onClick={() => toggleFav(id)}><Heart size={20} fill={on ? 'currentColor' : 'none'} /></button>;
}
export { SlidersHorizontal };
