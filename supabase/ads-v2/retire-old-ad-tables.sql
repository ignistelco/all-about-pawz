-- retire-old-ad-tables.sql — Ads v2 retirement of the serving sprawl.
--
-- *** DO NOT RUN without an explicit coordinator/Sunny order. ***
-- Run only AFTER: 20261165 applied, house-port.sql applied, the
-- agent/ads-v2 branch deployed, and scripts/prove-ads-v2.mjs passing
-- against the new subsystem. Dropping is irreversible; the legacy
-- tables are the only copy of the old system's history.
--
-- SCOPE (narrowed by the 2026-10-23 steering refinements): this drops
-- ONLY what the new subsystem replaces outright, plus the auction /
-- programmatic tables the serving contract forbids (spec section 26;
-- tree nodes AC5 and U17-as-programmatic are NOT PART OF THIS ENGINE).
--
-- Everything else from the sprawl is RETAINED, because it backs a
-- tree surface classified (b) workflow or (c) admin/compliance in
-- supabase/ads-v2/ADS-TREE-NODE-MAP.md. Retained, with their nodes:
--   * ad_accounts, ad_payment_methods, ad_transactions — AB8/AB9:
--     the existing payments/billing system. (ad_accounts is superseded
--     as identity by ad_advertisers; it is retained until the billing
--     surfaces are repointed, then it can retire on a separate order.)
--   * ad_account_tiers  — AB7 business account tier (existing system;
--     a SEPARATE concept from ad_tiers delivery tiers, kept separate).
--   * ad_budget_tiers   — Y10 commercial recommendation data.
--   * ad_rebates        — Y11 rebate offers (admin/compliance).
--   * ad_account_verifications — AB4 business verification records.
--   * ad_team_members   — AB5/AB6 current stand-in until a generic
--     business-membership system exists (named dependency; no
--     ad-specific RBAC is invented by this build).
--   * ad_account_settings, ad_account_roles — portal account surfaces.
--   * ad_audiences      — Z1/Z3 saved-audience definitions (portal).
--   * ad_campaign_templates — W5 launch templates (portal).
--   * ad_automations    — W6/W7 automation surfaces (portal).
--   * ad_catalog_feeds  — AC1/AC2 catalog setup (portal).
--   * ad_inventory_forecasts — Y9/U19 forecast service cache.
--   * ad_sponsor_campaigns   — U18 sponsor surface (portal).
--   * ad_smart_links    — W8 smart links (portal).
--   * ad_marketplace_listings — AC catalog/commerce surface (portal).
--   * ad_leads, ad_markers, ad_notifications — AA3/AA4 lead subsystem
--     and AC4 notifications (portal data; ad_leads is the lead store —
--     it is NOT part of the serving schema and does not retire here).

BEGIN;

-- The renamed legacy core (was ad_campaigns / ad_creatives /
-- ad_placements / ad_campaign_placements before 20261165), replaced
-- by the subsystem tables of the same names.
DROP TABLE IF EXISTS public.ad_legacy_campaign_placements CASCADE;
DROP TABLE IF EXISTS public.ad_legacy_creatives CASCADE;
DROP TABLE IF EXISTS public.ad_legacy_campaigns CASCADE;
DROP TABLE IF EXISTS public.ad_legacy_placements CASCADE;

-- Serving machinery the new contract replaces outright:
--   ad_analytics      -> ad_events + ad_campaign_daily
--   ad_frequency_caps -> ad_tiers.frequency_cap_daily + ad_frequency
--   ad_groups         -> ad_campaign_groups (creatives) +
--                        campaign-level placements/categories/targeting
--   ad_campaign_splits -> ad_experiments + ad_experiment_variants
--   ad_rate_card      -> ad_rate_cards + ad_rate_card_items
DROP TABLE IF EXISTS public.ad_analytics CASCADE;
DROP TABLE IF EXISTS public.ad_frequency_caps CASCADE;
DROP TABLE IF EXISTS public.ad_groups CASCADE;
DROP TABLE IF EXISTS public.ad_campaign_splits CASCADE;
DROP TABLE IF EXISTS public.ad_rate_card CASCADE;

-- Auction / programmatic: forbidden by the serving contract.
DROP TABLE IF EXISTS public.ad_exchange_partners CASCADE;
DROP TABLE IF EXISTS public.ad_programmatic_deals CASCADE;

-- Legacy enum types (only the dropped legacy tables used them).
DROP TYPE IF EXISTS public.ad_campaign_status;
DROP TYPE IF EXISTS public.ad_campaign_objective;

COMMIT;
