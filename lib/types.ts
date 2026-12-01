export type Source = 'live' | 'mock';
export type Party = 'BANK' | 'PARTNER';

export interface RegistryRow {
  position: number; party: Party; party_name: string; object_name: string; purpose: string; row_grain: string;
  join_key: string; allowed_columns: string; withheld_columns: string; min_group_size: number;
  aggregation_policy: string; projection_policy: string; share_name: string;
}
export interface PolicyRef { object_name: string; policy_kind: string; policy_name: string; column_name: string | null; status: string }
export interface Setup {
  source: Source; latencyMs: number;
  parties: { party: Party; name: string; role: string; rows: number; label: string }[];
  registry: RegistryRow[]; policies: PolicyRef[];
}

export interface OverlapCell { segment: string; region: string; customers: number; avg_home_garden: number; avg_total: number }
export interface Overlap {
  source: Source; latencyMs: number; sql: string;
  bankCardholders: number; partnerCustomers: number; overlap: number;
  cells: OverlapCell[];                       // groups that met the minimum size
  remainder: { customers: number; avg_home_garden: number; avg_total: number } | null; // merged small groups
  segments: string[]; regions: string[];
}

export type ProbeKind = 'key' | 'rows' | 'small';
export interface Probe { source: Source; kind: ProbeKind; sql: string; latencyMs: number; blocked: boolean; message: string; rows: Record<string, string | number | null>[] }

export type LiftBy = 'region' | 'segment' | 'segment_region';
export interface LiftArmRow { group: string | null; arm: 'exposed' | 'control' | null; customers: number; avg_during: number; sd_during: number; avg_pre: number }
export interface LiftGroup { group: string; exposed: LiftArmRow; control: LiftArmRow; lift: number; ci: number; significant: boolean; preGap: number }
export interface Campaign { campaign_id: string; campaign_name: string; start_date: string; end_date: string; channel: string }
export interface Lift {
  source: Source; latencyMs: number; sql: string; campaign: Campaign; campaigns: Campaign[]; by: LiftBy;
  groups: LiftGroup[]; suppressed: { customers: number; groups: string[] } | null; overall: LiftGroup;
}
export interface Explain { source: Source; latencyMs: number; model: string; text: string; figures: { figure: string; found: boolean }[] }

export interface Approval { party: Party; decided_by_role: string; decision: string; decided_at: string }
export interface SegmentRequest {
  request_id: string; position: number; segment_name: string; segment_filter: string; region_filter: string | null; purpose: string;
  requested_by: Party; requested_at: string; status: string; audience_count: number | null; approvals: Approval[];
}
export interface AuditEvent { event_id: number; logged_at: string; party: string; action: string; detail: string }
export interface Activation { source: Source; latencyMs: number; requests: SegmentRequest[]; audit: AuditEvent[]; partnerAudience: { request_id: string; customers: number }[] }
export interface ActionResult { source: Source; message: string; latencyMs: number }
