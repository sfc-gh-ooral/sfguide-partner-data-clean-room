'use client';

// Step 3, Lift: partner sales per shared customer during the campaign, exposed vs control, by a
// bank dimension. Runs as the bank; the partner's minimum group size applies to every arm.
import { useState } from 'react';
import { CheckCircle2, CircleAlert, Sparkles } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ErrorBar, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Reasoning } from '@/components/Reasoning';
import { useAsync } from '@/components/useAsync';
import { ErrorBox, fmt, Kpi, PageHead, Powered, SourceTag, WhatRan } from '@/components/ui';
import { data } from '@/lib/client';
import { money, pct } from '@/lib/lift';
import { MIN_GROUP } from '@/lib/templates';
import type { Explain, Lift, LiftBy } from '@/lib/types';

const BYS: { id: LiftBy; label: string }[] = [{ id: 'region', label: 'Region' }, { id: 'segment', label: 'Segment' }, { id: 'segment_region', label: 'Segment × region' }];
const CAMPAIGNS = [{ id: 'QH-C01', label: 'Spring Home Refresh' }, { id: 'QH-C02', label: 'Patio Season' }];

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="inline-flex rounded-lg p-0.5 gap-0.5 max-w-full overflow-x-auto" style={{ background: 'var(--sheet-2)' }} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
          className="h-8 px-3 rounded-md text-[12.5px] font-semibold whitespace-nowrap"
          style={value === o.id ? { background: 'var(--sheet)', boxShadow: '0 1px 2px rgb(0 0 0 / .08)' } : { color: 'var(--muted)' }}>{o.label}</button>
      ))}
    </div>
  );
}

