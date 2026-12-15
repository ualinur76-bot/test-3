// Сборка на Vercel: сервер, таблицы и стартовое меню, затем сайт
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (c, env = {}) => execSync(c, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
run('npm run build -w apps/api');
if (process.env.DATABASE_URL) run('node apps/api/dist/cli.js seed', { NODE_ENV: 'production', DATABASE_URL: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL });
else console.warn('\nБаза ещё не подключена: создайте её в Storage и нажмите Redeploy\n');
run('npm run build -w apps/web');
