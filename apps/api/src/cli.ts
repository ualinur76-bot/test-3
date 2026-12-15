import { config } from './config.js';
import { db, one } from './db.js';
import { hashPassword, token } from './lib/auth.js';
import { migrate } from './migrate.js';
import { seed } from './seed.js';

const [cmd, emailArg, passArg] = process.argv.slice(2);
async function owner(email: string, pass: string) {
  if (pass.length < 10) throw new Error('Пароль администратора: минимум 10 символов');
  await db.query(`INSERT INTO users(email,password_hash,name,role,email_verified_at) VALUES($1,$2,'Владелец','owner',now())
    ON CONFLICT (email) DO UPDATE SET password_hash=excluded.password_hash, role='owner', email_verified_at=now()`, [email.toLowerCase(), await hashPassword(pass)]);
}
try {
  if (cmd === 'migrate') await migrate();
  else if (cmd === 'seed') {
    await migrate(); await seed();
    if (!(await one(db, `SELECT 1 FROM users WHERE role='owner'`))) {
      const email = config.ADMIN_EMAIL ?? 'admin@example.com', pass = config.ADMIN_PASSWORD ?? token(12);
      await owner(email, pass);
      console.log(`\nВладелец создан. Вход: ${config.APP_URL}/admin\n  Email:  ${email}\n  Пароль: ${config.ADMIN_PASSWORD ? '(из ADMIN_PASSWORD)' : pass}\nСохраните пароль: повторно он не показывается.\n`);
    }
  } else if (cmd === 'create-admin') {
    if (!emailArg) throw new Error('Использование: npm run create-admin -- email [пароль]');
    const pass = passArg ?? token(12); await owner(emailArg, pass); console.log(`Владелец: ${emailArg}${passArg ? '' : `, пароль: ${pass}`}`);
  } else throw new Error('Команды: migrate, seed, create-admin');
} catch (e: any) { console.error(e.message); process.exitCode = 1; } finally { await db.close(); }