function Chart({ l }: { l: Lift }) {
  const rows = l.groups.map((g) => ({ group: g.group, lift: +(g.lift * 100).toFixed(2), ci: +(g.ci * 100).toFixed(2), sig: g.significant }));
  return (
    <div style={{ height: Math.max(220, rows.length * 34 + 40) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 24, top: 4 }}>
          <CartesianGrid horizontal={false} stroke="var(--rule)" />
          <XAxis type="number" unit="%" tick={{ fontSize: 11, fill: 'var(--muted)' }} domain={['dataMin - 6', 'dataMax + 6']} tickFormatter={(v: number) => v.toFixed(0)} />
          <YAxis type="category" dataKey="group" width={l.by === 'segment_region' ? 150 : 104} tick={{ fontSize: 11.5, fill: 'var(--ink-2)' }} />
          <ReferenceLine x={0} stroke="var(--rule-strong)" />
          <Tooltip formatter={(v, _n, p) => [`${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(1)}% (±${p.payload.ci.toFixed(1)}%)`, 'Lift']}
            contentStyle={{ background: 'var(--sheet)', border: '1px solid var(--rule)', borderRadius: 8, fontSize: 12 }} />
          <Bar dataKey="lift" radius={[0, 3, 3, 0]} isAnimationActive={false}>
            {rows.map((r) => <Cell key={r.group} fill={r.sig ? 'var(--lift)' : 'var(--suppressed)'} />)}
            <ErrorBar dataKey="ci" width={6} stroke="var(--ink-2)" direction="x" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function ExplainPanel({ campaignId }: { campaignId: string }) {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ id: string; e?: Explain; err?: string }>();
  const run = async () => {
    setBusy(true);
    try { setRes({ id: campaignId, e: await data.explainLift(campaignId) }); } catch (err) { setRes({ id: campaignId, err: String(err instanceof Error ? err.message : err) }); }
    setBusy(false);
  };
  const r = res?.id === campaignId ? res : undefined;
  if (busy) return <Reasoning kind="explain" title="Explaining with Cortex" steps={['Re-running the region and segment lift templates', 'Building a fact pack from aggregates that passed the policies', 'Writing the summary with AI_COMPLETE', 'Checking every figure against the fact pack']} />;
  return (
    <section className="ai-sheet">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="h2 inline-flex items-center gap-2" style={{ color: 'var(--ai)' }}><Sparkles className="w-4 h-4" aria-hidden />What does this mean for both teams?</h2>
        {!r?.e && <button className="btn btn-sm" onClick={run}>Explain with Cortex AI</button>}
      </div>
      {!r && <p className="text-[12.5px] text-2 mt-1">AI_COMPLETE reads only the aggregated results on this screen, never customer rows.</p>}
      {r?.err && <div className="mt-2"><ErrorBox error={r.err} /></div>}
      {r?.e && (
        <div className="fade-up mt-2">
          <div className="flex flex-wrap gap-1.5 mb-2">
            {r.e.source === 'mock' ? <span className="pill pill-warn">Sample AI response</span> : <span className="pill pill-lift">Live · {(r.e.latencyMs / 1000).toFixed(1)} s</span>}
            <span className="pill pill-ai">AI_COMPLETE · {r.e.model}</span>
            {r.e.figures.every((f) => f.found)
              ? <span className="pill pill-lift"><CheckCircle2 className="w-3 h-3" aria-hidden />All {r.e.figures.length} figures match the results</span>
              : <span className="pill pill-block"><CircleAlert className="w-3 h-3" aria-hidden />{r.e.figures.filter((f) => !f.found).length} figures not in the results: {r.e.figures.filter((f) => !f.found).map((f) => f.figure).join(', ')}</span>}
          </div>
          <div className="text-[13.5px] leading-relaxed space-y-2">{r.e.text.split(/\n+/).filter(Boolean).map((p, i) => <p key={i}>{p.replace(/\*\*/g, '')}</p>)}</div>
        </div>
      )}
    </section>
  );
}

export default function LiftPage() {
  const [campaign, setCampaign] = useState('QH-C01');
  const [by, setBy] = useState<LiftBy>('region');
  const { data: l, error } = useAsync(() => data.lift(campaign, by), [campaign, by]);
  const best = l?.groups.filter((g) => g.significant).sort((a, b) => b.lift - a.lift)[0];

  return (
    <>
      <PageHead step={3} title="Did the campaign lift partner sales?"
        lead="Quillmere Home held back a control group from each campaign. The room compares average partner sales per shared customer, exposed vs control, by the bank's segment and region."
        right={l && <SourceTag source={l.source} ms={l.latencyMs} />} />
      <div className="flex flex-wrap gap-2 mb-4">
        <Seg label="Campaign" value={campaign} options={CAMPAIGNS} onChange={setCampaign} />
        <Seg label="Breakdown" value={by} options={BYS} onChange={setBy} />
      </div>
      {error && <ErrorBox error={error} />}
      {!l && !error && <Reasoning kind="lift" steps={['Joining BANK.SHARED_CARDHOLDERS_V to PARTNER.SHARED_CAMPAIGN_RESULTS_V', `Grouping by ${BYS.find((b) => b.id === by)?.label.toLowerCase()} and campaign arm`, `Applying PARTNER.MIN_GROUP_50 to each arm`, 'Computing lift and 95% intervals from the aggregates']} />}
      {l && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Overall lift" value={pct(l.overall.lift)} tone={l.overall.significant ? 'lift' : undefined} note={`±${(l.overall.ci * 100).toFixed(1)}% at 95%`} />
            <Kpi label="Exposed" value={fmt(l.overall.exposed.customers)} tone="partner" note={`${money(l.overall.exposed.avg_during)} per customer`} />
            <Kpi label="Control" value={fmt(l.overall.control.customers)} note={`${money(l.overall.control.avg_during)} per customer`} />
            <Kpi label="Strongest group" value={best ? pct(best.lift) : 'None'} tone={best ? 'lift' : undefined} note={best ? `${best.group}, significant` : 'No group beats its interval'} />
          </div>
          <div className="grid 2xl:grid-cols-[1.25fr_1fr] gap-4 mt-4">
            <section className="card card-pad">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <h2 className="h2">{l.campaign.campaign_name}: lift by {BYS.find((b) => b.id === by)?.label.toLowerCase()}</h2>
                <Powered>Aggregation policy on both arms</Powered>
              </div>
              <p className="text-[12px] muted mb-2">{l.campaign.start_date} to {l.campaign.end_date} · {l.campaign.channel} · green = beats its 95% interval</p>
              <Chart l={l} />
              {l.suppressed && (
                <div className="hatch rounded-lg px-3 py-2.5 mt-2 text-[12.5px]">
                  <b>Suppressed:</b> {fmt(l.suppressed.customers)} customers in arms below {MIN_GROUP}
                  {l.suppressed.groups.length > 0 && <> ({l.suppressed.groups.length} groups lost an arm: {l.suppressed.groups.join(', ')})</>}. Their lift can&apos;t be read on its own.
                </div>
              )}
              <div className="mt-3"><WhatRan sql={l.sql} /></div>
            </section>
            <section className="card card-pad min-w-0">
              <h2 className="h2 mb-2">Arms side by side</h2>
              {/* Phones: one row block per group so lift and both arms stay on screen. */}
              <ul className="md:hidden">
                {l.groups.map((g) => (
                  <li key={g.group} className="py-2.5 border-b last:border-0" style={{ borderColor: 'var(--rule)' }}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[13px] font-semibold min-w-0">{g.group}</span>
                      <span className="num font-semibold shrink-0" style={{ color: g.significant ? 'var(--lift)' : 'var(--muted)' }}>{pct(g.lift)}</span>
                    </div>
                    <dl className="grid grid-cols-3 gap-2 mt-1 text-[12px]">
                      <div><dt className="text-[11px] muted">Exposed</dt><dd className="mono">{money(g.exposed.avg_during)} <span className="muted">n {fmt(g.exposed.customers)}</span></dd></div>
                      <div><dt className="text-[11px] muted">Control</dt><dd className="mono">{money(g.control.avg_during)} <span className="muted">n {fmt(g.control.customers)}</span></dd></div>
                      <div><dt className="text-[11px] muted">Pre gap</dt><dd className="mono text-2">{pct(g.preGap)}</dd></div>
                    </dl>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block overflow-x-auto relative">
                <table className="table min-w-[440px]">
                  <thead><tr><th>Group</th><th className="!text-right">Exposed</th><th className="!text-right">Control</th><th className="!text-right">Lift</th><th className="!text-right" title="Exposed vs control before the campaign">Pre gap</th></tr></thead>
                  <tbody>
                    {l.groups.map((g) => (
                      <tr key={g.group}>
                        <td className="whitespace-nowrap">{g.group}</td>
                        <td className="num">{money(g.exposed.avg_during)}<div className="text-[11px] muted">n {fmt(g.exposed.customers)}</div></td>
                        <td className="num">{money(g.control.avg_during)}<div className="text-[11px] muted">n {fmt(g.control.customers)}</div></td>
                        <td className="num font-semibold" style={{ color: g.significant ? 'var(--lift)' : 'var(--muted)' }}>{pct(g.lift)}</td>
                        <td className="num text-2">{pct(g.preGap)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[12px] muted mt-2">Pre gap compares the arms in the six weeks before launch; near zero means the holdout was a fair comparison.</p>
            </section>
          </div>
          <div className="mt-4"><ExplainPanel campaignId={campaign} /></div>
        </>
      )}
    </>
  );
}
