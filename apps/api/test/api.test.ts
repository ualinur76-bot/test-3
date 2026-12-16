import assertStrict from 'node:assert/strict';
import { after, test } from 'node:test';
import sharp from 'sharp';
import { app, bank, callback, Client, codeFor, customer, db, done, google, one, orderBody, place, staff, testOutbox } from './helpers.js';
after(done);
const assert: typeof assertStrict = assertStrict;
const eq: (a: unknown, b: unknown, m?: string) => void = assert.equal;
const ids = async () => Object.fromEntries((await db.query('SELECT id,slug FROM products')).map((p) => [p.slug, p.id]));
const P = await ids(); const guest = new Client();
const marg = (o: any = {}) => ({ kind: 'product', productId: P.margarita, sizeId: 2, doughId: 1, add: [], remove: [], qty: 1, ...o });
const owner = await staff('owner@test.kz', 'owner');

test('каталог: поиск по названию и ингредиентам, фильтры, сортировка', async () => {
  const all = (await guest.get('/products')).body; eq(all.length, 27);
  eq((await guest.get('/products?q=' + encodeURIComponent('пепперони'))).body[0].slug, 'pepperoni');
  const byIng = (await guest.get('/products?q=' + encodeURIComponent('ананас'))).body; eq(byIng[0].slug, 'bbq-chicken');
  assert((await guest.get('/products?q=' + encodeURIComponent('қызанақ'))).body.length > 3);
  eq((await guest.get("/products?q=" + encodeURIComponent("%' OR 1=1 --"))).body.length, 0);
  const cheap = (await guest.get('/products?sort=cheap&category=pizza')).body; assert(cheap.length === 12 && cheap[0].price <= cheap[11].price);
  assert((await guest.get('/products?min=2000&max=3000')).body.every((p: any) => p.price >= 2000 && p.price <= 3000));
  const d = (await guest.get('/products/tiramisu')).body; eq(d.discount, 20); eq(d.price, 1520); eq(d.oldPrice, 1900);
  eq((await guest.get('/products/nope')).status, 404);
  eq((await guest.get('/suggest?q=' + encodeURIComponent('сыр'))).status, 200);
});

test('расчёт: размеры, добавки, удаление, своя пицца, комбо', async () => {
  const pep = await one(db, `SELECT id FROM ingredients WHERE name->>'ru' LIKE 'Пепперони%'`); const bas = await one(db, `SELECT id FROM ingredients WHERE name->>'ru'='Базилик'`); const ts = await one(db, `SELECT id FROM ingredients WHERE name->>'ru'='Томатный соус'`);
  const q = async (items: any[], o: any = {}) => (await guest.post('/cart/quote', { items, type: 'delivery', zoneId: 1, ...o })).body;
  let r = await q([marg()]); eq(r.lines[0].unitPrice, 3200); eq(r.deliveryFee, 500); eq(r.total, 3700);
  r = await q([marg({ doughId: 3, add: [pep.id], remove: [bas.id], qty: 2 })]); eq(r.lines[0].unitPrice, 3200 + 700 + 980); eq(r.deliveryFee, 0); eq(r.lines[0].options.remove[0].ru, 'Базилик');
  r = await q([marg({ remove: [ts.id] })]); eq(r.lines[0].error, 'ingredient_unavailable');
  r = await q([{ kind: 'custom', sizeId: 1, doughId: 1, sauceId: ts.id, add: [pep.id], qty: 1 }]); eq(r.lines[0].unitPrice, 1500 + 200 + 700);
  r = await q([{ kind: 'product', productId: P['combo-duo'], qty: 1 }]); eq(r.total, 7400); eq(r.lines[0].options.contents.length, 3);
  r = await q([marg({ sizeId: 999 })]); eq(r.ok, false);
  eq((await guest.post('/cart/quote', { items: [marg({ qty: -5 })] })).status, 400);
});

