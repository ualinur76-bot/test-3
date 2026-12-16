import type { Metadata } from 'next';
import { AuthPage } from '@/components/Auth';
import { makeT } from '@/lib/messages';
import { getLocale, meta } from '@/lib/server';
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await getLocale(params); const t = makeT(l); return meta(l, '/login', t('loginT'), t('loginT'), undefined, false); }
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) { const q = await searchParams; return <AuthPage next={typeof q.next === 'string' && /^\/(?![/\\])[\w\-/?=&]*$/.test(q.next) ? q.next : null} error={typeof q.error === 'string' ? q.error : null} register={q.mode === 'register'} />; }
