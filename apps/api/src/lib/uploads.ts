import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyRequest } from 'fastify';
import sharp from 'sharp';
import { config } from '../config.js';
import { db, one } from '../db.js';
import { token } from './auth.js';
import { bad } from './errors.js';

/** Файл всегда перекодируется в WebP: так отсекаются подделки под картинку и геометки из EXIF */
export async function saveImage(buf: Buffer, maxSide: number) {
  try {
    const img = sharp(buf, { limitInputPixels: 50_000_000 });
    const m = await img.metadata();
    if (!['jpeg', 'png', 'webp', 'avif', 'heif'].includes(m.format ?? '')) throw 0;
    const name = `${token(16)}.webp`;
    const out = await img.rotate().resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    if (config.embedded) await db.query('INSERT INTO files(name,data) VALUES($1,$2)', [name, out]);
    else { await mkdir(config.uploadDir, { recursive: true }); await writeFile(path.join(config.uploadDir, name), out); }
    return `/uploads/${name}`;
  } catch { throw bad('bad_image'); }
}
export async function readForm(req: FastifyRequest) {
  const fields: Record<string, string> = {}; let file: Buffer | null = null;
  for await (const p of req.parts()) { if (p.type === 'file') { const b = await p.toBuffer(); if (b.length) file = b; } else fields[p.fieldname] = String(p.value); }
  return { fields, file };
}
export const removeImage = async (url?: string | null) => {
  if (!url?.startsWith('/uploads/')) return;
  if (config.embedded) await db.query('DELETE FROM files WHERE name=$1', [path.basename(url)]); else await unlink(path.join(config.uploadDir, path.basename(url))).catch(() => {}); };
export const readStored = async (name: string): Promise<Buffer | undefined> => (await one(db, 'SELECT data FROM files WHERE name=$1', [name]))?.data;
