-- 20261101 — J2 AI prompt A/B tests.
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- The assignment math already lives in src/lib/ai/ab-tests.ts (deterministic
-- FNV-1a bucketing); this is the store it was missing: test definitions plus
-- one assignment row per (test, subject) — the first assignment sticks
-- (UNIQUE), so a subject never flips variants mid-test. Per-variant counts
-- on the admin face are counted from ai_ab_assignments, nothing else.
-- Idempotent, additive, zero DROP TABLE.

CREATE TABLE IF NOT EXISTS public.ai_ab_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  name text NOT NULL,
  prompt_id uuid,
  control_prompt text NOT NULL DEFAULT '',
  variant_prompt text NOT NULL DEFAULT '',
  traffic_split int NOT NULL DEFAULT 50 CHECK (traffic_split BETWEEN 0 AND 100),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','running','paused','completed')),
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_ab_tests_tenant_idx ON public.ai_ab_tests (tenant_id, status);
ALTER TABLE public.ai_ab_tests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_ab_tests_select ON public.ai_ab_tests;
CREATE POLICY ai_ab_tests_select ON public.ai_ab_tests FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_ab_tests_insert ON public.ai_ab_tests;
CREATE POLICY ai_ab_tests_insert ON public.ai_ab_tests FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_ab_tests_update ON public.ai_ab_tests;
CREATE POLICY ai_ab_tests_update ON public.ai_ab_tests FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_ab_tests_delete ON public.ai_ab_tests;
CREATE POLICY ai_ab_tests_delete ON public.ai_ab_tests FOR DELETE USING (platform_is_tenant_member(tenant_id));

CREATE TABLE IF NOT EXISTS public.ai_ab_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  test_id uuid NOT NULL REFERENCES public.ai_ab_tests(id) ON DELETE CASCADE,
  subject_key text NOT NULL,
  variant text NOT NULL CHECK (variant IN ('control','variant')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_ab_assignments_key ON public.ai_ab_assignments (test_id, subject_key);
CREATE INDEX IF NOT EXISTS ai_ab_assignments_test_idx ON public.ai_ab_assignments (tenant_id, test_id);
ALTER TABLE public.ai_ab_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_ab_assignments_select ON public.ai_ab_assignments;
CREATE POLICY ai_ab_assignments_select ON public.ai_ab_assignments FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_ab_assignments_insert ON public.ai_ab_assignments;
CREATE POLICY ai_ab_assignments_insert ON public.ai_ab_assignments FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_ab_assignments_update ON public.ai_ab_assignments;
CREATE POLICY ai_ab_assignments_update ON public.ai_ab_assignments FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_ab_assignments_delete ON public.ai_ab_assignments;
CREATE POLICY ai_ab_assignments_delete ON public.ai_ab_assignments FOR DELETE USING (platform_is_tenant_member(tenant_id));
