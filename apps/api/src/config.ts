import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
export const apiRoot = path.resolve(here, '..');
const repoRoot = path.resolve(apiRoot, '../..');
const envFile = path.join(repoRoot, '.env');
if (process.env.NODE_ENV !== 'test' && existsSync(envFile)) process.loadEnvFile(envFile);

// Vercel сообщает адрес проекта сам, APP_URL нужен только для своего домена
if (!process.env.APP_URL) { delete process.env.APP_URL; const v = process.env.VERCEL_PROJECT_PRODUCTION_URL; if (v) process.env.APP_URL = `https://${v}`; }

// Из панели хостинга значения часто вставляют с пробелами или кавычками по краям
const opt = z.string().optional().transform((v) => v?.trim().replace(/^(["'])(.*)\1$/s, '$2').trim() || undefined);
const flag = (d: boolean) => z.string().optional().transform((v) => (v === undefined || v === '' ? d : v === '1' || v === 'true'));
const env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  APP_URL: z.url().default('http://localhost:3000'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().default(Number(process.env.PORT) || 4000),
  RESEND_API_KEY: opt,
  DATABASE_URL: opt,
  DATA_DIR: z.string().default(path.join(repoRoot, 'data')),
  TRUST_PROXY: flag(true),
  TIME_ZONE: z.string().default('Asia/Almaty'),
  SMTP_HOST: opt, SMTP_PORT: z.coerce.number().default(587), SMTP_USER: opt, SMTP_PASS: opt, MAIL_FROM: opt,
  GOOGLE_CLIENT_ID: opt, GOOGLE_CLIENT_SECRET: opt,
  FREEDOMPAY_MERCHANT_ID: opt, FREEDOMPAY_SECRET_KEY: opt, FREEDOMPAY_TEST_MODE: flag(true),
  FREEDOMPAY_API_URL: z.url().default('https://api.freedompay.kz'),
  GEOCODER_URL: opt, GEOCODER_CONTACT: opt,
  ADMIN_EMAIL: opt, ADMIN_PASSWORD: opt,
}).parse(process.env);
// Gmail: достаточно SMTP_USER и SMTP_PASS. Пароль приложения Google показывает с пробелами, они лишние
if (env.SMTP_USER?.toLowerCase().endsWith('@gmail.com')) env.SMTP_HOST ??= 'smtp.gmail.com';
if (env.SMTP_HOST === 'smtp.gmail.com') env.SMTP_PASS = env.SMTP_PASS?.replace(/\s/g, '');
if (env.SMTP_USER?.includes('@') && (!env.MAIL_FROM || env.MAIL_FROM.includes('@example.com'))) env.MAIL_FROM = env.SMTP_USER;

export const config = {
  ...env,
  isProd: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  // Сервер работает внутри сайта (Vercel): диска нет, фотографии хранятся в базе
  embedded: Boolean(process.env.VERCEL || process.env.EMBED_API),
  appOrigin: new URL(env.APP_URL).origin,
  secureCookies: env.APP_URL.startsWith('https://'),
  uploadDir: path.join(env.DATA_DIR, 'uploads'),
  // Адреса Google можно подменить только в автотестах
  googleTokenUrl: (env.NODE_ENV === 'test' && process.env.GOOGLE_TOKEN_URL) || 'https://oauth2.googleapis.com/token',
  mailReady: Boolean((env.SMTP_HOST || env.RESEND_API_KEY) && env.MAIL_FROM),
  googleReady: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  paymentsReady: Boolean(env.FREEDOMPAY_MERCHANT_ID && env.FREEDOMPAY_SECRET_KEY),
};
if (config.isProd && !config.DATABASE_URL) throw new Error('В рабочем режиме нужен DATABASE_URL (PostgreSQL)');
