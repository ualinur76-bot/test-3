'use client';
import { Minus, Plus, Star, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, shrink } from '@/lib/client';
import { money } from '@/lib/messages';
import type { LineOptions, Options, Product } from '@/lib/types';
import { FavBtn } from './Chrome';
import { Img } from './Img';
import { useApp } from './Providers';

export function Price({ now, old, from }: { now: number; old?: number; from?: boolean }) { const { t } = useApp(); return <span className="price">{from ? t('from', { sum: money(now) }) : money(now)}{old !== undefined && old > now && <s>{money(old)}</s>}</span>; }
export function Stars({ v, n }: { v: number; n?: number }) { return <span className="stars" aria-label={`${v} / 5`}><Star size={16} fill="currentColor" />{Number(v).toFixed(1)}{n !== undefined && <small>({n})</small>}</span>; }
export function Qty({ v, set, min = 1 }: { v: number; set: (n: number) => void; min?: number }) { const { t } = useApp(); return <div className="qty"><button type="button" aria-label={t('less')} disabled={v <= min} onClick={() => set(v - 1)}><Minus size={18} /></button><output>{v}</output><button type="button" aria-label={t('more')} disabled={v >= 50} onClick={() => set(v + 1)}><Plus size={18} /></button></div>; }

export function Card({ p, eager }: { p: Product; eager?: boolean }) {
  const { t, x, href, addItem, toast } = useApp(); const url = href(`/product/${p.slug}`);
  const add = () => { addItem({ kind: 'product', productId: p.id, add: [], remove: [], qty: 1 }); toast(`${x(p.name)}: ${t('added').toLowerCase()}`, { label: t('cart'), href: href('/cart') }); };
  return (
    <article className={`card${p.in_stock ? '' : ' off'}`}>
      <Link href={url} className="card-img" tabIndex={-1} aria-hidden><Img src={p.image} alt="" ratio={1} eager={eager} sizes="(max-width:700px) 40vw, (max-width:1100px) 33vw, 300px" />{!p.in_stock ? <b className="tag grey">{t('soldOut')}</b> : p.discount > 0 ? <b className="tag">-{p.discount}%</b> : p.is_new ? <b className="tag green">{t('newBadge')}</b> : null}</Link>
      <FavBtn id={p.id} />
      <div className="card-b"><h3><Link href={url}>{x(p.name)}</Link></h3>{p.rating_count > 0 && <Stars v={p.rating_avg} n={p.rating_count} />}<p>{x(p.description)}</p>
        <div className="card-f"><Price now={p.price} old={p.oldPrice} from={p.kind === 'pizza'} />{p.in_stock && (p.kind === 'pizza' ? <Link className="btn soft sm" href={url} aria-label={`${t('choose')}: ${x(p.name)}`}>{t('choose')}</Link> : <button className="btn soft sm" onClick={add} aria-label={`${t('add')}: ${x(p.name)}`}>{t('add')}</button>)}</div></div>
    </article>
  );
}
export function Seg<V extends number | string>({ label, items, value, set }: { label: string; items: { v: V; t: string; s?: string }[]; value: V | null; set: (v: V) => void }) {
  return <fieldset className="seg"><legend>{label}</legend><div>{items.map((i) => <label key={i.v}><input type="radio" name={label} checked={value === i.v} onChange={() => set(i.v)} /><span>{i.t}{i.s && <small>{i.s}</small>}</span></label>)}</div></fieldset>;
}
export function Toppings({ opts, factor, value, set, kinds = ['cheese', 'meat', 'veg', 'other'], hide = [] }: { opts: Options; factor: number; value: number[]; set: (v: number[]) => void; kinds?: string[]; hide?: number[] }) {
  const { t, x } = useApp();
  return <>{kinds.map((k) => { const list = opts.ingredients.filter((i) => i.kind === k && i.is_topping && !hide.includes(i.id)); return list.length > 0 && <div className="tops" key={k}><h3>{t(`kind_${k}` as any)}</h3><div>{list.map((i) => { const on = value.includes(i.id); return <label key={i.id} className={on ? 'on' : ''}><input type="checkbox" checked={on} disabled={!on && value.length >= 10} onChange={() => set(on ? value.filter((v) => v !== i.id) : [...value, i.id])} /><span>{x(i.name)}</span><small>{money(Math.round((i.price * factor) / 10) * 10)}</small></label>; })}</div></div>; })}{value.length >= 10 && <p className="hint">{t('maxToppings')}</p>}</>;
}
export function LineInfo({ o }: { o: LineOptions }) {
  const { t, x } = useApp();
  const a = [o.size && `${x(o.size)} ${o.cm} ${t('cm')}`, o.dough && x(o.dough), o.sauce && x(o.sauce)].filter(Boolean).join(', ');
  return <>{a && <span>{a}</span>}{o.add.length > 0 && <span>{t('plus', { x: o.add.map(x).join(', ').toLowerCase() })}</span>}{o.remove.length > 0 && <span>{t('without', { x: o.remove.map(x).join(', ').toLowerCase() })}</span>}{o.contents && <span>{o.contents.map((c) => `${x(c.name)}${c.size ? ` (${x(c.size).toLowerCase()})` : ''}${c.qty > 1 ? ` x ${c.qty}` : ''}`).join(', ')}</span>}</>;
}

