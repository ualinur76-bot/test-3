'use client';
import { X } from 'lucide-react';
import { useState } from 'react';
import { money } from '@/lib/messages';
import type { Options } from '@/lib/types';
import { Img } from './Img';
import { Qty, Seg, Toppings } from './Product';
import { useApp } from './Providers';
const r10 = (n: number) => Math.round(n / 10) * 10;
export function Builder({ opts }: { opts: Options }) {
  const { t, x, href, addItem, toast } = useApp(); const sauces = opts.ingredients.filter((i) => i.kind === 'sauce');
  const [size, setSize] = useState(opts.sizes[Math.min(1, opts.sizes.length - 1)]!.id); const [dough, setDough] = useState(opts.doughs[0]!.id); const [sauce, setSauce] = useState(sauces[0]!.id); const [add, setAdd] = useState<number[]>(() => opts.ingredients.filter((i) => i.kind === 'cheese' && i.is_topping).slice(0, 1).map((i) => i.id)); const [qty, setQty] = useState(1);
  const s = opts.sizes.find((y) => y.id === size)!, d = opts.doughs.find((y) => y.id === dough)!, sc = sauces.find((y) => y.id === sauce)!; const tops = add.map((i) => opts.ingredients.find((y) => y.id === i)!);
  const total = (s.builder_price + d.price + r10(sc.price * s.topping_factor) + tops.reduce((a, i) => a + r10(i.price * s.topping_factor), 0)) * qty;
  const buy = () => { addItem({ kind: 'custom', sizeId: size, doughId: dough, sauceId: sauce, add, qty }); toast(t('added'), { label: t('cart'), href: href('/cart') }); };
  return (
    <div className="wrap page"><h1>{t('builderTitle')}</h1><div className="split"><div className="bld"><Seg label={t('size')} value={size} set={setSize} items={opts.sizes.map((y) => ({ v: y.id, t: x(y.label), s: `${y.cm} ${t('cm')}` }))} /><Seg label={t('dough')} value={dough} set={setDough} items={opts.doughs.map((y) => ({ v: y.id, t: x(y.name), s: y.price ? `+${money(y.price)}` : undefined }))} /><Seg label={t('sauce')} value={sauce} set={setSauce} items={sauces.map((y) => ({ v: y.id, t: x(y.name), s: money(r10(y.price * s.topping_factor)) }))} /><Toppings opts={opts} factor={s.topping_factor} value={add} set={setAdd} /></div>
      <aside className="sum" aria-label={t('yourPizza')}><Img src="https://images.unsplash.com/photo-1651981075280-9a9e01acbff0" alt="" ratio={2.2} sizes="400px" /><h2>{t('yourPizza')}</h2><dl className="rows"><div><dt>{x(s.label)}, {s.cm} {t('cm')}</dt><dd>{money(s.builder_price)}</dd></div><div><dt>{x(d.name)}</dt><dd>{d.price ? money(d.price) : t('free')}</dd></div><div><dt>{x(sc.name)}</dt><dd>{money(r10(sc.price * s.topping_factor))}</dd></div>{tops.map((i) => <div key={i.id}><dt><button type="button" className="rm" aria-label={`${t('remove')}: ${x(i.name)}`} onClick={() => setAdd(add.filter((a) => a !== i.id))}><X size={16} /></button>{x(i.name)}</dt><dd>{money(r10(i.price * s.topping_factor))}</dd></div>)}</dl>{!tops.length && <p className="hint">{t('noToppings')}</p>}
        <div className="buy"><Qty v={qty} set={setQty} /><button className="btn grow" onClick={buy}>{t('add')} <span className="nb" aria-live="polite">{money(total)}</span></button></div>{add.length > 0 && <button type="button" className="lnk" onClick={() => setAdd([])}>{t('startOver')}</button>}</aside></div><div className="bbar"><button className="btn grow" onClick={buy}>{t('add')} <span className="nb">{money(total)}</span></button></div></div>
  );
}
