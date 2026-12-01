'use client';

// Step 1, Setup: each party's registered view, the columns it allows and withholds, and the
// policies Snowflake reports on it (read live from POLICY_REFERENCES through ROOM.POLICY_INVENTORY).
import Link from 'next/link';
import { ArrowRight, Ban, EyeOff, KeyRound, Share2, ShieldCheck } from 'lucide-react';
import { useAsync } from '@/components/useAsync';
import { ErrorBox, fmt, PageHead, Powered, Skeleton, SourceTag } from '@/components/ui';
import { data } from '@/lib/client';
import type { Party, RegistryRow, Setup } from '@/lib/types';

const TONE: Record<Party, { color: string; soft: string; pill: string }> = {
  BANK: { color: 'var(--bank)', soft: 'var(--bank-soft)', pill: 'pill-bank' },
  PARTNER: { color: 'var(--partner)', soft: 'var(--partner-soft)', pill: 'pill-partner' },
};

function ObjectCard({ r, s }: { r: RegistryRow; s: Setup }) {
  const t = TONE[r.party];
  const mine = s.policies.filter((p) => p.object_name === r.object_name);
  const pols = mine.filter((p) => p.policy_kind !== 'SHARE');
  const shares = mine.filter((p) => p.policy_kind === 'SHARE').map((p) => p.policy_name);
  return (
    <div className="rounded-lg p-3.5" style={{ background: 'var(--sheet)', border: '1px solid var(--rule)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="mono text-[13px] font-medium break-all" style={{ color: t.color }}>{r.object_name}</span>
        <span className="text-[11.5px] muted">{r.row_grain}</span>
      </div>
      <p className="text-[13px] text-2 mt-1">{r.purpose}</p>
      <dl className="mt-3 grid gap-2 text-[12.5px]">
        <div className="flex gap-2"><dt className="shrink-0 w-5"><KeyRound className="w-4 h-4" style={{ color: t.color }} aria-label="Join key" /></dt>
          <dd><b>Join key:</b> <span className="mono">{r.join_key}</span> <span className="muted">· join only, never selected</span></dd></div>
        <div className="flex gap-2"><dt className="shrink-0 w-5"><ShieldCheck className="w-4 h-4" style={{ color: 'var(--lift)' }} aria-label="Allowed" /></dt>
          <dd><b>Allowed in aggregates:</b> <span className="mono">{r.allowed_columns}</span></dd></div>
        <div className="flex gap-2"><dt className="shrink-0 w-5"><EyeOff className="w-4 h-4" style={{ color: 'var(--block)' }} aria-label="Withheld" /></dt>
          <dd><b>Withheld (not in the view):</b> <span className="mono">{r.withheld_columns}</span></dd></div>
      </dl>
      <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--rule)' }}>
        <div className="eyebrow mb-1.5">Policies Snowflake reports on this view</div>
        <ul className="flex flex-wrap gap-1.5">
          {pols.map((p) => (
            <li key={p.policy_kind + p.policy_name} className="pill pill-plain">
              <span className="mono">{p.policy_name}</span>
              <span className="muted font-normal">{p.policy_kind === 'AGGREGATION_POLICY' ? `aggregation · min ${r.min_group_size}` : `projection · ${p.column_name?.toLowerCase()}`}</span>
            </li>
          ))}
          {pols.length === 0 && <li className="pill pill-block">No policy found</li>}
        </ul>
        <div className="text-[12px] muted mt-2 inline-flex items-center gap-1.5"><Share2 className="w-3.5 h-3.5" aria-hidden />
          {shares.length > 0 ? <>Granted to share <span className="mono">{shares.join(', ')}</span> (SHOW GRANTS TO SHARE)</> : <span style={{ color: 'var(--block)' }}>Not granted to any share</span>}</div>
      </div>
    </div>
  );
}

export default function SetupPage() {
  const { data: s, error } = useAsync(() => data.setup(), []);
  return (
    <>
      <PageHead step={1} title="Two parties, one room"
        lead="Orlenby Bank and its co-brand partner Quillmere Home each register a view of their own customers. Policies on each view let the other side join on a hashed key and read groups of 50 or more, never a single customer."
        right={s && <SourceTag source={s.source} ms={s.latencyMs} />} />
      {error && <ErrorBox error={error} />}
      {!s && !error && <div className="grid md:grid-cols-2 gap-4"><Skeleton h={420} /><Skeleton h={420} /></div>}
      {s && (
        <>
          <div className="grid md:grid-cols-2 gap-4 items-start">
            {s.parties.map((p) => {
              const t = TONE[p.party];
              return (
                <section key={p.party} className="card overflow-hidden" aria-label={p.name}>
                  <div className="px-5 py-4" style={{ background: t.soft }}>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="h2" style={{ color: t.color }}>{p.name}</h2>
                      <span className={`pill ${t.pill}`}>{p.party === 'BANK' ? 'Card issuer' : 'Retail partner'}</span>
                    </div>
                    <div className="mono text-[28px] mt-2" style={{ color: t.color }}>{fmt(p.rows)}</div>
                    <div className="text-[12px] text-2">{p.label}</div>
                    <div className="text-[12px] mt-1"><span className="muted">Runs as role</span> <span className="mono">{p.role}</span></div>
                  </div>
                  <div className="p-4 space-y-3" style={{ background: 'var(--sheet-2)' }}>
                    {s.registry.filter((r) => r.party === p.party).map((r) => <ObjectCard key={r.object_name} r={r} s={s} />)}
                  </div>
                </section>
              );
            })}
          </div>

          <section className="card card-pad mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="h2">What the room allows</h2>
              <div className="flex flex-wrap gap-1.5"><Powered>Aggregation policies</Powered><Powered>Projection policies</Powered><Powered>Secure Data Sharing</Powered></div>
            </div>
            <div className="grid sm:grid-cols-3 gap-3 text-[13px]">
              <div className="rounded-lg p-3" style={{ background: 'var(--lift-soft)' }}>
                <div className="font-semibold" style={{ color: 'var(--lift)' }}>Allowed</div>
                <p className="text-2 mt-1">Join on the match key, then COUNT, SUM, AVG or STDDEV over groups of at least 50 customers.</p>
              </div>
              <div className="rounded-lg p-3" style={{ background: 'var(--sheet-2)' }}>
                <div className="font-semibold">Merged</div>
                <p className="text-2 mt-1">Groups below 50 fold into one remainder row with no labels, so a small segment never shows on its own.</p>
              </div>
              <div className="rounded-lg p-3" style={{ background: 'var(--block-soft)' }}>
                <div className="font-semibold inline-flex items-center gap-1.5" style={{ color: 'var(--block)' }}><Ban className="w-4 h-4" aria-hidden />Refused</div>
                <p className="text-2 mt-1">Selecting the match key, or reading rows without aggregating. Snowflake rejects the query at compile time.</p>
              </div>
            </div>
            <p className="text-[12.5px] muted mt-3">This example runs both parties in one account. Each party role holds exactly the grants the other party&apos;s share carries and reads those views in place; with two accounts, the same views would be mounted from the shares.</p>
            <Link href="/overlap" className="btn btn-room mt-4">See the overlap<ArrowRight className="w-4 h-4" aria-hidden /></Link>
          </section>
        </>
      )}
    </>
  );
}
