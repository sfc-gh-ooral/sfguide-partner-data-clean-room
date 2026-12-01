-- =============================================================================
-- Partner Data Clean Room: setup
-- Synthetic data only. Run top to bottom as ACCOUNTADMIN (Enterprise Edition or
-- higher: aggregation and projection policies need it). No find-and-replace.
--
-- What it builds, in one account:
--   * Orlenby Bank (the card issuer) and Quillmere Home (a fictional home-goods
--     retailer and co-brand partner), each with its own raw tables and role.
--   * One secure view per party that the other party may query, protected by an
--     aggregation policy (minimum group size 50) and a projection policy on the
--     hashed match key (it can be joined on, never selected).
--   * Two real shares that carry those views (provider side).
--   * A ROOM schema: registry, segment requests, two-party approvals, export to
--     activation and an audit log, all through stored procedures.
--
-- Time: about 1 minute on an XSMALL warehouse. Cost: well under 0.1 credits
-- (see README). Remove everything with sql/cleanup.sql.
-- =============================================================================

USE ROLE ACCOUNTADMIN;

-- ---------------------------------------------------------------------------
-- 1. Roles, warehouse, database (least privilege)
-- ---------------------------------------------------------------------------
CREATE ROLE IF NOT EXISTS PDCR_ADMIN_ROLE   COMMENT = 'Partner Data Clean Room example: owns the objects';
CREATE ROLE IF NOT EXISTS PDCR_BANK_ROLE    COMMENT = 'Partner Data Clean Room example: the bank party';
CREATE ROLE IF NOT EXISTS PDCR_PARTNER_ROLE COMMENT = 'Partner Data Clean Room example: the partner party';
GRANT ROLE PDCR_ADMIN_ROLE TO ROLE SYSADMIN;
GRANT ROLE PDCR_BANK_ROLE TO ROLE PDCR_ADMIN_ROLE;
GRANT ROLE PDCR_PARTNER_ROLE TO ROLE PDCR_ADMIN_ROLE;

SET me = CURRENT_USER();
GRANT ROLE PDCR_ADMIN_ROLE   TO USER IDENTIFIER($me);
GRANT ROLE PDCR_BANK_ROLE    TO USER IDENTIFIER($me);
GRANT ROLE PDCR_PARTNER_ROLE TO USER IDENTIFIER($me);

CREATE WAREHOUSE IF NOT EXISTS PDCR_WH
  WAREHOUSE_SIZE = XSMALL AUTO_SUSPEND = 60 AUTO_RESUME = TRUE INITIALLY_SUSPENDED = TRUE
  COMMENT = 'Partner Data Clean Room example';
GRANT OWNERSHIP ON WAREHOUSE PDCR_WH TO ROLE PDCR_ADMIN_ROLE COPY CURRENT GRANTS;
GRANT USAGE ON WAREHOUSE PDCR_WH TO ROLE PDCR_BANK_ROLE;
GRANT USAGE ON WAREHOUSE PDCR_WH TO ROLE PDCR_PARTNER_ROLE;

GRANT CREATE DATABASE ON ACCOUNT TO ROLE PDCR_ADMIN_ROLE;
GRANT CREATE SHARE ON ACCOUNT TO ROLE PDCR_ADMIN_ROLE;
-- AI_COMPLETE for the lift explanation (aggregates only go into the prompt).
GRANT DATABASE ROLE SNOWFLAKE.CORTEX_USER TO ROLE PDCR_BANK_ROLE;

USE ROLE PDCR_ADMIN_ROLE;
USE WAREHOUSE PDCR_WH;
CREATE DATABASE IF NOT EXISTS PARTNER_CLEAN_ROOM_DEMO COMMENT = 'Partner Data Clean Room example (synthetic data)';
USE DATABASE PARTNER_CLEAN_ROOM_DEMO;
CREATE SCHEMA IF NOT EXISTS BANK    COMMENT = 'Orlenby Bank: raw cardholder data and the view it offers the partner';
CREATE SCHEMA IF NOT EXISTS PARTNER COMMENT = 'Quillmere Home: raw customer and sales data and the views it offers the bank';
CREATE SCHEMA IF NOT EXISTS ROOM    COMMENT = 'The clean room: registry, requests, approvals, audit and procedures';
CREATE SCHEMA IF NOT EXISTS STAGING COMMENT = 'Data generation scratch space; emptied at the end of setup';

-- Business clock: the example is frozen at 30 June 2026 so Sample and Live match.
CREATE OR REPLACE FUNCTION ROOM.BIZ_NOW()
  RETURNS TIMESTAMP_NTZ
  AS $$ TIMESTAMP_NTZ_FROM_PARTS('2026-06-30'::DATE, SYSDATE()::TIME) $$;

-- ---------------------------------------------------------------------------
-- 2. Synthetic people (deterministic: every value comes from HASH of the id)
--    Persons 1..60,000 hold an Orlenby card; persons 42,001..82,000 are
--    Quillmere customers; so 18,000 people overlap by design.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE TRANSIENT TABLE STAGING.PEOPLE AS
WITH g AS (
  SELECT ROW_NUMBER() OVER (ORDER BY SEQ4()) AS person_id FROM TABLE(GENERATOR(ROWCOUNT => 82000))
), u AS (
  SELECT person_id,
         (ABS(HASH(person_id, 'seg')) % 1000000) / 1000000.0 AS u_seg,
         (ABS(HASH(person_id, 'reg')) % 1000000) / 1000000.0 AS u_reg,
         (ABS(HASH(person_id, 'aff')) % 1000000) / 1000000.0 AS u_aff
  FROM g
)
SELECT person_id,
       CASE WHEN u_seg < 0.003 THEN 'Private client'
            WHEN u_seg < 0.043 THEN 'Premier'
            WHEN u_seg < 0.163 THEN 'Student'
            WHEN u_seg < 0.343 THEN 'Small business'
            ELSE 'Everyday' END::VARCHAR AS segment,
       CASE WHEN u_reg < 0.27 THEN 'Northeast'
            WHEN u_reg < 0.53 THEN 'Southeast'
            WHEN u_reg < 0.75 THEN 'Midwest'
            ELSE 'West' END::VARCHAR AS region,
       0.6 + 0.8 * u_aff AS home_affinity,
       -- The shared hashing convention both parties agreed on (illustrative only).
       SHA2('pdcr-example-salt|person' || person_id || '@example.com', 256) AS match_key
