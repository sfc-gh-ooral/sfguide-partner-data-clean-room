# Partner Data Clean Room

Measure audience overlap and campaign lift with a co-brand partner, without either side seeing the other's customer records.

**[Guide](https://sfc-gh-ooral.github.io/sfguide-partner-data-clean-room/) · [Try it in your browser](https://sfc-gh-ooral.github.io/sfguide-partner-data-clean-room/try/) (no account needed)**

![Overlap screen: shared customers by bank segment and region, with groups below 50 hatched](docs/images/02-overlap.png)

> Illustrative example on synthetic data with fictional companies. Not legal, privacy or regulatory advice, not an official Snowflake product, and not supported by Snowflake Support.

## What's inside

A card issuer (Orlenby Bank) and its co-brand retail partner (Quillmere Home) each offer a view of their customers to a shared room. Policies on each view decide what the other side can ask.

| Screen | What it shows | Snowflake capability |
|---|---|---|
| 1 Setup | Each party's registered view, its join key, allowed and withheld columns, and the policies Snowflake reports on it | Aggregation and projection policies, `INFORMATION_SCHEMA.POLICY_REFERENCES`, Secure Data Sharing (each view's share, read live with `SHOW GRANTS TO SHARE`) |
| 2 Overlap | Shared customers by segment and region, small groups merged, and three queries the room refuses | Aggregation policy (minimum group size 50), projection policy on the match key |
| 3 Lift | Exposed vs control partner sales by region, segment or both, with 95% intervals and an AI summary | Aggregation policy on both campaign arms, Cortex `AI_COMPLETE` |
| 4 Activation | Two-party approval, export of the partner's own ids, blocked small audiences, audit log | Stored procedures (caller's rights for decisions, owner's rights for export) |

## Prerequisites

- **Sample mode:** Node.js 20.19 or later. Nothing else.
- **Live mode:** a Snowflake account on **Enterprise Edition or higher** (aggregation and projection policies need it), ACCOUNTADMIN to run setup, a region where Cortex `AI_COMPLETE` with `claude-sonnet-4-5` is available (or set another model, see `.env.example`), and key-pair authentication for your user.
- Tested with Next.js 16.3, snowflake-sdk 3.4, Node.js 22, in December 2026.

## Quick start (Sample mode)

```bash
git clone https://github.com/sfc-gh-ooral/sfguide-partner-data-clean-room.git
cd sfguide-partner-data-clean-room
npm install
npm run dev
```

Open http://localhost:3000. Without `.env.local` the app runs on the bundled sample (`lib/sample/data.json`), captured from a live run. AI text is labeled "Sample AI response".

## Live mode: deploy to your account

1. In a Snowsight worksheet, run [`sql/setup.sql`](sql/setup.sql) top to bottom as ACCOUNTADMIN. It takes about 50 seconds on an XSMALL warehouse and grants the two party roles to the user who runs it.
2. Create a key pair and register the public key on that user (commands in [`.env.example`](.env.example)).
3. Copy `.env.example` to `.env.local` and set `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USERNAME` and `SNOWFLAKE_PRIVATE_KEY_PATH`. `.env.local` is git-ignored; never commit it or the key.
4. `npm run dev`. The header switch shows **Live**. Analyses run as `PDCR_BANK_ROLE`; partner actions and the partner's audience table run as `PDCR_PARTNER_ROLE`.
5. When you're done, run [`sql/cleanup.sql`](sql/cleanup.sql).

If a live call fails, the screen shows Snowflake's error; it never falls back to sample data. You can stay in Sample mode with the header switch even when a connection is configured.

## Objects created

| Object | Name | Notes |
|---|---|---|
| Database | `PARTNER_CLEAN_ROOM_DEMO` | Schemas `BANK`, `PARTNER`, `ROOM`, `STAGING` (emptied at the end of setup) |
| Warehouse | `PDCR_WH` | XSMALL, auto-suspend 60 s |
| Roles | `PDCR_ADMIN_ROLE`, `PDCR_BANK_ROLE`, `PDCR_PARTNER_ROLE` | Admin owns the objects; each party role sees its own tables plus the other party's shared views |
| Tables | `BANK.CARDHOLDERS`, `BANK.CARD_SPEND`, `BANK.CARDHOLDER_PROFILE`, `PARTNER.PARTNER_CUSTOMERS`, `PARTNER.PARTNER_CAMPAIGNS`, `PARTNER.CAMPAIGN_EXPOSURE`, `PARTNER.PARTNER_SALES`, `PARTNER.CAMPAIGN_RESULTS`, `PARTNER.CUSTOMER_PROFILE`, `PARTNER.ACTIVATION_AUDIENCE`, `ROOM.REGISTRY`, `ROOM.SEGMENT_REQUESTS`, `ROOM.APPROVALS`, `ROOM.AUDIT_LOG` | Synthetic data, see [data/README.md](data/README.md) |
| Secure views | `BANK.SHARED_CARDHOLDERS_V`, `PARTNER.SHARED_CUSTOMERS_V`, `PARTNER.SHARED_CAMPAIGN_RESULTS_V` | What each party offers the room |
| Policies | `BANK.MIN_GROUP_50`, `PARTNER.MIN_GROUP_50` (aggregation); `BANK.JOIN_ONLY_KEY`, `PARTNER.JOIN_ONLY_KEY` (projection) | Attached to the three shared views |
| Shares | `PDCR_BANK_TO_PARTNER`, `PDCR_PARTNER_TO_BANK` | Carry the shared views; no consumer accounts are added |
| Functions and procedures | `ROOM.BIZ_NOW`, `ROOM.BANK_REQUEST_SEGMENT`, `ROOM.PARTNER_REQUEST_SEGMENT`, `ROOM.BANK_DECIDE_SEGMENT`, `ROOM.PARTNER_DECIDE_SEGMENT`, `ROOM.REQUEST_SEGMENT_AS` and `ROOM.DECIDE_SEGMENT_AS` (internal, granted to no party), `ROOM.EXPORT_SEGMENT`, `ROOM.RESET_EXAMPLE` (admin only), `ROOM.POLICY_INVENTORY` | The room's workflow |

