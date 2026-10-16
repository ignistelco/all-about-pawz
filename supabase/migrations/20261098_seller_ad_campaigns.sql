-- 20261098 · SELLER AD CAMPAIGNS — the seller's own advertising campaigns.
--
-- NOT APPLIED by this branch: schema lives in Supabase and is applied by
-- the parent/owner through the Management API; this file is the record
-- of the DDL the /api/seller/advertising routes expect. Until it is
-- applied those routes answer an honest 503 (code:
-- "advertising_store_missing") and never fake a campaign.
--
-- Why this store exists: Advertising §15.3/§15.7 had no campaign store
-- at all — no page, no table, no API — so Create/Manage campaign quick
-- actions landed on the capability gate page. This is the missing
-- store: one row per campaign the seller creates, scoped by
-- tenant_id + seller_id in the routes.
--
-- listing_id is the seller's governed listing id
-- (public.seller_listings.id / the catalog listing the campaigns page
-- offers). It is intentionally NOT a foreign key: a campaign record
-- must survive its listing being edited or removed, the same way an
-- order record survives its product (20261096 convention).
-- RLS ENABLED with zero policies, matching the sibling seller stores
-- (20261096 seller_social_posts): the app reaches it through the
-- owner-role pool, scoped by tenant_id + seller_id in the route.

CREATE TABLE IF NOT EXISTS public.seller_ad_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  name text NOT NULL,
  campaign_type text NOT NULL DEFAULT 'sponsored'
    CHECK (campaign_type IN ('sponsored', 'sem', 'flash')),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'paused', 'ended')),
  budget_cents integer NOT NULL DEFAULT 0,
  spent_cents integer NOT NULL DEFAULT 0,
  starts_at timestamptz,
  ends_at timestamptz,
  listing_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_ad_campaigns_tenant_seller_idx
  ON public.seller_ad_campaigns (tenant_id, seller_id);
ALTER TABLE public.seller_ad_campaigns ENABLE ROW LEVEL SECURITY;
