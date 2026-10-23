-- 20261163 — House campaign PLP placements (record of a live data fix,
-- applied 2026-10-23 via the Management API; this file is the record,
-- per house discipline the live apply is the mechanism).
--
-- Problem (ship-ads trace, 2026-10-23): the shop's three AdSlot mounts
-- (Marketplace.tsx: plp_in_grid, plp_below_grid, plp_right_rail) could
-- never serve. The only live campaign — the house campaign "House —
-- Creator & Affiliate Program" (a6cdaf30-f6dc-4b41-a258-da9fd225f2ee) —
-- predates the BL-13 PLP placement rows: its ad group placements and
-- its ad_campaign_placements rows covered only the older keys
-- (shop_grid_top, shop_sidebar, pdp_*, home_hero_secondary,
-- cart_cross_sell). /api/ads/serve's admission logic therefore
-- returned zero creatives for every PLP slot while PDP served.
--
-- Fix applied live (data only; no schema change):
--   1. The house campaign's ad group (df997e8e-069a-4f4c-9654-2dc17a43e976)
--      placements gained plp_in_grid, plp_below_grid, plp_right_rail.
--   2. ad_campaign_placements gained the matching 3 rows (6 -> 9).
-- Verified after apply by running serve's admission query for
-- placement=plp_in_grid: the house creative is admitted.
--
-- New advertiser campaigns were never blocked: the create form lists
-- every active ad_placements key (GET /api/ads/placements) and the
-- campaigns POST validates group placements against the same keys.

UPDATE public.ad_groups
   SET placements = (
         SELECT array_agg(DISTINCT x)
           FROM unnest(placements || ARRAY['plp_in_grid','plp_below_grid','plp_right_rail']) AS x
       )
 WHERE id = 'df997e8e-069a-4f4c-9654-2dc17a43e976';

INSERT INTO public.ad_campaign_placements (campaign_id, placement_id)
SELECT 'a6cdaf30-f6dc-4b41-a258-da9fd225f2ee', p.id
  FROM public.ad_placements p
 WHERE p.key IN ('plp_in_grid','plp_below_grid','plp_right_rail')
   AND NOT EXISTS (
         SELECT 1 FROM public.ad_campaign_placements cp
          WHERE cp.campaign_id = 'a6cdaf30-f6dc-4b41-a258-da9fd225f2ee'
            AND cp.placement_id = p.id
       );
