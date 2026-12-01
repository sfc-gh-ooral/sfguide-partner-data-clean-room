'use client';

import { AlertTriangle, ChevronDown, Snowflake } from 'lucide-react';
import { useState } from 'react';
import type { Source } from '@/lib/types';

export function PageHead({ step, title, lead, right }: { step: number; title: string; lead: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div className="min-w-0 max-w-[760px]">
        <div className="eyebrow mb-1">Step {step}</div>
        <h1 className="h1">{title}</h1>
        <p className="text-2 mt-1.5 text-[14px] leading-relaxed">{lead}</p>
      </div>
      {right}
    </div>
  );
}

export function Kpi({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'bank' | 'partner' | 'room' | 'lift' }) {
  const color = tone === 'bank' ? 'var(--bank)' : tone === 'partner' ? 'var(--partner)' : tone === 'lift' ? 'var(--lift)' : 'var(--ink)';
  return (
    <div className="card card-pad">
      <div className="eyebrow">{label}</div>
      <div className="mono text-[26px] font-medium mt-1 leading-none" style={{ color }}>{value}</div>
      {note && <div className="text-[12px] muted mt-2 leading-snug">{note}</div>}
    </div>
  );
}

export function Powered({ children }: { children: React.ReactNode }) {
  return <span className="pill pill-plain whitespace-normal"><Snowflake className="w-3 h-3 shrink-0" aria-hidden />{children}</span>;
}

export function SourceTag({ source, ms }: { source: Source; ms?: number }) {
  return source === 'live'
    ? <span className="pill pill-lift">Live · {ms !== undefined ? `${(ms / 1000).toFixed(1)} s` : 'Snowflake'}</span>
    : <span className="pill pill-warn">Sample data</span>;
}

export function WhatRan({ sql, label = 'What ran' }: { sql: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button className="text-[12px] font-semibold inline-flex items-center gap-1 muted hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronDown className="w-3.5 h-3.5 transition-transform" style={{ transform: open ? 'rotate(180deg)' : undefined }} aria-hidden />{label}
      </button>
      {open && <pre className="sql mt-2 relative">{sql}</pre>}
    </div>
  );
}

export function ErrorBox({ error }: { error: string }) {
  return (
    <div className="card card-pad flex gap-3 items-start" role="alert" style={{ borderColor: 'var(--block)' }}>
      <AlertTriangle className="w-5 h-5 shrink-0" style={{ color: 'var(--block)' }} aria-hidden />
      <div className="min-w-0"><div className="font-semibold">Snowflake returned an error</div><div className="text-[13px] text-2 mt-1 break-words">{error}</div>
        <div className="text-[12px] muted mt-2">Live mode never falls back to sample data. Check that sql/setup.sql ran and .env.local is set, or switch to Sample.</div></div>
    </div>
  );
}

export function Skeleton({ h = 120 }: { h?: number }) { return <div className="skeleton w-full" style={{ height: h }} aria-hidden />; }

export const fmt = (n: number) => n.toLocaleString('en-US');
export const PARTY_NAME = { BANK: 'Orlenby Bank', PARTNER: 'Quillmere Home', ROOM: 'Clean room' } as Record<string, string>;
export const partyTone = (p: string) => (p === 'BANK' ? 'pill-bank' : p === 'PARTNER' ? 'pill-partner' : 'pill-plain');
