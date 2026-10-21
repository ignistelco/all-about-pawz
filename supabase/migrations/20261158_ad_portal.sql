-- RECORD ONLY (schema applied directly to live Supabase 2026-10-21).
-- Ad Center data layer: the 8 ad_* tables adapted from the Musicosy
-- adportal source schema (supabase/migrations/20260815200000_full_schema.sql
-- in musixkube/adportal), which the imported portal UI was built against.
--
-- AAPAWZ adaptations vs. the source schema:
--   (a) ad_markers.episode_id -> content_ref: plain nullable uuid, NO
--       foreign key (podcast_episodes does not exist on this platform).
--   (b) ad_creatives.audio_url is NULLABLE (creatives here are image /
--       text / video for a pet marketplace, not podcast audio), and the
--       table gains the display columns the serving API needs:
--       headline, body, image_url, link_url.
--   (c) ad_accounts and ad_campaigns carry tenant_id (multi-tenant bridge;
--       organizations remains the owning account object, as in the source).
--   (d) ad_analytics gains creative_id / event_type / placement so serves
--       and clicks can be recorded per creative while keeping the source's
--       daily-metric columns (impressions / clicks / reach / spend /
--       conversions) as the counters on each event row.
--   (e) uuid_generate_v4() -> gen_random_uuid() (built-in).
-- RLS is enabled on all 8 tables; all access is server-side (service role
-- / pg pool), matching the affiliate and developer portal tables.

