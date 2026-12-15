/** Freedom Pay (бывший PayBox), Merchant API. Документация: https://freedompay.kz/docs/merchant-api/intro */
import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { safeEqual, token } from './auth.js';

type Fields = Record<string, string>;
/** MD5 от: имя скрипта; значения полей по алфавиту ключей; секретный ключ. Формат задан провайдером */
export function sign(script: string, fields: Fields, secret = config.FREEDOMPAY_SECRET_KEY!) {
  const values = Object.keys(fields).filter((k) => k !== 'pg_sig').sort().map((k) => fields[k]!);
  return createHash('md5').update([script, ...values, secret].join(';')).digest('hex');
}
export const verify = (script: string, fields: Fields) => typeof fields.pg_sig === 'string' && safeEqual(sign(script, fields), fields.pg_sig.toLowerCase());

const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#0?39;/g, "'").replace(/&amp;/g, '&');
function parse(xml: string): { fields: Fields; nested: boolean } {
  const body = /<response>([\s\S]*)<\/response>/.exec(xml)?.[1];
  if (body == null) throw new Error('Freedom Pay: непонятный ответ');
  const fields: Fields = {}; let nested = false;
  for (const m of body.matchAll(/<(\w+)>([\s\S]*?)<\/\1>|<(\w+)\s*\/>/g)) {
    if (m[2] && /^\s*<\w/.test(m[2])) { nested = true; continue; }
    fields[(m[1] ?? m[3])!] = decode(m[2] ?? '').trim();
  }
  return { fields, nested };
}
export function xmlReply(script: string, f: Fields) {
  const all: Fields = { ...f, pg_salt: token(12) };
  all.pg_sig = sign(script, all);
  const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<?xml version="1.0" encoding="utf-8"?><response>${Object.entries(all).map(([k, v]) => `<${k}>${x(v)}</${k}>`).join('')}</response>`;
}
async function call(script: string, f: Fields): Promise<Fields> {
  const all: Fields = { ...f, pg_merchant_id: config.FREEDOMPAY_MERCHANT_ID!, pg_salt: token(12) };
  all.pg_sig = sign(script, all);
  const r = await fetch(`${config.FREEDOMPAY_API_URL}/${script}`, { method: 'POST', body: new URLSearchParams(all), signal: AbortSignal.timeout(15000) });
  const { fields, nested } = parse(await r.text());
  if (fields.pg_status === 'error') throw new Error(`Freedom Pay ${fields.pg_error_code ?? ''}: ${fields.pg_error_description ?? 'ошибка'}`);
  if (!nested && !verify(script, fields)) throw new Error('Freedom Pay: неверная подпись ответа');
  return fields;
}
export async function initPayment(p: { orderId: string; number: string; token: string; amount: number; phone: string; email: string; locale: string }) {
  const page = `${config.APP_URL}/${p.locale}/order/${p.token}`;
  const r = await call('init_payment.php', {
    pg_order_id: p.orderId, pg_amount: String(p.amount), pg_currency: 'KZT', pg_description: `Заказ ${p.number}`, pg_language: p.locale === 'en' ? 'en' : 'ru',
    pg_result_url: `${config.APP_URL}/api/payments/freedompay/result`, pg_request_method: 'POST', pg_success_url: `${page}?payment=return`, pg_failure_url: `${page}?payment=failed`,
    pg_success_url_method: 'GET', pg_failure_url_method: 'GET', pg_lifetime: '1800', pg_user_phone: p.phone.replace('+', ''), pg_user_contact_email: p.email,
    ...(config.FREEDOMPAY_TEST_MODE ? { pg_testing_mode: '1' } : {}),
  });
  if (!r.pg_payment_id || !r.pg_redirect_url?.startsWith('http')) throw new Error('Freedom Pay: нет ссылки на оплату');
  return { paymentId: r.pg_payment_id, url: r.pg_redirect_url };
}
export async function paymentStatus(paymentId: string, orderId: string) {
  const r = await call('get_status3.php', { pg_payment_id: paymentId, pg_order_id: orderId });
  return { status: r.pg_payment_status ?? r.pg_transaction_status ?? '', amount: Number(r.pg_amount), currency: r.pg_currency };
}
export const refundPayment = (paymentId: string, amount: number) => call('revoke.php', { pg_payment_id: paymentId, pg_refund_amount: String(amount) });
