'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, codeOf, phoneEnd, phoneMask, phoneStart } from '@/lib/client';
import { useApp } from './Providers';
export function Track() {
  const { t, href, err } = useApp(); const router = useRouter(); const [n, setN] = useState(''); const [p, setP] = useState(''); const [m, setM] = useState('');
  return <div className="wrap page narrow"><h1>{t('trackTitle')}</h1><p className="lead">{t('trackHint')}</p><form onSubmit={async (e) => { e.preventDefault(); setM(''); try { const r = await api('/orders/find', { body: { number: n, phone: p } }); router.push(href(`/order/${r.token}`)); } catch (x) { setM(codeOf(x) === 'not_found' ? t('notFoundOrder') : codeOf(x) === 'validation' ? t('badPhone') : err(x)); } }}><label className="f"><span>{t('orderNo')}</span><input required placeholder="Q10001" value={n} onChange={(e) => setN(e.target.value)} autoComplete="off" /></label><label className="f"><span>{t('phone')}</span><input required type="tel" inputMode="tel" placeholder="+7 (___) ___-__-__" onFocus={() => setP(phoneStart(p))} onBlur={() => setP(phoneEnd(p))} value={p} onChange={(e) => setP(phoneMask(e.target.value))} /></label>{m && <p className="ferr" role="alert">{m}</p>}<button className="btn">{t('find')}</button></form></div>;
}
