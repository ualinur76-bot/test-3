import type { Metadata } from 'next';
import { Checkout } from '@/components/Checkout';
import { makeT } from '@/lib/messages';
import { getLocale, meta } from '@/lib/server';
type P = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const l = await getLocale(params); const t = makeT(l); return meta(l, '/checkout', t('checkoutTitle'), t('checkoutTitle'), undefined, false); }
export default function Page() { return <Checkout />; }