export function ProductView({ p, opts }: { p: Product; opts: Options }) {
  const { t, x, href, addItem, toast } = useApp(); const router = useRouter();
  const sizes = opts.sizes.filter((s) => p.prices.some((y) => y.sizeId === s.id));
  const [size, setSize] = useState(sizes[Math.min(1, sizes.length - 1)]?.id ?? null); const [dough, setDough] = useState(opts.doughs[0]?.id ?? null); const [add, setAdd] = useState<number[]>([]); const [rem, setRem] = useState<number[]>([]); const [qty, setQty] = useState(1);
  const pr = p.prices.find((y) => y.sizeId === size); const factor = opts.sizes.find((s) => s.id === size)?.topping_factor ?? 1;
  const extra = p.kind === 'pizza' ? (opts.doughs.find((d) => d.id === dough)?.price ?? 0) + add.reduce((s, i) => s + Math.round(((opts.ingredients.find((y) => y.id === i)?.price ?? 0) * factor) / 10) * 10, 0) : 0;
  const now = (pr?.price ?? p.price) + extra, old = (pr?.oldPrice ?? p.oldPrice) + extra; const g = pr?.weight ?? p.weight_g, kcal = pr?.kcal ?? p.kcal;
  const buy = () => { addItem({ kind: 'product', productId: p.id, sizeId: size, doughId: p.kind === 'pizza' ? dough : null, add, remove: rem, qty }); toast(`${x(p.name)}: ${t('added').toLowerCase()}`, { label: t('cart'), href: href('/cart') }); router.refresh(); };
  return (
    <div className="pv">
      <div className="pv-img"><Img src={p.image} alt={x(p.name)} ratio={1} eager sizes="(max-width:900px) 100vw, 600px" />{p.discount > 0 && <b className="tag">-{p.discount}%</b>}<FavBtn id={p.id} /></div>
      <div className="pv-b">
        <h1>{x(p.name)}</h1>{p.rating_count > 0 && <Stars v={p.rating_avg} n={p.rating_count} />}<p className="lead">{x(p.description)}</p>
        {p.kind === 'pizza' && <><Seg label={t('size')} value={size} set={setSize} items={sizes.map((s) => ({ v: s.id, t: x(s.label), s: `${s.cm} ${t('cm')}` }))} /><Seg label={t('dough')} value={dough} set={setDough} items={opts.doughs.map((d) => ({ v: d.id, t: x(d.name), s: d.price ? `+${money(d.price)}` : undefined }))} />
          <div className="ings"><h2>{t('composition')}</h2>{p.ingredients.some((i) => i.removable) && <p className="hint">{t('removeHint')}</p>}<div>{p.ingredients.map((i) => i.removable ? <button type="button" key={i.id} aria-pressed={rem.includes(i.id)} className={rem.includes(i.id) ? 'gone' : ''} onClick={() => setRem(rem.includes(i.id) ? rem.filter((r) => r !== i.id) : [...rem, i.id])}>{x(i.name)}{rem.includes(i.id) ? <Plus size={14} /> : <X size={14} />}</button> : <span key={i.id}>{x(i.name)}</span>)}</div></div>
          <details className="extras"><summary>{t('extras')}{add.length > 0 && <i className="dot">{add.length}</i>}</summary><Toppings opts={opts} factor={factor} value={add} set={setAdd} /></details></>}
        {p.kind === 'simple' && x(p.composition) && <div className="ings"><h2>{t('composition')}</h2><p>{x(p.composition)}</p></div>}
        {p.kind === 'combo' && <div className="cmb"><h2>{t('inCombo')}</h2><ul>{p.contents.map((c) => <li key={c.slug}><Link href={href(`/product/${c.slug}`)}><Img src={c.image} alt="" ratio={1} sizes="64px" /><span>{x(c.name)}{c.size && <small>{x(c.size)}</small>}</span></Link><b>x {c.qty}</b></li>)}</ul></div>}
        {g && kcal ? <p className="hint">{t('nutrition', { g, kcal })}</p> : null}
        <div className="buy">{p.in_stock ? <><Qty v={qty} set={setQty} /><button className="btn grow" onClick={buy}>{t('add')} <span className="nb">{money(now * qty)}</span></button>{old > now && <s>{money(old * qty)}</s>}</> : <b className="sold">{t('soldOut')}</b>}</div>
      </div>
    </div>
  );
}

