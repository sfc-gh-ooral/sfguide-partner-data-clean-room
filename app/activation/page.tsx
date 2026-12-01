'use client';

// Step 4, Activation: a segment leaves the room only after both parties approve it. Export runs in
// ROOM.EXPORT_SEGMENT, which writes the partner's own customer ids where only the partner can read
// them, refuses audiences under the minimum size, and logs every step.
import { useState } from 'react';
import { Ban, Check, Clock, Lock, RotateCcw, Send, X } from 'lucide-react';
import { Reasoning } from '@/components/Reasoning';
import { useAsync } from '@/components/useAsync';
import { ErrorBox, fmt, PageHead, PARTY_NAME, partyTone, Powered, Skeleton, SourceTag } from '@/components/ui';
import { data } from '@/lib/client';
import { MIN_GROUP, REGIONS, SEGMENTS } from '@/lib/templates';
import type { ActionResult, Party, SegmentRequest } from '@/lib/types';

const STATUS: Record<string, string> = { Exported: 'pill-lift', Approved: 'pill-bank', 'Awaiting approval': 'pill-warn', Blocked: 'pill-block', Rejected: 'pill-block' };

function Stamp({ r, party }: { r: SegmentRequest; party: Party }) {
  const a = r.approvals.find((x) => x.party === party);
  const color = party === 'BANK' ? 'var(--bank)' : 'var(--partner)';
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className={`w-7 h-7 shrink-0 rounded-full inline-flex items-center justify-center ${a ? 'stamp' : ''}`}
        style={a ? { background: a.decision === 'Approved' ? color : 'var(--block)', color: 'var(--sheet)' } : { border: `1.5px dashed ${color}`, color }}>
        {a ? (a.decision === 'Approved' ? <Check className="w-4 h-4" aria-hidden /> : <X className="w-4 h-4" aria-hidden />) : <Clock className="w-3.5 h-3.5" aria-hidden />}
      </span>
      <span className="text-[12px] leading-tight min-w-0">
        <span className="block font-semibold" style={{ color }}>{PARTY_NAME[party]}</span>
        <span className="block muted truncate">{a ? `${a.decision} ${a.decided_at.slice(0, 16)}` : 'Waiting'}</span>
      </span>
    </div>
  );
}

