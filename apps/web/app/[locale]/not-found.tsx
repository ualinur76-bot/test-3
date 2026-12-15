'use client';
import Link from 'next/link';
import { useApp } from '@/components/Providers';
export default function NF() { const { t, href } = useApp(); return <div className="wrap page"><div className="empty"><h1>{t('nf')}</h1><p>{t('nfHint')}</p><Link className="btn" href={href('/menu')}>{t('goMenu')}</Link></div></div>; }
