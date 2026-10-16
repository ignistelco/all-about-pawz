-- 20261092 — J5 AI budget alert log.
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- One row per (tenant, period) breach that was actually notified: the
-- evaluation writes the alert here AND delivers employee_notifications in
-- the same action; the UNIQUE (tenant_id, period) constraint is the
-- dedupe — a period breach alerts once, never on every check.
-- Idempotent, additive, zero DROP TABLE.

CREATE TABLE IF NOT EXISTS public.ai_budget_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  period text NOT NULL,
  limit_usd numeric(14,2) NOT NULL,
  observed_spend numeric(14,2) NOT NULL,
  notified_count int NOT NULL DEFAULT 0,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_budget_alerts_tenant_period_key
  ON public.ai_budget_alerts (tenant_id, period);
ALTER TABLE public.ai_budget_alerts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_budget_alerts_select ON public.ai_budget_alerts;
CREATE POLICY ai_budget_alerts_select ON public.ai_budget_alerts FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_budget_alerts_insert ON public.ai_budget_alerts;
CREATE POLICY ai_budget_alerts_insert ON public.ai_budget_alerts FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_budget_alerts_update ON public.ai_budget_alerts;
CREATE POLICY ai_budget_alerts_update ON public.ai_budget_alerts FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_budget_alerts_delete ON public.ai_budget_alerts;
CREATE POLICY ai_budget_alerts_delete ON public.ai_budget_alerts FOR DELETE USING (platform_is_tenant_member(tenant_id));