DO $$ BEGIN
  CREATE TYPE public.ad_campaign_status AS ENUM ('draft', 'active', 'paused', 'completed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.ad_campaign_objective AS ENUM ('brand_awareness', 'traffic', 'engagement', 'lead_generation', 'app_installs', 'sales');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.ad_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid UNIQUE NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  tenant_id uuid,
  name text NOT NULL,
  status text DEFAULT 'active',
  verified boolean DEFAULT false,
  tier text DEFAULT 'standard',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  tenant_id uuid,
  name text NOT NULL,
  objective public.ad_campaign_objective NOT NULL,
  delivery_goal text NOT NULL,
  status public.ad_campaign_status DEFAULT 'draft',
  budget_strategy text DEFAULT 'auto',
  daily_budget double precision,
  lifetime_budget double precision,
  spent double precision DEFAULT 0,
  split_test boolean DEFAULT false,
  cbo boolean DEFAULT true,
  special_category text,
  start_date timestamptz,
  end_date timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  name text NOT NULL,
  budget double precision,
  placements text[],
  targeting jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivery_type text DEFAULT 'standard',
  frequency_capping jsonb,
  status text DEFAULT 'draft',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_creatives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  audio_url text,
  companion_image text,
  logo text,
  headline text,
  body text,
  image_url text,
  link_url text,
  cta text NOT NULL DEFAULT 'Learn more',
  destination_url text NOT NULL DEFAULT '/shop',
  status text DEFAULT 'draft',
  impressions integer DEFAULT 0,
  clicks integer DEFAULT 0,
  ctr double precision DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_audiences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  criteria jsonb NOT NULL DEFAULT '{}'::jsonb,
  size integer DEFAULT 0,
  reach integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  first_name text,
  last_name text,
  email text,
  phone text,
  source text NOT NULL,
  status text DEFAULT 'new',
  metadata jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_analytics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  creative_id uuid REFERENCES public.ad_creatives(id) ON DELETE SET NULL,
  event_type text,
  placement text,
  date timestamptz DEFAULT now(),
  impressions integer DEFAULT 0,
  reach integer DEFAULT 0,
  clicks integer DEFAULT 0,
  spend double precision DEFAULT 0,
  conversions integer DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_markers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_ref uuid,
  position double precision NOT NULL DEFAULT 0,
  type text NOT NULL DEFAULT 'ad',
  duration integer NOT NULL DEFAULT 0,
  enabled boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Adaptation columns, idempotent if a table pre-existed without them.
ALTER TABLE public.ad_accounts ADD COLUMN IF NOT EXISTS tenant_id uuid;
ALTER TABLE public.ad_campaigns ADD COLUMN IF NOT EXISTS tenant_id uuid;
ALTER TABLE public.ad_creatives ADD COLUMN IF NOT EXISTS headline text;
ALTER TABLE public.ad_creatives ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE public.ad_creatives ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE public.ad_creatives ADD COLUMN IF NOT EXISTS link_url text;
ALTER TABLE public.ad_analytics ADD COLUMN IF NOT EXISTS creative_id uuid REFERENCES public.ad_creatives(id) ON DELETE SET NULL;
ALTER TABLE public.ad_analytics ADD COLUMN IF NOT EXISTS event_type text;
ALTER TABLE public.ad_analytics ADD COLUMN IF NOT EXISTS placement text;
ALTER TABLE public.ad_markers ADD COLUMN IF NOT EXISTS content_ref uuid;

CREATE INDEX IF NOT EXISTS idx_ad_campaigns_organization_id ON public.ad_campaigns(organization_id);
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_status ON public.ad_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_tenant_id ON public.ad_campaigns(tenant_id);
CREATE INDEX IF NOT EXISTS idx_ad_groups_campaign_id ON public.ad_groups(campaign_id);
CREATE INDEX IF NOT EXISTS idx_ad_creatives_campaign_id ON public.ad_creatives(campaign_id);
CREATE INDEX IF NOT EXISTS idx_ad_analytics_campaign_id ON public.ad_analytics(campaign_id);
CREATE INDEX IF NOT EXISTS idx_ad_analytics_creative_id ON public.ad_analytics(creative_id);

ALTER TABLE public.ad_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_creatives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_audiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_analytics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_markers ENABLE ROW LEVEL SECURITY;

-- ==========================================================================
-- FULL ADS TREE EXPANSION (Sunny, 2026-10-21) — the canonical Ads Tree is
-- the spec; the 8 source tables above are only a slice. Section mapping:
--   O  Business Dashboard  -> views/queries over ad_campaigns + ad_analytics
--   Y  Campaigns           -> ad_campaigns (+ declaration/delivery fields),
--                             ad_campaign_splits, ad_budget_tiers, ad_rebates,
--                             ad_groups, ad_placements +
--                             ad_campaign_placements, ad_frequency_caps
--   Z  Audience & Creative -> ad_audiences (+ targeting), ad_creatives
--                             (+ companion/AV-sync fields)
--   AA Analytics & Leads   -> ad_analytics, ad_leads
--   AB Account             -> ad_accounts, ad_account_verifications,
--                             ad_team_members, ad_account_roles,
--                             ad_account_tiers, ad_payment_methods,
--                             ad_transactions
--   AC Catalog / Commerce  -> ad_catalog_feeds, ad_notifications,
--                             ad_exchange_partners, ad_programmatic_deals
--   Settings (tree 2.6/2.7)-> ad_account_settings (kind marketing|branding)
--   Creator surfaces       -> ad_campaign_templates, ad_automations,
--                             ad_smart_links
--   Ad ops (U15–U19)       -> audience targeting, ad_frequency_caps,
--                             ad_marketplace_listings, ad_sponsor_campaigns,
--                             ad_inventory_forecasts
-- ==========================================================================

-- Y3: special ad category declaration; Y14: delivery fields on campaigns.
ALTER TABLE public.ad_campaigns ADD COLUMN IF NOT EXISTS special_category_declaration text;
ALTER TABLE public.ad_campaigns ADD COLUMN IF NOT EXISTS special_category_declared_at timestamptz;
ALTER TABLE public.ad_campaigns ADD COLUMN IF NOT EXISTS special_category_declared_by uuid;
ALTER TABLE public.ad_campaigns ADD COLUMN IF NOT EXISTS delivery_type text DEFAULT 'standard';
ALTER TABLE public.ad_campaigns ADD COLUMN IF NOT EXISTS delivery_schedule jsonb;

-- Z (U15): explicit targeting (geo / device / demographic) on audiences.
ALTER TABLE public.ad_audiences ADD COLUMN IF NOT EXISTS targeting jsonb DEFAULT '{}'::jsonb;

-- Z7: AV companion sync on creatives.
ALTER TABLE public.ad_creatives ADD COLUMN IF NOT EXISTS companion_creative_id uuid REFERENCES public.ad_creatives(id) ON DELETE SET NULL;
ALTER TABLE public.ad_creatives ADD COLUMN IF NOT EXISTS av_sync jsonb;

-- Y5–Y10: budget tiers (recommendation bands campaigns can attach to).
CREATE TABLE IF NOT EXISTS public.ad_budget_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  min_daily_budget double precision,
  max_daily_budget double precision,
  recommendation text,
  features jsonb DEFAULT '{}'::jsonb,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.ad_campaigns ADD COLUMN IF NOT EXISTS budget_tier_id uuid REFERENCES public.ad_budget_tiers(id) ON DELETE SET NULL;

-- Y4: split testing.
CREATE TABLE IF NOT EXISTS public.ad_campaign_splits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  variant text NOT NULL,
  weight double precision NOT NULL DEFAULT 50,
  creative_id uuid REFERENCES public.ad_creatives(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Y11: rebate offers.
CREATE TABLE IF NOT EXISTS public.ad_rebates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES public.ad_campaigns(id) ON DELETE SET NULL,
  name text NOT NULL,
  rebate_type text NOT NULL DEFAULT 'credit',
  amount double precision,
  percent double precision,
  conditions jsonb DEFAULT '{}'::jsonb,
  status text DEFAULT 'active',
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Y13: placement inventory — the real shop real estate. `key` is what the
-- serving API's ?placement= takes and what AdSlot mounts pass.
CREATE TABLE IF NOT EXISTS public.ad_placements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text UNIQUE NOT NULL,
  name text NOT NULL,
  surface text NOT NULL,
  slot text,
  dimensions text,
  width integer,
  height integer,
  active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_campaign_placements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  placement_id uuid NOT NULL REFERENCES public.ad_placements(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  UNIQUE (campaign_id, placement_id)
);

-- Y14 / U16: frequency capping.
CREATE TABLE IF NOT EXISTS public.ad_frequency_caps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  group_id uuid REFERENCES public.ad_groups(id) ON DELETE CASCADE,
  max_impressions integer NOT NULL DEFAULT 3,
  window_hours integer NOT NULL DEFAULT 24,
  scope text NOT NULL DEFAULT 'user',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- AB4: account verification.
CREATE TABLE IF NOT EXISTS public.ad_account_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'business',
  status text NOT NULL DEFAULT 'pending',
  documents jsonb DEFAULT '[]'::jsonb,
  notes text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- AB5: team members.
CREATE TABLE IF NOT EXISTS public.ad_team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  user_id uuid,
  invited_email text,
  role text NOT NULL DEFAULT 'member',
  status text NOT NULL DEFAULT 'invited',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- AB6: roles + permissions (account_id null = platform-wide role).
CREATE TABLE IF NOT EXISTS public.ad_account_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  role text NOT NULL,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- AB7: tier definitions (ad_accounts.tier names one of these).
CREATE TABLE IF NOT EXISTS public.ad_account_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text UNIQUE NOT NULL,
  spend_threshold double precision DEFAULT 0,
  benefits jsonb DEFAULT '{}'::jsonb,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- AB8: payment methods.
CREATE TABLE IF NOT EXISTS public.ad_payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'stripe',
  provider_ref text,
  method_type text NOT NULL DEFAULT 'card',
  brand text,
  last4 text,
  is_default boolean DEFAULT false,
  status text DEFAULT 'active',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- AB9: transactions (charges, credits, refunds).
CREATE TABLE IF NOT EXISTS public.ad_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES public.ad_campaigns(id) ON DELETE SET NULL,
  type text NOT NULL DEFAULT 'charge',
  amount double precision NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'pending',
  provider_ref text,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- AC: catalog feeds — link ad accounts to the commerce catalog.
CREATE TABLE IF NOT EXISTS public.ad_catalog_feeds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  name text NOT NULL,
  source text NOT NULL DEFAULT 'commerce_catalog',
  status text DEFAULT 'active',
  item_count integer DEFAULT 0,
  last_sync_at timestamptz,
  settings jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- AC4: notifications.
CREATE TABLE IF NOT EXISTS public.ad_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  user_id uuid,
  type text NOT NULL DEFAULT 'info',
  title text NOT NULL,
  body text,
  read_at timestamptz,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

-- AC5: SSP / exchange partners + programmatic deals.
CREATE TABLE IF NOT EXISTS public.ad_exchange_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  protocol text NOT NULL DEFAULT 'openrtb',
  endpoint text,
  status text DEFAULT 'active',
  revenue_share double precision,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_programmatic_deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.ad_exchange_partners(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES public.ad_campaigns(id) ON DELETE SET NULL,
  deal_type text NOT NULL DEFAULT 'preferred',
  floor_price double precision,
  status text DEFAULT 'active',
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Settings (tree 2.6 marketing / 2.7 branding), one row per account+kind.
CREATE TABLE IF NOT EXISTS public.ad_account_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('marketing', 'branding')),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (account_id, kind)
);

-- Creator surfaces (W5–W10, P3): templates, automations, smart links.
CREATE TABLE IF NOT EXISTS public.ad_campaign_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text,
  objective public.ad_campaign_objective,
  template jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_automations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  account_id uuid REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  name text NOT NULL,
  trigger_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  action_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ad_smart_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid REFERENCES public.ad_campaigns(id) ON DELETE SET NULL,
  slug text UNIQUE NOT NULL,
  destination_url text NOT NULL,
  title text,
  metadata jsonb DEFAULT '{}'::jsonb,
  clicks integer DEFAULT 0,
  active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- U17: programmatic marketplace listings.
CREATE TABLE IF NOT EXISTS public.ad_marketplace_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES public.ad_accounts(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  placement_keys text[],
  price_model text DEFAULT 'cpm',
  floor_price double precision,
  status text DEFAULT 'draft',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- U18: sponsor campaigns (dedicated table for clarity).
CREATE TABLE IF NOT EXISTS public.ad_sponsor_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  sponsor_name text NOT NULL,
  sponsor_logo_url text,
  sponsor_url text,
  disclosure text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text DEFAULT 'active',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- U19: inventory forecasts (snapshot rows per placement per day).
CREATE TABLE IF NOT EXISTS public.ad_inventory_forecasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  placement_id uuid NOT NULL REFERENCES public.ad_placements(id) ON DELETE CASCADE,
  date date NOT NULL,
  projected_impressions integer DEFAULT 0,
  booked_impressions integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  UNIQUE (placement_id, date)
);

CREATE INDEX IF NOT EXISTS idx_ad_campaign_splits_campaign ON public.ad_campaign_splits(campaign_id);
CREATE INDEX IF NOT EXISTS idx_ad_campaign_placements_campaign ON public.ad_campaign_placements(campaign_id);
CREATE INDEX IF NOT EXISTS idx_ad_campaign_placements_placement ON public.ad_campaign_placements(placement_id);
CREATE INDEX IF NOT EXISTS idx_ad_transactions_account ON public.ad_transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_ad_team_members_account ON public.ad_team_members(account_id);
CREATE INDEX IF NOT EXISTS idx_ad_inventory_forecasts_placement ON public.ad_inventory_forecasts(placement_id);

ALTER TABLE public.ad_budget_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_campaign_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_rebates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_campaign_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_frequency_caps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_account_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_account_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_account_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_catalog_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_exchange_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_programmatic_deals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_account_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_campaign_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_automations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_smart_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_marketplace_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_sponsor_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_inventory_forecasts ENABLE ROW LEVEL SECURITY;

-- Placement inventory seed — the real shop real estate.
INSERT INTO public.ad_placements (key, name, surface, slot, dimensions) VALUES
  ('shop_grid_top', 'Shop — Above Product Grid', 'shop', 'grid_top', 'full-width banner'),
  ('shop_sidebar', 'Shop — Sidebar', 'shop', 'sidebar', 'sidebar rail'),
  ('pdp_below_gallery', 'Product Page — Below Gallery', 'pdp', 'below_gallery', 'full-width banner'),
  ('pdp_sidebar', 'Product Page — Sidebar', 'pdp', 'sidebar', 'sidebar rail'),
  ('cart_cross_sell', 'Bag — Cross-sell', 'cart', 'cross_sell', 'full-width banner'),
  ('home_hero_secondary', 'Home — Secondary Hero', 'home', 'hero_secondary', 'hero companion')
ON CONFLICT (key) DO NOTHING;

-- House seed (applied live 2026-10-21): the platform's own organization,
-- ad account, and one ACTIVE house campaign promoting the affiliate
-- program, so ad serving returns real content from day one. The campaign
-- is placed on every placement (ad_groups.placements + the
-- ad_campaign_placements join rows).
INSERT INTO public.organizations (name, slug, tenant_id, description)
SELECT 'All About Pawz', 'all-about-pawz', 'b2a3b20c-9816-5518-92db-f9395c063acd',
       'House organization for All About Pawz platform programs (developers, ads).'
WHERE NOT EXISTS (SELECT 1 FROM public.organizations WHERE slug = 'all-about-pawz');

INSERT INTO public.ad_accounts (organization_id, tenant_id, name, status, verified, tier)
SELECT o.id, o.tenant_id, 'All About Pawz (House)', 'active', true, 'standard'
  FROM public.organizations o WHERE o.slug = 'all-about-pawz'
ON CONFLICT (organization_id) DO NOTHING;

INSERT INTO public.ad_campaigns (organization_id, tenant_id, name, objective, delivery_goal, status)
SELECT o.id, o.tenant_id, 'House — Creator & Affiliate Program', 'traffic', 'affiliate signups', 'active'
  FROM public.organizations o WHERE o.slug = 'all-about-pawz'
   AND NOT EXISTS (SELECT 1 FROM public.ad_campaigns c WHERE c.name = 'House — Creator & Affiliate Program');

INSERT INTO public.ad_groups (campaign_id, name, placements, targeting, status)
SELECT c.id, 'House — All Placements',
       ARRAY['shop_grid_top','shop_sidebar','pdp_below_gallery','pdp_sidebar','cart_cross_sell','home_hero_secondary'],
       '{}'::jsonb, 'active'
  FROM public.ad_campaigns c
 WHERE c.name = 'House — Creator & Affiliate Program'
   AND NOT EXISTS (SELECT 1 FROM public.ad_groups g WHERE g.campaign_id = c.id);

INSERT INTO public.ad_creatives (campaign_id, headline, body, cta, link_url, destination_url, status)
SELECT c.id,
       'Your pet content can make a difference.',
       'Join the All About Pawz creator & affiliate community — share products your audience loves and earn commissions on every attributed order.',
       'Become an affiliate', '/affiliate', '/affiliate', 'active'
  FROM public.ad_campaigns c
 WHERE c.name = 'House — Creator & Affiliate Program'
   AND NOT EXISTS (SELECT 1 FROM public.ad_creatives cr WHERE cr.campaign_id = c.id);

INSERT INTO public.ad_campaign_placements (campaign_id, placement_id)
SELECT c.id, p.id FROM public.ad_campaigns c, public.ad_placements p
 WHERE c.name = 'House — Creator & Affiliate Program'
ON CONFLICT DO NOTHING;
