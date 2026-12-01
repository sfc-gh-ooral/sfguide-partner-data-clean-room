// Live mode: every screen queries Snowflake. Analyses run as the bank role, so the partner's
// aggregation and projection policies decide what comes back; party actions run as that party's
// role through the room's stored procedures. All inputs are bind variables or allow-listed.
import type { CleanRoomData } from './cleanroom-data';
import { checkFigures, factPack, MODEL, prompt } from './explain';
import { buildGroups, liftOf } from './lift';
import { ADMIN_ROLE, BANK_ROLE, execAs, PARTNER_ROLE, queryAs } from './snowflake';
import { liftOverallSql, liftSql, OVERLAP_SQL, OVERLAP_TOTAL_SQL, PROBES, REGIONS, SEGMENTS } from './templates';
import type { Activation, AuditEvent, Campaign, Lift, LiftArmRow, LiftBy, OverlapCell, Party, PolicyRef, RegistryRow, SegmentRequest } from './types';

type Row = Record<string, unknown>;
const live = { source: 'live' as const };
const roleOf = (p: Party) => (p === 'PARTNER' ? PARTNER_ROLE : BANK_ROLE);
// Procedure prefix from a fixed allow-list: each party's procedures are granted only to its own role.
const procOf = (p: Party) => (p === 'PARTNER' ? 'PARTNER' : 'BANK');
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const str = (v: unknown) => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 19).replace('T', ' ') : String(v));
const lower = <T>(r: Row) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toLowerCase(), v instanceof Date ? str(v) : v])) as T;
const timed = async <T>(fn: () => Promise<T>) => { const t = Date.now(); const v = await fn(); return { v, ms: Date.now() - t }; };
const ORDER = [...SEGMENTS, ...REGIONS];
const orderOf = (g: string) => { const [a, b] = g.split(' · '); return ORDER.indexOf(a) * 10 + (b ? ORDER.indexOf(b) : 0); };
const BY = new Set<LiftBy>(['region', 'segment', 'segment_region']);

async function campaigns(): Promise<Campaign[]> {
  const rows = await queryAs<Row>(BANK_ROLE, 'SELECT campaign_id, campaign_name, start_date, end_date, channel FROM PARTNER.PARTNER_CAMPAIGNS ORDER BY position');
  return rows.map((r) => {
    const c = lower<Campaign>(r);
    return { ...c, start_date: String(c.start_date).slice(0, 10), end_date: String(c.end_date).slice(0, 10) };
  });
}

async function lift(campaignId: string, by: LiftBy): Promise<Lift> {
  if (!BY.has(by)) throw new Error('Unknown breakdown');
  const all = await campaigns();
  const campaign = all.find((c) => c.campaign_id === campaignId);
  if (!campaign) throw new Error('Unknown campaign');
  const sql = liftSql(by);
  const { v: [rows, overallRows], ms } = await timed(() => Promise.all([queryAs<Row>(BANK_ROLE, sql, [campaignId]), queryAs<Row>(BANK_ROLE, liftOverallSql, [campaignId])]));
  const arm = (r: Row): LiftArmRow => ({ group: (r.GRP as string) ?? null, arm: (r.ARM as LiftArmRow['arm']) ?? null, customers: num(r.CUSTOMERS),
    avg_during: num(r.AVG_DURING), sd_during: num(r.SD_DURING), avg_pre: num(r.AVG_PRE) });
  const { groups, suppressed } = buildGroups(rows.map(arm), orderOf);
  const o = overallRows.map(arm);
  const e = o.find((r) => r.arm === 'exposed'), c = o.find((r) => r.arm === 'control');
  if (!e || !c) throw new Error('Overall lift needs both arms');
  return { ...live, latencyMs: ms, sql, campaign, campaigns: all, by, groups, suppressed, overall: liftOf('All shared customers', e, c) };
}

