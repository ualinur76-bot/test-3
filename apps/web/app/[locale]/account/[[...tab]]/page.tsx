import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Account } from '@/components/Account';
import { TABS } from '@/lib/tabs';
import { load } from '@/lib/server';
import type { Zone } from '@/lib/types';
export const metadata: Metadata = { robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ tab?: string[] }> }) { const { tab } = await params; const x = tab?.[0] ?? 'orders'; if (!TABS.includes(x as any) || (tab && tab.length > 1)) notFound(); return <Account tab={x as any} zones={await load<Zone[]>('/delivery/zones')} />; }