test('промокоды: все ограничения', async () => {
  const q = async (code: string, items: any[]) => (await guest.post('/cart/quote', { items, promoCode: code, type: 'pickup' })).body;
  eq((await q('salem10', [marg({ qty: 2 })])).promoDiscount, 640);
  eq((await q('SALEM10', [marg()])).promoError.code, 'promo_min_total');
  eq((await q('NOPE', [marg()])).promoError.code, 'promo_not_found');
  const base = { type: 'fixed', value: 500, min_total: 0, active: true };
  eq((await owner.post('/admin/promocodes', { ...base, code: 'OLD', ends_at: '2020-01-01T00:00:00Z' })).status, 200); eq((await q('OLD', [marg()])).promoError.code, 'promo_expired');
  await owner.post('/admin/promocodes', { ...base, code: 'PEPP', product_ids: [P.pepperoni] }); eq((await q('PEPP', [marg()])).promoError.code, 'promo_no_products');
  await owner.post('/admin/promocodes', { ...base, code: 'ONCE', max_uses: 1 });
  const two = await Promise.all([place(guest, [marg()], { promoCode: 'ONCE', phone: '87010000001' }), place(guest, [marg()], { promoCode: 'ONCE', phone: '87010000002' })]);
  assert.deepEqual(two.map((x) => x.status).sort(), [200, 409]);
  eq((await q('ONCE', [marg()])).promoError.code, 'promo_used_up');
  eq((await place(guest, [marg({ qty: 2 })], { promoCode: 'SALEM10', phone: '87015550000' })).status, 200);
  eq((await place(guest, [marg({ qty: 2 })], { promoCode: 'SALEM10', phone: '87015550000' })).body.error, 'promo_already_used');
});

test('регистрация, подтверждение, вход, восстановление', async () => {
  const c = new Client(); const email = 'reg@test.kz';
  eq((await c.post('/auth/register', { email, password: 'short', name: 'А', consent: true })).status, 400);
  eq((await c.post('/auth/register', { email, password: 'password123', name: 'А', consent: true })).status, 200);
  const code = await codeFor(email); const wrong = code === '000000' ? '111111' : '000000';
  eq((await c.post('/auth/login', { email, password: 'password123' })).body.error, 'email_not_verified');
  for (let i = 0; i < 5; i++) eq((await c.post('/auth/verify', { email, code: wrong })).status, 400);
  eq((await c.post('/auth/verify', { email, code })).status, 400); // 5 попыток исчерпаны
  await db.query(`UPDATE email_codes SET created_at=now()-interval '2 minutes'`); testOutbox.length = 0;
  await c.post('/auth/resend', { email }); eq((await c.post('/auth/verify', { email, code: await codeFor(email) })).status, 200);
  eq((await c.get('/auth/me')).body.user.email, email);
  eq((await c.post('/auth/logout')).status, 200); eq((await c.get('/auth/me')).body.user, null); eq((await c.get('/account/orders')).status, 401);
  const other = new Client(); eq((await other.post('/auth/login', { email, password: 'password123' })).status, 200);
  testOutbox.length = 0; await c.post('/auth/forgot', { email }); const rc = await codeFor(email);
  eq((await c.post('/auth/reset', { email, code: rc, password: 'newpassword1' })).status, 200); eq((await other.get('/auth/me')).body.user, null);
  eq((await c.post('/auth/reset', { email, code: rc, password: 'newpassword2' })).status, 400);
  eq((await new Client().post('/auth/login', { email, password: 'password123' })).status, 401);
  testOutbox.length = 0; eq((await new Client().post('/auth/register', { email, password: 'password123', name: 'Чужой', consent: true })).status, 200); eq(testOutbox[0]!.subject, 'У вас уже есть аккаунт');
  eq((await one(db, 'SELECT count(*)::int n FROM users WHERE email=$1', [email])).n, 1);
});

