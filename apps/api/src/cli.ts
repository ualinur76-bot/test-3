import { config } from './config.js';
import { db, one } from './db.js';
import { token } from './lib/auth.js';
import { mailState } from './lib/mail.js';
import { migrate } from './migrate.js';
import { setOwner, syncOwner } from './owner.js';
import { seed } from './seed.js';

const [cmd, emailArg, passArg] = process.argv.slice(2);
try {
  if (cmd === 'migrate') await migrate();
  else if (cmd === 'seed') {
    await migrate(); await seed();
    const { ADMIN_EMAIL: email, ADMIN_PASSWORD: pass } = config;
    if (email && pass) console.log(`\nАдмин-панель: ${config.APP_URL}/admin, вход ${email}. ${(await syncOwner(email, pass)) === 'changed' ? 'Пароль взят из ADMIN_PASSWORD' : 'ADMIN_PASSWORD не менялся, действует текущий пароль'}`);
    else if (await one(db, `SELECT 1 FROM users WHERE role='owner'`)) console.log(`\nВНИМАНИЕ: не заполнено ${[!email && 'ADMIN_EMAIL', !pass && 'ADMIN_PASSWORD'].filter(Boolean).join(' и ')}, владелец остался прежним`);
    else { const e = (email ?? 'admin@example.com').toLowerCase(), p = pass ?? token(12); await setOwner(e, p); console.log(`\nВладелец создан. Вход: ${config.APP_URL}/admin\n  Email:  ${e}\n  Пароль: ${pass ? '(из ADMIN_PASSWORD)' : p}\nСохраните пароль: повторно он не показывается.`); }
    const m = await mailState(); console.log(`Почта: ${m.state === 'ok' ? 'работает' : `НЕ РАБОТАЕТ. ${m.detail}`}\n`);
  } else if (cmd === 'create-admin') {
    if (!emailArg) throw new Error('Использование: npm run create-admin -- email [пароль]');
    const pass = passArg ?? token(12); await setOwner(emailArg.toLowerCase(), pass); console.log(`Владелец: ${emailArg}${passArg ? '' : `, пароль: ${pass}`}`);
  } else throw new Error('Команды: migrate, seed, create-admin');
} catch (e: any) { console.error(e.message); process.exitCode = 1; } finally { await db.close(); }
