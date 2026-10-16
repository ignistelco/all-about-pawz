-- 20261099 · SELLER ADVERTISING EXTRAS — advertising enrollments + sales rewards.
--
-- NOT APPLIED by this branch: schema lives in Supabase and is applied by
-- the parent/owner through the Management API; this file is the record
-- of the DDL the /api/seller/advertising routes expect. Until it is
-- applied those routes answer an honest 503 (code:
-- "advertising_store_missing") and never fake an enrollment or reward.
--
-- seller_advertising_enrollments: the §15.2 enrollment request. The
-- "Enroll in Pawz Shop Business" quick action pointed at the business
-- page, but no enrollment action or store existed — the page only read
-- the capability standing. One row per seller (unique tenant+seller):
-- POST {action:"enroll"} on /api/seller/advertising creates it as
-- 'pending'; the platform's grant decision is what flips
-- seller_capabilities.can_advertise, this row is the request record.
--
-- seller_sales_rewards: the §15.6 rewards record. The rewards page
-- previously cobbled together advertising-type fee-schedule rows and a
-- promotions count because no seller-keyed reward record existed.
-- This is that record: type, amount (cents), status, and the reason it
-- was issued, written by the platform when a reward is issued.
--
-- RLS ENABLED with zero policies, matching the sibling seller stores
-- (20261096 seller_social_posts): the app reaches these through the
-- owner-role pool, scoped by tenant_id + seller_id in the route.

CREATE TABLE IF NOT EXISTS public.seller_advertising_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'declined')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, seller_id)
);
CREATE INDEX IF NOT EXISTS seller_advertising_enrollments_tenant_seller_idx
  ON public.seller_advertising_enrollments (tenant_id, seller_id);
ALTER TABLE public.seller_advertising_enrollments ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.seller_sales_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  reward_type text NOT NULL,
  amount_cents integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued', 'applied', 'expired')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_sales_rewards_tenant_seller_idx
  ON public.seller_sales_rewards (tenant_id, seller_id, created_at DESC);
ALTER TABLE public.seller_sales_rewards ENABLE ROW LEVEL SECURITY;
