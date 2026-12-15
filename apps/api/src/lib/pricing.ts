import { getSetting, one, type Q } from '../db.js';
import { AppError } from './errors.js';
import type { CartItem, I18n } from './schemas.js';

const round10 = (n: number) => Math.round(n / 10) * 10;
export interface Line {
  item: CartItem; productId: number | null; kind: string; title: I18n; image: string | null; slug: string | null; categoryId: number | null;
  options: { size?: I18n; cm?: number; dough?: I18n; sauce?: I18n; add: I18n[]; remove: I18n[]; contents?: { name: I18n; qty: number; size?: I18n }[] };
  unitPrice: number; oldUnitPrice: number; qty: number; total: number; error?: string;
}
export interface Promotion { id: number; percent: number; category_ids: number[]; product_ids: number[] }

export const activePromotions = (q: Q) => q.query<Promotion>(`SELECT id,percent,category_ids,product_ids FROM promotions WHERE active AND percent>0 AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now())`);
export function discountPercent(promos: Promotion[], p: { id: number; category_id: number; parent_id?: number | null }) {
  return Math.max(0, ...promos.filter((x) => x.product_ids.includes(p.id) || x.category_ids.includes(p.category_id) || (p.parent_id && x.category_ids.includes(p.parent_id))).map((x) => x.percent));
}
export const applyPercent = (price: number, pct: number) => (pct ? round10((price * (100 - pct)) / 100) : price);

export async function buildLines(q: Q, items: CartItem[]): Promise<Line[]> {
  if (!items.length) return [];
  const pids = items.flatMap((i) => (i.kind === 'product' ? [i.productId] : []));
  const [products, prices, sizes, doughs, ings, own, combos, promos] = [
    await q.query(`SELECT p.*, c.parent_id, c.active cat_active FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=ANY($1::int[])`, [pids]),
    await q.query('SELECT * FROM product_prices WHERE product_id=ANY($1::int[])', [pids]),
    await q.query('SELECT * FROM pizza_sizes WHERE active'), await q.query('SELECT * FROM doughs WHERE active'), await q.query('SELECT * FROM ingredients WHERE active'),
    await q.query('SELECT * FROM product_ingredients WHERE product_id=ANY($1::int[])', [pids]),
    await q.query(`SELECT ci.*, p.name, p.in_stock, p.active, p.deleted_at, s.label size_label FROM combo_items ci JOIN products p ON p.id=ci.product_id LEFT JOIN pizza_sizes s ON s.id=ci.size_id WHERE combo_id=ANY($1::int[])`, [pids]),
    await activePromotions(q),
  ];
  const by = (arr: any[], id: any) => arr.find((x) => x.id === id);
  return items.map((item): Line => {
    const fail = (error: string, title: I18n = { ru: 'Товар', kk: 'Тауар', en: 'Item' }): Line => ({
      item, productId: item.kind === 'product' ? item.productId : null, kind: item.kind, title, image: null, slug: null, categoryId: null,
      options: { add: [], remove: [] }, unitPrice: 0, oldUnitPrice: 0, qty: item.qty, total: 0, error });
    const size = item.sizeId ? by(sizes, item.sizeId) : undefined;
    const dough = item.doughId ? by(doughs, item.doughId) : undefined;
    const addIds = [...new Set(item.add)];
    const add = addIds.map((i) => by(ings, i));
    if (add.some((a) => !a || !a.is_topping || a.kind === 'sauce')) return fail('ingredient_unavailable');
    const addSum = (f: number) => add.reduce((s, a) => s + round10(a.price * f), 0);

    if (item.kind === 'custom') {
      const sauce = by(ings, item.sauceId);
      const title = { ru: 'Своя пицца', kk: 'Өз пиццаңыз', en: 'Your own pizza' };
      if (!size || !dough || !sauce || sauce.kind !== 'sauce') return fail('option_unavailable', title);
      const u = size.builder_price + dough.price + round10(sauce.price * size.topping_factor) + addSum(size.topping_factor);
      return { item, productId: null, kind: 'custom', title, image: null, slug: null, categoryId: null,
        options: { size: size.label, cm: size.cm, dough: dough.name, sauce: sauce.name, add: add.map((a) => a.name), remove: [] }, unitPrice: u, oldUnitPrice: u, qty: item.qty, total: u * item.qty };
    }
    const p = by(products, item.productId);
    if (!p || p.deleted_at || !p.active || !p.cat_active) return fail('product_unavailable', p?.name);
    if (!p.in_stock) return { ...fail('out_of_stock', p.name), image: p.image, slug: p.slug };
    let base = p.price, extra = 0; const options: Line['options'] = { add: [], remove: [] };
    if (p.kind === 'pizza') {
      const pr = prices.find((x) => x.product_id === p.id && x.size_id === item.sizeId);
      if (!size || !pr || !dough) return fail('option_unavailable', p.name);
      const mine = own.filter((o) => o.product_id === p.id);
      const remove = [...new Set(item.remove)];
      if (remove.some((r) => !mine.find((o) => o.ingredient_id === r && o.removable))) return fail('ingredient_unavailable', p.name);
      base = pr.price; extra = dough.price + addSum(size.topping_factor);
      Object.assign(options, { size: size.label, cm: size.cm, dough: dough.name, add: add.map((a) => a.name), remove: remove.map((r) => by(ings, r)?.name).filter(Boolean) });
    } else if (item.add.length || item.remove.length) return fail('option_unavailable', p.name);
    if (p.kind === 'combo') {
      const c = combos.filter((x) => x.combo_id === p.id);
      if (c.some((x) => !x.in_stock || !x.active || x.deleted_at)) return { ...fail('out_of_stock', p.name), image: p.image, slug: p.slug };
      options.contents = c.map((x) => ({ name: x.name, qty: x.qty, size: x.size_label ?? undefined }));
    }
    const unit = applyPercent(base, discountPercent(promos, p)) + extra;
    return { item, productId: p.id, kind: p.kind, title: p.name, image: p.image, slug: p.slug, categoryId: p.category_id, options, unitPrice: unit, oldUnitPrice: base + extra, qty: item.qty, total: unit * item.qty };
  });
}

