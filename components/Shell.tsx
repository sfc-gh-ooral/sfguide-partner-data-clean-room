'use client';

// App frame: graphite header band with the wordmark, the "room seal" (bank + partner joined by the
// minimum group size) and the Sample/Live switch; a numbered step rail for the four screens.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BarChart3, Moon, Send, Settings2, Sun, Users } from 'lucide-react';
import { Logo } from './Logo';
import { ModeChip } from './ModeChip';
import { MIN_GROUP } from '@/lib/templates';

const STEPS = [
  { href: '/', label: 'Setup', icon: Settings2 },
  { href: '/overlap', label: 'Overlap', icon: Users },
  { href: '/lift', label: 'Lift', icon: BarChart3 },
  { href: '/activation', label: 'Activation', icon: Send },
];

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.dataset.theme === 'dark'); }, []);
  const flip = () => {
    const next = !dark; setDark(next);
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    try { localStorage.setItem('pdcr-theme', next ? 'dark' : 'light'); } catch { /* private mode */ }
  };
  return (
    <button onClick={flip} className="h-8 w-8 inline-flex items-center justify-center rounded-md" style={{ color: 'var(--on-room-2)', border: '1px solid color-mix(in srgb, var(--on-room) 18%, transparent)' }}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title="Theme">
      {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );
}

function Seal() {
  return (
    <div className="hidden md:flex items-center gap-2 text-[12px]" style={{ color: 'var(--on-room-2)' }} aria-label={`Orlenby Bank and Quillmere Home, minimum group size ${MIN_GROUP}`}>
      <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: '#9AA8F0' }} />Orlenby Bank</span>
      <span className="mono px-2 py-0.5 rounded-md" style={{ border: '1px dashed color-mix(in srgb, var(--on-room) 35%, transparent)', color: 'var(--on-room)' }}>min group {MIN_GROUP}</span>
      <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: '#F0A27C' }} />Quillmere Home</span>
    </div>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname().replace(/\/$/, '') || '/';
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  return (
    <div className="min-h-screen flex flex-col">
      <header style={{ background: 'var(--room)', color: 'var(--on-room)' }}>
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 min-w-0 no-underline">
            <Logo />
            <span className="min-w-0">
              <span className="block font-semibold text-[15px] leading-tight truncate">Partner Data Clean Room</span>
              <span className="block text-[11px] leading-tight truncate" style={{ color: 'var(--on-room-2)' }}>Synthetic data · Snowflake example</span>
            </span>
          </Link>
          <Seal />
          <div className="flex items-center gap-2 shrink-0"><ModeChip /><ThemeToggle /></div>
        </div>
      </header>
      <div className="flex-1 max-w-[1320px] w-full mx-auto lg:flex lg:gap-6 lg:px-6">
        <nav className="rail lg:w-[200px] lg:shrink-0 lg:pt-6 border-b lg:border-b-0" style={{ borderColor: 'var(--rule)' }} aria-label="Steps">
          <ol className="flex lg:flex-col gap-1 overflow-x-auto px-4 lg:px-0 py-2 lg:py-0 lg:sticky lg:top-6" style={{ scrollbarWidth: 'none' }}>
            {STEPS.map(({ href, label, icon: Icon }, i) => (
              <li key={href}>
                <Link href={href} aria-current={active(href) ? 'page' : undefined}>
                  <span className="step">{i + 1}</span><Icon className="w-4 h-4" aria-hidden />{label}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-0 py-6 fade-up" key={path}>{children}</main>
      </div>
      <footer className="border-t text-[12px] muted" style={{ borderColor: 'var(--rule)' }}>
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap gap-x-4 gap-y-1 justify-between">
          <span>Illustrative example on synthetic data. Fictional companies. Not legal or privacy advice, and not an official Snowflake product.</span>
          <a className="underline" href="https://github.com/sfc-gh-ooral/sfguide-partner-data-clean-room" target="_blank" rel="noreferrer">Source on GitHub</a>
        </div>
      </footer>
    </div>
  );
}
