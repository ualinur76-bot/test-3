'use client';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { errKey, money } from '@/lib/messages';
import { Img } from './Img';
import { Empty, LineInfo, Qty } from './Product';
import { useApp } from './Providers';
export function Totals() {
  const { t, cart, quote: q, user } = useApp(); if (!q) return null;
  return <><dl className="rows"><div><dt>{t('subtotal')}</dt><dd>{money(q.subtotal)}</dd></div>{q.promotionDiscount > 0 && <div className="min"><dt>{t('promoSale')}</dt><dd>-{money(q.promotionDiscount)}</dd></div>}{q.promoDiscount > 0 && <div className="min"><dt>{t('promoCode')} {q.promo?.code}</dt><dd>-{money(q.promoDiscount)}</dd></div>}{q.bonusUsed > 0 && <div className="min"><dt>{t('bonuses')}</dt><dd>-{money(q.bonusUsed)}</dd></div>}<div><dt>{cart.type === 'pickup' ? t('pickup') : t('delivery')}</dt><dd>{cart.type === 'pickup' ? t('free') : !q.zone ? <small>{t('afterDistrict')}</small> : q.deliveryFee ? money(q.deliveryFee) : t('free')}</dd></div><div className="tot"><dt>{t('total')}</dt><dd>{money(q.total)}</dd></div></dl>
    {q.freeLeft ? <p className="hint">{t('freeLeft', { sum: money(q.freeLeft) })}</p> : null}{q.minOrderLeft > 0 && <p className="ferr">{t('minLeft', { sum: money(q.minOrderLeft) })}</p>}{user ? q.bonusEarn > 0 && <p className="hint">{t('earn', { n: q.bonusEarn })}</p> : user === null && <p className="hint">{t('earnGuest')}</p>}</>;
}
export function PromoBonus() {
  const { t, cart, setCart, quote: q } = useApp(); const [code, setCode] = useState(cart.promoCode); useEffect(() => setCode(cart.promoCode), [cart.promoCode]);
  return <><form className="pcode" onSubmit={(e) => { e.preventDefault(); setCart({ promoCode: code.trim().toUpperCase() }); }}><label className="f"><span>{t('promoCode')}</span><input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" maxLength={30} /></label>{cart.promoCode && cart.promoCode === code.trim().toUpperCase() ? <button type="button" className="btn line" onClick={() => setCart({ promoCode: '' })}>{t('remove')}</button> : <button className="btn line" disabled={!code.trim()}>{t('promoApply')}</button>}</form>
    <div aria-live="polite">{cart.promoCode && q?.promoError && <p className="ferr">{t(errKey(q.promoError.code), { sum: money(q.promoError.min ?? 0) })}</p>}</div>{q && q.bonusMax > 0 && <label className="chk"><input type="checkbox" checked={cart.useBonus} onChange={(e) => setCart({ useBonus: e.target.checked })} /><span>{t('useBonus', { n: q.bonusMax })}</span></label>}</>;
}
export function Cart() {
  const { t, x, href, cart, setCart, setQty, quote: q, quoting, ready } = useApp();
  if (!ready || (cart.items.length > 0 && !q)) return <div className="wrap page"><h1>{t('cartTitle')}</h1><p className="hint">{t('loading')}</p></div>;
  if (!cart.items.length || !q) return <div className="wrap page"><Empty title={t('cartEmpty')} hint={t('cartEmptyHint')}><Link className="btn" href={href('/menu')}>{t('goMenu')}</Link></Empty></div>;
  const can = q.ok && q.minOrderLeft === 0;
  return (
    <div className="wrap page"><div className="sec-h"><h1>{t('cartTitle')}</h1><button className="lnk" onClick={() => setCart({ items: [] })}>{t('clear')}</button></div><div className="split"><ul className="lines">{q.lines.map((ln, i) => cart.items[i] && <li key={i} className={ln.error ? 'bad' : ''}><Img src={ln.image ?? 'https://images.unsplash.com/photo-1651981075280-9a9e01acbff0'} alt="" ratio={1} sizes="112px" /><div className="ln-b"><h2>{ln.slug ? <Link href={href(`/product/${ln.slug}`)}>{x(ln.title)}</Link> : x(ln.title)}</h2>{ln.error ? <span className="ferr">{t(errKey(ln.error))}</span> : <div className="opts"><LineInfo o={ln.options} /></div>}</div><div className="ln-f">{!ln.error && <Qty v={cart.items[i]!.qty} set={(n) => setQty(i, n)} />}{!ln.error && <span className="price">{money(ln.unitPrice * cart.items[i]!.qty)}{ln.oldUnitPrice > ln.unitPrice && <s>{money(ln.oldUnitPrice * cart.items[i]!.qty)}</s>}</span>}<button className="ibtn" aria-label={`${t('remove')}: ${x(ln.title)}`} onClick={() => setQty(i, 0)}><X size={20} /></button></div></li>)}</ul>
      <aside className={`sum ${quoting ? 'busy' : ''}`}><PromoBonus /><Totals />{!q.ok && <p className="ferr">{t('fixCart')}</p>}{can ? <Link className="btn full" href={href('/checkout')}>{t('toCheckout')}</Link> : <button className="btn full" disabled>{t('toCheckout')}</button>}</aside></div></div>
  );
}
