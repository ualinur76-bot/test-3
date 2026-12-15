import { config } from '../config.js';
import { db, getSetting, one, type Q } from '../db.js';
import { background } from './background.js';
import { token, type User } from './auth.js';
import { getSlots, zoneAt } from './delivery.js';
import { AppError, bad, notFound } from './errors.js';
import * as fp from './freedompay.js';
import { notifyOrder, type OrderEvent } from './notify.js';
import { quote } from './pricing.js';
import type { CartItem, Locale } from './schemas.js';

export const STATUSES = ['placed', 'confirmed', 'cooking', 'on_way', 'delivered', 'cancelled'] as const;
export type Status = (typeof STATUSES)[number];
export const event = (q: Q, orderId: string, type: string, status: string | null, actor: string | null = null, note = '') =>
  q.query('INSERT INTO order_events(order_id,type,status,actor_id,note) VALUES($1,$2,$3,$4,$5)', [orderId, type, status, actor, note]);

export interface NewOrder {
  idempotencyKey: string; items: CartItem[]; type: 'delivery' | 'pickup'; zoneId?: number | null; address?: any; name: string; phone: string; email: string; comment: string;
  scheduledFor?: string | null; paymentMethod: 'online' | 'cash' | 'kaspi' | 'card'; promoCode?: string | null; useBonus?: number; expectedTotal: number; locale: Locale;
}
async function bonus(q: Q, userId: string, orderId: string | null, amount: number, type: string, note = '') {
  if (!amount) return;
  const u = await one(q, 'UPDATE users SET bonus_balance=bonus_balance+$2 WHERE id=$1 AND bonus_balance+$2>=0 RETURNING id', [userId, amount]);
  if (!u) throw bad('not_enough_bonus');
  await q.query('INSERT INTO bonus_transactions(user_id,order_id,amount,type,note) VALUES($1,$2,$3,$4,$5)', [userId, orderId, amount, type, note]);
}
export { bonus as changeBonus };

