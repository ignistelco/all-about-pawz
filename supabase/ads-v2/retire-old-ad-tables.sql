-- retire-old-ad-tables.sql — Ads v2 retirement of the sprawl.
--
-- *** DO NOT RUN without an explicit coordinator/Sunny order. ***
-- Run only AFTER: 20261165 applied, house-port.sql applied, the
-- agent/ads-v2 branch deployed, and scripts/prove-ads-v2.mjs passing
-- against the new subsystem. Dropping is irreversible; the legacy
-- tables are the only copy of the old system's history.
--
-- What this drops: every superseded old ad_* table (the renamed
-- ad_legacy_* core, the org-keyed account/billing sprawl, the
-- groups/splits/audiences/programmatic machinery the new serving
-- contract replaces or forbids).
--
-- What this deliberately does NOT drop:
--   * the 14 new subsystem tables (ad_advertisers, ad_tiers,
--     ad_placements, ad_campaigns, ad_campaign_placements,
--     ad_campaign_categories, ad_campaign_targeting, ad_creatives,
--     ad_rate_cards, ad_rate_card_items, ad_campaign_rates,
--     ad_campaign_daily, ad_frequency, ad_events + partitions);
--   * ad_leads, ad_markers, ad_notifications — portal-surface data
--     whose APIs were not part of this rebuild (AdSlot's lead form
--     still posts to /api/ads/leads). Retire them with their surfaces;
--   * seller_ad_campaigns / seller_advertising_enrollments /
--     seller_capabilities — the seller door's enrollment record; the
--     campaigns API was repointed, the enrollment history stays.

BEGIN;

-- The renamed legacy core (was ad_campaigns / ad_creatives /
-- ad_placements / ad_campaign_placements before 20261165).
DROP TABLE IF EXISTS public.ad_legacy_campaign_placements CASCADE;
DROP TABLE IF EXISTS public.ad_legacy_creatives CASCADE;
DROP TABLE IF EXISTS public.ad_legacy_campaigns CASCADE;
DROP TABLE IF EXISTS public.ad_legacy_placements CASCADE;

-- Org-keyed account + billing sprawl (superseded by ad_advertisers
-- and the ad_campaign_daily spend ledger; the Stripe charge writer
-- that read ad_transactions/ad_payment_methods is retired with them).
DROP TABLE IF EXISTS public.ad_transactions CASCADE;
DROP TABLE IF EXISTS public.ad_payment_methods CASCADE;
DROP TABLE IF EXISTS public.ad_accounts CASCADE;
DROP TABLE IF EXISTS public.ad_account_settings CASCADE;
DROP TABLE IF EXISTS public.ad_account_roles CASCADE;
DROP TABLE IF EXISTS public.ad_account_tiers CASCADE;
DROP TABLE IF EXISTS public.ad_account_verifications CASCADE;
DROP TABLE IF EXISTS public.ad_team_members CASCADE;

-- Serving machinery replaced by the new contract.
DROP TABLE IF EXISTS public.ad_analytics CASCADE;
DROP TABLE IF EXISTS public.ad_frequency_caps CASCADE;
DROP TABLE IF EXISTS public.ad_groups CASCADE;
DROP TABLE IF EXISTS public.ad_campaign_splits CASCADE;
DROP TABLE IF EXISTS public.ad_audiences CASCADE;
DROP TABLE IF EXISTS public.ad_campaign_templates CASCADE;
DROP TABLE IF EXISTS public.ad_budget_tiers CASCADE;
DROP TABLE IF EXISTS public.ad_rate_card CASCADE;

-- Auction / programmatic / optimizer surfaces: forbidden by the
-- serving contract (spec section 26), removed with the system that
-- implied them.
DROP TABLE IF EXISTS public.ad_automations CASCADE;
DROP TABLE IF EXISTS public.ad_catalog_feeds CASCADE;
DROP TABLE IF EXISTS public.ad_exchange_partners CASCADE;
DROP TABLE IF EXISTS public.ad_inventory_forecasts CASCADE;
DROP TABLE IF EXISTS public.ad_marketplace_listings CASCADE;
DROP TABLE IF EXISTS public.ad_programmatic_deals CASCADE;
DROP TABLE IF EXISTS public.ad_rebates CASCADE;
DROP TABLE IF EXISTS public.ad_smart_links CASCADE;
DROP TABLE IF EXISTS public.ad_sponsor_campaigns CASCADE;

-- Legacy enum types (only the legacy tables used them).
DROP TYPE IF EXISTS public.ad_campaign_status;
DROP TYPE IF EXISTS public.ad_campaign_objective;

COMMIT;
