import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db, one } from '../db.js';
import { requireUser } from '../lib/auth.js';
import { AppError, bad, notFound } from '../lib/errors.js';
import * as fp from '../lib/freedompay.js';
import { createOrder, orderView, setStatus, settlePayment, startPayment, syncPayment } from '../lib/orders.js';
import { address, cart, email, id, locale, phone, uuid } from '../lib/schemas.js';
import { readForm } from '../lib/uploads.js';

const limit = (max: number) => ({ config: { rateLimit: { max: config.isTest ? 10000 : max, timeWindow: '10 minutes' } } });
export default async function (app: FastifyInstance) {
  const tok = (req: any) => z.object({ token: z.string().min(20).max(60) }).parse(req.params).token;
  app.post('/orders', limit(15), async (req) => {
    const b = z.object({
      idempotencyKey: uuid, items: cart.min(1), type: z.enum(['delivery', 'pickup']), zoneId: id.nullish(), address: address.nullish(), name: z.string().trim().min(1).max(80), phone, email,
      comment: z.string().trim().max(500).default(''), scheduledFor: z.iso.datetime().nullish(), paymentMethod: z.enum(['online', 'cash', 'kaspi', 'card']), promoCode: z.string().max(40).nullish(),
      useBonus: z.number().int().min(0).default(0), expectedTotal: z.number().int().min(0), locale: locale.default('ru'), consent: z.literal(true), saveAddress: z.boolean().default(false),
    }).parse(req.body);
    const o = await createOrder(b, req.user);
    if (req.user) {
      if (!req.user.phone) await db.query('UPDATE users SET phone=$2 WHERE id=$1', [req.user.id, b.phone]);
      if (b.saveAddress && b.type === 'delivery' && b.address) await db.query(`INSERT INTO addresses(user_id,zone_id,street,house,apartment,floor,entrance,lat,lng) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9
        WHERE NOT EXISTS (SELECT 1 FROM addresses WHERE user_id=$1 AND street=$3 AND house=$4 AND apartment=$5) AND (SELECT count(*) FROM addresses WHERE user_id=$1)<20`,
        [req.user.id, b.zoneId ?? null, b.address.street, b.address.house, b.address.apartment, b.address.floor, b.address.entrance, b.address.lat ?? null, b.address.lng ?? null]);
    }
    let paymentUrl: string | null = null;
    // Если платёжная система недоступна, заказ сохранён, а оплатить можно со страницы заказа
    if (o.payment_method === 'online') paymentUrl = await startPayment(o.id).catch(() => null);
    return { token: o.token, number: o.number, paymentUrl };
  });
  app.get('/orders/:token', async (req) => {
    const t = tok(req);
    if ((req.query as any).sync === '1') { const o = await one(db, `SELECT id FROM orders WHERE token=$1 AND payment_status='pending'`, [t]); if (o) await syncPayment(o.id).catch((e) => req.log.warn(e)); }
    const mine = Boolean(req.user && (await one(db, 'SELECT 1 FROM orders WHERE token=$1 AND user_id=$2', [t, req.user.id])));
    return { ...(await orderView('token', t)), mine };
  });
  app.post('/orders/find', limit(10), async (req) => {
    const b = z.object({ number: z.string().trim().toUpperCase().max(20), phone }).parse(req.body);
    const o = await one(db, 'SELECT token FROM orders WHERE number=$1 AND phone=$2', [b.number.startsWith('Q') ? b.number : `Q${b.number}`, b.phone]);
    if (!o) throw notFound();
    return o;
  });
  app.post('/orders/:token/pay', limit(20), async (req) => {
    const o = await one(db, 'SELECT id FROM orders WHERE token=$1', [tok(req)]); if (!o) throw notFound();
    await syncPayment(o.id).catch(() => {});
    return { url: await startPayment(o.id) };
  });
  app.post('/orders/:token/cancel', limit(10), async (req) => {
    const o = await one(db, 'SELECT id,status FROM orders WHERE token=$1', [tok(req)]); if (!o) throw notFound();
    if (o.status !== 'placed') throw bad('too_late_to_cancel');
    await syncPayment(o.id).catch(() => {});
    return setStatus(o.id, 'cancelled', req.user?.id ?? null, 'Отменён покупателем');
  });
  app.get('/orders/:token/repeat', { preHandler: requireUser }, async (req) => {
    const rows = await db.query('SELECT i.cart_item,i.qty FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.token=$1 AND o.user_id=$2 ORDER BY i.id', [tok(req), req.user!.id]);
    if (!rows.length) throw notFound();
    return rows.map((r) => ({ ...r.cart_item, qty: r.qty }));
  });

  /** Уведомление Freedom Pay. Имя скрипта в подписи равно последней части адреса: result */
  app.post('/payments/freedompay/result', async (req, reply) => {
    const f: Record<string, string> = req.isMultipart() ? (await readForm(req)).fields : ((req.body ?? {}) as any);
    if (!config.paymentsReady || !fp.verify('result', f)) { req.log.warn('Freedom Pay: неверная подпись уведомления'); throw new AppError(403, 'bad_signature'); }
    const send = (status: string, d: string) => reply.type('text/xml; charset=utf-8').send(fp.xmlReply('result', { pg_status: status, pg_description: d }));
    if (f.pg_result === '2') return send('ok', 'Ожидаем завершения');
    if (!uuid.safeParse(f.pg_order_id).success || !f.pg_payment_id) return send('error', 'Заказ не найден');
    const r = await settlePayment({ paymentId: f.pg_payment_id, orderId: f.pg_order_id!, success: f.pg_result === '1', amount: Number(f.pg_amount), currency: f.pg_currency, error: f.pg_failure_description });
    if (r === 'ok') return send('ok', 'Принято');
    if (f.pg_can_reject === '1') return send('rejected', 'Заказ отменён или сумма не совпала');
    await fp.refundPayment(f.pg_payment_id, Number(f.pg_amount)).catch((e) => req.log.error(e));
    return send('ok', 'Платёж возвращается');
  });
}