test('Google: создание, привязка без дублей, защита от захвата, проверка state и nonce', async () => {
  const go = async (c: Client, claims: any, o: any = {}) => {
    const s = await c.req('GET', '/auth/google/start?locale=ru'); const u = new URL(s.headers.location as string);
    google.claims = { iss: 'https://accounts.google.com', aud: 'gid', exp: Date.now() / 1000 + 100, nonce: u.searchParams.get('nonce'), email_verified: true, ...claims };
    return (await c.get(`/auth/google/callback?code=x&state=${o.state ?? u.searchParams.get('state')}`)).headers.location;
  };
  const a = new Client(); eq(await go(a, { sub: '1', email: 'G1@test.kz', name: 'Гугл' }), '/ru/account'); assert(google.lastBody.code_verifier.length > 40);
  eq(await go(new Client(), { sub: '1', email: 'g1@test.kz' }, { state: 'bad' }), '/ru/login?error=google');
  eq(await go(new Client(), { sub: '9', email: 'x@test.kz', nonce: 'bad' }), '/ru/login?error=google');
  eq(await go(new Client(), { sub: '9', email: 'x@test.kz', email_verified: false }), '/ru/login?error=google');
  await customer('both@test.kz'); await go(new Client(), { sub: '2', email: 'both@test.kz' }); eq((await one(db, `SELECT count(*)::int n FROM users WHERE email='both@test.kz'`)).n, 1);
  eq((await new Client().post('/auth/login', { email: 'both@test.kz', password: 'password123' })).status, 200);
  await new Client().post('/auth/register', { email: 'victim@test.kz', password: 'attacker123', name: 'Z', consent: true }); await go(new Client(), { sub: '3', email: 'victim@test.kz' });
  eq((await new Client().post('/auth/login', { email: 'victim@test.kz', password: 'attacker123' })).status, 401);
  const l = await customer('link@test.kz'); eq(await go(l, { sub: '4', email: 'another@gmail.com' }), '/ru/account/settings'); eq((await l.get('/account/security')).body.google, true);
  eq(await go(await customer('link2@test.kz'), { sub: '4', email: 'another@gmail.com' }), '/ru/login?error=google_linked');
  eq((await a.del('/auth/google')).body.error, 'set_password_first');
});

test('заказ: проверки, идемпотентность, доступ по ссылке и номеру', async () => {
  const b = await orderBody([marg()], { expectedTotal: 3700 });
  eq((await guest.post('/orders', { ...b, expectedTotal: 100 })).body.error, 'price_changed');
  eq((await guest.post('/orders', { ...b, consent: false })).status, 400); eq((await guest.post('/orders', { ...b, phone: '123' })).status, 400);
  eq((await guest.post('/orders', { ...b, scheduledFor: '2020-01-01T10:00:00.000Z' })).body.error, 'slot_unavailable');
  eq((await guest.post('/orders', { ...b, address: { street: 'Абая', house: '1', lat: 50, lng: 70 } })).body.error, 'address_outside');
  eq((await place(guest, [{ kind: 'product', productId: P['iced-tea'], qty: 1 }])).body.error, 'min_order');
  const [x, y] = await Promise.all([guest.post('/orders', b), guest.post('/orders', b)]); eq(x.status, 200); eq(x.body.token, y.body.token); eq((await guest.post('/orders', b)).body.number, x.body.number);
  const v = (await guest.get(`/orders/${x.body.token}`)).body; eq(v.status, 'placed'); eq(v.items.length, 1); eq(v.payment_status, 'unpaid'); eq(v.user_id, undefined);
  eq((await guest.post('/orders/find', { number: x.body.number, phone: '+7 701 111-22-33' })).body.token, x.body.token); eq((await guest.post('/orders/find', { number: x.body.number, phone: '87770000000' })).status, 404);
  eq((await place(guest, [marg()], { type: 'pickup', address: null, zoneId: null })).status, 200);
});

