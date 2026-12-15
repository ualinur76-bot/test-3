import { NextResponse, type NextRequest } from 'next/server';
const LOCALES = ['ru', 'kk', 'en'];
const EMBED = Boolean(process.env.VERCEL || process.env.EMBED_API);
export function proxy(req: NextRequest) {
  if (EMBED && !process.env.DATABASE_URL) return new NextResponse('<!doctype html><html lang="ru"><meta charset="utf-8"><title>Нужна база данных</title><body style="font:18px/1.5 sans-serif;max-width:560px;margin:15vh auto;padding:0 20px"><h1>Осталось подключить базу</h1><p>В проекте Vercel откройте Storage, создайте базу Neon (Postgres) и подключите её к проекту. Затем в Deployments нажмите Redeploy</p></body></html>', { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } });
  const { pathname, search } = req.nextUrl;
  const first = pathname.split('/')[1] ?? '';
  if (!LOCALES.includes(first) && first !== 'admin') {
    const saved = req.cookies.get('locale')?.value ?? '';
    const wanted = (req.headers.get('accept-language') ?? '').split(',').map((x) => x.trim().slice(0, 2)).find((x) => LOCALES.includes(x));
    return NextResponse.redirect(new URL(`/${LOCALES.includes(saved) ? saved : (wanted ?? 'ru')}${pathname === '/' ? '' : pathname}${search}`, process.env.APP_URL ?? req.url));
  }
  // Скрипты разрешены только с одноразовой меткой: внедрённый код браузер не выполнит
  const nonce = btoa(crypto.randomUUID()); const dev = process.env.NODE_ENV !== 'production';
  const csp = [`default-src 'self'`, `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob: https://images.unsplash.com https://images.pexels.com https://tile.openstreetmap.org`,
    `font-src 'self'`, `connect-src 'self'${dev ? ' ws:' : ''}`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`].join('; ');
  const headers = new Headers(req.headers); headers.set('x-nonce', nonce); headers.set('content-security-policy', csp); headers.set('x-path', pathname);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('content-security-policy', csp);
  return res;
}
export const config = { matcher: ['/((?!api/|uploads/|_next/|.*\\.(?:ico|png|svg|webp|txt|xml|webmanifest)$).*)'] };
