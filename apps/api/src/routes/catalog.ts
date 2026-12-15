import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db, getSetting, one } from '../db.js';
import { geocode, getSlots, zoneAt, zones } from '../lib/delivery.js';
import { bad, notFound } from '../lib/errors.js';
import { activePromotions, applyPercent, discountPercent, quote } from '../lib/pricing.js';
import { cart, id, price } from '../lib/schemas.js';

const listQuery = z.object({ q: z.string().trim().max(80).optional(), category: z.string().max(80).optional(), min: price.optional(), max: price.optional(), stock: z.literal('1').optional(),
  sort: z.enum(['popular', 'cheap', 'expensive', 'rating', 'new']).default('popular'), featured: z.literal('1').optional(), promo: z.literal('1').optional(), ids: z.string().max(400).optional() });

export async function listProducts(f: z.infer<typeof listQuery>) {
  const words = (f.q ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5).map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  const ids = f.ids?.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const rows = await db.query(`
    SELECT p.id,p.slug,p.kind,p.name,p.description,p.composition,p.image,p.price,p.weight_g,p.kcal,p.in_stock,p.featured,p.is_new,p.sold_count,p.rating_avg,p.rating_count,p.sort,p.created_at,
      p.category_id,c.slug category_slug,c.name category_name,c.parent_id,c.sort cat_sort,
      COALESCE((SELECT json_agg(json_build_object('sizeId',pp.size_id,'price',pp.price,'weight',pp.weight_g,'kcal',pp.kcal) ORDER BY s.sort) FROM product_prices pp JOIN pizza_sizes s ON s.id=pp.size_id AND s.active WHERE pp.product_id=p.id),'[]') prices,
      COALESCE((SELECT json_agg(json_build_object('id',i.id,'name',i.name,'removable',pi.removable) ORDER BY pi.sort) FROM product_ingredients pi JOIN ingredients i ON i.id=pi.ingredient_id WHERE pi.product_id=p.id),'[]') ingredients,
      COALESCE((SELECT json_agg(json_build_object('name',x.name,'slug',x.slug,'image',x.image,'qty',ci.qty,'size',s.label) ORDER BY x.kind,x.id) FROM combo_items ci JOIN products x ON x.id=ci.product_id LEFT JOIN pizza_sizes s ON s.id=ci.size_id WHERE ci.combo_id=p.id),'[]') contents
    FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN categories pc ON pc.id=c.parent_id
    WHERE p.deleted_at IS NULL AND p.active AND c.active AND (pc.id IS NULL OR pc.active)
      AND ($1::text IS NULL OR c.slug=$1 OR pc.slug=$1) AND ($2::boolean IS NULL OR p.featured=$2) AND ($3::boolean IS NULL OR p.in_stock=$3) AND ($4::int[] IS NULL OR p.id=ANY($4))
      AND NOT EXISTS (SELECT 1 FROM unnest($5::text[]) w WHERE NOT (lower(p.name::text) LIKE w OR lower(p.composition::text) LIKE w OR lower(c.name::text) LIKE w
        OR EXISTS (SELECT 1 FROM product_ingredients pi JOIN ingredients i ON i.id=pi.ingredient_id WHERE pi.product_id=p.id AND lower(i.name::text) LIKE w)))`,
    [f.category ?? null, f.featured ? true : null, f.stock ? true : null, ids ?? null, words]);
  const promos = await activePromotions(db);
  let out = rows.map((p: any) => {
    const pct = discountPercent(promos, p);
    const prices = p.prices.map((x: any) => ({ ...x, oldPrice: x.price, price: applyPercent(x.price, pct) }));
    const base = p.kind === 'pizza' && prices.length ? Math.min(...prices.map((x: any) => x.price)) : applyPercent(p.price, pct);
    const old = p.kind === 'pizza' && prices.length ? Math.min(...prices.map((x: any) => x.oldPrice)) : p.price;
    return { ...p, prices, price: base, oldPrice: old, discount: pct };
  });
  if (f.min != null) out = out.filter((p) => p.price >= f.min!);
  if (f.max != null) out = out.filter((p) => p.price <= f.max!);
  if (f.promo) out = out.filter((p) => p.discount > 0);
  const cmp: Record<string, (a: any, b: any) => number> = {
    popular: (a, b) => b.sold_count - a.sold_count || a.cat_sort - b.cat_sort || a.sort - b.sort, cheap: (a, b) => a.price - b.price, expensive: (a, b) => b.price - a.price,
    rating: (a, b) => b.rating_avg - a.rating_avg || b.rating_count - a.rating_count, new: (a, b) => +new Date(b.created_at) - +new Date(a.created_at) || b.id - a.id,
  };
  return out.sort((a, b) => Number(b.in_stock) - Number(a.in_stock) || cmp[f.sort]!(a, b) || a.id - b.id);
}
const REVIEWS = `SELECT r.id,r.rating,r.text,r.photo,r.reply,r.created_at,split_part(u.name,' ',1) author,p.slug,p.name product FROM reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id AND p.deleted_at IS NULL WHERE r.status='approved'`;

