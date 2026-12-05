'use client';

// Step 2, Overlap: shared customers by bank segment and region. The query runs as the bank, so the
// partner's aggregation policy merges any group under 50 into one unlabeled remainder row.
import { useState } from 'react';
import { Ban, CheckCircle2, Play, Sparkles } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Reasoning } from '@/components/Reasoning';
import { useAsync } from '@/components/useAsync';
import { ErrorBox, fmt, Kpi, PageHead, Powered, SourceTag, WhatRan } from '@/components/ui';
import { data } from '@/lib/client';
import { money } from '@/lib/lift';
import { MIN_GROUP, PROBES } from '@/lib/templates';
import type { Overlap, Probe, ProbeKind } from '@/lib/types';

const STEPS = ['Joining BANK.SHARED_CARDHOLDERS_V to PARTNER.SHARED_CUSTOMERS_V on match_key',
  'Applying PARTNER.MIN_GROUP_50 to every segment × region group', 'Merging groups under 50 into the remainder', 'Counting each party\'s own customers'];

function bySegment(o: Overlap) {
  const total = o.cells.reduce((s, c) => s + c.customers, 0) + (o.remainder?.customers ?? 0);
  const hgTotal = o.cells.reduce((s, c) => s + c.customers * c.avg_home_garden, 0) + (o.remainder ? o.remainder.customers * o.remainder.avg_home_garden : 0);
  return o.segments.map((seg) => {
    const cs = o.cells.filter((c) => c.segment === seg);
    const n = cs.reduce((s, c) => s + c.customers, 0);
    const hg = cs.reduce((s, c) => s + c.customers * c.avg_home_garden, 0);
    return { segment: seg, customers: n, shareOfOverlap: (n / total) * 100, shareOfHomeGarden: (hg / hgTotal) * 100, avgHg: n ? hg / n : 0 };
  }).filter((r) => r.customers > 0);
}

