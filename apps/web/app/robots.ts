import type { MetadataRoute } from 'next';
import { APP_URL } from '@/lib/server';
export const dynamic = 'force-dynamic';
export default function robots(): MetadataRoute.Robots { return { rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/api/', '/*/cart', '/*/checkout', '/*/account', '/*/order/', '/*/login', '/*/track'] }, sitemap: `${APP_URL}/sitemap.xml` }; }
