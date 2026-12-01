# Build guide: Partner Data Clean Room

How this pack is put together, how its numbers are defined, and how to adapt it to your own partner data with Cortex Code (CoCo). Commands, objects, cost and limitations are in the [README](README.md); data generation and the planted stories are in [data/README.md](data/README.md).

## 1. Outcome and users

A card issuer and a retail co-brand partner want to answer shared questions (how many customers do we share, did the partner's campaign move sales among our cardholders, who should get the next offer) without handing each other customer files.

| User | Works in | Decision |
|---|---|---|
| Bank partnership analyst | Overlap, Lift | Which shared segments are worth a joint offer, and whether a campaign worked |
| Partner marketing analyst | Lift, Activation | Which region or segment to target next, and which audience to request |
| Bank and partner data owners | Setup, Activation | Which columns to offer, the minimum group size, and whether to approve an export |
| Privacy or compliance reviewer | Setup, Activation | Whether the policies and the audit trail meet the data-sharing agreement |

## 2. Architecture

```mermaid
flowchart LR
  subgraph Bank["Orlenby Bank (PDCR_BANK_ROLE)"]
    BC[BANK.CARDHOLDERS] --> BP[BANK.CARDHOLDER_PROFILE]
    BS[BANK.CARD_SPEND] --> BP
    BP --> BV["BANK.SHARED_CARDHOLDERS_V<br/>MIN_GROUP_50 + JOIN_ONLY_KEY"]
  end
  subgraph Partner["Quillmere Home (PDCR_PARTNER_ROLE)"]
    PC[PARTNER.PARTNER_CUSTOMERS] --> PP[PARTNER.CUSTOMER_PROFILE]
    PS[PARTNER.PARTNER_SALES] --> PR[PARTNER.CAMPAIGN_RESULTS]
    PE[PARTNER.CAMPAIGN_EXPOSURE] --> PR
    PP --> PV1["PARTNER.SHARED_CUSTOMERS_V<br/>MIN_GROUP_50 + JOIN_ONLY_KEY"]
    PR --> PV2["PARTNER.SHARED_CAMPAIGN_RESULTS_V<br/>MIN_GROUP_50 + JOIN_ONLY_KEY"]
  end
  BV -- share PDCR_BANK_TO_PARTNER --> Room
  PV1 -- share PDCR_PARTNER_TO_BANK --> Room
  PV2 -- share PDCR_PARTNER_TO_BANK --> Room
  subgraph Room["ROOM schema"]
    T[Fixed templates in the app] --> AI[AI_COMPLETE on aggregates]
    RQ[BANK_* / PARTNER_* request and decide] --> EX[EXPORT_SEGMENT]
    EX --> AL[ROOM.AUDIT_LOG]
  end
  EX --> AA[PARTNER.ACTIVATION_AUDIENCE<br/>partner only]
  Room --> App[Next.js app: Setup, Overlap, Lift, Activation]
```

| Capability | Where it's used |
|---|---|
| Aggregation policies | `BANK.MIN_GROUP_50` and `PARTNER.MIN_GROUP_50` on the three shared views: the other party must aggregate, and groups under 50 merge into a remainder row |
| Projection policies | `BANK.JOIN_ONLY_KEY` and `PARTNER.JOIN_ONLY_KEY` on `match_key`: usable in a join, refused in a SELECT list |
| Secure views | What each party offers; withheld columns (ids, dates, transactions) never appear in them |
| Secure Data Sharing | `PDCR_BANK_TO_PARTNER` and `PDCR_PARTNER_TO_BANK` carry the views and their policies; `ROOM.POLICY_INVENTORY()` reads their grants with `SHOW GRANTS TO SHARE`, and the Setup screen shows each view's share from that |
| `INFORMATION_SCHEMA.POLICY_REFERENCES` | `ROOM.POLICY_INVENTORY()` lists the policies live on the Setup screen |
| Stored procedures | All owner's rights. Requests and decisions use per-party procedures (`ROOM.BANK_*`, `ROOM.PARTNER_*`), each granted only to that party's role; export counts the approving parties and is the only path to partner ids. No party role has DML on the room tables |
| Cortex `AI_COMPLETE` | The lift explanation, from a fact pack of aggregates that already passed the policies |

**How governance is enforced.** The policies, not the app, decide what each party sees. The app's analyses are fixed SQL templates (`lib/templates.ts`) that run as `PDCR_BANK_ROLE`; Snowflake applies the partner's aggregation and projection policies at compile time. The Overlap screen runs three queries the policies should stop, and shows Snowflake's own response. Neither party role can write to `ROOM.SEGMENT_REQUESTS`, `ROOM.APPROVALS` or `ROOM.AUDIT_LOG`; only the room's procedures can. Export counts the distinct approving parties in `ROOM.APPROVALS` and checks the audience size inside `ROOM.EXPORT_SEGMENT`, so neither party can export alone or below the minimum.

**Lift method.** For each group and arm, the template returns `COUNT`, `AVG` and `STDDEV` of partner sales during the campaign window, plus `AVG` before it. The app computes lift and a normal 95% interval from those aggregates (`lib/lift.ts`), so no customer-level data leaves the room. A group that loses either arm to the minimum size is reported as suppressed.

## 3. KPIs

| KPI | Definition | Formula | Source | Screen | On the synthetic data |
|---|---|---|---|---|---|
| Shared customers | Bank cardholders whose match key appears in the partner's customers | `COUNT(*)` over `SHARED_CARDHOLDERS_V JOIN SHARED_CUSTOMERS_V ON match_key` | Both shared views | Overlap | 18,000, 45.0% of partner customers |
| Segment share of overlap | A segment's shared customers over all shared customers | `SUM(customers in segment) / SUM(customers incl. remainder)` | Overlap template | Overlap | Premier 4.0% (story 1) |
| Segment share of home and garden spend | A segment's bank home and garden spend over all shared customers' | `SUM(customers × avg_home_garden)` per segment over the total | Overlap template | Overlap | Premier 23.7%; $5,314 per customer vs $626 for Everyday (story 1) |
| Suppressed customers | Shared customers in groups below the minimum size | Customers in the remainder row (`segment IS NULL AND region IS NULL`) | Overlap template | Overlap | 52, all Private client (story 3) |
| Lift | Relative difference in partner sales per customer, exposed vs control, during the campaign | `AVG(sales_during | exposed) / AVG(sales_during | control) − 1` | `SHARED_CAMPAIGN_RESULTS_V` joined to the bank view | Lift | Spring Home Refresh: West +32.9%, overall +9.9% (story 2) |
| 95% interval | Half-width of the interval on lift | `1.96 × √(sd_e²/n_e + sd_c²/n_c) / mean_c` | Same template | Lift | West ±10.1%; significant when \|lift\| > interval |
| Pre gap | Difference between arms before launch | `AVG(sales_pre | exposed) / AVG(sales_pre | control) − 1` | Same template | Lift | West +8.0%, overall +3.4% |
| Exported audience | Partner customers in an approved segment | `COUNT(*)` inside `ROOM.EXPORT_SEGMENT`; blocked below 50 | Raw tables, owner's rights | Activation | R-101: 722; R-103: blocked at 14 (stories 3 and 4) |

## 4. Build it with CoCo

| Phase | Prompt to CoCo | Done when |
|---|---|---|
| Understand the pack | "Read sql/setup.sql and lib/templates.ts and explain, without changing anything, which policy stops each of the three blocked queries on the Overlap screen." | You can say why each probe is refused or merged |
| Deploy as is | "Run sql/setup.sql in my account, then run the Overlap and Lift templates as PDCR_BANK_ROLE and compare the counts with data/README.md." | 18,000 shared customers and West +32.9% match |
| Map your data | "Using the worksheet in BUILD-GUIDE.md, map my cardholder and partner tables to the pack's profile tables. Propose views only, no copies, and list the grants each party needs." | Each mapped column has a source and an owner |
| Adapt the templates | "Add a lift template for my campaign design: holdout by store region, a 4-week window, difference-in-differences on the pre period. Keep every query aggregated and show the SQL first." | The new template returns no group under the minimum size |
| Tighten governance | "Set the minimum group size from our data-sharing agreement, add an entity key so one customer can't count twice, and list queries my policies would block." | Every blocked query fails for the reason you expect |
| Go two-account | "Add the partner's account to PDCR_BANK_TO_PARTNER, point the app's partner views at the mounted database, and remove the in-place grants." | Partner-side queries run against the mounted share |
| Validate | "Reconcile shared-customer counts and campaign sales with our own reporting, and run the guardrail tests in section 6." | Differences are explained, guardrails pass |

## 5. Map your data

| Pack table or column | Meaning | Your source | Notes |
|---|---|---|---|
| `BANK.CARDHOLDERS.match_key` | Hashed identity both parties agree on | | Same normalization and salt on both sides |
| `BANK.CARDHOLDERS.segment` | Bank customer segment | | Keep segments large enough for the minimum group size |
| `BANK.CARDHOLDERS.region` | Region used for breakdowns | | |
| `BANK.CARD_SPEND.amount`, `merchant_category` | Card spend by category | | Only aggregates enter the room |
| `PARTNER.PARTNER_CUSTOMERS.match_key` | Partner's hashed identity | | |
| `PARTNER.CAMPAIGN_EXPOSURE.arm` | Exposed or control, per campaign | | Control must be assigned before launch |
| `PARTNER.PARTNER_CAMPAIGNS.start_date`, `end_date` | Campaign window | | The template's pre period is the 6 weeks before start |
| `PARTNER.PARTNER_SALES.amount`, `order_date` | Partner sales | | |
| `MIN_GROUP_50` policies | Minimum group size | | From the data-sharing agreement |

## 6. Validate

- **Reconcile.** Each party counts its own rows (Setup screen, run as each role) and checks them against its systems. Compare total partner sales in the campaign window from `PARTNER.CAMPAIGN_RESULTS` (partner role) with the partner's own reporting.
- **Guardrails to test before anyone relies on it:** the three probes on the Overlap screen fail or merge; a query grouped finely enough to isolate fewer than 50 people returns a remainder row; the bank role gets "not authorized" on `PARTNER.PARTNER_CUSTOMERS` and `PARTNER.ACTIVATION_AUDIENCE`; `ROOM.EXPORT_SEGMENT` refuses a request with one approval and a segment under 50; every action appears in `ROOM.AUDIT_LOG`.
- **Know the limits.** Aggregation policies don't stop differencing across overlapping queries; see Known limitations in the [README](README.md#known-limitations).
