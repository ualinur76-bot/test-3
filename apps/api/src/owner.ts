import { db, one } from './db.js';
import { checkPassword, hashPassword } from './lib/auth.js';

export async function setOwner(email: string, pass: string) {
  if (pass.length < 8) throw new Error('ADMIN_PASSWORD слишком короткий: нужно минимум 8 символов');
  const u = await one(db, `INSERT INTO users(email,password_hash,name,role,email_verified_at) VALUES($1,$2,'Владелец','owner',now())
    ON CONFLICT (email) DO UPDATE SET password_hash=excluded.password_hash, role='owner', is_blocked=false, email_verified_at=COALESCE(users.email_verified_at,now()) RETURNING id`, [email, await hashPassword(pass)]);
  await db.query('DELETE FROM sessions WHERE user_id=$1', [u.id]);
}
/** ADMIN_EMAIL и ADMIN_PASSWORD применяются при каждой сборке, если их поменяли.
 *  Пароль, изменённый на самом сайте, сохраняется, пока переменные прежние */
export async function syncOwner(rawEmail: string, pass: string): Promise<'changed' | 'same'> {
  const email = rawEmail.toLowerCase();
  const last = (await one(db, `SELECT value FROM settings WHERE key='admin_env'`))?.value;
  const isOwner = await one(db, `SELECT 1 FROM users WHERE email=$1 AND role='owner'`, [email]);
  if (isOwner && last?.email === email && (await checkPassword(last.hash, pass))) return 'same';
  await setOwner(email, pass);
  // Временный владелец первой сборки больше не нужен
  if (email !== 'admin@example.com') {
    await db.query(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email='admin@example.com')`);
    await db.query(`UPDATE users SET role='customer',password_hash=NULL WHERE email='admin@example.com' AND role='owner'`);
  }
  await db.query(`INSERT INTO settings VALUES('admin_env',$1) ON CONFLICT (key) DO UPDATE SET value=excluded.value`, [JSON.stringify({ email, hash: await hashPassword(pass) })]);
  return 'changed';
}
