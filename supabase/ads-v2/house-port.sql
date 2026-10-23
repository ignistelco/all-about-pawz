-- house-port.sql — Ads v2 house inventory port (run AFTER 20261165).
--
-- Recreates the platform's house campaign under the new subsystem so
-- inventory always has an answer: a system advertiser (the platform
-- itself), one house-tier campaign, its creative(s), its placements,
-- and zero-CPM rate snapshots (house is never billed).
--
-- Source data: the legacy rows preserved by 20261165 as
-- ad_legacy_campaigns / ad_legacy_creatives / ad_legacy_campaign_
-- placements / ad_legacy_placements. The known house campaign is
-- a6cdaf30-f6dc-4b41-a258-da9fd225f2ee ("House — Creator & Affiliate
-- Program", per record 20261163); the script prefers that id and
-- falls back to any legacy campaign whose name starts with 'House'.
-- If no legacy house campaign exists at all, it seeds a minimal one
-- from literals so the port still leaves serving with a house answer.
--
-- Idempotent: re-running changes nothing (guards on the system
-- advertiser's campaign with the ported name).
-- No category rows are written: under adaptation A6 a campaign with
-- no ad_campaign_categories rows is sitewide, which is exactly the
-- house fill behavior.

BEGIN;

-- 1. The system (house) advertiser.
INSERT INTO public.ad_advertisers (user_id, display_name, is_system, status)
SELECT NULL, 'All About Pawz (House)', true, 'active'
 WHERE NOT EXISTS (SELECT 1 FROM public.ad_advertisers WHERE is_system);

-- 2. The house campaign, copied from the legacy row when present.
INSERT INTO public.ad_campaigns
    (advertiser_id, tier_id, name, status, category_match_mode,
     starts_at, ends_at, daily_budget_cents, lifetime_budget_cents)
SELECT a.id,
       (SELECT id FROM public.ad_tiers WHERE code = 'house'),
       lc.name,
       'active',
       'descendants',
       COALESCE(lc.start_date, now() - interval '1 day'),
       COALESCE(lc.end_date,   now() + interval '10 years'),
       0, 0
  FROM public.ad_advertisers a
  JOIN public.ad_legacy_campaigns lc
    ON (lc.id = 'a6cdaf30-f6dc-4b41-a258-da9fd225f2ee'
        OR lc.name LIKE 'House%')
 WHERE a.is_system
   AND NOT EXISTS (
         SELECT 1 FROM public.ad_campaigns c
          WHERE c.advertiser_id = a.id AND c.name = lc.name)
 ORDER BY (lc.id = 'a6cdaf30-f6dc-4b41-a258-da9fd225f2ee') DESC
 LIMIT 1;

-- Fallback: no legacy house campaign anywhere -> seed one.
INSERT INTO public.ad_campaigns
    (advertiser_id, tier_id, name, status, category_match_mode,
     starts_at, ends_at, daily_budget_cents, lifetime_budget_cents)
SELECT a.id,
       (SELECT id FROM public.ad_tiers WHERE code = 'house'),
       'House — Creator & Affiliate Program',
       'active', 'descendants',
       now() - interval '1 day', now() + interval '10 years', 0, 0
  FROM public.ad_advertisers a
 WHERE a.is_system
   AND NOT EXISTS (
         SELECT 1 FROM public.ad_campaigns c WHERE c.advertiser_id = a.id);

-- 3. The campaign's default ad group (creatives live under groups).
INSERT INTO public.ad_campaign_groups (campaign_id, name, status)
SELECT c.id, 'Group 1', 'active'
  FROM public.ad_campaigns c
  JOIN public.ad_advertisers a ON a.id = c.advertiser_id AND a.is_system
 WHERE NOT EXISTS (
         SELECT 1 FROM public.ad_campaign_groups g WHERE g.campaign_id = c.id);

-- 4. Creative(s): copy the legacy house creative(s) when present.
INSERT INTO public.ad_creatives
    (campaign_id, group_id, name, status, asset_url, click_url,
     headline, body, cta, width, height)
SELECT c.id,
       (SELECT g.id FROM public.ad_campaign_groups g
         WHERE g.campaign_id = c.id ORDER BY g.id ASC LIMIT 1),
       COALESCE(NULLIF(lcr.headline, ''), 'House creative'),
       'active',
       COALESCE(lcr.image_url, lcr.companion_image, ''),
       COALESCE(lcr.link_url, lcr.destination_url, '/shop'),
       lcr.headline, lcr.body, COALESCE(lcr.cta, 'Learn more'),
       1200, 628
  FROM public.ad_campaigns c
  JOIN public.ad_advertisers a ON a.id = c.advertiser_id AND a.is_system
  JOIN public.ad_legacy_campaigns lc ON lc.name = c.name
  JOIN public.ad_legacy_creatives lcr ON lcr.campaign_id = lc.id
 WHERE NOT EXISTS (
         SELECT 1 FROM public.ad_creatives x WHERE x.campaign_id = c.id);

-- Fallback creative if the legacy campaign had none.
INSERT INTO public.ad_creatives
    (campaign_id, group_id, name, status, asset_url, click_url,
     headline, body, cta, width, height)
SELECT c.id,
       (SELECT g.id FROM public.ad_campaign_groups g
         WHERE g.campaign_id = c.id ORDER BY g.id ASC LIMIT 1),
       'House creative', 'active', '', '/shop',
       'House — Creator & Affiliate Program', NULL, 'Learn more', 1200, 628
  FROM public.ad_campaigns c
  JOIN public.ad_advertisers a ON a.id = c.advertiser_id AND a.is_system
 WHERE NOT EXISTS (
         SELECT 1 FROM public.ad_creatives x WHERE x.campaign_id = c.id);

-- 5. Placements: the legacy campaign's placements that survived into
--    the new inventory (shop_grid_top is gone by ruling); if the
--    legacy set is empty, attach every active placement.
INSERT INTO public.ad_campaign_placements (campaign_id, placement_id)
SELECT c.id, p.id
  FROM public.ad_campaigns c
  JOIN public.ad_advertisers a ON a.id = c.advertiser_id AND a.is_system
  JOIN public.ad_legacy_campaigns lc ON lc.name = c.name
  JOIN public.ad_legacy_campaign_placements lcp ON lcp.campaign_id = lc.id
  JOIN public.ad_legacy_placements lp ON lp.id = lcp.placement_id
  JOIN public.ad_placements p ON p.code = lp.key
ON CONFLICT DO NOTHING;

INSERT INTO public.ad_campaign_placements (campaign_id, placement_id)
SELECT c.id, p.id
  FROM public.ad_campaigns c
  JOIN public.ad_advertisers a ON a.id = c.advertiser_id AND a.is_system
 CROSS JOIN public.ad_placements p
 WHERE p.active
   AND NOT EXISTS (
         SELECT 1 FROM public.ad_campaign_placements x
          WHERE x.campaign_id = c.id)
ON CONFLICT DO NOTHING;

-- 6. Zero-CPM snapshots for every attached placement (house serves
--    from snapshots like everyone else; it is simply priced at 0).
INSERT INTO public.ad_campaign_rates
    (campaign_id, placement_id, cpm_cents, rate_card_item_id)
SELECT cp.campaign_id, cp.placement_id, 0, NULL
  FROM public.ad_campaign_placements cp
  JOIN public.ad_campaigns c ON c.id = cp.campaign_id
  JOIN public.ad_advertisers a ON a.id = c.advertiser_id AND a.is_system
ON CONFLICT (campaign_id, placement_id) DO NOTHING;

COMMIT;
