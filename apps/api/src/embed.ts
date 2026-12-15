/** Сервер внутри сайта: те же маршруты и проверки, но без отдельного процесса */
import { buildApp } from './app.js';
import { drain } from './lib/background.js';
import { cleanup } from './lib/cleanup.js';
import { expireUnpaid } from './lib/orders.js';

const app = await buildApp();
await app.ready();
export async function call(r: { method: string; url: string; headers?: Record<string, string>; body?: Buffer; ip: string }) {
  const x = await app.inject({ method: r.method as 'GET', url: r.url, headers: r.headers, payload: r.body, remoteAddress: r.ip });
  return { status: x.statusCode, headers: x.headers as Record<string, string | string[] | number | undefined>, body: x.rawPayload };
}
let minute = 0, hour = 0;
/** Постоянного процесса нет, поэтому фоновые задачи выполняются попутно с обычными запросами */
export async function afterRequest() {
  await drain();
  const now = Date.now();
  if (now - minute > 60_000) { minute = now; await expireUnpaid().catch((e) => console.error('[expire]', e)); }
  if (now - hour > 3600_000) { hour = now; await cleanup().catch((e) => console.error('[cleanup]', e)); }
  await drain();
}
