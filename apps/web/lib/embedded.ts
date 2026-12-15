import 'server-only';
import { after } from 'next/server';
/** Передаёт запрос встроенному серверу и возвращает его ответ без изменений */
export async function handle(req: Request) {
  const api = await import('@qamyr/api'); const url = new URL(req.url);
  const headers: Record<string, string> = {}; req.headers.forEach((v, k) => { if (!k.startsWith('x-forwarded') && k !== 'content-length') headers[k] = v; });
  // Адрес посетителя подставляет Vercel, подделать его нельзя
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim();
  const r = await api.call({ method: req.method, url: url.pathname + url.search, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.from(await req.arrayBuffer()), ip: !ip || ip === '127.0.0.1' ? '127.0.0.2' : ip });
  const out = new Headers(); for (const [k, v] of Object.entries(r.headers)) if (v != null && k !== 'content-length' && k !== 'connection') for (const x of [v].flat()) out.append(k, String(x));
  after(() => api.afterRequest());
  return new Response(r.status === 204 || r.status === 304 ? null : new Uint8Array(r.body), { status: r.status, headers: out });
}