FROM u;

-- ---------------------------------------------------------------------------
-- 3. Bank tables (Orlenby Bank)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE TABLE BANK.CARDHOLDERS AS
SELECT 'OB' || LPAD(ROW_NUMBER() OVER (ORDER BY HASH(person_id, 'ob'))::VARCHAR, 6, '0') AS cardholder_id,
       match_key,
       segment,
       region,
       DATEADD(day, -(ABS(HASH(person_id, 'open')) % 3000), '2026-01-01'::DATE) AS open_date,
       person_id AS _person_id  -- dropped below; only used to build spend
FROM STAGING.PEOPLE
WHERE person_id <= 60000;

CREATE OR REPLACE TABLE BANK.CARD_SPEND AS
WITH months AS (
  SELECT DATEADD(month, ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1, '2026-01-01'::DATE) AS spend_month
  FROM TABLE(GENERATOR(ROWCOUNT => 6))
), cats AS (
  SELECT column1 AS merchant_category, column2 AS share, column3 AS keep_p
  FROM VALUES ('Grocery', 0.90, 0.92), ('Dining', 0.50, 0.80), ('Travel', 0.60, 0.35),
              ('Fuel', 0.30, 0.70), ('Electronics', 0.35, 0.30), ('Home and garden', 0.45, 0.55)
), base AS (
  SELECT c.cardholder_id, c.segment, p.home_affinity, m.spend_month, k.merchant_category, k.share, k.keep_p,
         (ABS(HASH(c.cardholder_id, m.spend_month, k.merchant_category, 'k')) % 1000000) / 1000000.0 AS u_keep,
         (ABS(HASH(c.cardholder_id, m.spend_month, k.merchant_category, 'a')) % 1000000) / 1000000.0 AS u_amt
  FROM BANK.CARDHOLDERS c
  JOIN STAGING.PEOPLE p ON p.person_id = c._person_id
  CROSS JOIN months m CROSS JOIN cats k
)
SELECT cardholder_id, spend_month, merchant_category,
       1 + FLOOR(u_amt * 6)::INT AS txn_count,
       ROUND(CASE segment WHEN 'Private client' THEN 2400 WHEN 'Premier' THEN 1600 WHEN 'Small business' THEN 900
                          WHEN 'Everyday' THEN 420 ELSE 160 END
             * share * (0.6 + 0.8 * u_amt)
             * IFF(merchant_category = 'Home and garden', home_affinity * IFF(segment = 'Premier', 2.2, 1.0), 1.0), 2) AS amount
FROM base
WHERE u_keep < keep_p;

-- One row per cardholder: what the bank is willing to put in the room.
CREATE OR REPLACE TABLE BANK.CARDHOLDER_PROFILE AS
SELECT c.match_key, c.segment, c.region,
       ROUND(SUM(s.amount), 2) AS total_spend_6m,
       ROUND(SUM(IFF(s.merchant_category = 'Home and garden', s.amount, 0)), 2) AS home_garden_spend_6m
FROM BANK.CARDHOLDERS c
LEFT JOIN BANK.CARD_SPEND s ON s.cardholder_id = c.cardholder_id
GROUP BY c.match_key, c.segment, c.region;

-- ---------------------------------------------------------------------------
-- 4. Partner tables (Quillmere Home)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE TABLE PARTNER.PARTNER_CUSTOMERS AS
SELECT 'QH' || LPAD(ROW_NUMBER() OVER (ORDER BY HASH(person_id, 'qh'))::VARCHAR, 6, '0') AS customer_id,
       match_key,
       CASE WHEN (ABS(HASH(person_id, 'tier')) % 100) < 15 THEN 'Gold'
            WHEN (ABS(HASH(person_id, 'tier')) % 100) < 50 THEN 'Silver' ELSE 'Standard' END::VARCHAR AS loyalty_tier,
       region AS home_region,
       person_id AS _person_id
FROM STAGING.PEOPLE
WHERE person_id > 42000;

CREATE OR REPLACE TABLE PARTNER.PARTNER_CAMPAIGNS (
  campaign_id VARCHAR, campaign_name VARCHAR, start_date DATE, end_date DATE, channel VARCHAR, exposed_share FLOAT, position INT
);
INSERT INTO PARTNER.PARTNER_CAMPAIGNS VALUES
  ('QH-C01', 'Spring Home Refresh', '2026-03-02', '2026-04-12', 'Email and co-brand card offer', 0.75, 1),
  ('QH-C02', 'Patio Season',        '2026-05-04', '2026-06-14', 'Email', 0.75, 2);

CREATE OR REPLACE TABLE PARTNER.CAMPAIGN_EXPOSURE AS
SELECT pc.customer_id, k.campaign_id,
       IFF((ABS(HASH(pc.customer_id, k.campaign_id, 'arm')) % 1000000) / 1000000.0 < k.exposed_share, 'exposed', 'control')::VARCHAR AS arm
FROM PARTNER.PARTNER_CUSTOMERS pc CROSS JOIN PARTNER.PARTNER_CAMPAIGNS k;