test('полный путь: статусы, бонусы, отзыв с фото, модерация, избранное, повтор', async () => {
  const c = await customer('flow@test.kz'); const o = await place(c, [marg({ qty: 2 })], { saveAddress: true }); eq(o.status, 200);
  const id = (await one(db, 'SELECT id FROM orders WHERE token=$1', [o.body.token])).id; eq((await c.get(`/account/reviews/${P.margarita}`)).body.canReview, false);
  for (const s of ['confirmed', 'cooking', 'on_way', 'delivered']) eq((await owner.post(`/admin/orders/${id}/status`, { status: s })).status, 200);
  eq((await owner.post(`/admin/orders/${id}/status`, { status: 'cooking' })).body.error, 'order_closed');
  const bon = (await c.get('/account/bonuses')).body; eq(bon.balance, Math.floor(6400 * 0.03)); eq(bon.totalSpent, 6400); eq(bon.history.length, 1);
  await new Promise((r) => setTimeout(r, 150)); const n = (await c.get('/account/notifications')).body; eq(n.length, 5); assert(testOutbox.some((m) => m.to === 'guest@test.kz' && m.subject.includes('у курьера')));
  eq((await c.get('/account/addresses')).body.length, 1);
  const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: 'red' } }).png().toBuffer();
  const form = (file: Buffer, rating = '5') => { const B = 'xxBOUNDxx'; return { payload: Buffer.concat([Buffer.from(`--${B}\r\ncontent-disposition: form-data; name="rating"\r\n\r\n${rating}\r\n--${B}\r\ncontent-disposition: form-data; name="text"\r\n\r\n<script>alert(1)</script>\r\n--${B}\r\ncontent-disposition: form-data; name="photo"; filename="a.png"\r\ncontent-type: image/png\r\n\r\n`), file, Buffer.from(`\r\n--${B}--\r\n`)]), h: { 'content-type': `multipart/form-data; boundary=${B}` } }; };
  let f = form(Buffer.from('<?php evil')); eq((await c.req('POST', `/account/reviews/${P.margarita}`, f.payload, f.h)).body.error, 'bad_image');
  f = form(png); eq((await c.req('POST', `/account/reviews/${P.pepperoni}`, f.payload, f.h)).body.error, 'not_bought'); eq((await c.req('POST', `/account/reviews/${P.margarita}`, f.payload, f.h)).status, 200); eq((await c.req('POST', `/account/reviews/${P.margarita}`, f.payload, f.h)).body.error, 'already_reviewed');
  eq((await guest.get('/products/margarita')).body.reviews.length, 0); const rev = (await owner.get('/admin/reviews')).body[0]; assert(rev.photo.startsWith('/uploads/')); eq((await app.inject(rev.photo)).statusCode, 200);
  await owner.patch(`/admin/reviews/${rev.id}`, { status: 'approved', reply: 'Спасибо' }); const pr = (await guest.get('/products/margarita')).body; eq(Number(pr.rating_avg), 5); eq(pr.reviews[0].author, 'Айгерим'); eq(pr.sold_count, 2);
  await c.put(`/account/favorites/${P.wings}`); eq((await c.get('/account/favorites')).body[0].slug, 'wings'); await c.del(`/account/favorites/${P.wings}`); eq((await c.get('/account/favorites')).body.length, 0);
  eq((await c.get(`/orders/${o.body.token}/repeat`)).body[0].qty, 2); eq((await guest.get(`/orders/${o.body.token}/repeat`)).status, 401);
  // списание бонусов и возврат при отмене
  const o2 = await place(c, [marg()], { useBonus: 100000 }); eq(o2.status, 200); eq((await c.get('/account/bonuses')).body.balance, 0); eq((await c.post(`/orders/${o2.body.token}/cancel`)).status, 200); eq((await c.get('/account/bonuses')).body.balance, 192);
  // двойное списание невозможно
  const par = await Promise.all([1, 2].map(() => place(c, [marg()], { useBonus: 192 }))); assert(par.filter((r) => r.status === 200).length >= 1); assert((await c.get('/account/bonuses')).body.balance >= 0);
});

