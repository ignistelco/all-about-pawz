-- 20261080 — Admin NOT-DONE leaves: seller remediation plans (A4),
-- order → Trust & Safety escalation linkage (C2), and the D3 return-rules
-- store (category windows + legal minimums).
--
-- RECORD + APPLY: this file is the migration of record. Per the standing
-- ruling it is also applied via the Management SQL runner when the
-- database answers; every statement is idempotent (IF NOT EXISTS /
-- ADD COLUMN IF NOT EXISTS) so re-applying is safe.
--
-- WHAT THIS MIGRATION DOES
--   1. public.seller_remediation_plans — the A4 store already exists live
--      (census 2026-10-15: table present, 0 rows, no writer). CREATE IF
--      NOT EXISTS documents the designed shape for fresh environments;
--      the ADD COLUMN statements guarantee every column the admin
--      remediation API (src/app/api/admin/sellers/remediation) writes,
--      whichever shape the live table was born with. No column is ever
--      dropped or retyped here.
--   2. public.seller_investigations.order_id (text — commerce_orders.id
--      is text) + seller_id DROP NOT NULL — the C2 escalation handoff
--      opens an investigation for an order even when the order carries
--      no attributed seller (house order); the appeals precedent
--      (20261072) dropped seller_id NOT NULL for the same reason.
--   3. public.order_cases.investigation_id / escalated_at — the durable
--      case → investigation link for the C2 handoff (the link also rides
--      the case note text, so it survives even before this applies).
--   4. public.return_policy_rules — the D3 store that never existed:
--      platform return windows by scope. scope 'global' = the platform
--      window; scope 'category' = a per-category window (category_id →
--      taxonomy_nodes, category_label as recorded when the node is not
--      linked); is_legal_minimum marks a row as a legal floor — the
--      returns oversight overdue derivation applies
--      max(configured window, legal minimum) and never less than the
--      floor. seller_return_rules (item/listing-scoped) already exists
--      and is NOT touched.

-- ---------------------------------------------------------------------------
-- 1. Seller remediation plans (A4)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seller_remediation_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'active',
  trigger_type text,
  trigger_ref text,
  kpi_key text,
  violation_id uuid,
  title text,
  requirements text,
  deadline timestamptz,
  notes text,
  created_by text,
  completed_at timestamptz,
  completed_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.seller_remediation_plans
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS trigger_type text,
  ADD COLUMN IF NOT EXISTS trigger_ref text,
  ADD COLUMN IF NOT EXISTS kpi_key text,
  ADD COLUMN IF NOT EXISTS violation_id uuid,
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS requirements text,
  ADD COLUMN IF NOT EXISTS deadline timestamptz,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS created_by text,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_by text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS seller_remediation_plans_tenant_seller_idx
  ON public.seller_remediation_plans (tenant_id, seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS seller_remediation_plans_tenant_status_idx
  ON public.seller_remediation_plans (tenant_id, status, deadline);

-- ---------------------------------------------------------------------------
-- 2. Investigation ↔ order linkage (C2 escalation)
-- ---------------------------------------------------------------------------
ALTER TABLE public.seller_investigations
  ADD COLUMN IF NOT EXISTS order_id text;
ALTER TABLE public.seller_investigations
  ALTER COLUMN seller_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS seller_investigations_order_idx
  ON public.seller_investigations (tenant_id, order_id)
  WHERE order_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Order case → investigation link (C2 escalation)
-- ---------------------------------------------------------------------------
ALTER TABLE public.order_cases
  ADD COLUMN IF NOT EXISTS investigation_id uuid,
  ADD COLUMN IF NOT EXISTS escalated_at timestamptz,
  ADD COLUMN IF NOT EXISTS escalated_by text;

-- ---------------------------------------------------------------------------
-- 4. D3 return policy rules — category windows + legal minimums
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.return_policy_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  scope text NOT NULL DEFAULT 'global'
    CHECK (scope IN ('global', 'category')),
  category_id uuid,
  category_label text,
  window_days integer NOT NULL CHECK (window_days > 0 AND window_days <= 3650),
  is_legal_minimum boolean NOT NULL DEFAULT false,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS return_policy_rules_tenant_idx
  ON public.return_policy_rules (tenant_id, scope, is_active);
CREATE UNIQUE INDEX IF NOT EXISTS return_policy_rules_one_global_idx
  ON public.return_policy_rules (tenant_id)
  WHERE scope = 'global' AND is_active AND NOT is_legal_minimum;
CREATE UNIQUE INDEX IF NOT EXISTS return_policy_rules_one_category_idx
  ON public.return_policy_rules (tenant_id, category_id)
  WHERE scope = 'category' AND category_id IS NOT NULL AND is_active AND NOT is_legal_minimum;
CREATE UNIQUE INDEX IF NOT EXISTS return_policy_rules_one_legal_minimum_idx
  ON public.return_policy_rules (tenant_id)
  WHERE is_legal_minimum AND is_active;

ALTER TABLE public.return_policy_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS return_policy_rules_select ON public.return_policy_rules;
CREATE POLICY return_policy_rules_select ON public.return_policy_rules
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS return_policy_rules_insert ON public.return_policy_rules;
CREATE POLICY return_policy_rules_insert ON public.return_policy_rules
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS return_policy_rules_update ON public.return_policy_rules;
CREATE POLICY return_policy_rules_update ON public.return_policy_rules
  FOR UPDATE USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS return_policy_rules_delete ON public.return_policy_rules;
CREATE POLICY return_policy_rules_delete ON public.return_policy_rules
  FOR DELETE USING (platform_is_tenant_member(tenant_id));