-- Orders, one candidate per customer per week (26 weeks from 5 January 2026).
-- Story 2: Spring Home Refresh lifts order rate only for exposed customers in the West.
CREATE OR REPLACE TABLE PARTNER.PARTNER_SALES AS
WITH weeks AS (
  SELECT DATEADD(week, ROW_NUMBER() OVER (ORDER BY SEQ4()) - 1, '2026-01-05'::DATE) AS week_start
  FROM TABLE(GENERATOR(ROWCOUNT => 26))
), cand AS (
  SELECT pc.customer_id, p.segment, p.region, p.home_affinity, w.week_start,
         (ABS(HASH(pc.customer_id, w.week_start, 'o')) % 1000000) / 1000000.0 AS u_ord,
         (ABS(HASH(pc.customer_id, w.week_start, 'm')) % 1000000) / 1000000.0 AS u_amt,
         (ABS(HASH(pc.customer_id, w.week_start, 'd')) % 7) AS dow
  FROM PARTNER.PARTNER_CUSTOMERS pc
  JOIN STAGING.PEOPLE p ON p.person_id = pc._person_id
  CROSS JOIN weeks w
), boosted AS (
  SELECT c.*,
         COALESCE(MAX(CASE
           WHEN k.campaign_id = 'QH-C01' AND e.arm = 'exposed' AND c.week_start BETWEEN k.start_date AND k.end_date
             THEN IFF(c.region = 'West', 0.55, 0.0)
           WHEN k.campaign_id = 'QH-C02' AND e.arm = 'exposed' AND c.week_start BETWEEN k.start_date AND k.end_date
             THEN 0.06 END), 0) AS boost
  FROM cand c
  JOIN PARTNER.CAMPAIGN_EXPOSURE e ON e.customer_id = c.customer_id
  JOIN PARTNER.PARTNER_CAMPAIGNS k ON k.campaign_id = e.campaign_id
  GROUP BY ALL
)
SELECT 'O' || LPAD(ROW_NUMBER() OVER (ORDER BY customer_id, week_start)::VARCHAR, 7, '0') AS order_id,
       customer_id,
       DATEADD(day, dow, week_start) AS order_date,
       IFF(u_amt < 0.4, 'Online', 'Store')::VARCHAR AS channel,
       ROUND(CASE segment WHEN 'Private client' THEN 260 WHEN 'Premier' THEN 210 WHEN 'Small business' THEN 140
                          WHEN 'Everyday' THEN 95 ELSE 55 END * (0.5 + u_amt) * home_affinity, 2) AS amount
FROM boosted
WHERE u_ord < CASE segment WHEN 'Private client' THEN 0.35 WHEN 'Premier' THEN 0.30 WHEN 'Small business' THEN 0.14
                           WHEN 'Everyday' THEN 0.12 ELSE 0.08 END * (1 + boost);

-- One row per customer per campaign: sales in the 6 weeks before and during the window.
CREATE OR REPLACE TABLE PARTNER.CAMPAIGN_RESULTS AS
SELECT pc.match_key, k.campaign_id, k.campaign_name, e.arm,
       ROUND(COALESCE(SUM(IFF(s.order_date >= DATEADD(week, -6, k.start_date) AND s.order_date < k.start_date, s.amount, 0)), 0), 2) AS sales_pre,
       ROUND(COALESCE(SUM(IFF(s.order_date BETWEEN k.start_date AND k.end_date, s.amount, 0)), 0), 2) AS sales_during,
       COALESCE(SUM(IFF(s.order_date BETWEEN k.start_date AND k.end_date, 1, 0)), 0) AS orders_during
FROM PARTNER.PARTNER_CUSTOMERS pc
JOIN PARTNER.CAMPAIGN_EXPOSURE e ON e.customer_id = pc.customer_id
JOIN PARTNER.PARTNER_CAMPAIGNS k ON k.campaign_id = e.campaign_id
LEFT JOIN PARTNER.PARTNER_SALES s ON s.customer_id = pc.customer_id
GROUP BY pc.match_key, k.campaign_id, k.campaign_name, e.arm;

CREATE OR REPLACE TABLE PARTNER.CUSTOMER_PROFILE AS
SELECT pc.match_key, pc.loyalty_tier, ROUND(COALESCE(SUM(s.amount), 0), 2) AS sales_6m
FROM PARTNER.PARTNER_CUSTOMERS pc
LEFT JOIN PARTNER.PARTNER_SALES s ON s.customer_id = pc.customer_id
GROUP BY pc.match_key, pc.loyalty_tier;

-- The person link is generation scaffolding; neither party keeps the other's ids.
ALTER TABLE BANK.CARDHOLDERS DROP COLUMN _person_id;
ALTER TABLE PARTNER.PARTNER_CUSTOMERS DROP COLUMN _person_id;
DROP TABLE STAGING.PEOPLE;

