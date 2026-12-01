-- =============================================================================
-- Partner Data Clean Room: cleanup
-- Removes everything sql/setup.sql created. Safe to run more than once.
-- =============================================================================
USE ROLE ACCOUNTADMIN;

-- Setup grants PDCR_ADMIN_ROLE to SYSADMIN, so ACCOUNTADMIN can drop what it owns.
DROP SHARE IF EXISTS PDCR_BANK_TO_PARTNER;
DROP SHARE IF EXISTS PDCR_PARTNER_TO_BANK;
DROP DATABASE IF EXISTS PARTNER_CLEAN_ROOM_DEMO;
DROP WAREHOUSE IF EXISTS PDCR_WH;
DROP ROLE IF EXISTS PDCR_BANK_ROLE;
DROP ROLE IF EXISTS PDCR_PARTNER_ROLE;
DROP ROLE IF EXISTS PDCR_ADMIN_ROLE;

-- Should all return no rows.
SHOW SHARES LIKE 'PDCR%';
SHOW DATABASES LIKE 'PARTNER_CLEAN_ROOM_DEMO';
SHOW WAREHOUSES LIKE 'PDCR_WH';
SHOW ROLES LIKE 'PDCR%';
