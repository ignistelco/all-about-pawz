-- 20261101 · SELLER DATA PROCESSING — declaration + DPA acceptances (§16.5).
--
-- NOT APPLIED by this branch: schema lives in Supabase and is applied by
-- the parent/owner through the Management API; this file is the record
-- of the DDL the /api/seller/integrations/data-processing route expects.
-- Until it is applied the route answers an honest 503 (42P01) and never
-- pretends a declaration saved or an addendum was signed.
--
-- RLS ENABLED with zero policies, matching the sibling seller stores
-- (20261096 seller_social_posts): the app reaches these tables through
-- the owner-role pool, scoped by tenant_id + seller_id in the route.
--
-- seller_dpa_acceptances.policy_id references the published addendum row
-- in public.seller_policies by value; it is intentionally NOT a foreign
-- key so an acceptance record survives the policy row being revised —
-- version + signer + signed_at are the durable evidence.

CREATE TABLE IF NOT EXISTS public.seller_data_processing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  data_categories text[] NOT NULL DEFAULT '{}',
  purposes text,
  subprocessors text,
  retention text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, seller_id)
);
CREATE INDEX IF NOT EXISTS seller_data_processing_tenant_seller_idx
  ON public.seller_data_processing (tenant_id, seller_id);
ALTER TABLE public.seller_data_processing ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.seller_dpa_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  policy_id uuid,
  version text,
  signer_name text NOT NULL,
  signed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_dpa_acceptances_tenant_seller_idx
  ON public.seller_dpa_acceptances (tenant_id, seller_id, signed_at DESC);
ALTER TABLE public.seller_dpa_acceptances ENABLE ROW LEVEL SECURITY;
