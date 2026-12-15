import type { Metadata } from 'next';
import { OrderPage } from '@/components/OrderPage';
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: 'no-referrer' };
export default async function Page({ params }: { params: Promise<{ token: string }> }) { return <OrderPage token={(await params).token} />; }
