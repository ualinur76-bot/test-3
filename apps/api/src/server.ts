import { buildApp } from './app.js';
import { config } from './config.js';
import { cleanup } from './lib/cleanup.js';
import { db, one } from './db.js';
import { expireUnpaid } from './lib/orders.js';
import { migrate } from './migrate.js';

await migrate();
if (!(await one(db, `SELECT 1 FROM settings WHERE key='site'`))) console.warn('База пустая. Выполните: npm run seed');
const app = await buildApp();
await app.listen({ host: config.API_HOST, port: config.API_PORT });
for (const [ready, what] of [[config.mailReady, 'Почта (SMTP): коды и письма клиентам не отправляются'], [config.googleReady, 'Google OAuth: кнопка входа через Google скрыта'], [config.paymentsReady, 'Freedom Pay: онлайн-оплата скрыта']] as const)
  if (!ready) console.warn(`[настройка] Не подключено. ${what}`);

const timers = [setInterval(() => expireUnpaid().catch((e) => app.log.error(e)), 60_000), setInterval(() => cleanup().catch((e) => app.log.error(e)), 3600_000)];
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, async () => { timers.forEach(clearInterval); await app.close(); await db.close(); process.exit(0); });
