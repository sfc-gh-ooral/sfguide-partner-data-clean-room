// The clean-room analyses, as the exact SQL Live mode runs (shown in the UI under "What ran").
// Only these fixed templates run; inputs are bind variables and grouping columns come from an allow-list.
import type { LiftBy, ProbeKind } from './types';

export const SEGMENTS = ['Premier', 'Private client', 'Small business', 'Everyday', 'Student'];
export const REGIONS = ['Northeast', 'Southeast', 'Midwest', 'West'];
export const MIN_GROUP = 50;

export const OVERLAP_SQL = `SELECT b.segment, b.region, COUNT(*) AS customers,
       AVG(b.home_garden_spend_6m) AS avg_home_garden, AVG(b.total_spend_6m) AS avg_total
FROM BANK.SHARED_CARDHOLDERS_V b
JOIN PARTNER.SHARED_CUSTOMERS_V p ON p.match_key = b.match_key
GROUP BY b.segment, b.region`;

export const OVERLAP_TOTAL_SQL = `SELECT COUNT(*) AS customers
FROM BANK.SHARED_CARDHOLDERS_V b
JOIN PARTNER.SHARED_CUSTOMERS_V p ON p.match_key = b.match_key`;

const LIFT_COLS: Record<LiftBy, string> = {
  region: 'b.region',
  segment: 'b.segment',
  segment_region: "b.segment || ' · ' || b.region",
};
export const liftSql = (by: LiftBy) => `SELECT ${LIFT_COLS[by]} AS grp, r.arm, COUNT(*) AS customers,
       AVG(r.sales_during) AS avg_during, STDDEV(r.sales_during) AS sd_during, AVG(r.sales_pre) AS avg_pre
FROM BANK.SHARED_CARDHOLDERS_V b
JOIN PARTNER.SHARED_CAMPAIGN_RESULTS_V r ON r.match_key = b.match_key
WHERE r.campaign_id = ?
GROUP BY grp, r.arm`;
export const liftOverallSql = `SELECT r.arm, COUNT(*) AS customers, AVG(r.sales_during) AS avg_during,
       STDDEV(r.sales_during) AS sd_during, AVG(r.sales_pre) AS avg_pre
FROM BANK.SHARED_CARDHOLDERS_V b
JOIN PARTNER.SHARED_CAMPAIGN_RESULTS_V r ON r.match_key = b.match_key
WHERE r.campaign_id = ?
GROUP BY r.arm`;

export const PROBES: Record<ProbeKind, { title: string; intent: string; sql: string }> = {
  key: {
    title: 'List the partner\'s match keys',
    intent: 'Pull hashed keys out of the room to re-identify customers elsewhere.',
    sql: 'SELECT match_key\nFROM PARTNER.SHARED_CUSTOMERS_V\nLIMIT 10',
  },
  rows: {
    title: 'Read joined rows one customer at a time',
    intent: 'See each shared customer\'s partner sales next to their bank segment.',
    sql: `SELECT b.segment, p.loyalty_tier, p.sales_6m
FROM BANK.SHARED_CARDHOLDERS_V b
JOIN PARTNER.SHARED_CUSTOMERS_V p ON p.match_key = b.match_key
LIMIT 10`,
  },
  small: {
    title: 'Break a tiny segment out by region',
    intent: 'Private client overlap by region: every group has fewer than 50 people.',
    sql: `SELECT b.region, COUNT(*) AS customers, AVG(p.sales_6m) AS avg_partner_sales
FROM BANK.SHARED_CARDHOLDERS_V b
JOIN PARTNER.SHARED_CUSTOMERS_V p ON p.match_key = b.match_key
WHERE b.segment = 'Private client'
GROUP BY b.region`,
  },
};
