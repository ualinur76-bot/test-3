import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db, getSetting, one } from '../db.js';
import { checkPassword, currentSessionId, destroySession, requireUser } from '../lib/auth.js';
import { zoneAt } from '../lib/delivery.js';
import { AppError, bad, notFound } from '../lib/errors.js';
import { levelFor } from '../lib/pricing.js';
import { address, id, locale, phone } from '../lib/schemas.js';
import { readForm, removeImage, saveImage } from '../lib/uploads.js';
import { listProducts } from './catalog.js';

export default async function (app: FastifyInstance) {
  app.addHook('preHandler', requireUser);
  const pid = (req: any) => z.object({ id }).parse(req.params).id;

  app.patch('/profile', async (req) => {
    const b = z.object({ name: z.string().trim().min(1).max(80).optional(), phone: phone.nullish(), locale: locale.optional() }).parse(req.body);
    await db.query('UPDATE users SET name=COALESCE($2,name),phone=CASE WHEN $5 THEN $3 ELSE phone END,locale=COALESCE($4,locale) WHERE id=$1', [req.user!.id, b.name ?? null, b.phone ?? null, b.locale ?? null, b.phone !== undefined]);
    return { ok: true };
  });
  app.get('/orders', async (req) => db.query(`SELECT o.id,o.number,o.token,o.status,o.type,o.payment_status,o.payment_method,o.total,o.created_at,o.eta_at,
    (SELECT json_agg(json_build_object('title',i.title,'qty',i.qty,'image',i.image,'cart_item',i.cart_item) ORDER BY i.id) FROM order_items i WHERE i.order_id=o.id) items FROM orders o WHERE o.user_id=$1 ORDER BY o.created_at DESC LIMIT 100`, [req.user!.id]));

  app.get('/addresses', async (req) => db.query('SELECT a.*,z.name zone_name FROM addresses a LEFT JOIN delivery_zones z ON z.id=a.zone_id WHERE user_id=$1 ORDER BY id DESC', [req.user!.id]));
  const addr = address.extend({ label: z.string().trim().max(40).default(''), comment: z.string().trim().max(300).default(''), zoneId: id.nullish() });
  const save = async (req: any, rowId?: number) => {
    const b = addr.parse(req.body); let zone = b.zoneId ?? null;
    if (b.lat != null && b.lng != null) zone = (await zoneAt(db, b.lat, b.lng))?.id ?? null;
    const v = [req.user!.id, b.label, zone, b.street, b.house, b.apartment, b.floor, b.entrance, b.comment, b.lat ?? null, b.lng ?? null];
    if (rowId) return one(db, 'UPDATE addresses SET label=$2,zone_id=$3,street=$4,house=$5,apartment=$6,floor=$7,entrance=$8,comment=$9,lat=$10,lng=$11 WHERE user_id=$1 AND id=$12 RETURNING *', [...v, rowId]);
    const n = await one(db, 'SELECT count(*)::int n FROM addresses WHERE user_id=$1', [req.user!.id]);
    if (n.n >= 20) throw bad('too_many_addresses');
    return one(db, 'INSERT INTO addresses(user_id,label,zone_id,street,house,apartment,floor,entrance,comment,lat,lng) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *', v);
  };
  app.post('/addresses', async (req) => save(req));
  app.put('/addresses/:id', async (req) => { const r = await save(req, pid(req)); if (!r) throw notFound(); return r; });
  app.delete('/addresses/:id', async (req) => { await db.query('DELETE FROM addresses WHERE id=$1 AND user_id=$2', [pid(req), req.user!.id]); return { ok: true }; });

  app.get('/favorites', async (req) => {
    const ids = (await db.query('SELECT product_id FROM favorites WHERE user_id=$1 ORDER BY created_at DESC', [req.user!.id])).map((r) => r.product_id);
    if (!ids.length) return [];
    return (await listProducts({ ids: ids.join(','), sort: 'popular' })).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  });
  app.put('/favorites/:id', async (req) => { await db.query('INSERT INTO favorites(user_id,product_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [req.user!.id, pid(req)]); return { ok: true }; });
  app.delete('/favorites/:id', async (req) => { await db.query('DELETE FROM favorites WHERE user_id=$1 AND product_id=$2', [req.user!.id, pid(req)]); return { ok: true }; });

  app.get('/bonuses', async (req) => {
    const l = await getSetting(db, 'loyalty'); const cur = levelFor(l, req.user!.total_spent);
    return { enabled: l.enabled, balance: req.user!.bonus_balance, totalSpent: req.user!.total_spent, level: cur, next: [...l.levels].sort((a: any, b: any) => a.from - b.from).find((x: any) => x.from > req.user!.total_spent) ?? null, levels: l.levels, maxSpendPercent: l.maxSpendPercent,
      history: await db.query('SELECT b.id,b.amount,b.type,b.note,b.created_at,o.number FROM bonus_transactions b LEFT JOIN orders o ON o.id=b.order_id WHERE b.user_id=$1 ORDER BY b.id DESC LIMIT 100', [req.user!.id]) };
  });
  app.get('/notifications', async (req) => db.query('SELECT n.id,n.type,n.title,n.body,n.read_at,n.created_at,o.token FROM notifications n LEFT JOIN orders o ON o.id=n.order_id WHERE n.user_id=$1 ORDER BY n.id DESC LIMIT 100', [req.user!.id]));
  app.post('/notifications/read', async (req) => { await db.query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL', [req.user!.id]); return { ok: true }; });

  app.get('/security', async (req) => ({ google: Boolean(await one(db, `SELECT 1 FROM identities WHERE user_id=$1 AND provider='google'`, [req.user!.id])), hasPassword: req.user!.has_password,
    sessions: (await db.query('SELECT id,ip,user_agent,created_at FROM sessions WHERE user_id=$1 AND expires_at>now() ORDER BY created_at DESC', [req.user!.id])).map(({ id, ...s }) => ({ ...s, current: id === currentSessionId(req) })) }));
  app.delete('/sessions', async (req) => { await db.query('DELETE FROM sessions WHERE user_id=$1 AND id<>$2', [req.user!.id, currentSessionId(req)]); return { ok: true }; });
  app.delete('/', async (req, reply) => {
    const b = z.object({ password: z.string().max(128).default('') }).parse(req.body ?? {});
    if (req.user!.role !== 'customer') throw bad('staff_cannot_delete');
    const u = await one(db, 'SELECT password_hash FROM users WHERE id=$1', [req.user!.id]);
    if (u.password_hash && !(await checkPassword(u.password_hash, b.password))) throw bad('bad_password');
    const active = await one(db, `SELECT 1 FROM orders WHERE user_id=$1 AND status NOT IN ('delivered','cancelled')`, [req.user!.id]);
    if (active) throw bad('has_active_orders');
    const photos = await db.query('SELECT photo FROM reviews WHERE user_id=$1 AND photo IS NOT NULL', [req.user!.id]);
    await db.tx(async (q) => { // заказы остаются для учёта, личные данные в них стираются
      await q.query(`UPDATE orders SET name='Удалён',phone='',email='',address=NULL,comment='' WHERE user_id=$1`, [req.user!.id]);
      await q.query('DELETE FROM users WHERE id=$1', [req.user!.id]);
    });
    for (const p of photos) await removeImage(p.photo);
    await destroySession(req, reply);
    return { ok: true };
  });

  const bought = (uid: string, productId: number) => one(db, `SELECT o.id FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.user_id=$1 AND o.status='delivered' AND i.product_id=$2 ORDER BY o.created_at DESC LIMIT 1`, [uid, productId]);
  app.get('/reviews/:id', async (req) => ({ canReview: Boolean(await bought(req.user!.id, pid(req))), mine: (await one(db, 'SELECT id,rating,text,photo,status,reply FROM reviews WHERE user_id=$1 AND product_id=$2', [req.user!.id, pid(req)])) ?? null }));
  app.post('/reviews/:id', { config: { rateLimit: { max: config.isTest ? 1000 : 20, timeWindow: '1 hour' } } }, async (req) => {
    const productId = pid(req); const { fields, file } = await readForm(req);
    const b = z.object({ rating: z.coerce.number().int().min(1).max(5), text: z.string().trim().max(2000).default('') }).parse(fields);
    const o = await bought(req.user!.id, productId); if (!o) throw new AppError(403, 'not_bought');
    if (await one(db, 'SELECT 1 FROM reviews WHERE user_id=$1 AND product_id=$2', [req.user!.id, productId])) throw bad('already_reviewed');
    const photo = file ? await saveImage(file, 1600) : null;
    await db.query('INSERT INTO reviews(user_id,product_id,order_id,rating,text,photo) VALUES($1,$2,$3,$4,$5,$6)', [req.user!.id, productId, o.id, b.rating, b.text, photo]);
    return { ok: true };
  });
}
