import { mkdirSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { config } from './config.js';

export interface Q { query<T = any>(sql: string, params?: any[]): Promise<T[]> }
interface Db extends Q { tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; exec(sql: string): Promise<void>; close(): Promise<void> }

// numeric -> number (в деньгах используются только целые тенге)
pg.types.setTypeParser(1700, Number);

async function open(): Promise<Db> {
  if (config.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: config.embedded ? 5 : 15, idleTimeoutMillis: 10_000 });
    pool.on('error', (e) => console.error('[db] соединение потеряно:', e.message));
    return {
      query: async (s, p) => (await pool.query(s, p)).rows as any,
      exec: async (s) => { await pool.query(s); },
      close: () => pool.end(),
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const r = await fn({ query: async (s, p) => (await c.query(s, p)).rows as any });
          await c.query('COMMIT');
          return r;
        } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
      },
    };
  }
  // Локальный запуск без установки PostgreSQL: тот же PostgreSQL, встроенный в процесс
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = path.join(config.DATA_DIR, 'pgdata');
  mkdirSync(dir, { recursive: true });
  const lite = new PGlite(dir, { parsers: { 1700: Number } });
  await lite.waitReady;
  return {
    query: async (s, p) => (await lite.query(s, p)).rows as any,
    exec: async (s) => { await lite.exec(s); },
    close: () => lite.close(),
    tx: (fn) => lite.transaction((t) => fn({ query: async (s, p) => (await t.query(s, p)).rows as any })) as any,
  };
}
export const db = await open();
export const one = async <T = any>(q: Q, sql: string, params?: any[]): Promise<T | undefined> => (await q.query<T>(sql, params))[0];

export async function getSetting<T = any>(q: Q, key: string): Promise<T> {
  const r = await one(q, 'SELECT value FROM settings WHERE key=$1', [key]);
  if (!r) throw new Error(`Настройка ${key} не найдена: выполните npm run seed`);
  return r.value;
}