-- ---------------------------------------------------------------------------
-- 5. Policies: minimum group size 50 and a join-only match key, per party.
--    The owning party (and the room's own procedures) query their data freely;
--    every other role, including a share consumer, is constrained.
-- ---------------------------------------------------------------------------
CREATE AGGREGATION POLICY IF NOT EXISTS BANK.MIN_GROUP_50
  AS () RETURNS AGGREGATION_CONSTRAINT ->
  CASE WHEN CURRENT_ROLE() IN ('PDCR_BANK_ROLE', 'PDCR_ADMIN_ROLE') THEN NO_AGGREGATION_CONSTRAINT()
       ELSE AGGREGATION_CONSTRAINT(MIN_GROUP_SIZE => 50) END
  COMMENT = 'Partner queries must aggregate at least 50 cardholders per group';
CREATE PROJECTION POLICY IF NOT EXISTS BANK.JOIN_ONLY_KEY
  AS () RETURNS PROJECTION_CONSTRAINT ->
  CASE WHEN CURRENT_ROLE() IN ('PDCR_BANK_ROLE', 'PDCR_ADMIN_ROLE') THEN PROJECTION_CONSTRAINT(ALLOW => TRUE)
       ELSE PROJECTION_CONSTRAINT(ALLOW => FALSE) END
  COMMENT = 'The match key can be joined on, never selected, by the partner';

CREATE AGGREGATION POLICY IF NOT EXISTS PARTNER.MIN_GROUP_50
  AS () RETURNS AGGREGATION_CONSTRAINT ->
  CASE WHEN CURRENT_ROLE() IN ('PDCR_PARTNER_ROLE', 'PDCR_ADMIN_ROLE') THEN NO_AGGREGATION_CONSTRAINT()
       ELSE AGGREGATION_CONSTRAINT(MIN_GROUP_SIZE => 50) END
  COMMENT = 'Bank queries must aggregate at least 50 partner customers per group';
CREATE PROJECTION POLICY IF NOT EXISTS PARTNER.JOIN_ONLY_KEY
  AS () RETURNS PROJECTION_CONSTRAINT ->
  CASE WHEN CURRENT_ROLE() IN ('PDCR_PARTNER_ROLE', 'PDCR_ADMIN_ROLE') THEN PROJECTION_CONSTRAINT(ALLOW => TRUE)
       ELSE PROJECTION_CONSTRAINT(ALLOW => FALSE) END
  COMMENT = 'The match key can be joined on, never selected, by the bank';

-- Views each party offers the other. Policies attach to the views, so they also
-- travel with the shares in section 6.
CREATE OR REPLACE SECURE VIEW BANK.SHARED_CARDHOLDERS_V
  COMMENT = 'Orlenby Bank offer to the room: segment, region and 6-month spend per cardholder'
  AS SELECT match_key, segment, region, total_spend_6m, home_garden_spend_6m FROM BANK.CARDHOLDER_PROFILE;
ALTER VIEW BANK.SHARED_CARDHOLDERS_V SET AGGREGATION POLICY BANK.MIN_GROUP_50;
ALTER VIEW BANK.SHARED_CARDHOLDERS_V MODIFY COLUMN match_key SET PROJECTION POLICY BANK.JOIN_ONLY_KEY;

CREATE OR REPLACE SECURE VIEW PARTNER.SHARED_CUSTOMERS_V
  COMMENT = 'Quillmere Home offer to the room: loyalty tier and 6-month sales per customer'
  AS SELECT match_key, loyalty_tier, sales_6m FROM PARTNER.CUSTOMER_PROFILE;
ALTER VIEW PARTNER.SHARED_CUSTOMERS_V SET AGGREGATION POLICY PARTNER.MIN_GROUP_50;
ALTER VIEW PARTNER.SHARED_CUSTOMERS_V MODIFY COLUMN match_key SET PROJECTION POLICY PARTNER.JOIN_ONLY_KEY;

CREATE OR REPLACE SECURE VIEW PARTNER.SHARED_CAMPAIGN_RESULTS_V
  COMMENT = 'Quillmere Home offer to the room: campaign arm and sales before and during each campaign'
  AS SELECT match_key, campaign_id, campaign_name, arm, sales_pre, sales_during, orders_during FROM PARTNER.CAMPAIGN_RESULTS;
ALTER VIEW PARTNER.SHARED_CAMPAIGN_RESULTS_V SET AGGREGATION POLICY PARTNER.MIN_GROUP_50;
ALTER VIEW PARTNER.SHARED_CAMPAIGN_RESULTS_V MODIFY COLUMN match_key SET PROJECTION POLICY PARTNER.JOIN_ONLY_KEY;

-- ---------------------------------------------------------------------------
-- 6. Shares (provider side). A second account would mount these. Snowflake does
--    not let an account mount its own share, so in this single-account example
--    each party role gets exactly the grants its share carries and reads the
--    other party's views in place.
-- ---------------------------------------------------------------------------
CREATE SHARE IF NOT EXISTS PDCR_BANK_TO_PARTNER COMMENT = 'Orlenby Bank view for the partner clean room';
GRANT USAGE ON DATABASE PARTNER_CLEAN_ROOM_DEMO TO SHARE PDCR_BANK_TO_PARTNER;
GRANT USAGE ON SCHEMA PARTNER_CLEAN_ROOM_DEMO.BANK TO SHARE PDCR_BANK_TO_PARTNER;
GRANT SELECT ON VIEW PARTNER_CLEAN_ROOM_DEMO.BANK.SHARED_CARDHOLDERS_V TO SHARE PDCR_BANK_TO_PARTNER;

CREATE SHARE IF NOT EXISTS PDCR_PARTNER_TO_BANK COMMENT = 'Quillmere Home views for the partner clean room';
GRANT USAGE ON DATABASE PARTNER_CLEAN_ROOM_DEMO TO SHARE PDCR_PARTNER_TO_BANK;
GRANT USAGE ON SCHEMA PARTNER_CLEAN_ROOM_DEMO.PARTNER TO SHARE PDCR_PARTNER_TO_BANK;
GRANT SELECT ON VIEW PARTNER_CLEAN_ROOM_DEMO.PARTNER.SHARED_CUSTOMERS_V TO SHARE PDCR_PARTNER_TO_BANK;
GRANT SELECT ON VIEW PARTNER_CLEAN_ROOM_DEMO.PARTNER.SHARED_CAMPAIGN_RESULTS_V TO SHARE PDCR_PARTNER_TO_BANK;

-- ---------------------------------------------------------------------------
-- 7. The room: registry, requests, approvals, audit
-- ---------------------------------------------------------------------------
CREATE OR REPLACE TABLE ROOM.REGISTRY (
  position INT, party VARCHAR, party_name VARCHAR, object_name VARCHAR, purpose VARCHAR, row_grain VARCHAR,
  join_key VARCHAR, allowed_columns VARCHAR, withheld_columns VARCHAR, min_group_size INT,
  aggregation_policy VARCHAR, projection_policy VARCHAR, share_name VARCHAR
);
INSERT INTO ROOM.REGISTRY VALUES
  (1, 'BANK', 'Orlenby Bank', 'BANK.SHARED_CARDHOLDERS_V', 'Who the cardholders are and what they spend', 'One row per cardholder',
   'match_key (SHA-256 of normalized email)', 'segment, region, total_spend_6m, home_garden_spend_6m',
   'cardholder_id, open_date, transaction detail', 50, 'BANK.MIN_GROUP_50', 'BANK.JOIN_ONLY_KEY on match_key', 'PDCR_BANK_TO_PARTNER'),
  (2, 'PARTNER', 'Quillmere Home', 'PARTNER.SHARED_CUSTOMERS_V', 'Who the partner customers are', 'One row per customer',
   'match_key (SHA-256 of normalized email)', 'loyalty_tier, sales_6m',
   'customer_id, home_region, order detail', 50, 'PARTNER.MIN_GROUP_50', 'PARTNER.JOIN_ONLY_KEY on match_key', 'PDCR_PARTNER_TO_BANK'),
  (3, 'PARTNER', 'Quillmere Home', 'PARTNER.SHARED_CAMPAIGN_RESULTS_V', 'Campaign arm and sales before and during each campaign', 'One row per customer per campaign',
   'match_key (SHA-256 of normalized email)', 'campaign_id, campaign_name, arm, sales_pre, sales_during, orders_during',
   'customer_id, order_id, order dates', 50, 'PARTNER.MIN_GROUP_50', 'PARTNER.JOIN_ONLY_KEY on match_key', 'PDCR_PARTNER_TO_BANK');

CREATE OR REPLACE TABLE ROOM.SEGMENT_REQUESTS (
  request_id VARCHAR, position INT, segment_name VARCHAR, segment_filter VARCHAR, region_filter VARCHAR,
  purpose VARCHAR, requested_by VARCHAR, requested_at TIMESTAMP_NTZ, status VARCHAR, audience_count INT
);
CREATE OR REPLACE TABLE ROOM.APPROVALS (
  request_id VARCHAR, party VARCHAR, decided_by_role VARCHAR, decision VARCHAR, decided_at TIMESTAMP_NTZ
);
CREATE OR REPLACE TABLE ROOM.AUDIT_LOG (
  event_id NUMBER AUTOINCREMENT START 1 INCREMENT 1 ORDER, logged_at TIMESTAMP_NTZ, party VARCHAR, action VARCHAR, detail VARCHAR
);
-- The partner's activation audience. Only the partner can read it; the bank sees a count.
CREATE OR REPLACE TABLE PARTNER.ACTIVATION_AUDIENCE (
  request_id VARCHAR, customer_id VARCHAR, exported_at TIMESTAMP_NTZ
);

-- ---------------------------------------------------------------------------
-- 8. Procedures
-- ---------------------------------------------------------------------------
-- Procedures from earlier versions of this script, so a re-run doesn't leave them callable.
DROP PROCEDURE IF EXISTS ROOM.LOG_EVENT(VARCHAR, VARCHAR);
DROP PROCEDURE IF EXISTS ROOM.REQUEST_SEGMENT(VARCHAR, VARCHAR, VARCHAR, VARCHAR);
DROP PROCEDURE IF EXISTS ROOM.DECIDE_SEGMENT(VARCHAR, VARCHAR);
DROP FUNCTION IF EXISTS ROOM.PARTY_OF(VARCHAR);

-- Every write to the room goes through owner's-rights procedures; neither party
-- role has INSERT, UPDATE or DELETE on the room tables. Inside an owner's-rights
-- procedure CURRENT_ROLE() is the owner, so the calling party comes from which
-- procedure it may call: BANK_* is granted only to PDCR_BANK_ROLE and PARTNER_*
-- only to PDCR_PARTNER_ROLE. The *_AS procedures that do the work are granted to
-- no party role. Segments are defined by fixed fields, never free SQL.
CREATE OR REPLACE PROCEDURE ROOM.REQUEST_SEGMENT_AS(party VARCHAR, segment_name VARCHAR, segment_filter VARCHAR, region_filter VARCHAR, purpose VARCHAR)
  RETURNS VARCHAR LANGUAGE SQL EXECUTE AS OWNER
AS $$
DECLARE
  rid VARCHAR;
BEGIN
  IF (party NOT IN ('BANK', 'PARTNER')) THEN RETURN 'Only a party can request a segment'; END IF;
  IF (segment_filter NOT IN ('Private client', 'Premier', 'Student', 'Small business', 'Everyday')) THEN RETURN 'Unknown segment'; END IF;
  IF (region_filter IS NOT NULL AND region_filter NOT IN ('Northeast', 'Southeast', 'Midwest', 'West')) THEN RETURN 'Unknown region'; END IF;
  rid := (SELECT 'R-' || (101 + COUNT(*))::VARCHAR FROM ROOM.SEGMENT_REQUESTS);
  INSERT INTO ROOM.SEGMENT_REQUESTS
    SELECT :rid, (SELECT COALESCE(MAX(position), 0) + 1 FROM ROOM.SEGMENT_REQUESTS), :segment_name, :segment_filter, :region_filter,
           :purpose, :party, ROOM.BIZ_NOW(), 'Awaiting approval', NULL;
  INSERT INTO ROOM.APPROVALS SELECT :rid, :party, 'PDCR_' || :party || '_ROLE', 'Approved', ROOM.BIZ_NOW();
  INSERT INTO ROOM.AUDIT_LOG (logged_at, party, action, detail)
    SELECT ROOM.BIZ_NOW(), :party, 'Requested segment', :rid || ' ' || :segment_name || ' (requester approval recorded)';
  RETURN rid;
END;
$$;

CREATE OR REPLACE PROCEDURE ROOM.DECIDE_SEGMENT_AS(party VARCHAR, request_id VARCHAR, decision VARCHAR)
  RETURNS VARCHAR LANGUAGE SQL EXECUTE AS OWNER
AS $$
DECLARE
  n INT;
BEGIN
  IF (party NOT IN ('BANK', 'PARTNER')) THEN RETURN 'Only a party can decide'; END IF;
  IF (decision NOT IN ('Approved', 'Rejected')) THEN RETURN 'Decision must be Approved or Rejected'; END IF;
  n := (SELECT COUNT(*) FROM ROOM.SEGMENT_REQUESTS WHERE request_id = :request_id AND status = 'Awaiting approval');
  IF (n = 0) THEN RETURN 'Request is not awaiting approval'; END IF;
  DELETE FROM ROOM.APPROVALS WHERE request_id = :request_id AND party = :party;
  INSERT INTO ROOM.APPROVALS SELECT :request_id, :party, 'PDCR_' || :party || '_ROLE', :decision, ROOM.BIZ_NOW();
  n := (SELECT COUNT(DISTINCT party) FROM ROOM.APPROVALS WHERE request_id = :request_id AND decision = 'Approved');
  UPDATE ROOM.SEGMENT_REQUESTS
     SET status = CASE WHEN :decision = 'Rejected' THEN 'Rejected' WHEN :n = 2 THEN 'Approved' ELSE status END
   WHERE request_id = :request_id;
  INSERT INTO ROOM.AUDIT_LOG (logged_at, party, action, detail)
    SELECT ROOM.BIZ_NOW(), :party, :decision || ' segment', :request_id;
  RETURN decision;
END;
$$;

CREATE OR REPLACE PROCEDURE ROOM.BANK_REQUEST_SEGMENT(segment_name VARCHAR, segment_filter VARCHAR, region_filter VARCHAR, purpose VARCHAR)
  RETURNS VARCHAR LANGUAGE SQL EXECUTE AS OWNER
AS $$
DECLARE r VARCHAR;
BEGIN
  CALL ROOM.REQUEST_SEGMENT_AS('BANK', :segment_name, :segment_filter, :region_filter, :purpose) INTO :r;
  RETURN r;
END;
$$;
CREATE OR REPLACE PROCEDURE ROOM.PARTNER_REQUEST_SEGMENT(segment_name VARCHAR, segment_filter VARCHAR, region_filter VARCHAR, purpose VARCHAR)
  RETURNS VARCHAR LANGUAGE SQL EXECUTE AS OWNER
AS $$
DECLARE r VARCHAR;
BEGIN
  CALL ROOM.REQUEST_SEGMENT_AS('PARTNER', :segment_name, :segment_filter, :region_filter, :purpose) INTO :r;
  RETURN r;
END;
$$;
CREATE OR REPLACE PROCEDURE ROOM.BANK_DECIDE_SEGMENT(request_id VARCHAR, decision VARCHAR)
  RETURNS VARCHAR LANGUAGE SQL EXECUTE AS OWNER
AS $$
DECLARE r VARCHAR;
BEGIN
  CALL ROOM.DECIDE_SEGMENT_AS('BANK', :request_id, :decision) INTO :r;
  RETURN r;
END;
$$;
CREATE OR REPLACE PROCEDURE ROOM.PARTNER_DECIDE_SEGMENT(request_id VARCHAR, decision VARCHAR)
  RETURNS VARCHAR LANGUAGE SQL EXECUTE AS OWNER
AS $$
DECLARE r VARCHAR;
BEGIN
  CALL ROOM.DECIDE_SEGMENT_AS('PARTNER', :request_id, :decision) INTO :r;
  RETURN r;
END;
$$;

-- Export runs with the room's rights: it alone can resolve the overlap to the
-- partner's own customer ids. It writes them where only the partner can read,
-- and refuses an audience below the minimum group size.
CREATE OR REPLACE PROCEDURE ROOM.EXPORT_SEGMENT(request_id VARCHAR)
  RETURNS VARCHAR LANGUAGE SQL EXECUTE AS OWNER
AS $$
DECLARE
  st VARCHAR; seg VARCHAR; reg VARCHAR; n INT; approved INT; rejected INT;
BEGIN
  SELECT status, segment_filter, region_filter INTO :st, :seg, :reg FROM ROOM.SEGMENT_REQUESTS WHERE request_id = :request_id;
  IF (st IS NULL) THEN RETURN 'Unknown request'; END IF;
  -- Count the approvals themselves rather than trust the status column.
  approved := (SELECT COUNT(DISTINCT party) FROM ROOM.APPROVALS WHERE request_id = :request_id AND decision = 'Approved' AND party IN ('BANK', 'PARTNER'));
  rejected := (SELECT COUNT(*) FROM ROOM.APPROVALS WHERE request_id = :request_id AND decision = 'Rejected');
  IF (st <> 'Approved' OR approved < 2 OR rejected > 0) THEN
    RETURN 'Not exported: both parties must approve first (status: ' || st || ', approving parties: ' || approved || ')';
  END IF;
  n := (SELECT COUNT(*) FROM PARTNER.PARTNER_CUSTOMERS pc JOIN BANK.CARDHOLDERS ch ON ch.match_key = pc.match_key
         WHERE ch.segment = :seg AND (:reg IS NULL OR ch.region = :reg));
  IF (n < 50) THEN
    UPDATE ROOM.SEGMENT_REQUESTS SET status = 'Blocked', audience_count = NULL WHERE request_id = :request_id;
    INSERT INTO ROOM.AUDIT_LOG (logged_at, party, action, detail)
      SELECT ROOM.BIZ_NOW(), 'ROOM', 'Blocked export', :request_id || ': audience below the minimum group size of 50';
    RETURN 'Blocked: audience is below the minimum group size of 50';
  END IF;
  DELETE FROM PARTNER.ACTIVATION_AUDIENCE WHERE request_id = :request_id;
  INSERT INTO PARTNER.ACTIVATION_AUDIENCE
    SELECT :request_id, pc.customer_id, ROOM.BIZ_NOW()
    FROM PARTNER.PARTNER_CUSTOMERS pc JOIN BANK.CARDHOLDERS ch ON ch.match_key = pc.match_key
    WHERE ch.segment = :seg AND (:reg IS NULL OR ch.region = :reg);
  UPDATE ROOM.SEGMENT_REQUESTS SET status = 'Exported', audience_count = :n WHERE request_id = :request_id;
  INSERT INTO ROOM.AUDIT_LOG (logged_at, party, action, detail)
    SELECT ROOM.BIZ_NOW(), 'ROOM', 'Exported segment', :request_id || ': ' || :n || ' partner customer ids written to PARTNER.ACTIVATION_AUDIENCE';
  RETURN 'Exported ' || n || ' partner customer ids';
END;
$$;

-- Restores the seeded requests so the example can be replayed.
CREATE OR REPLACE PROCEDURE ROOM.RESET_EXAMPLE()
  RETURNS VARCHAR LANGUAGE SQL EXECUTE AS OWNER
AS $$
BEGIN
  TRUNCATE TABLE ROOM.SEGMENT_REQUESTS; TRUNCATE TABLE ROOM.APPROVALS;
  TRUNCATE TABLE ROOM.AUDIT_LOG; TRUNCATE TABLE PARTNER.ACTIVATION_AUDIENCE;
  INSERT INTO ROOM.SEGMENT_REQUESTS VALUES
    ('R-101', 1, 'Premier overlap', 'Premier', NULL, 'Co-brand card upgrade offer', 'BANK', '2026-06-08 10:14:00', 'Approved', NULL),
    ('R-102', 2, 'Premier overlap, West', 'Premier', 'West', 'Patio Season follow-up in the West', 'PARTNER', '2026-06-24 15:40:00', 'Awaiting approval', NULL),
    ('R-103', 3, 'Private client overlap, Midwest', 'Private client', 'Midwest', 'Private client event invitation', 'BANK', '2026-06-26 09:05:00', 'Awaiting approval', NULL);
  INSERT INTO ROOM.APPROVALS VALUES
    ('R-101', 'BANK', 'PDCR_BANK_ROLE', 'Approved', '2026-06-08 10:14:00'),
    ('R-101', 'PARTNER', 'PDCR_PARTNER_ROLE', 'Approved', '2026-06-09 11:02:00'),
    ('R-102', 'PARTNER', 'PDCR_PARTNER_ROLE', 'Approved', '2026-06-24 15:40:00'),
    ('R-103', 'BANK', 'PDCR_BANK_ROLE', 'Approved', '2026-06-26 09:05:00'),
    ('R-103', 'PARTNER', 'PDCR_PARTNER_ROLE', 'Approved', '2026-06-27 08:31:00');
  UPDATE ROOM.SEGMENT_REQUESTS SET status = 'Approved' WHERE request_id = 'R-103';
  INSERT INTO ROOM.AUDIT_LOG (logged_at, party, action, detail) VALUES
    ('2026-06-01 09:00:00', 'BANK', 'Registered table', 'BANK.SHARED_CARDHOLDERS_V with MIN_GROUP_50 and JOIN_ONLY_KEY'),
    ('2026-06-01 09:20:00', 'PARTNER', 'Registered table', 'PARTNER.SHARED_CUSTOMERS_V and PARTNER.SHARED_CAMPAIGN_RESULTS_V with MIN_GROUP_50 and JOIN_ONLY_KEY'),
    ('2026-06-08 10:14:00', 'BANK', 'Requested segment', 'R-101 Premier overlap (requester approval recorded)'),
    ('2026-06-09 11:02:00', 'PARTNER', 'Approved segment', 'R-101'),
    ('2026-06-24 15:40:00', 'PARTNER', 'Requested segment', 'R-102 Premier overlap, West (requester approval recorded)'),
    ('2026-06-26 09:05:00', 'BANK', 'Requested segment', 'R-103 Private client overlap, Midwest (requester approval recorded)'),
    ('2026-06-27 08:31:00', 'PARTNER', 'Approved segment', 'R-103');
  CALL ROOM.EXPORT_SEGMENT('R-101');
  -- The export's own audit row gets the frozen clock time of the approval day.
  UPDATE ROOM.AUDIT_LOG SET logged_at = '2026-06-09 11:05:00' WHERE action = 'Exported segment' AND detail LIKE 'R-101%';
  UPDATE PARTNER.ACTIVATION_AUDIENCE SET exported_at = '2026-06-09 11:05:00' WHERE request_id = 'R-101';
  RETURN 'reset';
END;
$$;

-- Policies and shares on the room's views, read live by the Setup screen.
CREATE OR REPLACE PROCEDURE ROOM.POLICY_INVENTORY()
  RETURNS TABLE (object_name VARCHAR, policy_kind VARCHAR, policy_name VARCHAR, column_name VARCHAR, status VARCHAR)
  LANGUAGE SQL EXECUTE AS OWNER
AS $$
DECLARE
  q1 VARCHAR; q2 VARCHAR; res RESULTSET;
BEGIN
  -- The policies Snowflake reports on each registered view, plus the views each
  -- share actually carries (this role owns the shares, so it can list their grants).
  SHOW GRANTS TO SHARE PDCR_BANK_TO_PARTNER;
  q1 := LAST_QUERY_ID();
  SHOW GRANTS TO SHARE PDCR_PARTNER_TO_BANK;
  q2 := LAST_QUERY_ID();
  res := (
    SELECT ref_schema_name || '.' || ref_entity_name, policy_kind, policy_schema || '.' || policy_name, ref_column_name, policy_status
    FROM TABLE(PARTNER_CLEAN_ROOM_DEMO.INFORMATION_SCHEMA.POLICY_REFERENCES(REF_ENTITY_NAME => 'PARTNER_CLEAN_ROOM_DEMO.BANK.SHARED_CARDHOLDERS_V', REF_ENTITY_DOMAIN => 'VIEW'))
    UNION ALL
    SELECT ref_schema_name || '.' || ref_entity_name, policy_kind, policy_schema || '.' || policy_name, ref_column_name, policy_status
    FROM TABLE(PARTNER_CLEAN_ROOM_DEMO.INFORMATION_SCHEMA.POLICY_REFERENCES(REF_ENTITY_NAME => 'PARTNER_CLEAN_ROOM_DEMO.PARTNER.SHARED_CUSTOMERS_V', REF_ENTITY_DOMAIN => 'VIEW'))
    UNION ALL
    SELECT ref_schema_name || '.' || ref_entity_name, policy_kind, policy_schema || '.' || policy_name, ref_column_name, policy_status
    FROM TABLE(PARTNER_CLEAN_ROOM_DEMO.INFORMATION_SCHEMA.POLICY_REFERENCES(REF_ENTITY_NAME => 'PARTNER_CLEAN_ROOM_DEMO.PARTNER.SHARED_CAMPAIGN_RESULTS_V', REF_ENTITY_DOMAIN => 'VIEW'))
    UNION ALL
    SELECT SPLIT_PART("name", '.', 2) || '.' || SPLIT_PART("name", '.', 3), 'SHARE', "grantee_name", NULL, "privilege"
    FROM TABLE(RESULT_SCAN(:q1)) WHERE "granted_on" = 'VIEW'
    UNION ALL
    SELECT SPLIT_PART("name", '.', 2) || '.' || SPLIT_PART("name", '.', 3), 'SHARE', "grantee_name", NULL, "privilege"
    FROM TABLE(RESULT_SCAN(:q2)) WHERE "granted_on" = 'VIEW'
    ORDER BY 1, 2, 4);
  RETURN TABLE(res);
END;
$$;

CALL ROOM.RESET_EXAMPLE();

-- ---------------------------------------------------------------------------
-- 9. Grants: each party sees its own raw data plus exactly what the other
--    party's share carries.
-- ---------------------------------------------------------------------------
GRANT USAGE ON DATABASE PARTNER_CLEAN_ROOM_DEMO TO ROLE PDCR_BANK_ROLE;
GRANT USAGE ON DATABASE PARTNER_CLEAN_ROOM_DEMO TO ROLE PDCR_PARTNER_ROLE;
GRANT USAGE ON SCHEMA BANK TO ROLE PDCR_BANK_ROLE;
GRANT USAGE ON SCHEMA PARTNER TO ROLE PDCR_PARTNER_ROLE;
GRANT USAGE ON SCHEMA ROOM TO ROLE PDCR_BANK_ROLE;
GRANT USAGE ON SCHEMA ROOM TO ROLE PDCR_PARTNER_ROLE;

-- Own data
GRANT SELECT ON TABLE BANK.CARDHOLDERS TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON TABLE BANK.CARD_SPEND TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON TABLE BANK.CARDHOLDER_PROFILE TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON VIEW BANK.SHARED_CARDHOLDERS_V TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON TABLE PARTNER.PARTNER_CUSTOMERS TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE PARTNER.PARTNER_CAMPAIGNS TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE PARTNER.CAMPAIGN_EXPOSURE TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE PARTNER.PARTNER_SALES TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE PARTNER.CAMPAIGN_RESULTS TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE PARTNER.CUSTOMER_PROFILE TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE PARTNER.ACTIVATION_AUDIENCE TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON VIEW PARTNER.SHARED_CUSTOMERS_V TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON VIEW PARTNER.SHARED_CAMPAIGN_RESULTS_V TO ROLE PDCR_PARTNER_ROLE;

-- The other party's share, granted in place (see section 6)
GRANT USAGE ON SCHEMA PARTNER TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON VIEW PARTNER.SHARED_CUSTOMERS_V TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON VIEW PARTNER.SHARED_CAMPAIGN_RESULTS_V TO ROLE PDCR_BANK_ROLE;
GRANT USAGE ON SCHEMA BANK TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON VIEW BANK.SHARED_CARDHOLDERS_V TO ROLE PDCR_PARTNER_ROLE;

-- The room
GRANT SELECT ON TABLE ROOM.REGISTRY TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON TABLE ROOM.SEGMENT_REQUESTS TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON TABLE ROOM.APPROVALS TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON TABLE ROOM.AUDIT_LOG TO ROLE PDCR_BANK_ROLE;
GRANT SELECT ON TABLE ROOM.REGISTRY TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE ROOM.SEGMENT_REQUESTS TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE ROOM.APPROVALS TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE ROOM.AUDIT_LOG TO ROLE PDCR_PARTNER_ROLE;
GRANT SELECT ON TABLE PARTNER.PARTNER_CAMPAIGNS TO ROLE PDCR_BANK_ROLE;  -- campaign names and dates, no customers
-- No direct writes: requests, approvals and the audit log change only through
-- the procedures below. RESET_EXAMPLE stays with PDCR_ADMIN_ROLE, its owner.
GRANT USAGE ON PROCEDURE ROOM.BANK_REQUEST_SEGMENT(VARCHAR, VARCHAR, VARCHAR, VARCHAR) TO ROLE PDCR_BANK_ROLE;
GRANT USAGE ON PROCEDURE ROOM.BANK_DECIDE_SEGMENT(VARCHAR, VARCHAR) TO ROLE PDCR_BANK_ROLE;
GRANT USAGE ON PROCEDURE ROOM.PARTNER_REQUEST_SEGMENT(VARCHAR, VARCHAR, VARCHAR, VARCHAR) TO ROLE PDCR_PARTNER_ROLE;
GRANT USAGE ON PROCEDURE ROOM.PARTNER_DECIDE_SEGMENT(VARCHAR, VARCHAR) TO ROLE PDCR_PARTNER_ROLE;
GRANT USAGE ON PROCEDURE ROOM.EXPORT_SEGMENT(VARCHAR) TO ROLE PDCR_BANK_ROLE;
GRANT USAGE ON PROCEDURE ROOM.EXPORT_SEGMENT(VARCHAR) TO ROLE PDCR_PARTNER_ROLE;
GRANT USAGE ON PROCEDURE ROOM.POLICY_INVENTORY() TO ROLE PDCR_BANK_ROLE;
GRANT USAGE ON PROCEDURE ROOM.POLICY_INVENTORY() TO ROLE PDCR_PARTNER_ROLE;

-- Quick check: 60,000 cardholders, 40,000 partner customers.
SELECT (SELECT COUNT(*) FROM BANK.CARDHOLDERS) AS cardholders, (SELECT COUNT(*) FROM PARTNER.PARTNER_CUSTOMERS) AS partner_customers,
       (SELECT COUNT(*) FROM ROOM.SEGMENT_REQUESTS) AS segment_requests;