export function ReviewForm({ id }: { id: number }) {
  const { t, user, err } = useApp(); const [st, setSt] = useState<{ canReview: boolean; mine: any } | null>(null); const [rating, setRating] = useState(5); const [text, setText] = useState(''); const [file, setFile] = useState<File | null>(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const loadIt = () => api(`/account/reviews/${id}`).then(setSt).catch(() => {});
  useEffect(() => { if (user) void loadIt(); }, [user?.id, id]); // eslint-disable-line
  if (st?.mine) return <p className="note">{st.mine.status === 'approved' ? t('e_already_reviewed') : st.mine.status === 'rejected' ? t('reviewRejected') : t('reviewPending')}</p>;
  if (!st?.canReview) return <p className="hint">{t('reviewRule')}</p>;
  const send = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setMsg(''); const f = new FormData(); f.set('rating', String(rating)); f.set('text', text); if (file) f.set('photo', await shrink(file)); try { await api(`/account/reviews/${id}`, { form: f }); await loadIt(); } catch (x2) { setMsg(err(x2)); } finally { setBusy(false); } };
  return (
    <form className="rform" onSubmit={send}><fieldset className="rate"><legend>{t('yourRating')}</legend>{[1, 2, 3, 4, 5].map((n) => <label key={n} className={n <= rating ? 'on' : ''}><input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} aria-label={`${n}`} /><Star size={30} fill="currentColor" /></label>)}</fieldset>
      <label className="f"><span>{t('yourReview')}</span><textarea rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <label className="f"><span>{t('addPhoto')}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>{msg && <p className="ferr" role="alert">{msg}</p>}<button className="btn" disabled={busy}>{t('sendReview')}</button></form>
  );
}
export function Countdown({ to }: { to: string }) {
  const { t } = useApp(); const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const h = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(h); }, []);
  if (now === null) return <span className="timer">&nbsp;</span>;
  const s = Math.max(0, Math.floor((+new Date(to) - now) / 1000)); const p = (n: number) => String(n).padStart(2, '0');
  return <span className="timer" role="timer" aria-live="off">{t('offTill')} <b>{Math.floor(s / 86400) > 0 && `${Math.floor(s / 86400)} ${t('days')} `}{p(Math.floor(s / 3600) % 24)}:{p(Math.floor(s / 60) % 60)}:{p(s % 60)}</b></span>;
}
export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) { return <div className="empty"><h2>{title}</h2>{hint && <p>{hint}</p>}{children}</div>; }