test('онлайн-оплата: подпись, сумма, повторы, запрет готовки без оплаты, возврат', async () => {
  const o = await place(guest, [marg()], { paymentMethod: 'online' }); assert(o.body.paymentUrl.startsWith('https://customer.freedompay.kz')); const row = await one(db, 'SELECT * FROM orders WHERE token=$1', [o.body.token]); eq(row.payment_status, 'pending');
  const init = bank.inits.at(-1); eq(init.pg_testing_mode, '1'); eq(init.pg_amount, '3700');
  eq((await owner.post(`/admin/orders/${row.id}/status`, { status: 'confirmed' })).body.error, 'not_paid');
  const ok = { pg_order_id: row.id, pg_payment_id: init.pid, pg_amount: '3700', pg_result: '1' }; const st = async () => (await one(db, 'SELECT payment_status FROM orders WHERE id=$1', [row.id])).payment_status;
  eq((await callback(ok, true)).statusCode, 403); eq(await st(), 'pending');
  eq((await app.inject({ method: 'POST', url: '/api/payments/freedompay/result', payload: 'pg_result=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).statusCode, 403);
  assert((await callback({ ...ok, pg_payment_id: '777', pg_amount: '10' })).body.includes('rejected')); eq(await st(), 'pending');
  const r = await callback(ok); assert(r.body.includes('<pg_status>ok') && r.body.includes('pg_sig')); eq(await st(), 'paid'); assert((await callback(ok)).body.includes('<pg_status>ok')); eq((await one(db, `SELECT count(*)::int n FROM order_events WHERE order_id=$1 AND type='payment' AND status='paid'`, [row.id])).n, 1);
  eq((await owner.post(`/admin/orders/${row.id}/status`, { status: 'confirmed' })).status, 200);
  eq((await owner.post(`/admin/orders/${row.id}/refund`, { amount: 700 })).status, 200); eq(await st(), 'paid'); eq((await owner.post(`/admin/orders/${row.id}/refund`, { amount: 5000 })).body.error, 'bad_refund_amount');
  eq((await owner.post(`/admin/orders/${row.id}/status`, { status: 'cancelled', note: 'Нет теста' })).body.refund, 'ok'); eq(await st(), 'refunded'); assert.deepEqual(bank.refunds.map((x) => x.pg_refund_amount), ['700', '3000']);
  // неудачная оплата, затем повтор
  const f = await place(guest, [marg()], { paymentMethod: 'online' }); const fr = await one(db, 'SELECT id FROM orders WHERE token=$1', [f.body.token]); await callback({ pg_order_id: fr.id, pg_payment_id: bank.inits.at(-1).pid, pg_amount: '3700', pg_result: '0' });
  eq((await guest.get(`/orders/${f.body.token}`)).body.payment_status, 'failed'); bank.status = 'pending'; assert((await guest.post(`/orders/${f.body.token}/pay`)).body.url); bank.status = 'success'; eq((await guest.get(`/orders/${f.body.token}?sync=1`)).body.payment_status, 'paid');
  // провайдер недоступен или подделал ответ: заказ остаётся неоплаченным
  bank.badSign = true; const s = await place(guest, [marg()], { paymentMethod: 'online' }); eq(s.status, 200); eq(s.body.paymentUrl, null); bank.badSign = false;
  // просроченный неоплаченный заказ отменяется
  bank.status = 'pending'; const { expireUnpaid } = await import('../src/lib/orders.js'); await db.query(`UPDATE orders SET created_at=now()-interval '1 hour' WHERE token=$1`, [s.body.token]); await expireUnpaid(); eq((await guest.get(`/orders/${s.body.token}`)).body.status, 'cancelled');
});

test('гостевой заказ попадает в кабинет после входа или регистрации с той же почтой', async () => {
  const c = await customer('claim@test.kz'); await c.post('/auth/logout'); const o = await place(guest, [marg()], { email: 'claim@test.kz' });
  eq((await guest.get(`/orders/${o.body.token}`)).body.mine, false); await c.post('/auth/login', { email: 'claim@test.kz', password: 'password123' });
  eq((await c.get('/account/orders')).body.length, 1); eq((await c.get(`/orders/${o.body.token}`)).body.mine, true);
  const p = await place(guest, [marg()], { email: 'claim2@test.kz' }); const n = await customer('claim2@test.kz'); eq((await n.get('/account/orders')).body[0].token, p.body.token);
});

test('владелец из переменных: новый пароль применяется, прежние переменные не сбрасывают пароль с сайта', async () => {
  const { syncOwner } = await import('../src/owner.js'); const c = await customer('boss@test.kz'); const login = async (password: string) => (await c.post('/auth/login', { email: 'boss@test.kz', password })).status;
  eq((await c.get('/admin/dashboard')).status, 403);
  eq(await syncOwner('Boss@test.kz', 'from-vercel-1'), 'changed'); eq(await login('password123'), 401); eq(await login('from-vercel-1'), 200); eq((await c.get('/admin/dashboard')).status, 200);
  eq((await c.post('/auth/password', { current: 'from-vercel-1', password: 'from-site-22' })).status, 200);
  eq(await syncOwner('boss@test.kz', 'from-vercel-1'), 'same'); eq(await login('from-site-22'), 200);
  eq(await syncOwner('boss@test.kz', 'from-vercel-2'), 'changed'); eq(await login('from-site-22'), 401); eq(await login('from-vercel-2'), 200);
  await assert.rejects(syncOwner('boss@test.kz', 'short'));
  await db.query(`UPDATE users SET role='customer' WHERE email='boss@test.kz'`);
});

test('почта не работает: сайт говорит об этом, а не обещает код', async () => {
  process.env.TEST_MAIL_OFF = '1';
  try {
    for (const e of ['boss@test.kz', 'nobody@test.kz']) eq((await guest.post('/auth/forgot', { email: e })).body.error, 'mail_unavailable');
    eq((await guest.post('/auth/register', { email: 'x1@test.kz', password: 'password123', name: 'А', consent: true })).status, 503); eq(await one(db, `SELECT 1 FROM users WHERE email='x1@test.kz'`) ?? null, null);
    eq((await guest.get('/health')).body.mail, 'off');
  } finally { delete process.env.TEST_MAIL_OFF; }
});

test('права доступа', async () => {
  const c = await customer('noadmin@test.kz'); const op = await staff('op@test.kz', 'operator'); const ct = await staff('content@test.kz', 'content'); const mg = await staff('mg@test.kz', 'manager');
  for (const u of ['/admin/orders', '/admin/dashboard', '/admin/customers', '/admin/analytics?from=2026-01-01&to=2026-12-31', '/admin/admins', '/admin/settings/site']) { eq((await guest.get(u)).status, 401, u); eq((await c.get(u)).status, 403, u); }
  eq((await op.get('/admin/orders')).status, 200); eq((await op.get('/admin/products')).status, 403); eq((await op.post('/admin/promocodes', {})).status, 403); eq((await op.get('/admin/settings/loyalty')).status, 403); eq((await op.get('/admin/dashboard')).body.revenue_day, undefined);
  eq((await ct.get('/admin/orders')).status, 403); eq((await ct.get('/admin/products')).status, 200); eq((await mg.put('/admin/admins', { email: 'mg@test.kz', role: 'owner' })).status, 403); eq((await mg.get('/admin/settings/site')).status, 403); eq((await mg.get('/admin/settings/constructor')).status, 404);
  eq((await owner.put('/admin/admins', { email: 'owner@test.kz', role: 'operator' })).body.error, 'last_owner'); eq((await owner.put('/admin/admins', { email: 'noadmin@test.kz', role: 'operator', permissions: ['reviews'] })).status, 200);
  eq((await c.get('/auth/me')).body.user, null); await c.post('/auth/login', { email: 'noadmin@test.kz', password: 'password123' }); eq((await c.get('/admin/reviews')).status, 200); eq((await c.get('/admin/orders')).status, 403);
  const a1 = await customer('a1@test.kz'); const a2 = await customer('a2@test.kz'); const ad = (await a1.post('/account/addresses', { street: 'Сатпаева', house: '5' })).body; await a2.del(`/account/addresses/${ad.id}`); eq((await a1.get('/account/addresses')).body.length, 1); eq((await a2.put(`/account/addresses/${ad.id}`, { street: 'XX', house: '1' })).status, 404);
  eq((await a1.req('POST', '/account/notifications/read', {}, { origin: 'https://evil.example' })).status, 403);
  const uid = (await one(db, `SELECT id FROM users WHERE email='a2@test.kz'`)).id; await owner.patch(`/admin/customers/${uid}`, { is_blocked: true }); eq((await a2.get('/auth/me')).body.user, null); eq((await a2.post('/auth/login', { email: 'a2@test.kz', password: 'password123' })).body.error, 'blocked');
  eq((await a1.req('DELETE', '/account/', { password: 'bad' })).body.error, 'bad_password'); eq((await a1.req('DELETE', '/account/', { password: 'password123' })).status, 200);
});

test('админка: товары, справочники, настройки, зоны, аналитика', async () => {
  const n = (s: string) => ({ ru: s, kk: s, en: s }); const body = { slug: 'test-pizza', category_id: 2, kind: 'pizza', name: n('Тест'), description: n('Описание'), composition: n(''), image: '', price: 0, in_stock: true, active: true, featured: false, is_new: false, sort: 0, prices: [{ size_id: 1, price: 1000 }], ingredients: [{ ingredient_id: 1, removable: false }] };
  const p = await owner.post('/admin/products', body); eq(p.status, 200); eq((await owner.post('/admin/products', body)).body.error, 'duplicate'); eq((await owner.put(`/admin/products/${p.body.id}`, { ...body, prices: [{ size_id: 1, price: 1234 }] })).status, 200); eq((await guest.get('/products/test-pizza')).body.price, 1234);
  eq((await owner.put(`/admin/products/${p.body.id}`, { ...body, image: 'javascript:alert(1)' })).status, 400); await owner.patch(`/admin/products/${p.body.id}`, { in_stock: false }); eq((await guest.get('/products/test-pizza')).body.in_stock, false); eq((await owner.del(`/admin/products/${p.body.id}`)).status, 200); eq((await guest.get('/products/test-pizza')).status, 404); eq((await owner.del(`/admin/products/${P.pepperoni}`)).body.error, 'used_in_combo');
  eq((await owner.del('/admin/categories/2')).body.error, 'in_use'); const s = (await owner.get('/admin/settings/site')).body; eq((await owner.put('/admin/settings/site', { ...s, name: 'Новая' })).status, 200); eq((await guest.get('/site')).body.site.name, 'Новая');
  eq((await guest.post('/delivery/check', { lat: 43.25, lng: 76.93 })).body.zone.id, 1); eq((await guest.post('/delivery/check', { lat: 51.1, lng: 71.4 })).body.zone, null);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date()); const a = (await owner.get(`/admin/analytics?from=${today}&to=${today}`)).body; assert(a.summary.orders > 5 && a.summary.revenue > 0 && a.days.length === 1 && a.products.length && a.categories.length && a.methods.length);
  eq(a.summary.revenue, a.days[0].revenue); const csv = await owner.get(`/admin/analytics.csv?from=${today}&to=${today}`); assert(String(csv.body).includes('Q100')); assert((await owner.get('/admin/audit')).body.length > 5);
});
