import path from 'node:path';
import type { NextConfig } from 'next';
const api = process.env.API_URL ?? 'http://127.0.0.1:4000';
const embed = Boolean(process.env.VERCEL || process.env.EMBED_API);
const config: NextConfig = {
  serverExternalPackages: ['fastify', '@fastify/cookie', '@fastify/helmet', '@fastify/multipart', '@fastify/rate-limit', '@fastify/static', 'pg', 'argon2', 'sharp', 'nodemailer', '@electric-sql/pglite'],
  outputFileTracingExcludes: { '/**': ['../../node_modules/@electric-sql/**', '../../data/**', '../../backups/**'] },
  outputFileTracingIncludes: { '/**': ['../../node_modules/argon2/prebuilds/linux-x64/**'] },
  output: process.env.VERCEL ? undefined : 'standalone', outputFileTracingRoot: path.join(__dirname, '../..'), poweredByHeader: false, reactStrictMode: true, turbopack: { root: path.join(__dirname, '../..') },
  // На Vercel запросы обрабатывает встроенный сервер (app/api), в остальных случаях отдельный процесс
  rewrites: async () => (embed ? [] : [{ source: '/api/:path*', destination: `${api}/api/:path*` }, { source: '/uploads/:path*', destination: `${api}/uploads/:path*` }]),
  headers: async () => [{ source: '/:path*', headers: [
    { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'X-Frame-Options', value: 'DENY' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' }, { key: 'Strict-Transport-Security', value: 'max-age=31536000' }] }],
};
export default config;
