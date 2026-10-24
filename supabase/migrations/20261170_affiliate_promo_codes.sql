-- 20261170 — Affiliate promo codes (owner directive 2026-10-23: finish
-- the affiliate center so it works in practice).
--
-- affiliate_coupons maps an affiliate to the commerce_coupons row that
-- is their issued promo code (a coupon under the AFFILIATE-PARTNER
-- promotion, priced by the affiliate.promo_discount_percent setting).
-- One live code per affiliate: UNIQUE(affiliate_id); the coupon row
-- itself carries status/usage, this table is only the ownership map
-- the checkout attribution bridge reads.
--
-- Posture per the standing schema rule: FKs on both relationships,
-- RLS enabled (zero policies = backend-only, the house pattern for the
-- affiliate tables in 20261157), B-Tree indexes on the FK columns.
--
-- Also: one commission per conversion. The commission backfill
-- (lib/affiliate.ts backfillAffiliateCommissionsForOrder) repairs
-- conversions written before the commission writer existed; this
-- partial unique index is its guard, and it protects the writer's own
-- inserts from ever double-paying a conversion.

CREATE TABLE IF NOT EXISTS public.affiliate_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  affiliate_id uuid NOT NULL REFERENCES public.affiliate_profiles(id),
  coupon_id uuid NOT NULL REFERENCES public.commerce_coupons(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (affiliate_id),
  UNIQUE (coupon_id)
);

ALTER TABLE public.affiliate_coupons ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS affiliate_coupons_affiliate_idx
  ON public.affiliate_coupons (affiliate_id);
CREATE INDEX IF NOT EXISTS affiliate_coupons_coupon_idx
  ON public.affiliate_coupons (coupon_id);
CREATE INDEX IF NOT EXISTS affiliate_coupons_tenant_idx
  ON public.affiliate_coupons (tenant_id);

CREATE UNIQUE INDEX IF NOT EXISTS affiliate_commissions_conversion_uidx
  ON public.affiliate_commissions (conversion_id)
  WHERE conversion_id IS NOT NULL;