export interface QuoteInput { items: CartItem[]; promoCode?: string | null; useBonus?: number; type: 'delivery' | 'pickup'; zoneId?: number | null; user?: { id: string; bonus_balance: number; total_spent: number } | null; phone?: string | null }
export interface Loyalty { enabled: boolean; maxSpendPercent: number; levels: { name: I18n; from: number; percent: number }[] }
export const levelFor = (l: Loyalty, spent: number) => [...l.levels].sort((a, b) => b.from - a.from).find((x) => spent >= x.from) ?? l.levels[0]!;

async function checkPromo(q: Q, code: string, lines: Line[], sum: number, inp: QuoteInput) {
  const p = await one(q, 'SELECT * FROM promocodes WHERE code=$1', [code.trim().toUpperCase()]);
  const now = Date.now();
  if (!p || !p.active) return { error: 'promo_not_found' };
  if (p.starts_at && +p.starts_at > now) return { error: 'promo_not_started' };
  if (p.ends_at && +p.ends_at < now) return { error: 'promo_expired' };
  if (p.max_uses != null && p.used_count >= p.max_uses) return { error: 'promo_used_up' };
  if (sum < p.min_total) return { error: 'promo_min_total', min: p.min_total };
  if (p.per_customer != null && (inp.user || inp.phone)) {
    const r = await one(q, `SELECT count(*)::int n FROM orders WHERE promocode_id=$1 AND status<>'cancelled' AND (user_id=$2::uuid OR phone=$3)`, [p.id, inp.user?.id ?? null, inp.phone ?? null]);
    if (r.n >= p.per_customer) return { error: 'promo_already_used' };
  }
  const eligible = p.product_ids.length ? lines.filter((l) => l.productId && p.product_ids.includes(l.productId)).reduce((s, l) => s + l.total, 0) : sum;
  if (!eligible) return { error: 'promo_no_products' };
  return { promo: p, discount: Math.min(eligible, p.type === 'percent' ? Math.floor((eligible * p.value) / 100) : p.value) };
}

export async function quote(q: Q, inp: QuoteInput) {
  const lines = await buildLines(q, inp.items);
  const subtotal = lines.reduce((s, l) => s + l.oldUnitPrice * l.qty, 0);
  const sum = lines.reduce((s, l) => s + l.total, 0);
  const loyalty = await getSetting<Loyalty>(q, 'loyalty');
  let promoDiscount = 0, promo: { id: number; code: string } | null = null, promoError: { code: string; min?: number } | null = null;
  if (inp.promoCode?.trim()) {
    const r = await checkPromo(q, inp.promoCode, lines, sum, inp);
    if (r.promo) { promo = { id: r.promo.id, code: r.promo.code }; promoDiscount = r.discount!; } else promoError = { code: r.error!, min: r.min };
  }
  const afterPromo = sum - promoDiscount;
  const bonusMax = inp.user && loyalty.enabled ? Math.min(inp.user.bonus_balance, Math.floor((afterPromo * loyalty.maxSpendPercent) / 100)) : 0;
  const bonusUsed = Math.min(Math.max(0, Math.floor(inp.useBonus ?? 0)), bonusMax);
  const goods = afterPromo - bonusUsed;
  let deliveryFee = 0, zone = null, minOrderLeft = 0, freeLeft: number | null = null;
  if (inp.type === 'delivery' && inp.zoneId) {
    zone = await one(q, 'SELECT id,name,fee,free_from,min_order,eta_min FROM delivery_zones WHERE id=$1 AND active', [inp.zoneId]);
    if (!zone) throw new AppError(400, 'zone_unavailable');
    const free = zone.free_from != null && afterPromo >= zone.free_from;
    deliveryFee = free ? 0 : zone.fee;
    freeLeft = zone.free_from != null && zone.fee > 0 ? Math.max(0, zone.free_from - afterPromo) : null;
    minOrderLeft = Math.max(0, zone.min_order - afterPromo);
  }
  const level = inp.user && loyalty.enabled ? levelFor(loyalty, inp.user.total_spent) : null;
  return {
    lines, subtotal, promotionDiscount: subtotal - sum, promoDiscount, promo, promoError, bonusMax, bonusUsed, deliveryFee, zone, minOrderLeft, freeLeft,
    total: goods + deliveryFee, bonusEarn: level ? Math.floor((goods * level.percent) / 100) : 0, ok: lines.length > 0 && lines.every((l) => !l.error),
  };
}
export type Quote = Awaited<ReturnType<typeof quote>>;