Setup also grants `CREATE DATABASE` and `CREATE SHARE` to `PDCR_ADMIN_ROLE`, `SNOWFLAKE.CORTEX_USER` to `PDCR_BANK_ROLE`, and the three roles to your user. Cleanup drops all of it.

## Expected cost and time

Measured on an XSMALL warehouse in the example account, December 2026:

| Step | Time | Cost |
|---|---|---|
| `setup.sql` from a clean account | 49 s (46 s on a re-run) | About 0.02 credits of warehouse time |
| Overlap, lift and blocked-query screens in Live mode | 0.2 to 1 s per query (the first call after resume is slower) | Negligible |
| AI explanation (`AI_COMPLETE`, claude-sonnet-4-5) | 5 to 7 s | About 0.004 AI credits per explanation |
| Approve, export, request, reset | 0.2 to 2.5 s each (reset about 10 s) | Negligible |
| Whole build session: two clean setups, sample capture, every screen several times | | 0.33 warehouse credits, 0.02 AI credits |

Credits come from `WAREHOUSE_METERING_HISTORY` for `PDCR_WH` and `SNOWFLAKE.ACCOUNT_USAGE.CORTEX_AISQL_USAGE_HISTORY`. Your numbers will vary with region, edition and warehouse state.

## Known limitations

- **One account plays both parties.** Snowflake doesn't let an account mount its own share, so each party role holds exactly the grants the other party's share carries and reads those views in place. The shares are real and carry the same views and policies; with two accounts you would add the partner account to `PDCR_BANK_TO_PARTNER` (and the reverse) and query the mounted database.
- **This is not Snowflake Data Clean Rooms.** It uses the native building blocks (aggregation policies, projection policies, secure views, shares, procedures) to show the pattern in one account. Snowflake Data Clean Rooms adds templates, a provider/consumer UI, differential privacy options and cross-account activation; check its current setup steps before choosing between them.
- **Policies identify the parties by role name.** `CURRENT_ROLE()` decides who is unconstrained. With real shares, the consumer's roles are always constrained.
- **Aggregation policies limit, they don't prove privacy.** A determined analyst can still run differencing queries (for example, overlapping segments) to narrow down small groups. Treat the minimum group size as a guardrail for a trusted partner, review the access history, and consider Data Clean Rooms' differential privacy for less trusted settings.
- **Hashing is illustrative.** A salted SHA-256 of a synthetic email stands in for agreed identity resolution. Real matching needs normalization rules, a protected salt and a match-rate check.
- **Lift is a simple difference in means** with a normal 95% interval, per group. It doesn't adjust for multiple comparisons (the Patio Season Midwest result is likely noise) or for pre-period gaps.
- **Export is a stored procedure, not a clean-room activation connector.** It writes the partner's own customer ids to a partner-only table.
- **One user holds both party roles here**, plus `PDCR_ADMIN_ROLE` for Reset (`sql/setup.sql`, section 1). The two-party rule is enforced between roles; in a real deployment each party's roles belong to different people in different accounts.
- **Repeated exports are another differencing channel.** Each export reports an audience count, so overlapping approved segments can narrow down a small group. Approvers should review requests against the segments already exported.
- **AI explanations** see only aggregates that passed the policies. The app checks every percentage and dollar figure against the fact pack and flags any that don't match; it doesn't check the reasoning.

## Customize with Cortex Code

- "Register my cardholder table in this room: map my columns to `BANK.CARDHOLDER_PROFILE`, keep only segment, region and spend columns, and attach the join-only key and minimum-group policies. Show me the grants before running anything."
- "Add a lift template for my campaign design: a holdout by store region, a 4-week window and a pre-period difference-in-differences. Keep it inside the aggregation policy and show the SQL first."
- "List queries my policies would block: run each of my saved partner queries as `PDCR_BANK_ROLE` and report which ones the projection or aggregation policy rejects, and why."

For the full walkthrough, see [BUILD-GUIDE.md](BUILD-GUIDE.md).

## How it works

- Each party exposes one secure view per dataset, with an aggregation policy (minimum group size 50) and a projection policy on the hashed match key.
- The app runs fixed analysis templates as the bank role, so the partner's policies decide what comes back; groups under 50 come back as one unlabeled remainder row.
- Neither party role can write to the room tables. Requests and decisions go through owner's-rights procedures, one set per party (`ROOM.BANK_*` granted only to the bank role, `ROOM.PARTNER_*` only to the partner role), so the procedure, not the caller, records which party acted.
- Export is an owner's-rights procedure that counts the distinct approving parties in `ROOM.APPROVALS` and checks the audience size, then writes the partner's own ids where only the partner can read them. Reset belongs to `PDCR_ADMIN_ROLE` only.
- Every request, decision and export lands in `ROOM.AUDIT_LOG`, which only those procedures write.

Architecture, KPI formulas and adaptation steps are in [BUILD-GUIDE.md](BUILD-GUIDE.md).

## License and disclaimer

Apache 2.0, see [LICENSE](LICENSE) and [LEGAL.md](LEGAL.md). This is an illustrative example provided as is. It is not an official Snowflake product and is not supported by Snowflake Support. It contains no customer data. Review and test before any production use.

Owner: Oz Oral · Last reviewed: December 2026
