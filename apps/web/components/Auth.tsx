'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, codeOf } from '@/lib/client';
import { errKey } from '@/lib/messages';
import { useApp } from './Providers';
type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';
export function AuthPage({ next, error, register }: { next: string | null; error: string | null; register?: boolean }) {
  const { t, l, href, site, user, refreshUser, err } = useApp(); const router = useRouter(); const [mode, setMode] = useState<Mode>(register ? 'register' : 'login'); const [f, setF] = useState({ email: '', password: '', name: '', code: '' }); const [agree, setAgree] = useState(false); const [msg, setMsg] = useState(error ? t(errKey(error)) : ''); const [busy, setBusy] = useState(false); const [wait, setWait] = useState(0);
  const target = next ?? href('/account'); useEffect(() => { if (user) router.replace(target); }, [user]); // eslint-disable-line
  useEffect(() => { try { const s = JSON.parse(sessionStorage.getItem('signup') ?? 'null'); if (s) { setTimeout(() => sessionStorage.removeItem('signup'), 1000); setF((v) => ({ ...v, email: String(s.email ?? ''), name: String(s.name ?? '') })); } } catch { /* приватный режим */ } }, []);
  useEffect(() => { if (wait <= 0) return; const h = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(h); }, [wait]);
  const go = (m: Mode) => { setMode(m); setMsg(''); setF((s) => ({ ...s, code: '', ...(m === 'reset' ? { password: '' } : {}) })); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      const email = f.email.trim();
      if (mode === 'login') { await api('/auth/login', { body: { email, password: f.password, locale: l } }); await refreshUser(); }
      if (mode === 'register') { if (!agree) { setMsg(t('consentNeed')); return; } await api('/auth/register', { body: { email, password: f.password, name: f.name, locale: l, consent: true } }); go('verify'); setWait(60); }
      if (mode === 'verify') { await api('/auth/verify', { body: { email, code: f.code } }); await refreshUser(); }
      if (mode === 'forgot') { await api('/auth/forgot', { body: { email, locale: l } }); go('reset'); setWait(60); }
      if (mode === 'reset') { await api('/auth/reset', { body: { email, code: f.code, password: f.password } }); await refreshUser(); }
    } catch (x) { if (codeOf(x) === 'email_not_verified') { go('verify'); setWait(60); } else setMsg(err(x)); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === 'code' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value });
  const code = mode === 'verify' || mode === 'reset'; const title = { login: 'loginT', register: 'registerT', verify: 'verifyT', forgot: 'resetT', reset: 'resetT' } as const; const btn = { login: 'signIn', register: 'createAcc', verify: 'confirm', forgot: 'sendCode', reset: 'savePass' } as const;
  return (
    <div className="wrap page narrow"><h1>{t(title[mode])}</h1>{code && <p className="lead">{t('verifyHint', { email: f.email })}</p>}
      {site.features.google && (mode === 'login' || mode === 'register') && <a className="btn line full" href={`/api/auth/google/start?locale=${l}&next=${encodeURIComponent(target)}`}>{t('google')}</a>}
      <form onSubmit={submit}>{mode === 'register' && <label className="f"><span>{t('name')}</span><input required maxLength={80} autoComplete="name" value={f.name} onChange={set('name')} /></label>}{!code && <label className="f"><span>{t('email')}</span><input required type="email" autoComplete="email" value={f.email} onChange={set('email')} /></label>}{code && <label className="f"><span>{t('code')}</span><input required className="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={f.code} onChange={set('code')} autoFocus /></label>}{mode !== 'verify' && mode !== 'forgot' && <label className="f"><span>{mode === 'reset' ? t('newPass') : t('password')}</span><input required type="password" minLength={mode === 'login' ? 1 : 8} maxLength={128} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={f.password} onChange={set('password')} />{mode !== 'login' && <small>{t('passHint')}</small>}</label>}
        {mode === 'register' && <label className="chk"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>{t('consent1')} <Link href={href('/legal/consent')} target="_blank">{t('consent2')}</Link></span></label>}{msg && <p className="ferr" role="alert">{msg}</p>}<button className="btn full" disabled={busy}>{t(btn[mode])}</button></form>
      <div className="alinks">{mode === 'login' && <><button className="lnk" onClick={() => go('register')}>{t('noAccount')}</button><button className="lnk" onClick={() => go('forgot')}>{t('forgot')}</button></>}{mode === 'register' && <button className="lnk" onClick={() => go('login')}>{t('haveAccount')}</button>}{code && <button className="lnk" disabled={wait > 0} onClick={async () => { try { await api(mode === 'verify' ? '/auth/resend' : '/auth/forgot', { body: { email: f.email, locale: l } }); setWait(60); } catch (e) { setMsg(err(e)); } }}>{wait > 0 ? t('resendIn', { n: wait }) : t('resend')}</button>}{mode !== 'login' && mode !== 'register' && <button className="lnk" onClick={() => go('login')}>{t('signIn')}</button>}</div></div>
  );
}
