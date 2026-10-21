-- 20261160 — Ad rate card (record only; applied live in Supabase 2026-10-21).
-- Database-driven ad pricing: CPM in cents per placement key. The serve
-- endpoint reads this card per impression, accrues spend to
-- ad_analytics.spend and ad_campaigns.spent, and stops serving a campaign
-- once spent reaches its lifetime budget. 'default' is the fallback row.
CREATE TABLE IF NOT EXISTS public.ad_rate_card (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  placement_key text NOT NULL UNIQUE,
  model text NOT NULL DEFAULT 'cpm',
  cpm_cents integer NOT NULL DEFAULT 1000,
  currency text NOT NULL DEFAULT 'USD',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ad_rate_card ENABLE ROW LEVEL SECURITY;
INSERT INTO public.ad_rate_card (placement_key, cpm_cents) VALUES
  ('shop_grid_top', 1200), ('shop_sidebar', 800), ('pdp_below_gallery', 1500),
  ('pdp_sidebar', 1000), ('cart_cross_sell', 1800), ('home_hero_secondary', 2000),
  ('default', 1000)
ON CONFLICT (placement_key) DO NOTHING;
