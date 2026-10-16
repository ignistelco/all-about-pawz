-- 20261088 — G1 GTIN registry (Admin tree G1).
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- Finding: commerce_catalog_items carries no GTIN/UPC column; erp_product_skus.barcode
-- is the nearest field and is unpopulated on every SKU. This registry is the
-- real store: one row per GTIN assignment, keyed to the canonical item.
-- A product may carry several codes (e.g. unit UPC + case GTIN-14); exactly
-- one primary per item is enforced by the partial unique index.
-- Idempotent, additive, zero DROP TABLE.

CREATE TABLE IF NOT EXISTS public.catalog_gtins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  catalog_item_id uuid NOT NULL REFERENCES public.commerce_catalog_items(id) ON DELETE CASCADE,
  gtin text NOT NULL CHECK (gtin ~ '^[0-9]{8}$|^[0-9]{12}$|^[0-9]{13}$|^[0-9]{14}$'),
  gtin_type text NOT NULL CHECK (gtin_type IN ('GTIN-8','UPC-A','GTIN-13','GTIN-14')),
  is_primary boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'admin' CHECK (source IN ('admin','seller','import','supplier_feed')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_gtins_tenant_gtin_key ON public.catalog_gtins (tenant_id, gtin);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_gtins_primary_per_item ON public.catalog_gtins (tenant_id, catalog_item_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS catalog_gtins_item_idx ON public.catalog_gtins (tenant_id, catalog_item_id);
ALTER TABLE public.catalog_gtins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS catalog_gtins_select ON public.catalog_gtins;
CREATE POLICY catalog_gtins_select ON public.catalog_gtins FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS catalog_gtins_insert ON public.catalog_gtins;
CREATE POLICY catalog_gtins_insert ON public.catalog_gtins FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS catalog_gtins_update ON public.catalog_gtins;
CREATE POLICY catalog_gtins_update ON public.catalog_gtins FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS catalog_gtins_delete ON public.catalog_gtins;
CREATE POLICY catalog_gtins_delete ON public.catalog_gtins FOR DELETE USING (platform_is_tenant_member(tenant_id));
