import { AdminApp } from '@/components/admin/App';
export default async function Page({ params }: { params: Promise<{ s?: string[] }> }) { const { s } = await params; return <AdminApp section={s?.[0] ?? 'dashboard'} id={s?.[1] ?? null} />; }
