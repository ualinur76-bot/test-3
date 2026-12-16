import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db, getSetting, one, type Q } from '../db.js';
import { audit, PERMISSIONS, permsOf, requirePerm, ROLE_PERMISSIONS, type Permission } from '../lib/auth.js';
import { AppError, bad, notFound } from '../lib/errors.js';
import { mailState } from '../lib/mail.js';
import { changeBonus, orderView, refundOrder, setStatus, STATUSES } from '../lib/orders.js';
import { email, i18n, id, imageUrl, price, uuid } from '../lib/schemas.js';
import { readForm, removeImage, saveImage } from '../lib/uploads.js';

const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80);
const bool = z.boolean(); const sort = z.number().int().min(-1000).max(100000).default(0);
const when = z.iso.datetime({ offset: true }).nullish(); const idList = z.array(id).max(500).default([]);

interface Entity { table: string; perm: Permission; schema: z.ZodObject<any>; order: string; json?: string[]; image?: string }
const ENTITIES: Record<string, Entity> = {
  categories: { table: 'categories', perm: 'catalog', order: 'sort,id', json: ['name'], image: 'image', schema: z.object({ slug, name: i18n(60), parent_id: id.nullish(), image: imageUrl.nullish(), sort, active: bool }) },
  ingredients: { table: 'ingredients', perm: 'catalog', order: 'kind,sort,id', json: ['name'], schema: z.object({ name: i18n(60), kind: z.enum(['sauce', 'cheese', 'meat', 'veg', 'other']), price, is_topping: bool, sort, active: bool }) },
  sizes: { table: 'pizza_sizes', perm: 'catalog', order: 'sort,id', json: ['label'], schema: z.object({ label: i18n(30), cm: z.number().int().min(10).max(100), topping_factor: z.number().min(0.1).max(10), builder_price: price, sort, active: bool }) },
  doughs: { table: 'doughs', perm: 'catalog', order: 'sort,id', json: ['name'], schema: z.object({ name: i18n(40), price, sort, active: bool }) },
  promotions: { table: 'promotions', perm: 'marketing', order: 'sort,id', json: ['title', 'description'], image: 'image', schema: z.object({ slug, title: i18n(100), description: i18n(600), image: imageUrl, percent: z.number().int().min(0).max(90), category_ids: idList, product_ids: idList, starts_at: z.iso.datetime({ offset: true }), ends_at: when, active: bool, sort }) },
  promocodes: { table: 'promocodes', perm: 'marketing', order: 'id DESC', schema: z.object({ code: z.string().trim().toUpperCase().regex(/^[A-ZА-ЯЁ0-9_-]{3,30}$/), type: z.enum(['percent', 'fixed']), value: z.number().int().min(1).max(1_000_000), min_total: price.default(0), product_ids: idList, starts_at: when, ends_at: when, max_uses: z.number().int().min(1).nullish(), per_customer: z.number().int().min(1).nullish(), active: bool }) },
  zones: { table: 'delivery_zones', perm: 'delivery', order: 'sort,id', json: ['name', 'polygon'], schema: z.object({ name: i18n(80), fee: price, free_from: price.nullish(), min_order: price, eta_min: z.number().int().min(10).max(300), polygon: z.array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])).max(300), active: bool, sort }) },
  banners: { table: 'banners', perm: 'marketing', order: 'sort,id', json: ['title', 'subtitle', 'button'], image: 'image', schema: z.object({ title: i18n(90), subtitle: i18n(160, 0), button: i18n(30), image: imageUrl, link: z.string().regex(/^\/(?![\/\\])/).max(200), active: bool, sort }) },
};
const productSchema = z.object({
  slug, category_id: id, kind: z.enum(['pizza', 'simple', 'combo']), name: i18n(80), description: i18n(600), composition: i18n(600, 0), image: imageUrl, price, weight_g: z.number().int().min(0).nullish(), kcal: z.number().int().min(0).nullish(),
  in_stock: bool, active: bool, featured: bool, is_new: bool, sort,
  prices: z.array(z.object({ size_id: id, price, weight_g: z.number().int().nullish(), kcal: z.number().int().nullish() })).max(10).default([]),
  ingredients: z.array(z.object({ ingredient_id: id, removable: bool })).max(40).default([]), contents: z.array(z.object({ product_id: id, size_id: id.nullish(), qty: z.number().int().min(1).max(20) })).max(20).default([]),
});
const SETTINGS: Record<string, { perm: Permission; schema: z.ZodType }> = {
  site: { perm: 'settings', schema: z.object({ name: z.string().min(1).max(60), description: i18n(200), city: i18n(60), address: i18n(160), phone: z.string().max(30), email, hours: z.object({ open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
    lat: z.number(), lng: z.number(), whatsapp: z.string().max(200), telegram: z.string().max(200), instagram: z.string().max(200), legalName: z.string().max(200), bin: z.string().max(20) }) },
  orders: { perm: 'delivery', schema: z.object({ leadMinutes: z.number().int().min(10).max(300), pickupMinutes: z.number().int().min(5).max(300), slotMinutes: z.number().int().min(10).max(120), maxPerSlot: z.number().int().min(1).max(1000) }) },
  loyalty: { perm: 'loyalty', schema: z.object({ enabled: bool, maxSpendPercent: z.number().int().min(0).max(100), levels: z.array(z.object({ name: i18n(40), from: price, percent: z.number().min(0).max(50) })).min(1).max(8).refine((l) => l.some((x) => x.from === 0), 'level_zero') }) },
};
const range = (q: any) => { const r = z.object({ from: z.iso.date(), to: z.iso.date() }).parse(q); return [r.from, r.to]; };
const TZ = config.TIME_ZONE.replace(/[^\w/+-]/g, '');
const IN = (col = 'o.created_at') => `(${col} AT TIME ZONE '${TZ}')::date BETWEEN $1::date AND $2::date`;
// Выручка: оплаченные и неотменённые заказы за вычетом частичных возвратов
const PAID = `o.status<>'cancelled' AND o.payment_status='paid'`;
const NET = `(o.total-COALESCE((SELECT sum(refunded_amount)::int FROM payments p WHERE p.order_id=o.id),0))`;

export default async function (app: FastifyInstance) {
  app.addHook('preHandler', async (req) => { if (!req.user) throw new AppError(401, 'unauthorized'); if (!permsOf(req.user).length) throw new AppError(403, 'forbidden'); });
  const can = (p: Permission) => ({ preHandler: requirePerm(p) });
  const pid = (req: any) => z.object({ id }).parse(req.params).id;
  const oid = (req: any) => z.object({ id: uuid }).parse(req.params).id;

  // ---- справочники ----
  for (const [name, e] of Object.entries(ENTITIES)) {
    const vals = (b: any) => Object.keys(e.schema.shape).map((k) => (e.json?.includes(k) ? JSON.stringify(b[k]) : (b[k] ?? null)));
    const cols = Object.keys(e.schema.shape);
    app.get(`/${name}`, async (req) => { const p = permsOf(req.user!); if (!p.includes(e.perm) && !p.includes('catalog') && !p.includes('marketing')) throw new AppError(403, 'forbidden'); return db.query(`SELECT * FROM ${e.table} ORDER BY ${e.order}`); });
    app.post(`/${name}`, can(e.perm), async (req) => {
      const b = e.schema.parse(req.body);
      const r = await one(db, `INSERT INTO ${e.table}(${cols.join(',')}) VALUES(${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals(b));
      await audit(db, req.user!.id, 'create', name, r.id, b); return r;
    });
    app.put(`/${name}/:id`, can(e.perm), async (req) => {
      const b: any = e.schema.parse(req.body); const rid = pid(req);
      if (name === 'categories' && b.parent_id) {
        const par = await one(db, 'SELECT parent_id FROM categories WHERE id=$1', [b.parent_id]);
        if (b.parent_id === rid || par?.parent_id) throw bad('bad_parent');
      }
      const r = await one(db, `UPDATE ${e.table} SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')} WHERE id=$${cols.length + 1} RETURNING *`, [...vals(b), rid]);
      if (!r) throw notFound(); await audit(db, req.user!.id, 'update', name, rid, b); return r;
    });
    app.delete(`/${name}/:id`, can(e.perm), async (req) => {
      const r = await one(db, `DELETE FROM ${e.table} WHERE id=$1 RETURNING *`, [pid(req)]); if (!r) throw notFound();
      if (e.image) await removeImage(r[e.image]);
      await audit(db, req.user!.id, 'delete', name, pid(req)); return { ok: true };
    });
  }

  // ---- товары ----
  app.get('/products', async (req) => {
    const p = permsOf(req.user!); if (!p.includes('catalog') && !p.includes('marketing')) throw new AppError(403, 'forbidden');
    return db.query(`SELECT p.*,c.name category_name,
      COALESCE((SELECT json_agg(json_build_object('size_id',size_id,'price',price,'weight_g',weight_g,'kcal',kcal)) FROM product_prices WHERE product_id=p.id),'[]') prices,
      COALESCE((SELECT json_agg(json_build_object('ingredient_id',ingredient_id,'removable',removable) ORDER BY sort) FROM product_ingredients WHERE product_id=p.id),'[]') ingredients,
      COALESCE((SELECT json_agg(json_build_object('product_id',product_id,'size_id',size_id,'qty',qty)) FROM combo_items WHERE combo_id=p.id),'[]') contents
      FROM products p JOIN categories c ON c.id=p.category_id WHERE p.deleted_at IS NULL ORDER BY c.sort,p.sort,p.id`);
  });
  const saveProduct = (req: any, rid: number | null) => db.tx(async (q: Q) => {
    const b = productSchema.parse(req.body);
    if (b.kind === 'pizza' && !b.prices.length) throw bad('pizza_needs_prices');
    if (b.kind === 'combo' && !b.contents.length) throw bad('combo_needs_items');
    if (b.kind === 'combo' && (await one(q, `SELECT 1 FROM products WHERE id=ANY($1::int[]) AND kind='combo'`, [b.contents.map((c) => c.product_id)]))) throw bad('combo_in_combo');
    const v = [b.slug, b.category_id, b.kind, JSON.stringify(b.name), JSON.stringify(b.description), JSON.stringify(b.composition), b.image, b.kind === 'pizza' ? Math.min(...b.prices.map((p) => p.price)) : b.price, b.weight_g ?? null, b.kcal ?? null, b.in_stock, b.active, b.featured, b.is_new, b.sort];
    const cols = 'slug,category_id,kind,name,description,composition,image,price,weight_g,kcal,in_stock,active,featured,is_new,sort'.split(',');
    const r = rid ? await one(q, `UPDATE products SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(',')} WHERE id=$16 AND deleted_at IS NULL RETURNING id`, [...v, rid])
      : await one(q, `INSERT INTO products(${cols}) VALUES(${cols.map((_, i) => `$${i + 1}`)}) RETURNING id`, v);
    if (!r) throw notFound();
    for (const t of ['product_prices', 'product_ingredients']) await q.query(`DELETE FROM ${t} WHERE product_id=$1`, [r.id]);
    await q.query('DELETE FROM combo_items WHERE combo_id=$1', [r.id]);
    if (b.kind === 'pizza') {
      for (const p of b.prices) await q.query('INSERT INTO product_prices VALUES($1,$2,$3,$4,$5)', [r.id, p.size_id, p.price, p.weight_g ?? null, p.kcal ?? null]);
      for (const [i, x] of b.ingredients.entries()) await q.query('INSERT INTO product_ingredients VALUES($1,$2,$3,$4)', [r.id, x.ingredient_id, x.removable, i]);
    }
    if (b.kind === 'combo') for (const c of b.contents) await q.query('INSERT INTO combo_items VALUES($1,$2,$3,$4)', [r.id, c.product_id, c.size_id ?? null, c.qty]);
    await audit(q, req.user!.id, rid ? 'update' : 'create', 'products', r.id, b);
    return r;
  });
  app.post('/products', can('catalog'), async (req) => saveProduct(req, null));
  app.put('/products/:id', can('catalog'), async (req) => saveProduct(req, pid(req)));
  app.patch('/products/:id', can('catalog'), async (req) => {
    const b = z.object({ in_stock: bool.optional(), active: bool.optional(), featured: bool.optional() }).parse(req.body);
    const r = await one(db, 'UPDATE products SET in_stock=COALESCE($2,in_stock),active=COALESCE($3,active),featured=COALESCE($4,featured) WHERE id=$1 RETURNING id', [pid(req), b.in_stock ?? null, b.active ?? null, b.featured ?? null]);
    if (!r) throw notFound(); await audit(db, req.user!.id, 'update', 'products', r.id, b); return r;
  });
  app.delete('/products/:id', can('catalog'), async (req) => {
    if (await one(db, 'SELECT 1 FROM combo_items ci JOIN products p ON p.id=ci.combo_id AND p.deleted_at IS NULL WHERE ci.product_id=$1', [pid(req)])) throw bad('used_in_combo');
    const r = await one(db, `UPDATE products SET deleted_at=now(),active=false,slug=slug||'-deleted-'||id WHERE id=$1 AND deleted_at IS NULL RETURNING id`, [pid(req)]);
    if (!r) throw notFound(); await audit(db, req.user!.id, 'delete', 'products', r.id); return { ok: true };
  });
  app.post('/upload', async (req) => {
    const p = permsOf(req.user!); if (!p.includes('catalog') && !p.includes('marketing')) throw new AppError(403, 'forbidden');
    const { file } = await readForm(req); if (!file) throw bad('bad_image');
    return { url: await saveImage(file, 2000) };
  });

  // ---- заказы ----
  app.get('/orders', can('orders'), async (req) => {
    const f = z.object({ status: z.enum([...STATUSES, 'active']).optional(), q: z.string().trim().max(80).optional(), payment: z.enum(['unpaid', 'pending', 'paid', 'failed', 'refunded']).optional(), from: z.iso.date().optional(), to: z.iso.date().optional(), page: z.coerce.number().int().min(1).default(1) }).parse(req.query);
    const s = f.q ? `%${f.q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const where = `($1::text IS NULL OR ($1='active' AND o.status NOT IN ('delivered','cancelled')) OR o.status=$1) AND ($2::text IS NULL OR o.number ILIKE $2 OR o.phone LIKE $2 OR o.name ILIKE $2 OR o.email ILIKE $2)
      AND ($3::text IS NULL OR o.payment_status=$3) AND ($4::date IS NULL OR (o.created_at AT TIME ZONE '${TZ}')::date>=$4) AND ($5::date IS NULL OR (o.created_at AT TIME ZONE '${TZ}')::date<=$5)`;
    const a = [f.status ?? null, s, f.payment ?? null, f.from ?? null, f.to ?? null];
    return { total: (await one(db, `SELECT count(*)::int n FROM orders o WHERE ${where}`, a)).n, pageSize: 30,
      rows: await db.query(`SELECT o.id,o.number,o.status,o.type,o.payment_method,o.payment_status,o.name,o.phone,o.total,o.address,o.scheduled_for,o.eta_at,o.created_at,(SELECT string_agg((title->>'ru')||' x '||qty,', ' ORDER BY id) FROM order_items WHERE order_id=o.id) summary FROM orders o WHERE ${where} ORDER BY o.created_at DESC LIMIT 30 OFFSET $6`, [...a, (f.page - 1) * 30]) };
  });
  app.get('/orders/:id', can('orders'), async (req) => orderView('id', oid(req), true));
  app.post('/orders/:id/status', can('orders'), async (req) => {
    const b = z.object({ status: z.enum(STATUSES), note: z.string().trim().max(300).default('') }).parse(req.body);
    if (b.status === 'cancelled' && !b.note) throw bad('reason_required');
    const r = await setStatus(oid(req), b.status, req.user!.id, b.note);
    await audit(db, req.user!.id, 'status', 'orders', oid(req), b); return r;
  });
  app.post('/orders/:id/eta', can('orders'), async (req) => {
    const b = z.object({ eta: z.iso.datetime({ offset: true }) }).parse(req.body);
    const r = await one(db, `UPDATE orders SET eta_at=$2 WHERE id=$1 AND status NOT IN ('delivered','cancelled') RETURNING id`, [oid(req), b.eta]); if (!r) throw bad('order_closed');
    await audit(db, req.user!.id, 'eta', 'orders', oid(req), b); return r;
  });
  app.get('/payments', can('payments'), async () => db.query('SELECT p.*,o.number,o.name FROM payments p JOIN orders o ON o.id=p.order_id ORDER BY p.id DESC LIMIT 200'));
  app.post('/orders/:id/refund', can('payments'), async (req) => {
    const b = z.object({ amount: z.number().int().min(1).nullish() }).parse(req.body);
    await refundOrder(oid(req), b.amount ?? null, req.user!.id); await audit(db, req.user!.id, 'refund', 'orders', oid(req), b); return { ok: true };
  });

  // ---- клиенты ----
  app.get('/customers', can('customers'), async (req) => {
    const f = z.object({ q: z.string().trim().max(80).optional(), page: z.coerce.number().int().min(1).default(1) }).parse(req.query);
    const s = f.q ? `%${f.q.replace(/[\\%_]/g, '\\$&')}%` : null; const w = `($1::text IS NULL OR u.email ILIKE $1 OR u.name ILIKE $1 OR u.phone LIKE $1)`;
    return { total: (await one(db, `SELECT count(*)::int n FROM users u WHERE ${w}`, [s])).n, pageSize: 30, rows: await db.query(`SELECT u.id,u.email,u.name,u.phone,u.role,u.bonus_balance,u.total_spent,u.is_blocked,u.created_at,(SELECT count(*)::int FROM orders WHERE user_id=u.id AND status='delivered') orders FROM users u WHERE ${w} ORDER BY u.created_at DESC LIMIT 30 OFFSET $2`, [s, (f.page - 1) * 30]) };
  });
  app.get('/customers/:id', can('customers'), async (req) => {
    const u = await one(db, 'SELECT id,email,name,phone,role,bonus_balance,total_spent,is_blocked,admin_note,created_at,email_verified_at FROM users WHERE id=$1', [oid(req)]); if (!u) throw notFound();
    return { ...u, orders: await db.query('SELECT id,number,status,total,created_at FROM orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [u.id]), addresses: await db.query('SELECT street,house,apartment FROM addresses WHERE user_id=$1', [u.id]),
      bonuses: await db.query('SELECT amount,type,note,created_at FROM bonus_transactions WHERE user_id=$1 ORDER BY id DESC LIMIT 50', [u.id]) };
  });
  app.patch('/customers/:id', can('customers'), async (req) => {
    const b = z.object({ is_blocked: bool.optional(), admin_note: z.string().max(1000).optional() }).parse(req.body);
    const u = await one(db, 'SELECT role FROM users WHERE id=$1', [oid(req)]); if (!u) throw notFound();
    if (b.is_blocked !== undefined && u.role !== 'customer' && !permsOf(req.user!).includes('admins')) throw new AppError(403, 'forbidden');
    if (b.is_blocked && u.role === 'owner') throw bad('owner_protected');
    await db.query('UPDATE users SET is_blocked=COALESCE($2,is_blocked),admin_note=COALESCE($3,admin_note) WHERE id=$1', [oid(req), b.is_blocked ?? null, b.admin_note ?? null]);
    if (b.is_blocked) await db.query('DELETE FROM sessions WHERE user_id=$1', [oid(req)]);
    await audit(db, req.user!.id, 'update', 'customers', oid(req), b); return { ok: true };
  });
  app.post('/customers/:id/bonus', can('loyalty'), async (req) => {
    const b = z.object({ amount: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0), note: z.string().trim().min(3).max(200) }).parse(req.body);
    await db.tx(async (q) => { await changeBonus(q, oid(req), null, b.amount, 'adjust', b.note); await audit(q, req.user!.id, 'bonus', 'customers', oid(req), b); }); return { ok: true };
  });

  // ---- отзывы ----
  app.get('/reviews', can('reviews'), async (req) => {
    const { status } = z.object({ status: z.enum(['pending', 'approved', 'rejected']).default('pending') }).parse(req.query);
    return db.query('SELECT r.*,u.name author,u.email,p.name product,p.slug FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id WHERE r.status=$1 ORDER BY r.id DESC LIMIT 200', [status]);
  });
  const rating = (q: Q, productId: number) => q.query(`UPDATE products SET rating_avg=COALESCE((SELECT avg(rating) FROM reviews WHERE product_id=$1 AND status='approved'),0),rating_count=(SELECT count(*) FROM reviews WHERE product_id=$1 AND status='approved') WHERE id=$1`, [productId]);
  app.patch('/reviews/:id', can('reviews'), async (req) => {
    const b = z.object({ status: z.enum(['approved', 'rejected']).optional(), reply: z.string().trim().max(1000).optional() }).parse(req.body);
    return db.tx(async (q) => { const r = await one(q, 'UPDATE reviews SET status=COALESCE($2,status),reply=COALESCE($3,reply) WHERE id=$1 RETURNING product_id', [pid(req), b.status ?? null, b.reply ?? null]); if (!r) throw notFound(); await rating(q, r.product_id); await audit(q, req.user!.id, 'update', 'reviews', pid(req), b); return { ok: true }; });
  });
  app.delete('/reviews/:id', can('reviews'), async (req) => { const r = await one(db, 'DELETE FROM reviews WHERE id=$1 RETURNING product_id,photo', [pid(req)]); if (!r) throw notFound(); await removeImage(r.photo); await rating(db, r.product_id); await audit(db, req.user!.id, 'delete', 'reviews', pid(req)); return { ok: true }; });

  // ---- настройки ----
  app.get('/settings/:key', async (req) => { const k = (req.params as any).key; const s = Object.hasOwn(SETTINGS, k) && SETTINGS[k]; if (!s) throw notFound(); if (!permsOf(req.user!).includes(s.perm)) throw new AppError(403, 'forbidden'); return getSetting(db, k); });
  app.put('/settings/:key', async (req) => {
    const k = (req.params as any).key; const s = Object.hasOwn(SETTINGS, k) && SETTINGS[k]; if (!s) throw notFound(); if (!permsOf(req.user!).includes(s.perm)) throw new AppError(403, 'forbidden');
    const v = s.schema.parse(req.body); await db.query('UPDATE settings SET value=$2 WHERE key=$1', [k, JSON.stringify(v)]); await audit(db, req.user!.id, 'update', 'settings', k, v); return v;
  });
  app.get('/integrations', can('settings'), async () => { const m = await mailState(); return { mail: m.state === 'ok', mailDetail: m.detail, google: config.googleReady, payments: config.paymentsReady, paymentsTest: config.FREEDOMPAY_TEST_MODE, geocoder: Boolean(config.GEOCODER_URL), https: config.secureCookies,
    googleRedirect: `${config.APP_URL}/api/auth/google/callback`, paymentResult: `${config.APP_URL}/api/payments/freedompay/result`, mails: await db.query('SELECT recipient,subject,status,error,created_at FROM email_log ORDER BY id DESC LIMIT 20').then((r) => r.map((m) => ({ ...m, subject: m.subject.replace(/\d{6}/, '••••••') }))) }; });

  // ---- администраторы ----
  app.get('/admins', can('admins'), async () => ({ permissions: PERMISSIONS, roles: ROLE_PERMISSIONS, rows: (await db.query(`SELECT id,email,name,role,permissions,is_blocked,created_at FROM users WHERE role<>'customer' ORDER BY created_at`)).map((u) => ({ ...u, effective: permsOf(u) })) }));
  app.put('/admins', can('admins'), async (req) => {
    const b = z.object({ email, role: z.enum(['customer', 'operator', 'content', 'manager', 'owner']), permissions: z.array(z.enum(PERMISSIONS)).nullish() }).parse(req.body);
    return db.tx(async (q) => {
      const owners = await q.query(`SELECT id FROM users WHERE role='owner' FOR UPDATE`);
      const u = await one(q, 'SELECT id,role,email_verified_at FROM users WHERE email=$1', [b.email]); if (!u) throw bad('user_not_found');
      if (!u.email_verified_at) throw bad('email_not_verified');
      if (u.role === 'owner' && b.role !== 'owner' && owners.length < 2) throw bad('last_owner');
      await q.query('UPDATE users SET role=$2,permissions=$3 WHERE id=$1', [u.id, b.role, b.role === 'owner' || b.role === 'customer' ? null : (b.permissions ?? null)]);
      await q.query('DELETE FROM sessions WHERE user_id=$1 AND user_id<>$2', [u.id, req.user!.id]);
      await audit(q, req.user!.id, 'role', 'admins', u.id, b); return { ok: true };
    });
  });
  app.get('/audit', can('admins'), async () => db.query('SELECT a.id,a.action,a.entity,a.entity_id,a.created_at,u.email FROM admin_audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 200'));

  // ---- сводка и аналитика ----
  app.get('/dashboard', can('dashboard'), async (req) => {
    const money = permsOf(req.user!).includes('analytics');
    const day = (n: number) => `(o.created_at AT TIME ZONE '${TZ}')::date > (now() AT TIME ZONE '${TZ}')::date - ${n}`;
    const s = await one(db, `SELECT ${[['day', 1], ['week', 7], ['month', 30]].map(([k, n]) => `count(*) FILTER (WHERE ${day(n as number)})::int orders_${k}, COALESCE(sum(${NET}) FILTER (WHERE ${day(n as number)} AND ${PAID}),0)::int revenue_${k}`).join(',')} FROM orders o WHERE o.created_at>now()-interval '32 days'`);
    if (!money) for (const k of ['day', 'week', 'month']) delete s[`revenue_${k}`];
    return { ...s, statuses: await db.query(`SELECT status,count(*)::int n FROM orders WHERE status NOT IN ('delivered','cancelled') GROUP BY 1`), pendingReviews: (await one(db, `SELECT count(*)::int n FROM reviews WHERE status='pending'`)).n, outOfStock: await db.query('SELECT id,name FROM products WHERE NOT in_stock AND active AND deleted_at IS NULL') };
  });
  app.get('/pulse', async (req) => (permsOf(req.user!).includes('orders') ? one(db, `SELECT count(*) FILTER (WHERE status='placed' AND (payment_method<>'online' OR payment_status='paid'))::int fresh, (SELECT count(*)::int FROM reviews WHERE status='pending') reviews FROM orders`) : { fresh: 0, reviews: 0 }));
  app.get('/analytics', can('analytics'), async (req) => {
    const r = range(req.query);
    return {
      summary: await one(db, `SELECT count(*)::int orders, count(*) FILTER (WHERE status='cancelled')::int cancelled, count(*) FILTER (WHERE ${PAID})::int paid, COALESCE(sum(${NET}) FILTER (WHERE ${PAID}),0)::int revenue, COALESCE(round(avg(${NET}) FILTER (WHERE ${PAID})),0)::int average,
        COALESCE(sum(promo_discount+promotion_discount) FILTER (WHERE ${PAID}),0)::int discounts, COALESCE(sum(bonus_used) FILTER (WHERE ${PAID}),0)::int bonuses,
        (SELECT count(*)::int FROM users u WHERE role='customer' AND ${IN('u.created_at')}) new_customers,
        count(*) FILTER (WHERE status<>'cancelled' AND EXISTS (SELECT 1 FROM orders x WHERE x.phone=o.phone AND x.phone<>'' AND x.created_at<o.created_at AND x.status<>'cancelled'))::int repeat_orders FROM orders o WHERE ${IN()}`, r),
      days: await db.query(`SELECT to_char(d,'YYYY-MM-DD') AS day, count(o.id)::int orders, COALESCE(sum(${NET}) FILTER (WHERE ${PAID}),0)::int revenue FROM generate_series($1::date,$2::date,'1 day') d LEFT JOIN orders o ON (o.created_at AT TIME ZONE '${TZ}')::date=d::date GROUP BY d ORDER BY d`, r),
      products: await db.query(`SELECT i.title,sum(i.qty)::int qty,sum(i.total)::int total FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status<>'cancelled' AND ${IN()} GROUP BY COALESCE(i.product_id,0),i.title ORDER BY 2 DESC LIMIT 15`, r),
      categories: await db.query(`SELECT c.name,sum(i.qty)::int qty,sum(i.total)::int total FROM order_items i JOIN orders o ON o.id=i.order_id JOIN products p ON p.id=i.product_id JOIN categories c ON c.id=p.category_id WHERE o.status<>'cancelled' AND ${IN()} GROUP BY c.id,c.name ORDER BY 3 DESC`, r),
      methods: await db.query(`SELECT payment_method AS method,count(*)::int n,COALESCE(sum(${NET}) FILTER (WHERE ${PAID}),0)::int total FROM orders o WHERE status<>'cancelled' AND ${IN()} GROUP BY 1 ORDER BY 2 DESC`, r),
      reasons: await db.query(`SELECT COALESCE(cancel_reason,'') reason,count(*)::int n FROM orders o WHERE status='cancelled' AND ${IN()} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, r),
    };
  });
  app.get('/analytics.csv', can('analytics'), async (req, reply) => {
    const rows = await db.query(`SELECT o.number,to_char(o.created_at AT TIME ZONE '${TZ}','YYYY-MM-DD HH24:MI') at,o.status,o.type,o.payment_method,o.payment_status,o.subtotal,o.promotion_discount,o.promo_discount,o.bonus_used,o.delivery_fee,o.total,o.promocode FROM orders o WHERE ${IN()} ORDER BY o.created_at`, range(req.query));
    const cell = (v: any) => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`; return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ['Номер', 'Дата', 'Статус', 'Тип', 'Способ оплаты', 'Оплата', 'Товары', 'Акции', 'Промокод, скидка', 'Бонусы', 'Доставка', 'Итого', 'Промокод'];
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="orders.csv"').send('﻿' + [head, ...rows.map((r) => Object.values(r))].map((l) => l.map(cell).join(';')).join('\r\n'));
  });
}
