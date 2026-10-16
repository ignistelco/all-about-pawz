-- 20261087 — E3 1099-K generation (Admin tree E3).
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- seller_tax_documents is the register (id, tenant_id, seller_id, doc_type,
-- tax_year, document_url, status, created_at) — it carries no amounts.
-- This table is the generation record: one row per (tenant, seller, year)
-- holding the computed 1099-K figures the generated form renders from.
-- filing_status starts 'not_filed': the platform generates the form from
-- recorded seller orders; it does NOT transmit to the IRS, and no code may
-- present a generated form as filed.
-- Idempotent, additive, zero DROP TABLE.

CREATE TABLE IF NOT EXISTS public.seller_1099k_generations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  seller_id uuid NOT NULL,
  tax_year int NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
  gross_amount numeric(14,2) NOT NULL DEFAULT 0,
  transaction_count int NOT NULL DEFAULT 0,
  basis text NOT NULL DEFAULT 'seller_orders gross (non-cancelled, non-refunded)',
  filing_status text NOT NULL DEFAULT 'not_filed' CHECK (filing_status IN ('not_filed','filed','accepted','rejected')),
  tax_document_id uuid,
  generated_by uuid,
  generated_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS seller_1099k_generations_key
  ON public.seller_1099k_generations (tenant_id, seller_id, tax_year);
CREATE INDEX IF NOT EXISTS seller_1099k_generations_year_idx
  ON public.seller_1099k_generations (tenant_id, tax_year);
ALTER TABLE public.seller_1099k_generations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS seller_1099k_generations_select ON public.seller_1099k_generations;
CREATE POLICY seller_1099k_generations_select ON public.seller_1099k_generations FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS seller_1099k_generations_insert ON public.seller_1099k_generations;
CREATE POLICY seller_1099k_generations_insert ON public.seller_1099k_generations FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS seller_1099k_generations_update ON public.seller_1099k_generations;
CREATE POLICY seller_1099k_generations_update ON public.seller_1099k_generations FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS seller_1099k_generations_delete ON public.seller_1099k_generations;
CREATE POLICY seller_1099k_generations_delete ON public.seller_1099k_generations FOR DELETE USING (platform_is_tenant_member(tenant_id));