function Grid({ o }: { o: Overlap }) {
  const max = Math.max(...o.cells.map((c) => c.avg_home_garden));
  const shade = (avg: number) => `color-mix(in srgb, var(--partner) ${Math.round((0.08 + 0.42 * (avg / max)) * 100)}%, transparent)`;
  return (
    <>
    {/* Phones: one block per segment so every region's count is on screen without sideways scrolling. */}
    <div className="md:hidden space-y-3">
      {o.segments.map((seg) => (
        <div key={seg}>
          <div className="font-semibold text-[13px] mb-1.5" style={{ color: 'var(--bank)' }}>{seg}</div>
          <dl className="grid grid-cols-2 gap-1.5">
            {o.regions.map((reg) => {
              const c = o.cells.find((x) => x.segment === seg && x.region === reg);
              return (
                <div key={reg} className={`rounded-md px-2.5 py-1.5 ${c ? '' : 'hatch'}`} style={c ? { background: shade(c.avg_home_garden) } : { border: '1px solid var(--rule)' }}>
                  <dt className="text-[11px] text-2">{reg}</dt>
                  {c ? <dd><span className="mono font-medium">{fmt(c.customers)}</span> <span className="text-[11px] text-2">{money(c.avg_home_garden)} H&amp;G</span></dd>
                    : <dd className="text-[11.5px] font-semibold muted">below {MIN_GROUP}, merged</dd>}
                </div>
              );
            })}
          </dl>
        </div>
      ))}
    </div>
    <div className="hidden md:block overflow-x-auto relative">
      <table className="table min-w-[640px]">
        <thead><tr><th>Bank segment</th>{o.regions.map((r) => <th key={r} className="!text-right">{r}</th>)}</tr></thead>
        <tbody>
          {o.segments.map((seg) => (
            <tr key={seg}>
              <td className="font-semibold whitespace-nowrap" style={{ color: 'var(--bank)' }}>{seg}</td>
              {o.regions.map((reg) => {
                const c = o.cells.find((x) => x.segment === seg && x.region === reg);
                if (!c) return (
                  <td key={reg} className="hatch text-right" title={`Fewer than ${MIN_GROUP} shared customers: merged into the remainder`}>
                    <span className="text-[11.5px] font-semibold muted">below {MIN_GROUP}</span>
                  </td>
                );
                return (
                  <td key={reg} className="text-right" style={{ background: shade(c.avg_home_garden) }}>
                    <div className="mono font-medium">{fmt(c.customers)}</div>
                    <div className="text-[11px] text-2">{money(c.avg_home_garden)} H&amp;G</div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

function Probes() {
  const [kind, setKind] = useState<ProbeKind>();
  const [res, setRes] = useState<Record<string, Probe | string>>({});
  const run = async (k: ProbeKind) => {
    setKind(k);
    try { const r = await data.probe(k); setRes((p) => ({ ...p, [k]: r })); }
    catch (e) { setRes((p) => ({ ...p, [k]: String(e instanceof Error ? e.message : e) })); }
    setKind(undefined);
  };
  return (
    <section className="card card-pad mt-4" aria-labelledby="probe-title">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <h2 id="probe-title" className="h2">Try a query the room should stop</h2>
        <Powered>Enforced by Snowflake at query compile time</Powered>
      </div>
      <p className="text-[13px] text-2 mb-4">Each runs as the bank against the partner&apos;s views. Nothing in the app filters the result; what you see is what Snowflake returns.</p>
      <div className="grid lg:grid-cols-3 gap-3">
        {(Object.keys(PROBES) as ProbeKind[]).map((k) => {
          const p = PROBES[k];
          const r = res[k];
          return (
            <div key={k} className="rounded-lg p-3.5 flex flex-col min-w-0" style={{ background: 'var(--sheet-2)' }}>
              <div className="font-semibold text-[13.5px]">{p.title}</div>
              <p className="text-[12.5px] text-2 mt-0.5">{p.intent}</p>
              <pre className="sql mt-2 !bg-[var(--sheet)] relative">{p.sql}</pre>
              <div className="mt-3">
                {kind === k ? <Reasoning kind="probe" title="Sending to Snowflake" steps={['Compiling the query as PDCR_BANK_ROLE', 'Checking projection and aggregation policies', 'Returning what the policies allow']} />
                  : !r ? <button className="btn btn-sm btn-bank" onClick={() => run(k)} disabled={!!kind}><Play className="w-3.5 h-3.5" aria-hidden />Run as the bank</button>
                  : typeof r === 'string' ? <ErrorBox error={r} />
                  : (
                    <div className="fade-up" role="status">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        {r.blocked ? <span className="pill pill-block"><Ban className="w-3 h-3" aria-hidden />Refused</span> : <span className="pill pill-plain"><CheckCircle2 className="w-3 h-3" aria-hidden />Merged</span>}
                        <SourceTag source={r.source} ms={r.source === 'live' ? r.latencyMs : undefined} />
                      </div>
                      <p className="text-[12.5px] mono break-words" style={{ color: r.blocked ? 'var(--block)' : 'var(--ink-2)' }}>{r.message}</p>
                      {!r.blocked && r.rows.length > 0 && (
                        <div className="overflow-x-auto relative mt-2"><table className="table text-[12px]"><thead><tr>{Object.keys(r.rows[0]).map((c) => <th key={c}>{c}</th>)}</tr></thead>
                          <tbody>{r.rows.map((row, i) => <tr key={i}>{Object.values(row).map((v, j) => <td key={j} className="mono">{v === null ? <span className="muted">NULL</span> : typeof v === 'number' ? (Number.isInteger(v) ? fmt(v) : v.toFixed(2)) : v}</td>)}</tr>)}</tbody></table></div>
                      )}
                    </div>
                  )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function OverlapPage() {
  const { data: o, error } = useAsync(() => data.overlap(), []);
  const segs = o ? bySegment(o) : [];
  const story = segs.length ? [...segs].sort((a, b) => b.avgHg - a.avgHg)[0] : undefined;
  const everyday = segs.find((s) => s.segment === 'Everyday');
  const cellsHidden = o ? o.segments.length * o.regions.length - o.cells.length : 0;

  return (
    <>
      <PageHead step={2} title="Who do we share?"
        lead="Shared customers by the bank's segment and region, with the bank's six-month home and garden spend. The bank never sees which partner customers matched; it sees groups."
        right={o && <SourceTag source={o.source} ms={o.latencyMs} />} />
      {error && <ErrorBox error={error} />}
      {!o && !error && <Reasoning kind="overlap" steps={STEPS} />}
      {o && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Bank cardholders" value={fmt(o.bankCardholders)} tone="bank" note="Counted by the bank" />
            <Kpi label="Partner customers" value={fmt(o.partnerCustomers)} tone="partner" note="Counted by the partner" />
            <Kpi label="Shared customers" value={fmt(o.overlap)} note="Joined on the hashed match key" />
            <Kpi label="Of partner customers" value={`${((o.overlap / o.partnerCustomers) * 100).toFixed(1)}%`} note="also hold an Orlenby card" />
          </div>

          {story && everyday && (
            <div className="card card-pad mt-4 flex gap-3 items-start" style={{ borderColor: 'color-mix(in srgb, var(--partner) 45%, transparent)' }}>
              <Sparkles className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--partner)' }} aria-hidden />
              <div className="text-[13.5px]">
                <b>{story.segment}</b> is {story.shareOfOverlap.toFixed(1)}% of shared customers but {story.shareOfHomeGarden.toFixed(1)}% of their home and garden spend:
                {' '}{money(story.avgHg)} each over six months, against {money(everyday.avgHg)} for Everyday cardholders. <span className="muted">On this synthetic data set.</span>
              </div>
            </div>
          )}

          <div className="grid 2xl:grid-cols-[1.35fr_1fr] gap-4 mt-4">
            <section className="card card-pad">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="h2">Shared customers by segment and region</h2>
                <Powered>Aggregation policy · min group {MIN_GROUP}</Powered>
              </div>
              <Grid o={o} />
              {o.remainder && (
                <div className="hatch rounded-lg px-3 py-2.5 mt-3 text-[12.5px]">
                  <b>{cellsHidden} groups below {MIN_GROUP}</b> were merged by Snowflake into one remainder row: {fmt(o.remainder.customers)} customers, no segment or region attached.
                </div>
              )}
              <div className="mt-3"><WhatRan sql={o.sql} /></div>
            </section>
            <section className="card card-pad">
              <h2 className="h2 mb-1">Share of customers vs share of spend</h2>
              <p className="text-[12.5px] muted mb-2">Home and garden spend on the bank&apos;s cards, by segment (groups that passed the policy)</p>
              <div className="h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={segs} margin={{ left: -12, right: 8, top: 8 }}>
                    <CartesianGrid vertical={false} stroke="var(--rule)" />
                    <XAxis dataKey="segment" tick={{ fontSize: 11, fill: 'var(--muted)' }} interval={0} tickFormatter={(s: string) => s.replace(' business', ' biz')} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} unit="%" />
                    <Tooltip formatter={(v) => `${Number(v).toFixed(1)}%`} contentStyle={{ background: 'var(--sheet)', border: '1px solid var(--rule)', borderRadius: 8, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar isAnimationActive={false} dataKey="shareOfOverlap" name="Share of shared customers" fill="var(--bank)" radius={[3, 3, 0, 0]} />
                    <Bar isAnimationActive={false} dataKey="shareOfHomeGarden" name="Share of home & garden spend" fill="var(--partner)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
          <Probes />
        </>
      )}
    </>
  );
}
