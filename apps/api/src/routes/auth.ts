import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db, one } from '../db.js';
import { checkPassword, consumeCode, createSession, currentSessionId, destroySession, hashPassword, issueCode, permsOf, requireUser, token, type User } from '../lib/auth.js';
import { AppError, bad } from '../lib/errors.js';
import { background } from '../lib/background.js';
import { codeMail, existsMail, mailState } from '../lib/mail.js';
import { email, LOCALES, locale, password } from '../lib/schemas.js';

export const publicUser = (u: User) => ({ id: u.id, email: u.email, name: u.name, phone: u.phone, locale: u.locale, role: u.role, permissions: permsOf(u), bonusBalance: u.bonus_balance, totalSpent: u.total_spent, hasPassword: u.has_password });
/** Лимит попыток хранится в базе: он общий для всех копий сервера */
const strict = (max: number, byEmail = false, ...before: ((r: FastifyRequest) => Promise<void>)[]) => ({ preHandler: [...before, async (r: FastifyRequest) => {
  if (config.isTest && !process.env.TEST_LIMITS) return;
  const key = `${r.routeOptions.url}:${byEmail ? String((r.body as any)?.email ?? '').toLowerCase().slice(0, 200) : ''}:${r.ip}`;
  const x = await one(db, `INSERT INTO rate_limits(key,hits,reset_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT (key) DO UPDATE SET hits=CASE WHEN rate_limits.reset_at<now() THEN 1 ELSE rate_limits.hits+1 END, reset_at=CASE WHEN rate_limits.reset_at<now() THEN now()+interval '15 minutes' ELSE rate_limits.reset_at END RETURNING hits`, [key]);
  if (x.hits > max) throw new AppError(429, 'too_many_requests');
}] });

/** Не обещаем код, если почта не работает. Проверка не зависит от адреса, поэтому не выдаёт, есть ли аккаунт */
const needMail = async () => { if (!config.mailReady && !config.isProd && !config.isTest) return; if ((await mailState()).state !== 'ok') throw new AppError(503, 'mail_unavailable'); };

/** После подтверждения почты гостевые заказы с этим адресом попадают в историю */
const claimOrders = (userId: string, mail: string) => db.query('UPDATE orders SET user_id=$1 WHERE user_id IS NULL AND email=$2', [userId, mail]);

