import { mkdirSync } from 'node:fs';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { ZodError } from 'zod';
import { config } from './config.js';
import { db } from './db.js';
import { loadUser } from './lib/auth.js';
import { mailState } from './lib/mail.js';
import { AppError } from './lib/errors.js';
import { readStored } from './lib/uploads.js';
import accountRoutes from './routes/account.js';
import adminRoutes from './routes/admin.js';
import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import orderRoutes from './routes/orders.js';

export async function buildApp() {
  const app = Fastify({ logger: config.isTest ? false : { level: 'info', redact: ['req.headers.cookie', 'req.headers.authorization'] }, trustProxy: config.TRUST_PROXY ? 'loopback,linklocal,uniquelocal' : false, bodyLimit: 512 * 1024 });
  if (!config.embedded) mkdirSync(config.uploadDir, { recursive: true });
  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], imgSrc: ["'self'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-site' } });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: config.isTest ? 100000 : 400, timeWindow: '1 minute',
    // Запросы самого сайта при сборке страниц идут без x-forwarded-for из внутренней сети и не делят лимит между всеми посетителями
    allowList: (req) => config.isProd && req.method === 'GET' && (config.embedded ? req.ip === '127.0.0.1' : !req.headers['x-forwarded-for']), errorResponseBuilder: () => new AppError(429, 'too_many_requests') });
  await app.register(multipart, { limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 20 } });
  if (config.embedded) app.get('/uploads/:name', async (req, reply) => {
    const f = await readStored(String((req.params as any).name)); if (!f) return reply.status(404).send({ error: 'not_found' });
    return reply.type('image/webp').header('cache-control', 'public, max-age=31536000, s-maxage=31536000, immutable').send(f);
  });
  // Только для отдельного сервера: на Vercel эта библиотека не загружается и не нужна
  else await app.register((await import('@fastify/static')).default, { root: config.uploadDir, prefix: '/uploads/', maxAge: '365d', immutable: true, index: false, list: false });
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_r, body, done) => done(null, Object.fromEntries(new URLSearchParams(body as string))));

  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    const webhook = req.url.startsWith('/api/payments/freedompay/');
    // Защита от CSRF: изменяющие запросы принимаются только со своего домена
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !webhook && req.headers.origin !== config.appOrigin && !(config.embedded && req.headers.origin === `https://${req.headers.host}`)) throw new AppError(403, 'bad_origin');
    if (!webhook) req.user = await loadUser(req);
  });
  app.addHook('onSend', async (req, reply) => { if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store'); });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send({ error: err.code, data: err.data });
    if (err instanceof ZodError) return reply.status(400).send({ error: 'validation', fields: [...new Set(err.issues.map((i) => i.path.join('.')))] });
    if (err.code === '23505') return reply.status(409).send({ error: 'duplicate' });
    if (err.code === '23503') return reply.status(409).send({ error: 'in_use' });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.statusCode === 413 ? 'file_too_large' : 'bad_request' });
    req.log.error(err); if (config.isTest) console.error(err);
    return reply.status(500).send({ error: 'internal' });
  });
  app.setNotFoundHandler((_r, reply) => reply.status(404).send({ error: 'not_found' }));

  app.get('/api/health', async () => { await db.query('SELECT 1'); return { ok: true, mail: (await mailState()).state }; });
  await app.register(catalogRoutes, { prefix: '/api' });
  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(accountRoutes, { prefix: '/api/account' });
  await app.register(orderRoutes, { prefix: '/api' });
  await app.register(adminRoutes, { prefix: '/api/admin' });
  return app;
}
