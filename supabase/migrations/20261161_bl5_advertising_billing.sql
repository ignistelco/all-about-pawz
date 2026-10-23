-- 20261161 — BL-5 advertising build (record only; applied live via the
-- Supabase Management API on 2026-10-23 per the owner's schema doctrine).
--
-- 1. ad_analytics.viewer_key — serve now carries a viewer identity
--    (signed-in user id or anonymous viewer cookie) so frequency caps
--    (ad_frequency_caps) can be enforced per viewer (B11.4).
-- 2. ad_accounts.stripe_customer_id — the billing writer charges the ad
--    account's own Stripe customer (B11.2 item 3).
-- 3. PLP placements — the shop product-listing slots the design reserves
--    (right rail / in-grid / below grid; never above the content) plus
--    their rate-card rows so serve can price them.

ALTER TABLE public.ad_analytics ADD COLUMN IF NOT EXISTS viewer_key text;
CREATE INDEX IF NOT EXISTS ad_analytics_viewer_idx
  ON public.ad_analytics (campaign_id, viewer_key, created_at);

ALTER TABLE public.ad_accounts ADD COLUMN IF NOT EXISTS stripe_customer_id text;

-- 4. ad_campaigns.brand_suitability — the census names brand_suitability
--    a dead setting the create form binds to nothing; the column did not
--    exist anywhere in the live schema, so it is created here and the
--    campaign create/edit APIs persist it.
ALTER TABLE public.ad_campaigns ADD COLUMN IF NOT EXISTS brand_suitability text;

INSERT INTO public.ad_placements (key, name, surface, slot, active) VALUES
  ('plp_right_rail', 'Shop — Right Rail', 'shop', 'right_rail', true),
  ('plp_in_grid',     'Shop — In Grid',    'shop', 'in_grid',    true),
  ('plp_below_grid', 'Shop — Below Grid', 'shop', 'below_grid', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.ad_rate_card (placement_key, model, cpm_cents, currency, active) VALUES
  ('plp_right_rail', 'cpm', 1200, 'USD', true),
  ('plp_in_grid',    'cpm', 1000, 'USD', true),
  ('plp_below_grid', 'cpm', 1000, 'USD', true)
ON CONFLICT DO NOTHING;
