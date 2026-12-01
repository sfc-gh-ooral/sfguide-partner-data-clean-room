// Sample mode: lib/sample/data.json, captured from a live run of sql/setup.sql (scripts/capture-sample.mjs).
// Query results, blocked-query errors and the AI explanation are the ones Snowflake returned in that run;
// AI text is labeled "Sample AI response" on screen. Activation actions follow the same rules as the room's
// stored procedures and are kept in memory for the session.
import raw from './sample/data.json';
import type { CleanRoomData } from './cleanroom-data';
import { MIN_GROUP, REGIONS, SEGMENTS } from './templates';
import { SAMPLE_DELAY_MS, jitter } from './sample-timing';
import type { Activation, AuditEvent, Explain, Lift, Overlap, Party, Probe, ProbeKind, SegmentRequest, Setup } from './types';

interface Sample {
  setup: Setup; overlap: Overlap; probes: Record<ProbeKind, Probe>;
  lift: Record<string, Lift>; explain: Record<string, Explain>;
  activation: Activation; exportCounts: Record<string, number>;
}
const S = raw as unknown as Sample;
const mock = { source: 'mock' as const };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ROLE: Record<Party, string> = { BANK: 'PDCR_BANK_ROLE', PARTNER: 'PDCR_PARTNER_ROLE' };
// The business clock is frozen at 30 June 2026, like ROOM.BIZ_NOW() in Live mode.
const now = () => `2026-06-30 ${new Date().toTimeString().slice(0, 8)}`;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

let state = clone(S.activation);
const log = (party: string, action: string, detail: string) => {
  const id = Math.max(0, ...state.audit.map((a) => a.event_id)) + 1;
  state.audit.unshift({ event_id: id, logged_at: now(), party, action, detail } as AuditEvent);
};
const find = (id: string) => state.requests.find((r) => r.request_id === id);
const result = async (message: string) => { const ms = jitter(SAMPLE_DELAY_MS.action); await wait(ms); return { ...mock, message, latencyMs: ms }; };

export const mockData: CleanRoomData = {
  async setup() { await wait(500); return { ...S.setup, ...mock }; },
  async overlap() { await wait(jitter(SAMPLE_DELAY_MS.overlap)); return { ...S.overlap, ...mock }; },
  async probe(kind) {
    await wait(jitter(SAMPLE_DELAY_MS.probe));
    const p = S.probes[kind];
    if (!p) throw new Error('Unknown probe');
    return { ...p, ...mock };
  },
  async lift(campaignId, by) {
    await wait(jitter(SAMPLE_DELAY_MS.lift));
    const l = S.lift[`${campaignId}|${by}`];
    if (!l) throw new Error('No sample result for this breakdown');
    return { ...l, ...mock };
  },
  async explainLift(campaignId) {
    await wait(jitter(SAMPLE_DELAY_MS.explain));
    const e = S.explain[campaignId];
    if (!e) throw new Error('No sample explanation for this campaign');
    return { ...e, ...mock };
  },
  async activation() { await wait(400); return { ...clone(state), ...mock }; },

  async requestSegment(party, name, segment, region, purpose) {
    if (!SEGMENTS.includes(segment) || (region !== null && !REGIONS.includes(region))) throw new Error('Unknown segment or region');
    const rid = `R-${101 + state.requests.length}`;
    const at = now();
    state.requests.push({ request_id: rid, position: state.requests.length + 1, segment_name: name.slice(0, 80), segment_filter: segment, region_filter: region,
      purpose: purpose.slice(0, 160), requested_by: party, requested_at: at, status: 'Awaiting approval', audience_count: null,
      approvals: [{ party, decided_by_role: ROLE[party], decision: 'Approved', decided_at: at }] } as SegmentRequest);
    log(party, 'Requested segment', `${rid} ${name} (requester approval recorded)`);
    return result(rid);
  },
  async decide(party, requestId, decision) {
    const r = find(requestId);
    if (!r || r.status !== 'Awaiting approval') return result('Request is not awaiting approval');
    r.approvals = r.approvals.filter((a) => a.party !== party);
    r.approvals.push({ party, decided_by_role: ROLE[party], decision, decided_at: now() });
    const approved = new Set(r.approvals.filter((a) => a.decision === 'Approved').map((a) => a.party)).size;
    r.status = decision === 'Rejected' ? 'Rejected' : approved === 2 ? 'Approved' : r.status;
    log(party, `${decision} segment`, requestId);
    return result(decision);
  },
  async exportSegment(_party, requestId) {
    const r = find(requestId);
    if (!r) return result('Unknown request');
    if (r.status !== 'Approved') return result(`Not exported: both parties must approve first (status: ${r.status})`);
    const n = S.exportCounts[`${r.segment_filter}|${r.region_filter ?? ''}`] ?? 0;
    if (n < MIN_GROUP) {
      r.status = 'Blocked'; r.audience_count = null;
      log('ROOM', 'Blocked export', `${requestId}: audience below the minimum group size of ${MIN_GROUP}`);
      return result(`Blocked: audience is below the minimum group size of ${MIN_GROUP}`);
    }
    r.status = 'Exported'; r.audience_count = n;
    state.partnerAudience = [...state.partnerAudience.filter((a) => a.request_id !== requestId), { request_id: requestId, customers: n }].sort((a, b) => a.request_id.localeCompare(b.request_id));
    log('ROOM', 'Exported segment', `${requestId}: ${n} partner customer ids written to PARTNER.ACTIVATION_AUDIENCE`);
    return result(`Exported ${n} partner customer ids`);
  },
  async reset() { state = clone(S.activation); return result('Example reset to the seeded requests'); },
};
