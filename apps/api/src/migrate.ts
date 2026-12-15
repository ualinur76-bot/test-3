import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { apiRoot } from './config.js';
import { db } from './db.js';
export async function migrate() {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await db.query('SELECT name FROM schema_migrations')).map((r) => r.name));
  const dir = path.join(apiRoot, 'migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    await db.exec(`BEGIN;\n${readFileSync(path.join(dir, f), 'utf8')}\nINSERT INTO schema_migrations(name) VALUES('${f}');\nCOMMIT;`);
    console.log('Миграция применена:', f);
  }
}
