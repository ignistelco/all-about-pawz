-- 20261080 · SELLER SOCIAL POSTS — the record of "post once, push out".
--
-- NOT APPLIED by this branch: schema lives in Supabase and is applied by
-- the parent/owner through the Management API; this file is the record
-- of the DDL the /api/seller/social route expects. Until it is applied
-- the route degrades honestly (a live Pinterest push is reported with
-- recorded:false / recordStatus:"pending") and never fakes a record.
--
-- Why this store exists: sellers push a listing out to social networks
-- to drive traffic back to the platform, and the platform needs the
-- durable record of each push — which listing, which network, the
-- network's own id/URL for the post, and whether it published or was
-- rejected. No seller social/share store existed before this (grep:
-- seller_social / social_posts returned nothing).
--
-- listing_id is the seller's catalog listing id
-- (public.commerce_catalog_items.id — the id /api/seller/products and
-- the seller listings surface carry). It is intentionally NOT a foreign
-- key: a push record must survive its listing being edited or removed,
-- the same way an order record survives its product.
-- RLS ENABLED with zero policies, matching the sibling seller stores
-- (20261071 seller_live_streams): the app reaches it through the
-- owner-role pool, scoped by tenant_id + seller_id in the route.

CREATE TABLE IF NOT EXISTS public.seller_social_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  network text NOT NULL
    CHECK (network IN ('pinterest', 'facebook', 'x', 'whatsapp', 'threads', 'instagram', 'tiktok', 'email', 'link')),
  listing_id uuid,
  external_id text,
  external_url text,
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('published', 'failed')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_social_posts_tenant_seller_idx
  ON public.seller_social_posts (tenant_id, seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS seller_social_posts_listing_idx
  ON public.seller_social_posts (listing_id, created_at DESC)
  WHERE listing_id IS NOT NULL;
ALTER TABLE public.seller_social_posts ENABLE ROW LEVEL SECURITY;
