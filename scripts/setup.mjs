import { copyFileSync, existsSync } from 'node:fs';
if (+process.versions.node.split('.')[0] < 22) { console.error('Нужен Node.js 22 или новее: https://nodejs.org'); process.exit(1); }
if (!existsSync('.env')) { copyFileSync('.env.example', '.env'); console.log('Создан файл .env'); }
