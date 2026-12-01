// One interface for every screen. lib/mock-data.ts serves the bundled sample; lib/live-data.ts
// queries Snowflake as the bank or partner role. The API route (and the hosted /try/ build) choose.
import type { ActionResult, Activation, Explain, Lift, LiftBy, Overlap, Party, Probe, ProbeKind, Setup } from './types';

export interface CleanRoomData {
  setup(): Promise<Setup>;
  overlap(): Promise<Overlap>;
  probe(kind: ProbeKind): Promise<Probe>;
  lift(campaignId: string, by: LiftBy): Promise<Lift>;
  explainLift(campaignId: string): Promise<Explain>;
  activation(): Promise<Activation>;
  requestSegment(party: Party, name: string, segment: string, region: string | null, purpose: string): Promise<ActionResult>;
  decide(party: Party, requestId: string, decision: 'Approved' | 'Rejected'): Promise<ActionResult>;
  exportSegment(party: Party, requestId: string): Promise<ActionResult>;
  reset(): Promise<ActionResult>;
}