export default function ActivationPage() {
  const [actor, setActor] = useState<Party>('BANK');
  const [rev, setRev] = useState(0);
  const [busy, setBusy] = useState<string>();
  const [last, setLast] = useState<ActionResult & { what: string }>();
  const [err, setErr] = useState<string>();
  const [form, setForm] = useState({ segment: 'Small business', region: 'West', purpose: 'Co-brand card spring offer' });
  const { data: a, error } = useAsync(() => data.activation(), [rev], true);

  const act = async (what: string, fn: () => Promise<ActionResult>) => {
    setBusy(what); setErr(undefined);
    try { const r = await fn(); setLast({ ...r, what }); setRev((v) => v + 1); }
    catch (e) { setErr(String(e instanceof Error ? e.message : e)); }
    setBusy(undefined);
  };
  const aud = (id: string) => a?.partnerAudience.find((x) => x.request_id === id)?.customers;

  return (
    <>
      <PageHead step={4} title="Approve and export a segment"
        lead="Either party can request a segment. It leaves the room only when both approve, only if it has at least 50 people, and only as the partner's own customer ids, delivered to the partner. The bank gets a count."
        right={a && <SourceTag source={a.source} ms={a.latencyMs} />} />

      <div className="card card-pad mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="eyebrow">Acting as</span>
          <div className="inline-flex rounded-lg p-0.5 gap-0.5" style={{ background: 'var(--sheet-2)' }} role="radiogroup" aria-label="Acting as">
            {(['BANK', 'PARTNER'] as Party[]).map((p) => (
              <button key={p} role="radio" aria-checked={actor === p} onClick={() => setActor(p)} className="h-8 px-3 rounded-md text-[12.5px] font-semibold"
                style={actor === p ? { background: p === 'BANK' ? 'var(--bank)' : 'var(--partner)', color: 'var(--sheet)' } : { color: 'var(--muted)' }}>{PARTY_NAME[p]}</button>
            ))}
          </div>
          <span className="text-[12px] muted">Live mode runs each action as <span className="mono">{actor === 'BANK' ? 'PDCR_BANK_ROLE' : 'PDCR_PARTNER_ROLE'}</span></span>
        </div>
        <div className="flex flex-wrap gap-1.5"><Powered>Stored procedures (owner&apos;s rights export)</Powered><Powered>Audit log table</Powered></div>
      </div>

      {busy && <div className="mb-4"><Reasoning kind="action" title={busy} steps={['Calling the room procedure as the acting party', 'Checking both approvals and the minimum group size', 'Writing the result and the audit entry']} /></div>}
      {last && !busy && (
        <div className="card card-pad mb-4 fade-up flex flex-wrap items-center gap-2 text-[13px]" role="status">
          {last.message.startsWith('Blocked') || last.message.startsWith('Not') ? <Ban className="w-4 h-4" style={{ color: 'var(--block)' }} aria-hidden /> : <Check className="w-4 h-4" style={{ color: 'var(--lift)' }} aria-hidden />}
          <b>{last.what}:</b> <span>{last.message}</span>
          <SourceTag source={last.source} ms={last.source === 'live' ? last.latencyMs : undefined} />
        </div>
      )}
      {(error || err) && <div className="mb-4"><ErrorBox error={(err ?? error)!} /></div>}
      {!a && !error && <Skeleton h={360} />}

      {a && (
        <div className="grid xl:grid-cols-[1.4fr_1fr] gap-4">
          <div className="space-y-3 min-w-0">
            {a.requests.map((r) => {
              const mine = r.approvals.find((x) => x.party === actor);
              const count = aud(r.request_id);
              return (
                <article key={r.request_id} className="card card-pad">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="mono text-[12px] muted">{r.request_id}</span>
                        <h2 className="h2">{r.segment_name}</h2>
                      </div>
                      <div className="text-[12.5px] text-2 mt-0.5">{r.purpose} · <span className={`pill ${partyTone(r.requested_by)} !py-0`}>requested by {PARTY_NAME[r.requested_by]}</span></div>
                      <div className="text-[12px] muted mt-1 mono">segment = {r.segment_filter}{r.region_filter ? ` · region = ${r.region_filter}` : ' · all regions'}</div>
                    </div>
                    <span className={`pill ${STATUS[r.status] ?? 'pill-plain'}`}>{r.status}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 mt-3"><Stamp r={r} party="BANK" /><Stamp r={r} party="PARTNER" /></div>
                  {r.status === 'Exported' && (
                    <div className="grid sm:grid-cols-2 gap-2 mt-3 text-[12.5px]">
                      <div className="rounded-lg px-3 py-2" style={{ background: 'var(--bank-soft)' }}><b style={{ color: 'var(--bank)' }}>Bank sees:</b> {fmt(r.audience_count ?? 0)} customers exported</div>
                      <div className="rounded-lg px-3 py-2" style={{ background: 'var(--partner-soft)' }}><b style={{ color: 'var(--partner)' }}>Partner receives:</b> {count !== undefined ? `${fmt(count)} own customer ids` : '—'} in <span className="mono">PARTNER.ACTIVATION_AUDIENCE</span></div>
                    </div>
                  )}
                  {r.status === 'Blocked' && <div className="rounded-lg px-3 py-2 mt-3 text-[12.5px] hatch"><b>Blocked:</b> the audience is below the minimum group size of {MIN_GROUP}, so nothing left the room.</div>}
                  <div className="flex flex-wrap gap-2 mt-3">
                    {r.status === 'Awaiting approval' && !mine && (
                      <>
                        <button className={`btn btn-sm ${actor === 'BANK' ? 'btn-bank' : 'btn-partner'}`} disabled={!!busy} onClick={() => act(`${PARTY_NAME[actor]} approves ${r.request_id}`, () => data.decide(actor, r.request_id, 'Approved'))}><Check className="w-3.5 h-3.5" aria-hidden />Approve as {PARTY_NAME[actor]}</button>
                        <button className="btn btn-sm" disabled={!!busy} onClick={() => act(`${PARTY_NAME[actor]} rejects ${r.request_id}`, () => data.decide(actor, r.request_id, 'Rejected'))}><X className="w-3.5 h-3.5" aria-hidden />Reject</button>
                      </>
                    )}
                    {r.status === 'Awaiting approval' && mine && <span className="text-[12px] muted">{PARTY_NAME[actor]} has decided. Switch &ldquo;Acting as&rdquo; to the other party.</span>}
                    {r.status === 'Approved' && <button className="btn btn-sm btn-room" disabled={!!busy} onClick={() => act(`Export ${r.request_id}`, () => data.exportSegment(actor, r.request_id))}><Send className="w-3.5 h-3.5" aria-hidden />Export to activation</button>}
                  </div>
                </article>
              );
            })}

            <form className="card card-pad" onSubmit={(e) => { e.preventDefault(); act(`${PARTY_NAME[actor]} requests a segment`, () => data.requestSegment(actor, `${form.segment} overlap${form.region ? `, ${form.region}` : ''}`, form.segment, form.region || null, form.purpose)); }}>
              <h2 className="h2 mb-2">Request a new segment as {PARTY_NAME[actor]}</h2>
              <div className="grid sm:grid-cols-3 gap-2">
                <label className="text-[12px] font-semibold">Bank segment
                  <select className="mt-1 w-full h-9 rounded-lg px-2 border text-[13px] font-normal" style={{ borderColor: 'var(--rule-strong)', background: 'var(--sheet)' }} value={form.segment} onChange={(e) => setForm({ ...form, segment: e.target.value })}>
                    {SEGMENTS.map((s) => <option key={s}>{s}</option>)}
                  </select></label>
                <label className="text-[12px] font-semibold">Region
                  <select className="mt-1 w-full h-9 rounded-lg px-2 border text-[13px] font-normal" style={{ borderColor: 'var(--rule-strong)', background: 'var(--sheet)' }} value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })}>
                    <option value="">All regions</option>{REGIONS.map((s) => <option key={s}>{s}</option>)}
                  </select></label>
                <label className="text-[12px] font-semibold">Purpose
                  <input className="mt-1 w-full h-9 rounded-lg px-2 border text-[13px] font-normal" style={{ borderColor: 'var(--rule-strong)', background: 'var(--sheet)' }} maxLength={160} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} /></label>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <button type="submit" className={`btn btn-sm ${actor === 'BANK' ? 'btn-bank' : 'btn-partner'}`} disabled={!!busy}>Submit request</button>
                <span className="text-[12px] muted">Segments are fixed fields, never free SQL. Your approval is recorded with the request.</span>
              </div>
            </form>
          </div>

          <div className="space-y-4 min-w-0">
            <section className="card card-pad" style={{ borderColor: 'color-mix(in srgb, var(--partner) 40%, transparent)' }}>
              <h2 className="h2 inline-flex items-center gap-2" style={{ color: 'var(--partner)' }}><Lock className="w-4 h-4" aria-hidden />Partner activation audience</h2>
              <p className="text-[12.5px] text-2 mt-1">Read as <span className="mono">PDCR_PARTNER_ROLE</span>. The bank role has no grant on this table.</p>
              {a.partnerAudience.length === 0 ? <p className="text-[13px] muted mt-2">No segments exported yet.</p> : (
                <ul className="mt-2 space-y-1.5">{a.partnerAudience.map((x) => <li key={x.request_id} className="flex justify-between text-[13px]"><span className="mono">{x.request_id}</span><span className="mono">{fmt(x.customers)} customer ids</span></li>)}</ul>
              )}
            </section>
            <section className="card card-pad">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h2 className="h2">Audit log</h2>
                <button className="btn btn-sm" disabled={!!busy} onClick={() => act('Reset the example', () => data.reset())}><RotateCcw className="w-3.5 h-3.5" aria-hidden />Reset</button>
              </div>
              <ol className="space-y-0 max-h-[520px] overflow-y-auto relative">
                {a.audit.map((e) => (
                  <li key={e.event_id} className="py-2 border-b text-[12.5px] last:border-0" style={{ borderColor: 'var(--rule)' }}>
                    <div className="flex flex-wrap items-center gap-1.5"><span className={`pill ${partyTone(e.party)} !py-0`}>{PARTY_NAME[e.party] ?? e.party}</span><b>{e.action}</b><span className="mono muted ml-auto">{e.logged_at.slice(0, 16)}</span></div>
                    <div className="text-2 mt-0.5 break-words">{e.detail}</div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
