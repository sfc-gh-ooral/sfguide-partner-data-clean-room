import type { Metadata, Viewport } from 'next';
import { DM_Mono, Sora } from 'next/font/google';
import './globals.css';
import Shell from '@/components/Shell';

// next/font downloads these OFL fonts at build time and serves them from the app; no CDN at runtime.
const sora = Sora({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-sora', display: 'swap' });
const mono = DM_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-dmmono', display: 'swap' });

export const metadata: Metadata = {
  title: 'Partner Data Clean Room (Snowflake example)',
  description: 'Measure audience overlap and campaign lift with a co-brand partner without either side seeing the other\'s customer records. Synthetic data.',
};
export const viewport: Viewport = { themeColor: '#2A2F36' };

// Sets the saved theme before first paint so the page doesn't flash.
const THEME = `try{var t=localStorage.getItem('pdcr-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.dataset.theme='dark'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sora.variable} ${mono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body><Shell>{children}</Shell></body>
    </html>
  );
}
