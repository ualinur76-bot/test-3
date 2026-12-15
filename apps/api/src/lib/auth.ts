import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { db, one, type Q } from '../db.js';
import { AppError } from './errors.js';

export const PERMISSIONS = ['dashboard','catalog','orders','payments','customers','reviews','marketing','loyalty','delivery','settings','analytics','admins'] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  customer: [],
  operator: ['dashboard', 'orders', 'customers'],
  content: ['dashboard', 'catalog', 'marketing', 'reviews'],
  manager: ['dashboard','catalog','orders','payments','customers','reviews','marketing','loyalty','delivery','analytics'],
  owner: [...PERMISSIONS],
};
export interface User {
  id: string; email: string; name: string; phone: string | null; locale: string; role: string; permissions: Permission[] | null;
  bonus_balance: number; total_spent: number; is_blocked: boolean; email_verified_at: Date | null; has_password: boolean; created_at: Date;
}
export const permsOf = (u: Pick<User, 'role' | 'permissions'>): Permission[] =>
  u.role === 'owner' ? [...PERMISSIONS] : u.role === 'customer' ? [] : (u.permissions ?? ROLE_PERMISSIONS[u.role] ?? []).filter((p) => p !== 'admins');

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const token = (n = 32) => randomBytes(n).toString('base64url');
export const safeEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export const hashPassword = (p: string) => argon2.hash(p, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
const dummy = hashPassword('dummy-password');
export async function checkPassword(hash: string | null | undefined, p: string) {
  // Время ответа одинаковое и для несуществующих адресов
  const ok = await argon2.verify(hash ?? (await dummy), p).catch(() => false);
  return Boolean(hash) && ok;
}

const COOKIE = config.secureCookies ? '__Host-sid' : 'sid';
const DAYS = 30;
const cookieOpts = { path: '/', httpOnly: true, secure: config.secureCookies, sameSite: 'lax' as const };

export async function createSession(req: FastifyRequest, reply: FastifyReply, userId: string) {
  const t = token();
  await db.query('INSERT INTO sessions(id,user_id,ip,user_agent,expires_at) VALUES($1,$2,$3,$4,$5)',
    [sha(t), userId, req.ip, String(req.headers['user-agent'] ?? '').slice(0, 250), new Date(Date.now() + DAYS * 864e5)]);
  reply.setCookie(COOKIE, t, { ...cookieOpts, maxAge: DAYS * 86400 });
}
export async function destroySession(req: FastifyRequest, reply: FastifyReply) {
  const t = req.cookies[COOKIE];
  if (t) await db.query('DELETE FROM sessions WHERE id=$1', [sha(t)]);
  reply.clearCookie(COOKIE, cookieOpts);
}
export const currentSessionId = (req: FastifyRequest) => (req.cookies[COOKIE] ? sha(req.cookies[COOKIE]!) : '');

export async function loadUser(req: FastifyRequest): Promise<User | null> {
  const t = req.cookies[COOKIE];
  if (!t) return null;
  const u = await one<User>(db, `SELECT u.id,u.email,u.name,u.phone,u.locale,u.role,u.permissions,u.bonus_balance,u.total_spent,u.is_blocked,
    u.email_verified_at,u.created_at,(u.password_hash IS NOT NULL) has_password FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires_at>now()`, [sha(t)]);
  return u && !u.is_blocked ? u : null;
}
export const requireUser = async (req: FastifyRequest) => { if (!req.user) throw new AppError(401, 'unauthorized'); };
export const requirePerm = (p: Permission) => async (req: FastifyRequest) => {
  if (!req.user) throw new AppError(401, 'unauthorized');
  if (!permsOf(req.user).includes(p)) throw new AppError(403, 'forbidden');
};

/** Одноразовый код: 6 цифр, 15 минут, 5 попыток, повтор не чаще раза в 60 секунд */
export async function issueCode(email: string, purpose: 'verify' | 'reset'): Promise<string | null> {
  const recent = await one(db, `SELECT 1 FROM email_codes WHERE email=$1 AND purpose=$2 AND created_at > now() - interval '60 seconds'`, [email, purpose]);
  if (recent) return null;
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.query('UPDATE email_codes SET used_at=now() WHERE email=$1 AND purpose=$2 AND used_at IS NULL', [email, purpose]);
  await db.query(`INSERT INTO email_codes(email,purpose,code_hash,expires_at) VALUES($1,$2,$3,now()+interval '15 minutes')`, [email, purpose, sha(`${email}:${code}`)]);
  return code;
}
export async function consumeCode(email: string, purpose: 'verify' | 'reset', code: string) {
  const row = await one(db, `UPDATE email_codes SET attempts=attempts+1 WHERE id=(SELECT id FROM email_codes WHERE email=$1 AND purpose=$2 AND used_at IS NULL
    AND expires_at>now() AND attempts<5 ORDER BY id DESC LIMIT 1) AND attempts<5 RETURNING id,code_hash`, [email, purpose]);
  if (!row || !safeEqual(row.code_hash, sha(`${email}:${code}`))) throw new AppError(400, 'bad_code');
  const used = await one(db, 'UPDATE email_codes SET used_at=now() WHERE id=$1 AND used_at IS NULL RETURNING id', [row.id]);
  if (!used) throw new AppError(400, 'bad_code');
}
export const audit = (q: Q, userId: string, action: string, entity: string, id: unknown, data?: unknown) =>
  q.query('INSERT INTO admin_audit(user_id,action,entity,entity_id,data) VALUES($1,$2,$3,$4,$5)', [userId, action, entity, id == null ? null : String(id), JSON.stringify(data ?? null)]);

declare module 'fastify' { interface FastifyRequest { user: User | null } }
