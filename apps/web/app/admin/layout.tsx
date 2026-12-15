import '@fontsource/fira-sans-extra-condensed/800.css';
import '@fontsource/fira-sans-extra-condensed/900.css';
import '@fontsource-variable/onest';
import '../globals.css';
import './admin.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Админ-панель', robots: { index: false, follow: false } };
export default function Layout({ children }: { children: ReactNode }) { return <html lang="ru"><body className="adm">{children}</body></html>; }
