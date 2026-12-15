'use client';
import { useApp } from '@/components/Providers';
export default function Err({ reset }: { reset: () => void }) { const { t } = useApp(); return <div className="wrap page"><div className="empty"><h1>{t('errT')}</h1><p>{t('e_internal')}</p><button className="btn" onClick={reset}>{t('retry')}</button></div></div>; }
