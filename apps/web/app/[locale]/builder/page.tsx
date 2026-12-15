import type { Metadata } from 'next';
import { Builder } from '@/components/Builder';
import { makeT } from '@/lib/messages';
import { getLocale, load, meta } from '@/lib/server';
import type { Options } from '@/lib/types';
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await getLocale(params); const t = makeT(l); return meta(l, '/builder', t('builderTitle'), t('why2'), 'https://images.unsplash.com/photo-1651981075280-9a9e01acbff0'); }
export default async function Page({ params }: P) { await getLocale(params); return <Builder opts={await load<Options>('/options')} />; }