export async function createOrder(inp: NewOrder, user: User | null) {
  const same = await one(db, 'SELECT id,token,number,payment_method FROM orders WHERE idempotency_key=$1', [inp.idempotencyKey]);
  if (same) return same;
  if (inp.paymentMethod === 'online' && !config.paymentsReady) throw bad('online_payment_unavailable');
  const order = await db.tx(async (q) => {
    // Блокировка строки пользователя исключает двойное списание бонусов
    const u = user ? await one(q, 'SELECT id,bonus_balance,total_spent FROM users WHERE id=$1 FOR UPDATE', [user.id]) : null;
    if (inp.promoCode) await q.query('SELECT 1 FROM promocodes WHERE code=$1 FOR UPDATE', [inp.promoCode.trim().toUpperCase()]);
    let zoneId = inp.type === 'delivery' ? inp.zoneId : null;
    if (inp.type === 'delivery') {
      if (!inp.address) throw bad('address_required');
      if (inp.address.lat != null && inp.address.lng != null) {
        const z = await zoneAt(q, inp.address.lat, inp.address.lng);
        if (!z) throw bad('address_outside');
        zoneId = z.id;
      }
      if (!zoneId) throw bad('zone_required');
    }
    const pr = await quote(q, { items: inp.items, promoCode: inp.promoCode, useBonus: inp.useBonus, type: inp.type, zoneId, user: u, phone: inp.phone });
    if (!pr.ok) throw new AppError(409, 'cart_changed', pr);
    if (pr.promoError) throw new AppError(409, pr.promoError.code, pr);
    if (pr.minOrderLeft > 0) throw bad('min_order', { left: pr.minOrderLeft });
    if (pr.total !== inp.expectedTotal) throw new AppError(409, 'price_changed', pr);
    const slots = await getSlots(q, inp.type, pr.zone?.eta_min ?? null);
    let eta = new Date(Date.now() + slots.leadMinutes * 60000);
    if (inp.scheduledFor) {
      const iso = new Date(inp.scheduledFor).toISOString();
      if (!slots.days.some((d) => d.slots.includes(iso))) throw bad('slot_unavailable');
      eta = new Date(iso);
    } else if (!slots.openNow) throw bad('closed_now');
    const o = await one(q, `INSERT INTO orders(token,idempotency_key,user_id,type,payment_method,payment_status,name,phone,email,address,zone_id,comment,scheduled_for,eta_at,
      subtotal,promotion_discount,promo_discount,bonus_used,delivery_fee,total,bonus_earned,promocode_id,promocode,locale)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) RETURNING id,token,number,payment_method`,
      [token(24), inp.idempotencyKey, u?.id ?? null, inp.type, inp.paymentMethod, inp.paymentMethod === 'online' ? 'pending' : 'unpaid', inp.name, inp.phone, inp.email,
        inp.type === 'delivery' ? JSON.stringify(inp.address) : null, zoneId ?? null, inp.comment, inp.scheduledFor ? eta : null, eta, pr.subtotal, pr.promotionDiscount, pr.promoDiscount,
        pr.bonusUsed, pr.deliveryFee, pr.total, pr.bonusEarn, pr.promo?.id ?? null, pr.promo?.code ?? null, inp.locale]);
    for (const l of pr.lines) await q.query('INSERT INTO order_items(order_id,product_id,kind,title,image,options,cart_item,unit_price,old_unit_price,qty,total) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [o.id, l.productId, l.kind, JSON.stringify(l.title), l.image, JSON.stringify(l.options), JSON.stringify(l.item), l.unitPrice, l.oldUnitPrice, l.qty, l.total]);
    if (pr.promo) {
      const used = await one(q, 'UPDATE promocodes SET used_count=used_count+1 WHERE id=$1 AND (max_uses IS NULL OR used_count<max_uses) RETURNING id', [pr.promo.id]);
      if (!used) throw new AppError(409, 'promo_used_up');
    }
    if (u && pr.bonusUsed) await bonus(q, u.id, o.id, -pr.bonusUsed, 'spend');
    await event(q, o.id, 'status', 'placed', user?.id);
    return o;
  }).catch(async (e) => {
    // Двойной клик: второй запрос возвращает уже созданный заказ
    if (e?.code === '23505') { const o = await one(db, 'SELECT id,token,number,payment_method FROM orders WHERE idempotency_key=$1', [inp.idempotencyKey]); if (o) return o; }
    throw e;
  });
  background(notifyOrder(order.id, 'placed'));
  return order;
}

export async function startPayment(orderId: string) {
  const o = await one(db, 'SELECT * FROM orders WHERE id=$1', [orderId]);
  if (!o) throw notFound();
  if (o.payment_method !== 'online' || o.payment_status === 'paid' || o.payment_status === 'refunded' || o.status === 'cancelled') throw bad('payment_not_needed');
  if (!config.paymentsReady) throw bad('online_payment_unavailable');
  const open = await one(db, `SELECT redirect_url FROM payments WHERE order_id=$1 AND status='created' AND created_at > now() - interval '20 minutes' ORDER BY id DESC LIMIT 1`, [o.id]);
  if (open) return open.redirect_url as string;
  try {
    const p = await fp.initPayment({ orderId: o.id, number: o.number, token: o.token, amount: o.total, phone: o.phone, email: o.email, locale: o.locale });
    await db.query(`INSERT INTO payments(order_id,provider,provider_payment_id,amount,status,is_test,redirect_url) VALUES($1,'freedompay',$2,$3,'created',$4,$5)`, [o.id, p.paymentId, o.total, config.FREEDOMPAY_TEST_MODE, p.url]);
    await db.query(`UPDATE orders SET payment_status='pending' WHERE id=$1 AND payment_status='failed'`, [o.id]);
    return p.url;
  } catch (e: any) { console.error('[payment]', e.message); throw new AppError(502, 'payment_provider_error'); }
}

/** Фиксирует результат платежа. Повторные уведомления ничего не меняют */
export async function settlePayment(p: { paymentId: string; orderId: string; success: boolean; amount: number; currency?: string; error?: string }): Promise<'ok' | 'reject'> {
  const r = await db.tx(async (q): Promise<{ res: 'ok' | 'reject'; ev?: OrderEvent }> => {
    const o = await one(q, 'SELECT * FROM orders WHERE id=$1 FOR UPDATE', [p.orderId]);
    if (!o) return { res: 'reject' };
    let pay = await one(q, `SELECT * FROM payments WHERE provider='freedompay' AND provider_payment_id=$1`, [p.paymentId]);
    if (!pay) pay = await one(q, `INSERT INTO payments(order_id,provider,provider_payment_id,amount,status,is_test) VALUES($1,'freedompay',$2,$3,'created',$4) RETURNING *`, [o.id, p.paymentId, o.total, config.FREEDOMPAY_TEST_MODE]);
    if (pay.order_id !== o.id) return { res: 'reject' };
    if (pay.status === 'paid' || pay.status === 'refunded') return { res: 'ok' };
    if (!p.success) {
      if (pay.status === 'failed') return { res: 'ok' };
      await q.query(`UPDATE payments SET status='failed',error=$2,updated_at=now() WHERE id=$1`, [pay.id, p.error ?? null]);
      if (o.payment_status !== 'pending') return { res: 'ok' };
      await q.query(`UPDATE orders SET payment_status='failed' WHERE id=$1`, [o.id]);
      await event(q, o.id, 'payment', 'failed', null, p.error ?? '');
      return { res: 'ok', ev: 'payment_failed' };
    }
    if (p.amount !== pay.amount || (p.currency && p.currency !== 'KZT') || o.status === 'cancelled' || o.payment_status === 'paid') {
      await event(q, o.id, 'payment', 'rejected', null, o.status === 'cancelled' ? 'Оплата пришла после отмены' : `Платёж ${p.paymentId} отклонён: сумма ${p.amount} ${p.currency ?? ''}`);
      await q.query(`UPDATE payments SET status='failed',error='rejected',updated_at=now() WHERE id=$1`, [pay.id]);
      return { res: 'reject' };
    }
    await q.query(`UPDATE payments SET status='paid',updated_at=now() WHERE id=$1`, [pay.id]);
    await q.query(`UPDATE orders SET payment_status='paid' WHERE id=$1`, [o.id]);
    await event(q, o.id, 'payment', 'paid');
    return { res: 'ok', ev: 'paid' };
  });
  if (r.ev) background(notifyOrder(p.orderId, r.ev));
  return r.res;
}
/** Запрашивает статус напрямую у провайдера, если уведомление задержалось */
export async function syncPayment(orderId: string) {
  if (!config.paymentsReady) return;
  for (const p of await db.query(`SELECT * FROM payments WHERE order_id=$1 AND status='created' AND provider_payment_id IS NOT NULL`, [orderId])) {
    const s = await fp.paymentStatus(p.provider_payment_id, orderId);
    if (['success', 'ok'].includes(s.status)) {
      const r = await settlePayment({ paymentId: p.provider_payment_id, orderId, success: true, amount: s.amount, currency: s.currency });
      if (r === 'reject') await fp.refundPayment(p.provider_payment_id, s.amount);
    } else if (['error', 'failed', 'rejected', 'revoked'].includes(s.status)) await settlePayment({ paymentId: p.provider_payment_id, orderId, success: false, amount: s.amount, error: s.status });
  }
}

const refunding = new Set<string>();
export async function refundOrder(orderId: string, amount: number | null, actor: string | null) {
  if (refunding.has(orderId)) throw new AppError(409, 'refund_in_progress');
  refunding.add(orderId);
  try {
    const p = await one(db, `SELECT * FROM payments WHERE order_id=$1 AND status='paid' ORDER BY id DESC LIMIT 1`, [orderId]);
    if (!p) throw bad('nothing_to_refund');
    const left = p.amount - p.refunded_amount, sum = amount ?? left;
    if (sum <= 0 || sum > left) throw bad('bad_refund_amount', { left });
    try { await fp.refundPayment(p.provider_payment_id, sum); } catch (e: any) {
      await event(db, orderId, 'refund', 'error', actor, String(e.message).slice(0, 300));
      throw new AppError(502, 'refund_failed', { message: e.message });
    }
    await db.tx(async (q) => {
      const full = sum === left;
      await q.query('UPDATE payments SET refunded_amount=refunded_amount+$2,status=$3,updated_at=now() WHERE id=$1', [p.id, sum, full ? 'refunded' : 'paid']);
      const o = await one(q, 'SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
      await event(q, orderId, 'refund', 'ok', actor, `${sum} ₸`);
      if (!full) return;
      await q.query(`UPDATE orders SET payment_status='refunded' WHERE id=$1`, [orderId]);
      if (o.status === 'delivered' && o.user_id) {
        const u = await one(q, 'SELECT bonus_balance FROM users WHERE id=$1 FOR UPDATE', [o.user_id]);
        await bonus(q, o.user_id, orderId, -Math.min(u.bonus_balance, o.bonus_earned), 'revoke');
        await q.query('UPDATE users SET total_spent=greatest(0,total_spent-$2) WHERE id=$1', [o.user_id, o.total]);
      }
    });
    background(notifyOrder(orderId, 'refunded'));
  } finally { refunding.delete(orderId); }
}

export async function setStatus(orderId: string, next: Status, actor: string | null, note = '') {
  const o = await db.tx(async (q) => {
    const o = await one(q, 'SELECT * FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
    if (!o) throw notFound();
    if (o.status === next) return null;
    if (o.status === 'delivered' || o.status === 'cancelled') throw bad('order_closed');
    if (next !== 'cancelled') {
      if (STATUSES.indexOf(next) < STATUSES.indexOf(o.status)) throw bad('bad_transition');
      if (o.payment_method === 'online' && o.payment_status !== 'paid') throw bad('not_paid');
    }
    await q.query('UPDATE orders SET status=$2 WHERE id=$1', [orderId, next]);
    if (next === 'delivered') {
      await q.query(`UPDATE orders SET delivered_at=now(),payment_status=CASE WHEN payment_status='unpaid' THEN 'paid' ELSE payment_status END WHERE id=$1`, [orderId]);
      await q.query(`UPDATE products p SET sold_count=sold_count+x.n FROM (SELECT product_id,sum(qty)::int n FROM order_items WHERE order_id=$1 AND product_id IS NOT NULL GROUP BY 1) x WHERE p.id=x.product_id`, [orderId]);
      if (o.user_id) {
        await bonus(q, o.user_id, orderId, o.bonus_earned, 'earn');
        await q.query('UPDATE users SET total_spent=total_spent+$2 WHERE id=$1', [o.user_id, o.total]);
      }
    }
    if (next === 'cancelled') {
      await q.query('UPDATE orders SET cancelled_at=now(),cancel_reason=$2 WHERE id=$1', [orderId, note || null]);
      if (o.user_id) await bonus(q, o.user_id, orderId, o.bonus_used, 'return');
      if (o.promocode_id) await q.query('UPDATE promocodes SET used_count=greatest(0,used_count-1) WHERE id=$1', [o.promocode_id]);
    }
    await event(q, orderId, 'status', next, actor, note);
    return o;
  });
  if (!o) return { refund: null };
  background(notifyOrder(orderId, next === 'on_way' && o.type === 'pickup' ? 'ready' : next));
  if (next === 'cancelled' && o.payment_status === 'paid' && o.payment_method === 'online') {
    try { await refundOrder(orderId, null, actor); return { refund: 'ok' }; } catch { return { refund: 'failed' }; }
  }
  return { refund: null };
}

/** Отменяет неоплаченные онлайн-заказы через 40 минут, перед этим сверяясь с провайдером */
export async function expireUnpaid() {
  for (const o of await db.query(`SELECT id FROM orders WHERE payment_method='online' AND payment_status IN ('pending','failed') AND status='placed' AND created_at < now() - interval '40 minutes'`)) {
    try {
      await syncPayment(o.id);
      const now = await one(db, 'SELECT payment_status FROM orders WHERE id=$1', [o.id]);
      if (now.payment_status !== 'paid') await setStatus(o.id, 'cancelled', null, 'Не оплачен вовремя');
    } catch (e: any) { console.error('[expire]', o.id, e.message); }
  }
}

export async function orderView(where: 'id' | 'token', value: string, admin = false) {
  const o = await one(db, `SELECT o.*, z.name zone_name FROM orders o LEFT JOIN delivery_zones z ON z.id=o.zone_id WHERE o.${where}=$1`, [value]);
  if (!o) throw notFound();
  o.items = await db.query(`SELECT i.id,i.product_id,i.kind,i.title,i.image,i.options,i.cart_item,i.unit_price,i.old_unit_price,i.qty,i.total,p.slug FROM order_items i LEFT JOIN products p ON p.id=i.product_id AND p.deleted_at IS NULL WHERE order_id=$1 ORDER BY i.id`, [o.id]);
  o.events = await db.query(admin ? 'SELECT e.*,u.name actor_name,u.email actor_email FROM order_events e LEFT JOIN users u ON u.id=e.actor_id WHERE order_id=$1 ORDER BY e.id' : `SELECT type,status,created_at FROM order_events WHERE order_id=$1 AND type='status' ORDER BY id`, [o.id]);
  delete o.idempotency_key;
  if (admin) o.payments = await db.query('SELECT * FROM payments WHERE order_id=$1 ORDER BY id', [o.id]); else { delete o.user_id; delete o.promocode_id; }
  return o;
}
export const siteSettings = (q: Q) => getSetting(q, 'site');
