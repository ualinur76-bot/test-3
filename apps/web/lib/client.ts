'use client';
export class ApiError extends Error { constructor(public code: string, public data?: any, public fields?: string[]) { super(code); } }
export async function api<T = any>(path: string, opt: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api${path}`, { method: opt.method ?? (opt.body !== undefined || opt.form ? 'POST' : 'GET'), headers: opt.body !== undefined ? { 'content-type': 'application/json' } : undefined, body: opt.form ?? (opt.body !== undefined ? JSON.stringify(opt.body) : undefined) }); } catch { throw new ApiError('network'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(j?.error ?? (r.status >= 500 ? 'network' : 'internal'), j?.data, j?.fields);
  return j;
}
export const codeOf = (e: unknown) => (e instanceof ApiError ? e.code : 'internal');
/** Маска +7 (___). Номера Казахстана сами начинаются с 7, поэтому код страны подставляется при входе в поле, а лишние 7 и 8 отбрасываются */
export const phoneMask = (v: string) => {
  let d = v.replace(/\D/g, '');
  if (v.trim().startsWith('+')) { if (v.length < 4) return ''; d = d.slice(1).replace(/^8/, ''); }
  if (d.length > 10 && /^[78]/.test(d)) d = d.slice(1);
  d = d.slice(0, 10);
  return `+7 (${d.slice(0, 3)}${d.length > 3 ? ') ' : ''}${d.slice(3, 6)}${d.length > 6 ? '-' : ''}${d.slice(6, 8)}${d.length > 8 ? '-' : ''}${d.slice(8)}`;
};
/** Фото уменьшается до отправки: хостинг принимает запросы до 4,5 МБ */
export async function shrink(f: File): Promise<File> {
  if (f.size < 1_500_000) return f;
  try {
    const b = await createImageBitmap(f, { imageOrientation: 'from-image' }); const k = Math.min(1, 2000 / Math.max(b.width, b.height));
    const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height);
    const o = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86)); return o ? new File([o], 'photo.jpg', { type: 'image/jpeg' }) : f;
  } catch { return f; }
}
export const phoneStart = (v: string) => v || '+7 (';
export const phoneEnd = (v: string) => (v.replace(/\D/g, '').length < 2 ? '' : v);
export const phoneOk = (v: string) => v.replace(/\D/g, '').length === 11;
