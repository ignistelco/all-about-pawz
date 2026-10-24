-- 20261169 — Ads v2 finish: schema completions for the v2 portal APIs.
-- RECORD ONLY — applied directly to live Supabase 2026-10-24 (owner
-- ruling: schema changes execute via the Management API; migration
-- files are the record of what was applied).
--
-- Three v2 tables were created by 20261165 without columns the portal
-- APIs were written against, which made three production endpoints
-- return 503 while the engine itself served fine:
--   * ad_placements.description — GET /api/ads/placements selects it
--     (the placement catalog the campaign wizard, estimates tool and
--     inventory surfaces read). Added + seeded with truthful
--     placement descriptions for the 8 v2 placements.
--   * ad_campaign_groups.updated_at — GET /api/ads/groups selects it
--     and PATCH sets it. Added (default now()).
--   * ad_creatives.updated_at — GET /api/ads/creatives selects it.
--     Added (default now()).
ALTER TABLE public.ad_placements
  ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.ad_campaign_groups
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.ad_creatives
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.ad_placements SET description = CASE code
  WHEN 'shop_sidebar'       THEN 'Shop pages — right rail, under the primary rail slot.'
  WHEN 'pdp_below_gallery'  THEN 'Product page — below the image gallery.'
  WHEN 'pdp_sidebar'        THEN 'Product page — right column, under the product details.'
  WHEN 'cart_cross_sell'    THEN 'Bag page — cross-sell below your bag.'
  WHEN 'home_hero_secondary' THEN 'Home page — below the hero.'
  WHEN 'plp_right_rail'     THEN 'Shop pages — far-right rail beside the results.'
  WHEN 'plp_in_grid'        THEN 'Shop pages — within the product grid, between cards.'
  WHEN 'plp_below_grid'     THEN 'Shop pages — below the product grid.'
END WHERE description IS NULL;
