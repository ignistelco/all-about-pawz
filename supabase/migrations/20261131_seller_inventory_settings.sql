-- 20261131_seller_inventory_settings.sql
-- Seller inventory settings (Seller Center §C.7): the per-seller
-- low-stock threshold. Until now the threshold was a platform constant
-- (5, lib/sellers/replenishment.ts LOW_STOCK_THRESHOLD) baked into the
-- low-stock surfaces and the replenishment producer, with no store a
-- seller could set. This table is that store: one row per seller,
-- scoped tenant_id + seller_id like every seller_* table, RLS enabled
-- with zero policies (house pattern — access is via the pg data layer
-- with sellerContext scoping). Absence of a row means the platform
-- default of 5. Additive only; touch_updated_at is not touched (the
-- API maintains updated_at explicitly on upsert).

CREATE TABLE IF NOT EXISTS public.seller_inventory_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  low_stock_threshold integer NOT NULL DEFAULT 5
    CHECK (low_stock_threshold >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS seller_inventory_settings_seller_uq
  ON public.seller_inventory_settings (tenant_id, seller_id);

ALTER TABLE public.seller_inventory_settings ENABLE ROW LEVEL SECURITY;
