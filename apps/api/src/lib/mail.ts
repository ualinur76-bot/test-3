import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { db, getSetting } from '../db.js';
import type { I18n, Locale } from './schemas.js';

const transport = config.mailReady && !config.RESEND_API_KEY ? nodemailer.createTransport({ host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_PORT === 465,
  auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 }) : null;
export type MailState = { state: 'ok' | 'off' | 'auth' | 'error'; detail: string };
let seen: { at: number; s: Promise<MailState> } | null = null;
async function probe(): Promise<MailState> {
  if (!config.mailReady) return { state: 'off', detail: `Не заполнено: ${[!config.SMTP_HOST && 'SMTP_HOST', !config.SMTP_USER && 'SMTP_USER', !config.SMTP_PASS && 'SMTP_PASS', !config.MAIL_FROM && 'MAIL_FROM'].filter(Boolean).join(', ')}` };
  if (!transport) return { state: 'ok', detail: '' };
  if (config.SMTP_HOST === 'smtp.gmail.com' && config.SMTP_PASS?.length !== 16) return { state: 'auth', detail: 'В SMTP_PASS нужен пароль приложения Google из 16 букв, обычный пароль от почты не подходит' };
  try { await transport.verify(); return { state: 'ok', detail: '' }; }
  catch (e: any) { return e.code === 'EAUTH' ? { state: 'auth', detail: 'Почта не приняла SMTP_USER и SMTP_PASS. Создайте новый пароль приложения Google для этого же адреса' } : { state: 'error', detail: String(e.message).slice(0, 300) }; }
}
/** Может ли сервер отправлять письма. Удачный ответ помним 10 минут, неудачный минуту */
export async function mailState(): Promise<MailState> {
  if (config.isTest) return { state: process.env.TEST_MAIL_OFF ? 'off' : 'ok', detail: '' };
  if (seen) { const s = await seen.s; if (Date.now() - seen.at < (s.state === 'ok' ? 600_000 : 60_000)) return s; }
  seen = { at: Date.now(), s: probe() };
  return seen.s;
}
/** Письма, собранные в автотестах */
export const testOutbox: { to: string; subject: string; text: string }[] = [];
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Отправка через HTTPS API Resend: нужна там, где хостинг закрывает SMTP */
async function viaResend(to: string, subject: string, text: string, html: string) {
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${config.RESEND_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: config.MAIL_FROM, to: [to], subject, text, html }), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
}
export async function sendMail(to: string, subject: string, paragraphs: string[], button?: { label: string; url: string }) {
  const text = paragraphs.join('\n\n') + (button ? `\n\n${button.label}: ${button.url}` : '');
  if (config.isTest) { testOutbox.push({ to, subject, text }); return; }
  if (!config.mailReady) {
    if (!config.isProd) console.log(`\n[почта не настроена, письмо показано здесь]\nКому: ${to}\nТема: ${subject}\n${text}\n`);
    await db.query(`INSERT INTO email_log(recipient,subject,status,error) VALUES($1,$2,'skipped','SMTP не настроен')`, [to, subject]);
    return;
  }
  const brand = (await getSetting(db, 'site')).name;
  const html = `<!doctype html><body style="margin:0;background:#fbeeec;padding:24px;font-family:Arial,sans-serif;color:#2b1223"><table role="presentation" width="100%" style="max-width:560px;margin:auto;background:#fff;border-radius:16px"><tr><td style="padding:32px"><p style="font-size:24px;font-weight:bold;margin:0 0 24px;color:#cf2a1b">${esc(brand)}</p><h1 style="font-size:22px;margin:0 0 16px">${esc(subject)}</h1>${paragraphs.map((p) => `<p style="font-size:16px;line-height:1.5;margin:0 0 14px;white-space:pre-line">${esc(p)}</p>`).join('')}${button ? `<p style="margin:24px 0 0"><a href="${esc(button.url)}" style="background:#cf2a1b;color:#fff;text-decoration:none;padding:14px 22px;border-radius:999px;display:inline-block;font-weight:bold">${esc(button.label)}</a></p>` : ''}</td></tr></table></body>`;
  try {
    if (transport) await transport.sendMail({ from: config.MAIL_FROM, to, subject, text, html }); else await viaResend(to, subject, text, html);
    await db.query(`INSERT INTO email_log(recipient,subject,status) VALUES($1,$2,'sent')`, [to, subject]);
  } catch (e: any) {
    console.error('[mail]', e.message);
    await db.query(`INSERT INTO email_log(recipient,subject,status,error) VALUES($1,$2,'error',$3)`, [to, subject, String(e.message).slice(0, 500)]);
  }
}
const T = (ru: string, kk: string, en: string): I18n => ({ ru, kk, en });
export const codeMail = (to: string, l: Locale, code: string, purpose: 'verify' | 'reset') => sendMail(to,
  (purpose === 'verify' ? T(`${code} - код подтверждения`, `${code} - растау коды`, `${code} is your confirmation code`) : T(`${code} - код для нового пароля`, `${code} - жаңа құпиясөз коды`, `${code} is your password reset code`))[l],
  [T(`Введите этот код на сайте: ${code}`, `Сайтта осы кодты енгізіңіз: ${code}`, `Enter this code on the website: ${code}`)[l],
   T('Код действует 15 минут. Если вы его не запрашивали, ничего делать не нужно.', 'Код 15 минут жарамды. Сіз сұрамаған болсаңыз, ештеңе істеудің қажеті жоқ.', 'The code works for 15 minutes. If you did not request it, no action is needed.')[l]]);
export const existsMail = (to: string, l: Locale) => sendMail(to, T('У вас уже есть аккаунт', 'Сізде аккаунт бар', 'You already have an account')[l],
  [T('Кто-то пытался зарегистрироваться с этим адресом. Если это были вы, войдите с паролем или восстановите его.', 'Біреу осы мекенжаймен тіркелмек болды. Бұл сіз болсаңыз, құпиясөзбен кіріңіз немесе оны қалпына келтіріңіз.', 'Someone tried to sign up with this address. If it was you, sign in with your password or reset it.')[l]],
  { label: T('Войти', 'Кіру', 'Sign in')[l], url: `${config.APP_URL}/${l}/login` });
