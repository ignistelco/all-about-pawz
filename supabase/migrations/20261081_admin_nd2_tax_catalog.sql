-- 20261081 — Admin ND2: E3 tax remittance + exemptions, G3 bundle definitions.
--
-- WHAT THIS MIGRATION DOES
--   1. public.seller_tax_remittance_filings — the sales-tax remittance
--      filing register for seller tax oversight (E3). FINDING: no
--      accounting remittance store exists anywhere in the schema — the
--      Accounting tax surface holds only acct_tax_rules (rates). There is
--      nothing to read remittance state FROM, so this store is the record.
--      Filings are PLATFORM-level by design: tax collected on the platform
--      (e.g. commerce_sale_taxes from POS sales) carries no seller
--      attribution, so a filing has no seller_id — the admin surface states
--      that limit instead of inventing per-seller splits.
--   2. public.seller_tax_exemptions — seller tax-exemption store (E3).
--      No seller tax-exemption store or field existed (exemption flags
--      exist only on customer accounts). One row per certificate on file.
--   3. public.catalog_bundles + public.catalog_bundle_components — bundle
--      DEFINITIONS (G3), admin layer only. Components reference real
--      catalog items (commerce_catalog_items) and optionally the exact
--      SKU (erp_product_skus). Price/stock rollups are computed at read
--      from commerce_prices / inventory movements — never stored.
--   G3 international variants need NO new table: the natural extension
--   point is erp_product_variants.attributes (jsonb), written under the
--   `international` key by /api/admin/catalog/variants, and currency
--   prices ride the existing commerce_price_lists / commerce_prices
--   machinery (one price list per currency, code 'INTL-<CUR>').
--
-- Idempotent throughout: safe to re-apply. Zero DROP TABLE.

-- ---------------------------------------------------------------------------
-- 1. Sales-tax remittance filings (platform-level)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seller_tax_remittance_filings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  jurisdiction text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  tax_collected numeric(14,2),
  amount_remitted numeric(14,2) NOT NULL CHECK (amount_remitted >= 0),
  filed_at date,
  confirmation_number text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'filed', 'accepted', 'amended')),
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS seller_tax_remittance_tenant_period_idx
  ON public.seller_tax_remittance_filings (tenant_id, period_end DESC);

ALTER TABLE public.seller_tax_remittance_filings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seller_tax_remittance_select ON public.seller_tax_remittance_filings;
CREATE POLICY seller_tax_remittance_select ON public.seller_tax_remittance_filings
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS seller_tax_remittance_insert ON public.seller_tax_remittance_filings;
CREATE POLICY seller_tax_remittance_insert ON public.seller_tax_remittance_filings
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS seller_tax_remittance_update ON public.seller_tax_remittance_filings;
CREATE POLICY seller_tax_remittance_update ON public.seller_tax_remittance_filings
  FOR UPDATE USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS seller_tax_remittance_delete ON public.seller_tax_remittance_filings;
CREATE POLICY seller_tax_remittance_delete ON public.seller_tax_remittance_filings
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------
-- 2. Seller tax exemptions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seller_tax_exemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  exemption_type text NOT NULL
    CHECK (exemption_type IN ('resale', 'nonprofit', 'government', 'tribal', 'other')),
  certificate_ref text,
  jurisdiction text,
  valid_from date,
  valid_to date,
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'active', 'expired', 'revoked')),
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);

CREATE INDEX IF NOT EXISTS seller_tax_exemptions_tenant_seller_idx
  ON public.seller_tax_exemptions (tenant_id, seller_id, status);

ALTER TABLE public.seller_tax_exemptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seller_tax_exemptions_select ON public.seller_tax_exemptions;
CREATE POLICY seller_tax_exemptions_select ON public.seller_tax_exemptions
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS seller_tax_exemptions_insert ON public.seller_tax_exemptions;
CREATE POLICY seller_tax_exemptions_insert ON public.seller_tax_exemptions
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS seller_tax_exemptions_update ON public.seller_tax_exemptions;
CREATE POLICY seller_tax_exemptions_update ON public.seller_tax_exemptions
  FOR UPDATE USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS seller_tax_exemptions_delete ON public.seller_tax_exemptions;
CREATE POLICY seller_tax_exemptions_delete ON public.seller_tax_exemptions
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------
-- 3. Bundle definitions (admin definition layer only — no storefront change)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalog_bundles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  name text NOT NULL,
  slug text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'archived')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS catalog_bundles_tenant_slug_key
  ON public.catalog_bundles (tenant_id, slug);

ALTER TABLE public.catalog_bundles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalog_bundles_select ON public.catalog_bundles;
CREATE POLICY catalog_bundles_select ON public.catalog_bundles
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS catalog_bundles_insert ON public.catalog_bundles;
CREATE POLICY catalog_bundles_insert ON public.catalog_bundles
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS catalog_bundles_update ON public.catalog_bundles;
CREATE POLICY catalog_bundles_update ON public.catalog_bundles
  FOR UPDATE USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS catalog_bundles_delete ON public.catalog_bundles;
CREATE POLICY catalog_bundles_delete ON public.catalog_bundles
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

CREATE TABLE IF NOT EXISTS public.catalog_bundle_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  bundle_id uuid NOT NULL REFERENCES public.catalog_bundles(id) ON DELETE CASCADE,
  catalog_item_id uuid NOT NULL REFERENCES public.commerce_catalog_items(id),
  sku_id uuid REFERENCES public.erp_product_skus(id),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS catalog_bundle_components_unique_idx
  ON public.catalog_bundle_components (bundle_id, catalog_item_id);
CREATE INDEX IF NOT EXISTS catalog_bundle_components_item_idx
  ON public.catalog_bundle_components (tenant_id, catalog_item_id);

ALTER TABLE public.catalog_bundle_components ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalog_bundle_components_select ON public.catalog_bundle_components;
CREATE POLICY catalog_bundle_components_select ON public.catalog_bundle_components
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS catalog_bundle_components_insert ON public.catalog_bundle_components;
CREATE POLICY catalog_bundle_components_insert ON public.catalog_bundle_components
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS catalog_bundle_components_update ON public.catalog_bundle_components;
CREATE POLICY catalog_bundle_components_update ON public.catalog_bundle_components
  FOR UPDATE USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS catalog_bundle_components_delete ON public.catalog_bundle_components;
CREATE POLICY catalog_bundle_components_delete ON public.catalog_bundle_components
  FOR DELETE USING (platform_is_tenant_member(tenant_id));