export const liveData: CleanRoomData = {
  async setup() {
    const { v: [reg, pol, bank, partner], ms } = await timed(() => Promise.all([
      queryAs<Row>(BANK_ROLE, 'SELECT * FROM ROOM.REGISTRY ORDER BY position'),
      queryAs<Row>(BANK_ROLE, 'CALL ROOM.POLICY_INVENTORY()'),
      queryAs<Row>(BANK_ROLE, 'SELECT COUNT(*) AS n FROM BANK.CARDHOLDERS'),
      queryAs<Row>(PARTNER_ROLE, 'SELECT COUNT(*) AS n FROM PARTNER.PARTNER_CUSTOMERS'),
    ]));
    return { ...live, latencyMs: ms, registry: reg.map((r) => lower<RegistryRow>(r)), policies: pol.map((r) => lower<PolicyRef>(r)),
      parties: [
        { party: 'BANK', name: 'Orlenby Bank', role: BANK_ROLE, rows: num(bank[0].N), label: 'cardholders (counted by the bank, as the bank)' },
        { party: 'PARTNER', name: 'Quillmere Home', role: PARTNER_ROLE, rows: num(partner[0].N), label: 'customers (counted by the partner, as the partner)' },
      ] };
  },

  async overlap() {
    const { v: [rows, total, bank, partner], ms } = await timed(() => Promise.all([
      queryAs<Row>(BANK_ROLE, OVERLAP_SQL), queryAs<Row>(BANK_ROLE, OVERLAP_TOTAL_SQL),
      queryAs<Row>(BANK_ROLE, 'SELECT COUNT(*) AS n FROM BANK.CARDHOLDERS'),
      queryAs<Row>(PARTNER_ROLE, 'SELECT COUNT(*) AS n FROM PARTNER.PARTNER_CUSTOMERS'),
    ]));
    const all = rows.map((r) => ({ segment: r.SEGMENT as string | null, region: r.REGION as string | null, customers: num(r.CUSTOMERS),
      avg_home_garden: num(r.AVG_HOME_GARDEN), avg_total: num(r.AVG_TOTAL) }));
    const rem = all.find((r) => r.segment === null && r.region === null);
    const cells = all.filter((r) => r !== rem) as OverlapCell[];
    cells.sort((a, b) => SEGMENTS.indexOf(a.segment) - SEGMENTS.indexOf(b.segment) || REGIONS.indexOf(a.region) - REGIONS.indexOf(b.region));
    return { ...live, latencyMs: ms, sql: OVERLAP_SQL, bankCardholders: num(bank[0].N), partnerCustomers: num(partner[0].N), overlap: num(total[0].CUSTOMERS),
      cells, remainder: rem ? { customers: rem.customers, avg_home_garden: rem.avg_home_garden, avg_total: rem.avg_total } : null, segments: SEGMENTS, regions: REGIONS };
  },

  async probe(kind) {
    const p = PROBES[kind];
    if (!p) throw new Error('Unknown probe');
    const t = Date.now();
    try {
      const rows = await queryAs<Row>(BANK_ROLE, p.sql);
      const out = rows.map((r) => lower<Record<string, string | number | null>>(r));
      const merged = out.length > 0 && out.every((r) => r.region === null);
      return { ...live, kind, sql: p.sql, latencyMs: Date.now() - t, blocked: false, rows: out,
        message: merged ? 'Every group was below 50, so Snowflake merged them into one remainder group with no region.' : `${out.length} rows returned` };
    } catch (e) {
      // Only a policy rejection counts as "blocked"; anything else is a real error.
      const msg = String(e instanceof Error ? e.message : e);
      if (!/aggregation policy|projection policy/i.test(msg)) throw e;
      return { ...live, kind, sql: p.sql, latencyMs: Date.now() - t, blocked: true, rows: [], message: msg };
    }
  },

  lift,

  async explainLift(campaignId) {
    const t = Date.now();
    const [r, s] = await Promise.all([lift(campaignId, 'region'), lift(campaignId, 'segment')]);
    const facts = factPack(r, s);
    const rows = await queryAs<Row>(BANK_ROLE, 'SELECT AI_COMPLETE(?, ?) AS answer', [MODEL, prompt(facts)]);
    let text = String(rows[0]?.ANSWER ?? '');
    if (text.startsWith('"')) { try { text = JSON.parse(text); } catch { /* keep raw */ } }
    return { ...live, latencyMs: Date.now() - t, model: MODEL, text: text.trim(), figures: checkFigures(text, facts) };
  },

  async activation(): Promise<Activation> {
    const { v: [req, appr, audit, aud], ms } = await timed(() => Promise.all([
      queryAs<Row>(BANK_ROLE, 'SELECT * FROM ROOM.SEGMENT_REQUESTS ORDER BY position'),
      queryAs<Row>(BANK_ROLE, 'SELECT * FROM ROOM.APPROVALS ORDER BY decided_at'),
      queryAs<Row>(BANK_ROLE, 'SELECT event_id, logged_at, party, action, detail FROM ROOM.AUDIT_LOG ORDER BY logged_at DESC, event_id DESC LIMIT 60'),
      // Run as the partner: only the partner can read its activation audience.
      queryAs<Row>(PARTNER_ROLE, 'SELECT request_id, COUNT(*) AS customers FROM PARTNER.ACTIVATION_AUDIENCE GROUP BY request_id ORDER BY request_id'),
    ]));
    const approvals = appr.map((r) => lower<SegmentRequest['approvals'][number] & { request_id: string }>(r));
    return { ...live, latencyMs: ms,
      requests: req.map((r) => { const q = lower<SegmentRequest>(r); return { ...q, audience_count: q.audience_count === null ? null : num(q.audience_count), approvals: approvals.filter((a) => a.request_id === q.request_id) }; }),
      audit: audit.map((r) => ({ ...lower<AuditEvent>(r), event_id: num(r.EVENT_ID) })),
      partnerAudience: aud.map((r) => ({ request_id: String(r.REQUEST_ID), customers: num(r.CUSTOMERS) })) };
  },

  async requestSegment(party, name, segment, region, purpose) {
    if (!SEGMENTS.includes(segment) || (region !== null && !REGIONS.includes(region))) throw new Error('Unknown segment or region');
    const t = Date.now();
    const r = await queryAs<Row>(roleOf(party), `CALL ROOM.${procOf(party)}_REQUEST_SEGMENT(?, ?, ?, ?)`, [String(name).slice(0, 80), segment, region, String(purpose).slice(0, 160)]);
    return { ...live, latencyMs: Date.now() - t, message: String(Object.values(r[0] ?? {})[0]) };
  },
  async decide(party, requestId, decision) {
    const t = Date.now();
    const r = await queryAs<Row>(roleOf(party), `CALL ROOM.${procOf(party)}_DECIDE_SEGMENT(?, ?)`, [requestId, decision]);
    return { ...live, latencyMs: Date.now() - t, message: String(Object.values(r[0] ?? {})[0]) };
  },
  async exportSegment(party, requestId) {
    const t = Date.now();
    const r = await queryAs<Row>(roleOf(party), 'CALL ROOM.EXPORT_SEGMENT(?)', [requestId]);
    return { ...live, latencyMs: Date.now() - t, message: String(Object.values(r[0] ?? {})[0]) };
  },
  async reset() {
    const t = Date.now();
    await execAs(ADMIN_ROLE, 'CALL ROOM.RESET_EXAMPLE()');
    return { ...live, latencyMs: Date.now() - t, message: 'Example reset to the seeded requests' };
  },
};
