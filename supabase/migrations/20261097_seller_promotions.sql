-- ============================================================================
-- 20261097 · SELLER PROMOTIONS — the seller stamp on commerce_promotions.
--
-- NOT APPLIED by this branch: schema lives in Supabase and is applied by
-- the parent/owner through the Management API; this file is the record
-- of the DDL /api/seller/promotions expects once applied.
--
-- Why: commerce_promotions (live schema, verified against
-- supabase/schema.sql + the admin commerce routes) carries NO seller
-- stamp — id, tenant_id, code (NOT NULL, UNIQUE per tenant), name,
-- promotion_type, value, minimum_subtotal, maximum_discount, start_at,
-- end_at, usage_limit, usage_count, active, is_automatic (20261013),
-- rules, actions. So the seller promotions API was GET-only with
-- `mine` hardcoded false and sellers could never create a promotion.
-- This column is the stamp: a seller-created promotion carries the
-- seller's public.sellers id; platform campaigns carry NULL.
--
-- Intentionally NOT a foreign key and no default/backfill: existing
-- rows are platform campaigns (NULL = not a seller's), and the seller
-- routes scope strictly by seller_id = the signed-in seller.
--
-- The API degrades honestly until this is applied: reads fall back to
-- the legacy seller-less SELECT (mine=false) on Postgres error 42703,
-- and writes answer 503 — never a fake success.
-- ============================================================================

ALTER TABLE public.commerce_promotions
  ADD COLUMN IF NOT EXISTS seller_id uuid;

CREATE INDEX IF NOT EXISTS commerce_promotions_tenant_seller_idx
  ON public.commerce_promotions (tenant_id, seller_id);
