'use client';
import { SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { Category, Product } from '@/lib/types';
import { SearchBox } from './Chrome';
import { Card, Empty } from './Product';
import { useApp } from './Providers';
export function Catalog({ items, cats, cat, state }: { items: Product[]; cats: Category[]; cat: Category | null; state: Record<string, string> }) {
  const { t, x, href } = useApp(); const router = useRouter(); const [busy, start] = useTransition(); const [open, setOpen] = useState(false); const [min, setMin] = useState(state.min ?? ''); const [max, setMax] = useState(state.max ?? '');
  const url = (o: Record<string, string | undefined>, slug = cat?.slug) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ ...state, ...o })) if (v) p.set(k, v); return href(`/menu${slug ? `/${slug}` : ''}`) + (p.size ? `?${p}` : ''); };
  const go = (o: Record<string, string | undefined>) => start(() => router.replace(url(o), { scroll: false }));
  const roots = cats.filter((c) => !c.parent_id && c.count > 0); const root = cat?.parent_id ? cats.find((c) => c.id === cat.parent_id) : cat; const subs = cats.filter((c) => root && c.parent_id === root.id && c.count > 0);
  const n = ['min', 'max', 'stock', 'promo'].filter((k) => state[k]).length;
  const plain = !cat && !n && !state.q && !state.sort;
  return (
    <div className="wrap page cat"><h1>{state.q ? t('searchTitle', { q: state.q }) : cat ? x(cat.name) : t('menuTitle')}</h1>
      <div className="cat-s"><SearchBox key={state.q ?? ''} initial={state.q ?? ''} /></div>
      <nav className="chips" aria-label={t('menuTitle')}><Link href={url({}, '')} aria-current={!cat ? 'page' : undefined} scroll={false}>{t('all')}</Link>{roots.map((c) => <Link key={c.id} href={url({}, c.slug)} aria-current={root?.id === c.id ? 'page' : undefined} scroll={false}>{x(c.name)}</Link>)}</nav>
      {subs.length > 0 && <nav className="chips sub" aria-label={x(root!.name)}><Link href={url({}, root!.slug)} aria-current={cat?.id === root!.id ? 'page' : undefined} scroll={false}>{t('all')}</Link>{subs.map((c) => <Link key={c.id} href={url({}, c.slug)} aria-current={cat?.id === c.id ? 'page' : undefined} scroll={false}>{x(c.name)}</Link>)}</nav>}
      <div className="cat-t"><button className="btn line sm" aria-expanded={open} onClick={() => setOpen(!open)}><SlidersHorizontal size={18} />{t('filters')}{n > 0 && <i className="dot">{n}</i>}</button><span className="hint">{t('found', { n: items.length })}</span><label className="sort"><span className="vh">{t('sortLabel')}</span><select value={state.sort ?? 'popular'} onChange={(e) => go({ sort: e.target.value === 'popular' ? undefined : e.target.value })}>{(['popular', 'cheap', 'expensive', 'rating', 'new'] as const).map((s) => <option key={s} value={s}>{t(`sort_${s}`)}</option>)}</select></label></div>
      {open && <form className="filt" onSubmit={(e) => { e.preventDefault(); go({ min: min || undefined, max: max || undefined }); }}><label className="f"><span>{t('priceFrom')}</span><input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, '').slice(0, 7))} /></label><label className="f"><span>{t('priceTo')}</span><input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, '').slice(0, 7))} /></label>
        <label className="chk"><input type="checkbox" checked={state.stock === '1'} onChange={(e) => go({ stock: e.target.checked ? '1' : undefined })} /><span>{t('inStockOnly')}</span></label><label className="chk"><input type="checkbox" checked={state.promo === '1'} onChange={(e) => go({ promo: e.target.checked ? '1' : undefined })} /><span>{t('promoOnly')}</span></label><button className="btn sm">{t('apply')}</button>{n > 0 && <button type="button" className="btn line sm" onClick={() => { setMin(''); setMax(''); go({ min: undefined, max: undefined, stock: undefined, promo: undefined }); }}>{t('reset')}</button>}</form>}
      <div className={busy ? 'busy' : ''}>{!items.length ? <Empty title={t('nothing')} hint={t('nothingHint')}><Link className="btn" href={href('/menu')}>{t('reset')}</Link></Empty>
        : plain ? roots.map((r) => { const list = items.filter((p) => p.category_slug === r.slug || p.parent_id === r.id); return list.length > 0 && <section key={r.id} className="cat-g"><h2>{x(r.name)}</h2><div className="grid">{list.map((p, i) => <Card key={p.id} p={p} eager={r === roots[0] && i < 4} />)}</div></section>; })
          : <div className="grid">{items.map((p, i) => <Card key={p.id} p={p} eager={i < 4} />)}</div>}</div>
    </div>
  );
}
