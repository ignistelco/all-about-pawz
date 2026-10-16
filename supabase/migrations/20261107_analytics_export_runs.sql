-- 20261091 — I4 scheduled exports: the run store.
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- The explorer's saved queries carry their schedule on the definition
-- (seller_report_definitions.definition jsonb: {sql, schedule}); the seller
-- runs store cannot hold admin runs (seller_report_runs.seller_id is NOT
-- NULL), so scheduled admin exports record here: one row per execution
-- with the rendered CSV kept on the row (results are capped at the
-- explorer's 500 rows, so the CSV is bounded), the outcome, and the error
-- when one occurred. definition_id carries no FK on purpose: deleting a
-- saved query must not erase its export history (the name is snapshotted).
-- Idempotent, additive, zero DROP TABLE.

CREATE TABLE IF NOT EXISTS public.analytics_export_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  definition_id uuid,
  definition_name text NOT NULL,
  schedule text,
  status text NOT NULL CHECK (status IN ('succeeded','failed')),
  row_count int,
  truncated boolean NOT NULL DEFAULT false,
  csv_text text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS analytics_export_runs_tenant_idx
  ON public.analytics_export_runs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS analytics_export_runs_definition_idx
  ON public.analytics_export_runs (definition_id, created_at DESC);
ALTER TABLE public.analytics_export_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS analytics_export_runs_select ON public.analytics_export_runs;
CREATE POLICY analytics_export_runs_select ON public.analytics_export_runs FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS analytics_export_runs_insert ON public.analytics_export_runs;
CREATE POLICY analytics_export_runs_insert ON public.analytics_export_runs FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS analytics_export_runs_update ON public.analytics_export_runs;
CREATE POLICY analytics_export_runs_update ON public.analytics_export_runs FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS analytics_export_runs_delete ON public.analytics_export_runs;
CREATE POLICY analytics_export_runs_delete ON public.analytics_export_runs FOR DELETE USING (platform_is_tenant_member(tenant_id));
