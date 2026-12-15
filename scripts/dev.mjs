// Запускает сервер и сайт одной командой
import { execSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
if (!existsSync('.env')) { console.error('Сначала выполните: npm run setup'); process.exit(1); }
process.loadEnvFile('.env');
execSync('npm run build -w apps/api', { stdio: 'ignore' });
const kids = ['api', 'web'].map((n) => spawn(`npm run dev -w apps/${n}`, { stdio: 'inherit', shell: true, env: process.env }));
const stop = () => { for (const k of kids) k.kill(); };
for (const k of kids) k.on('exit', (c) => { stop(); process.exitCode ??= c ?? 0; });
process.on('SIGINT', stop); process.on('SIGTERM', stop);
console.log('\nСайт: http://localhost:3000   Админ-панель: http://localhost:3000/admin\n');
