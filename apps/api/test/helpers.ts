import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SECRET = 'test-secret';
export const bank = { status: 'success', refunds: [] as any[], failRefund: false, inits: [] as any[], badSign: false };
export const google = { claims: {} as any, lastBody: null as any };
const sign = (script: string, f: Record<string, string>) => createHash('md5').update([script, ...Object.keys(f).filter((k) => k !== 'pg_sig').sort().map((k) => f[k]), SECRET].join(';')).digest('hex');
const mock = createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(b)); const script = req.url!.slice(1);
    if (script === 'token') { google.lastBody = f; const id = [Buffer.from('{}'), Buffer.from(JSON.stringify(google.claims))].map((x) => x.toString('base64url')).join('.') + '.sig'; return res.setHeader('content-type', 'application/json').end(JSON.stringify({ id_token: id })); }
    if (f.pg_sig !== sign(script, f)) return res.end('<response><pg_status>error</pg_status><pg_error_code>9998</pg_error_code><pg_error_description>bad signature</pg_error_description></response>');
    let r: Record<string, string> = { pg_status: 'ok', pg_salt: 'x' };
    if (script === 'init_payment.php') { const pid = String(1000 + bank.inits.length); bank.inits.push({ ...f, pid }); r = { ...r, pg_payment_id: pid, pg_redirect_url: `https://customer.freedompay.kz/pay.html?customer=${pid}`, pg_redirect_url_type: 'need data' }; }
    if (script === 'get_status3.php') r = { ...r, pg_payment_status: bank.status, pg_amount: bank.inits.find((i) => i.pid === f.pg_payment_id)?.pg_amount ?? '0', pg_currency: 'KZT' };
    if (script === 'revoke.php') { if (bank.failRefund) r = { pg_status: 'error', pg_error_code: '1', pg_error_description: 'no' }; else bank.refunds.push(f); }
    r.pg_sig = bank.badSign ? 'f'.repeat(32) : sign(script, r);
    res.end(`<?xml version="1.0"?><response>${Object.entries(r).map(([k, v]) => `<${k}>${v.replace(/&/g, '&amp;')}</${k}>`).join('')}</response>`);
  });
});
await new Promise<void>((r) => mock.listen(0, '127.0.0.1', r));
const port = (mock.address() as any).port;
Object.assign(process.env, { NODE_ENV: 'test', APP_URL: 'http://localhost:3000', FREEDOMPAY_MERCHANT_ID: '555', FREEDOMPAY_SECRET_KEY: SECRET, FREEDOMPAY_API_URL: `http://127.0.0.1:${port}`, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gs', GOOGLE_TOKEN_URL: `http://127.0.0.1:${port}/token`, DATA_DIR: mkdtempSync(path.join(tmpdir(), 'qamyr-')) });

const { migrate } = await import('../src/migrate.js'); const { seed } = await import('../src/seed.js');
export const { db, one } = await import('../src/db.js'); export const { testOutbox } = await import('../src/lib/mail.js'); export const { hashPassword } = await import('../src/lib/auth.js');
await migrate(); await seed();
export const app = await (await import('../src/app.js')).buildApp();
export const done = async () => { await new Promise((r) => setTimeout(r, 100)); await app.close(); await db.close(); mock.close(); };

export class Client {
  jar: Record<string, string> = {};
  async req(method: string, url: string, body?: any, headers: any = {}) {
    const r = await app.inject({ method: method as any, url: `/api${url}`, payload: body, headers: { origin: 'http://localhost:3000', cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers } });
    for (const c of r.cookies) { if (c.maxAge === 0 || (c.expires && +c.expires < Date.now())) delete this.jar[c.name]; else this.jar[c.name] = c.value; }
    let j: any; try { j = r.json(); } catch { j = r.body; }
    return { status: r.statusCode, body: j, headers: r.headers };
  }
  get = (u: string) => this.req('GET', u); post = (u: string, b: any = {}) => this.req('POST', u, b); put = (u: string, b: any = {}) => this.req('PUT', u, b); patch = (u: string, b: any = {}) => this.req('PATCH', u, b); del = (u: string) => this.req('DELETE', u);
}
export const codeFor = async (to: string) => { for (let i = 0; i < 50; i++) { const m = [...testOutbox].reverse().find((x) => x.to === to && /\d{6}/.test(x.subject)); if (m) return /\d{6}/.exec(m.subject)![0]; await new Promise((r) => setTimeout(r, 20)); } throw new Error('нет письма'); };
export async function customer(email: string) {
  const c = new Client(); await c.post('/auth/register', { email, password: 'password123', name: 'Айгерим Тест', consent: true, locale: 'ru' });
  const r = await c.post('/auth/verify', { email, code: await codeFor(email) }); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); return c;
}
export async function staff(email: string, role: string) {
  await db.query('INSERT INTO users(email,password_hash,name,role,email_verified_at) VALUES($1,$2,$3,$4,now())', [email, await hashPassword('password123'), role, role]);
  const c = new Client(); const r = await c.post('/auth/login', { email, password: 'password123' }); if (r.status !== 200) throw new Error('login'); return c;
}
export async function slot() { const r = await new Client().get('/delivery/slots?type=delivery&zoneId=1'); return r.body.days.at(-1).slots.at(-1); }
export async function orderBody(items: any[], over: any = {}) {
  const b: any = { idempotencyKey: randomUUID(), items, type: 'delivery', zoneId: 1, address: { street: 'Абая', house: '10' }, name: 'Тест', phone: '8 701 111 22 33', email: 'guest@test.kz', scheduledFor: await slot(), paymentMethod: 'cash', consent: true, locale: 'ru', ...over };
  return b;
}
export async function place(c: Client, items: any[], over: any = {}) {
  const b = await orderBody(items, over);
  const q = await c.post('/cart/quote', { items, promoCode: b.promoCode, useBonus: b.useBonus, type: b.type, zoneId: b.type === 'delivery' ? b.zoneId : null });
  return c.post('/orders', { expectedTotal: q.body.total, ...b });
}
export const callback = (f: Record<string, string>, tamper = false) => {
  const all: Record<string, string> = { pg_salt: 's', pg_currency: 'KZT', pg_can_reject: '1', ...f }; all.pg_sig = sign('result', all); if (tamper) all.pg_amount = '1';
  return app.inject({ method: 'POST', url: '/api/payments/freedompay/result', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(all).toString() });
};
