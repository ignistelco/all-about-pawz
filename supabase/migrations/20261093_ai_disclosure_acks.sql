-- 20261093 — J6 disclosure acknowledgment stores (customer + telemedicine).
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- Seller acknowledgments already live in public.seller_ai_disclosures
-- (feature-keyed). These two stores mirror that shape for the audiences
-- that had none: customers (keyed to their customer record + auth user)
-- and telemedicine actors (vet / pharmacy, keyed to the auth user).
-- Idempotent, additive, zero DROP TABLE.

CREATE TABLE IF NOT EXISTS public.customer_ai_disclosure_acks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  customer_id uuid,
  user_id uuid,
  feature text NOT NULL,
  acknowledged_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS customer_ai_disclosure_acks_key
  ON public.customer_ai_disclosure_acks (tenant_id, customer_id, feature) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS customer_ai_disclosure_acks_tenant_idx
  ON public.customer_ai_disclosure_acks (tenant_id, acknowledged_at DESC);
ALTER TABLE public.customer_ai_disclosure_acks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS customer_ai_disclosure_acks_select ON public.customer_ai_disclosure_acks;
CREATE POLICY customer_ai_disclosure_acks_select ON public.customer_ai_disclosure_acks FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS customer_ai_disclosure_acks_insert ON public.customer_ai_disclosure_acks;
CREATE POLICY customer_ai_disclosure_acks_insert ON public.customer_ai_disclosure_acks FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS customer_ai_disclosure_acks_update ON public.customer_ai_disclosure_acks;
CREATE POLICY customer_ai_disclosure_acks_update ON public.customer_ai_disclosure_acks FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS customer_ai_disclosure_acks_delete ON public.customer_ai_disclosure_acks;
CREATE POLICY customer_ai_disclosure_acks_delete ON public.customer_ai_disclosure_acks FOR DELETE USING (platform_is_tenant_member(tenant_id));

CREATE TABLE IF NOT EXISTS public.telemed_ai_disclosure_acks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  user_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('vet','pharmacy')),
  feature text NOT NULL,
  acknowledged_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS telemed_ai_disclosure_acks_key
  ON public.telemed_ai_disclosure_acks (tenant_id, user_id, feature);
CREATE INDEX IF NOT EXISTS telemed_ai_disclosure_acks_tenant_idx
  ON public.telemed_ai_disclosure_acks (tenant_id, acknowledged_at DESC);
ALTER TABLE public.telemed_ai_disclosure_acks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS telemed_ai_disclosure_acks_select ON public.telemed_ai_disclosure_acks;
CREATE POLICY telemed_ai_disclosure_acks_select ON public.telemed_ai_disclosure_acks FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS telemed_ai_disclosure_acks_insert ON public.telemed_ai_disclosure_acks;
CREATE POLICY telemed_ai_disclosure_acks_insert ON public.telemed_ai_disclosure_acks FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS telemed_ai_disclosure_acks_update ON public.telemed_ai_disclosure_acks;
CREATE POLICY telemed_ai_disclosure_acks_update ON public.telemed_ai_disclosure_acks FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS telemed_ai_disclosure_acks_delete ON public.telemed_ai_disclosure_acks;
CREATE POLICY telemed_ai_disclosure_acks_delete ON public.telemed_ai_disclosure_acks FOR DELETE USING (platform_is_tenant_member(tenant_id));
