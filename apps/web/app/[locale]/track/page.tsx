import type { Metadata } from 'next';
import { Track } from '@/components/Track';
import { makeT } from '@/lib/messages';
import { getLocale, meta } from '@/lib/server';
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await getLocale(params); const t = makeT(l); return meta(l, '/track', t('trackTitle'), t('trackTitle'), undefined, false); }
export default function Page() { return <Track />; }