export default async function (app: FastifyInstance) {
  app.get('/me', async (req) => {
    if (!req.user) return { user: null };
    const unread = await one(db, 'SELECT count(*)::int n FROM notifications WHERE user_id=$1 AND read_at IS NULL', [req.user.id]);
    const fav = await db.query('SELECT product_id FROM favorites WHERE user_id=$1', [req.user.id]);
    return { user: { ...publicUser(req.user), unread: unread.n, favorites: fav.map((f) => f.product_id) } };
  });
  app.post('/register', strict(10), async (req) => {
    const b = z.object({ email, password, name: z.string().trim().min(1).max(80), locale: locale.default('ru'), consent: z.literal(true) }).parse(req.body); await needMail();
    const u = await one(db, 'SELECT id,email_verified_at FROM users WHERE email=$1', [b.email]);
    const hash = await hashPassword(b.password);
    // Ответ одинаковый для занятых и свободных адресов, чтобы по нему нельзя было проверить чужую почту
    if (u?.email_verified_at) { background(existsMail(b.email, b.locale)); return { ok: true }; }
    if (u) await db.query('UPDATE users SET password_hash=$2,name=$3,locale=$4 WHERE id=$1', [u.id, hash, b.name, b.locale]);
    else await db.query('INSERT INTO users(email,password_hash,name,locale) VALUES($1,$2,$3,$4)', [b.email, hash, b.name, b.locale]);
    const code = await issueCode(b.email, 'verify');
    if (code) background(codeMail(b.email, b.locale, code, 'verify'));
    return { ok: true };
  });
  app.post('/verify', strict(20, true), async (req, reply) => {
    const b = z.object({ email, code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    await consumeCode(b.email, 'verify', b.code);
    const u = await one(db, 'UPDATE users SET email_verified_at=COALESCE(email_verified_at,now()) WHERE email=$1 AND NOT is_blocked RETURNING id', [b.email]);
    if (!u) throw bad('bad_code');
    await claimOrders(u.id, b.email); await createSession(req, reply, u.id);
    return { ok: true };
  });
  app.post('/resend', strict(6, true), async (req) => {
    const b = z.object({ email, locale: locale.default('ru') }).parse(req.body);
    const u = await one(db, 'SELECT id FROM users WHERE email=$1 AND email_verified_at IS NULL', [b.email]); await needMail();
    const code = u && (await issueCode(b.email, 'verify'));
    if (code) background(codeMail(b.email, b.locale, code, 'verify'));
    return { ok: true };
  });
  app.post('/login', strict(10, true), async (req, reply) => {
    const b = z.object({ email, password: z.string().max(128), locale: locale.default('ru') }).parse(req.body);
    const u = await one(db, 'SELECT id,password_hash,email_verified_at,is_blocked FROM users WHERE email=$1', [b.email]);
    if (!(await checkPassword(u?.password_hash, b.password))) throw new AppError(401, 'bad_credentials');
    if (u.is_blocked) throw new AppError(403, 'blocked');
    if (!u.email_verified_at) {
      await needMail();
      const code = await issueCode(b.email, 'verify'); if (code) background(codeMail(b.email, b.locale, code, 'verify'));
      throw new AppError(403, 'email_not_verified');
    }
    await claimOrders(u.id, b.email); await createSession(req, reply, u.id);
    return { ok: true };
  });
  app.post('/logout', async (req, reply) => { await destroySession(req, reply); return { ok: true }; });
  app.post('/forgot', strict(5), async (req) => {
    const b = z.object({ email, locale: locale.default('ru') }).parse(req.body);
    const u = await one(db, 'SELECT id FROM users WHERE email=$1 AND NOT is_blocked', [b.email]); await needMail();
    const code = u && (await issueCode(b.email, 'reset'));
    if (code) background(codeMail(b.email, b.locale, code, 'reset'));
    return { ok: true };
  });
  app.post('/reset', strict(10, true), async (req, reply) => {
    const b = z.object({ email, code: z.string().regex(/^\d{6}$/), password }).parse(req.body);
    await consumeCode(b.email, 'reset', b.code);
    const u = await one(db, 'UPDATE users SET password_hash=$2,email_verified_at=COALESCE(email_verified_at,now()) WHERE email=$1 RETURNING id', [b.email, await hashPassword(b.password)]);
    await db.query('DELETE FROM sessions WHERE user_id=$1', [u.id]);
    await claimOrders(u.id, b.email); await createSession(req, reply, u.id);
    return { ok: true };
  });
  app.post('/password', strict(10, false, requireUser), async (req) => {
    const b = z.object({ current: z.string().max(128).default(''), password }).parse(req.body);
    const u = await one(db, 'SELECT password_hash FROM users WHERE id=$1', [req.user!.id]);
    if (u.password_hash && !(await checkPassword(u.password_hash, b.current))) throw bad('bad_password');
    await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [req.user!.id, await hashPassword(b.password)]);
    await db.query('DELETE FROM sessions WHERE user_id=$1 AND id<>$2', [req.user!.id, currentSessionId(req)]);
    return { ok: true };
  });

  // --- Google OAuth 2.0: Authorization Code + PKCE ---
  const G = 'goauth'; const redirectUri = `${config.APP_URL}/api/auth/google/callback`;
  const cookie = { path: '/api/auth/google', httpOnly: true, secure: config.secureCookies, sameSite: 'lax' as const };
  app.get('/google/start', async (req, reply) => {
    if (!config.googleReady) throw new AppError(404, 'google_unavailable');
    const qs = z.object({ locale: locale.catch('ru'), next: z.string().regex(/^\/(?![\/\\])[\w\-/?=&]*$/).catch('/') }).parse(req.query);
    const s = { state: token(), verifier: token(48), nonce: token(), ...qs, link: req.user?.id ?? null };
    reply.setCookie(G, Buffer.from(JSON.stringify(s)).toString('base64url'), { ...cookie, maxAge: 600 });
    return reply.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: config.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state: s.state, nonce: s.nonce,
      code_challenge: createHash('sha256').update(s.verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' }));
  });
  app.get('/google/callback', async (req, reply: FastifyReply) => {
    const raw = req.cookies[G]; reply.clearCookie(G, cookie);
    let s: any; try { s = JSON.parse(Buffer.from(raw ?? '', 'base64url').toString()); } catch { return reply.redirect('/ru/login?error=google'); }
    const l = LOCALES.includes(s.locale) ? s.locale : 'ru'; const fail = (e: string) => reply.redirect(`/${l}/login?error=${e}`);
    const q = req.query as any;
    if (!config.googleReady || !q.code || q.state !== s.state) return fail('google');
    const r = await fetch(config.googleTokenUrl, { method: 'POST', signal: AbortSignal.timeout(10000), body: new URLSearchParams({ code: String(q.code), client_id: config.GOOGLE_CLIENT_ID!, client_secret: config.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: s.verifier }) }).catch(() => null);
    if (!r?.ok) return fail('google');
    // Токен получен напрямую от Google по TLS, поэтому достаточно проверить его поля (OpenID Connect Core, 3.1.3.7)
    const c = JSON.parse(Buffer.from(String(((await r.json()) as any).id_token).split('.')[1] ?? '', 'base64url').toString() || '{}');
    if (c.aud !== config.GOOGLE_CLIENT_ID || !['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || c.exp * 1000 < Date.now() || c.nonce !== s.nonce || !c.email || c.email_verified !== true) return fail('google');
    const mail = String(c.email).toLowerCase();
    const res = await db.tx(async (t) => {
      const known = await one(t, `SELECT u.id,u.is_blocked FROM identities i JOIN users u ON u.id=i.user_id WHERE provider='google' AND provider_id=$1`, [c.sub]);
      if (s.link) { // привязка к уже открытому аккаунту
        if (req.user?.id !== s.link) return { error: 'google' };
        if (known && known.id !== s.link) return { error: 'google_linked' };
        await t.query(`INSERT INTO identities(provider,provider_id,user_id) VALUES('google',$1,$2) ON CONFLICT DO NOTHING`, [c.sub, s.link]);
        return { linked: true };
      }
      if (known) return known.is_blocked ? { error: 'blocked' } : { id: known.id };
      const u = await one(t, 'SELECT id,email_verified_at,is_blocked FROM users WHERE email=$1 FOR UPDATE', [mail]);
      if (u?.is_blocked) return { error: 'blocked' };
      let uid = u?.id;
      if (!u) uid = (await one(t, 'INSERT INTO users(email,name,locale,email_verified_at) VALUES($1,$2,$3,now()) RETURNING id', [mail, String(c.name ?? '').slice(0, 80), l])).id;
      // Пароль неподтверждённого аккаунта мог задать посторонний, поэтому он сбрасывается
      else if (!u.email_verified_at) await t.query('UPDATE users SET email_verified_at=now(),password_hash=NULL WHERE id=$1', [uid]);
      await t.query(`INSERT INTO identities(provider,provider_id,user_id) VALUES('google',$1,$2) ON CONFLICT DO NOTHING`, [c.sub, uid]);
      return { id: uid };
    });
    if ('error' in res && res.error) return fail(res.error);
    if ('linked' in res) return reply.redirect(`/${l}/account/settings`);
    await claimOrders((res as any).id, mail); await createSession(req, reply, (res as any).id);
    return reply.redirect(s.next === '/' ? `/${l}/account` : s.next);
  });
  app.delete('/google', { preHandler: requireUser }, async (req) => {
    if (!req.user!.has_password) throw bad('set_password_first');
    await db.query(`DELETE FROM identities WHERE user_id=$1 AND provider='google'`, [req.user!.id]);
    return { ok: true };
  });
}