export default async function (app: FastifyInstance) {
  app.get('/site', async () => {
    const site = await getSetting(db, 'site'), loyalty = await getSetting(db, 'loyalty');
    return { site, loyalty, features: { online: config.paymentsReady, onlineTest: config.paymentsReady && config.FREEDOMPAY_TEST_MODE, google: config.googleReady, geocoder: Boolean(config.GEOCODER_URL) },
      categories: await db.query(`SELECT c.id,c.slug,c.name,c.parent_id,c.image,(SELECT count(*)::int FROM products p WHERE p.deleted_at IS NULL AND p.active AND (p.category_id=c.id OR p.category_id IN (SELECT id FROM categories x WHERE x.parent_id=c.id AND x.active))) count FROM categories c WHERE c.active ORDER BY c.sort,c.id`) };
  });
  app.get('/options', async () => ({
    sizes: await db.query('SELECT id,label,cm,topping_factor,builder_price FROM pizza_sizes WHERE active ORDER BY sort'), doughs: await db.query('SELECT id,name,price FROM doughs WHERE active ORDER BY sort'),
    ingredients: await db.query('SELECT id,name,kind,price,is_topping FROM ingredients WHERE active ORDER BY sort,id') }));
  app.get('/products', async (req) => listProducts(listQuery.parse(req.query)));
  app.get('/products/:slug', async (req) => {
    const { slug } = z.object({ slug: z.string().max(100) }).parse(req.params);
    const row = await one(db, 'SELECT id FROM products WHERE slug=$1 AND deleted_at IS NULL AND active', [slug]);
    const p = row && (await listProducts({ ids: String(row.id), sort: 'popular' }))[0];
    if (!p) throw notFound();
    return { ...p, reviews: await db.query(`${REVIEWS} AND r.product_id=$1 ORDER BY r.id DESC LIMIT 50`, [p.id]) };
  });
  app.get('/suggest', async (req) => {
    const { q } = z.object({ q: z.string().trim().min(1).max(80) }).parse(req.query);
    return (await listProducts({ q, sort: 'popular' })).slice(0, 6).map((p) => ({ id: p.id, slug: p.slug, name: p.name, image: p.image, price: p.price, kind: p.kind, ingredients: p.ingredients.map((i: any) => i.name) }));
  });
  app.get('/reviews/latest', async () => db.query(`${REVIEWS} AND r.text<>'' ORDER BY r.rating DESC,r.id DESC LIMIT 6`));
  app.get('/banners', async () => db.query('SELECT id,title,subtitle,button,image,link FROM banners WHERE active ORDER BY sort,id'));
  app.get('/promotions', async () => db.query('SELECT id,slug,title,description,image,percent,category_ids,product_ids,ends_at FROM promotions WHERE active AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now()) ORDER BY sort,id'));

  app.get('/delivery/zones', async () => zones(db));
  app.get('/delivery/slots', async (req) => {
    const { type, zoneId } = z.object({ type: z.enum(['delivery', 'pickup']), zoneId: id.optional() }).parse(req.query);
    const z1 = zoneId ? (await zones(db)).find((x) => x.id === zoneId) : null;
    return getSlots(db, type, z1?.eta_min ?? null);
  });
  app.post('/delivery/check', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const b = z.union([z.object({ lat: z.number(), lng: z.number() }), z.object({ street: z.string().trim().min(2).max(120), house: z.string().trim().min(1).max(20) })]).parse(req.body);
    let pt: { lat: number; lng: number } | null | undefined = 'lat' in b ? b : undefined;
    if (!pt) {
      pt = await geocode(db, (b as any).street, (b as any).house).catch(() => undefined);
      if (pt === undefined) throw bad('geocoder_unavailable');
      if (pt === null) throw bad('address_not_found');
    }
    const zone = await zoneAt(db, pt.lat, pt.lng);
    return { ...pt, zone: zone && { ...zone, polygon: undefined } };
  });
  app.post('/cart/quote', { config: { rateLimit: { max: 200, timeWindow: '1 minute' } } }, async (req) => {
    const b = z.object({ items: cart, promoCode: z.string().max(40).nullish(), useBonus: z.number().int().min(0).default(0), type: z.enum(['delivery', 'pickup']).default('delivery'), zoneId: id.nullish() }).parse(req.body);
    return quote(db, { ...b, user: req.user });
  });
}
