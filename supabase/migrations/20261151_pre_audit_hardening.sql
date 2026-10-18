-- 20261151_pre_audit_hardening.sql
-- RECORD of DDL applied live via the Supabase Management API (2026-10-18).
--
-- Pre-audit sweep (database + codebase audit scheduled 2026-10-19 07:00
-- CDT). A full live catalog census found two app tables still outside
-- the house standard after 20261150:
--
-- 1) public.fsm_child_instances (created by 20261148): RLS was OFF. Its
--    FK (case_id -> onboarding_cases(id) ON DELETE CASCADE) and case_id
--    index were already present; only the RLS enable was missing. The
--    table holds per-location franchise child-FSM state incl. applicant
--    case data (jsonb) read/written by src/lib/onboarding/fsm.ts via the
--    pg path.
-- 2) public.seller_remediation_plans (pre-existing store used by the
--    admin A4 remediation desk and the seller performance page, all via
--    the pg path; 0 rows): RLS was OFF and its tenant_id / seller_id /
--    violation_id uuid columns carried NO foreign keys. RLS enabled and
--    the three FKs + B-Tree indexes added (targets sellers(id),
--    tenants(id), seller_violations(id) — all uuid PKs, unambiguous).
--
-- After this migration the public schema has ZERO tables with RLS off.
-- Remaining RLS-off tables platform-wide are Supabase/extension
-- internals only (auth.*, realtime.*, vault.secrets, net.*).

ALTER TABLE public.fsm_child_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_remediation_plans ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'srp_seller_fk') THEN
    ALTER TABLE public.seller_remediation_plans
      ADD CONSTRAINT srp_seller_fk FOREIGN KEY (seller_id) REFERENCES public.sellers(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'srp_tenant_fk') THEN
    ALTER TABLE public.seller_remediation_plans
      ADD CONSTRAINT srp_tenant_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'srp_violation_fk') THEN
    ALTER TABLE public.seller_remediation_plans
      ADD CONSTRAINT srp_violation_fk FOREIGN KEY (violation_id) REFERENCES public.seller_violations(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS srp_seller_idx ON public.seller_remediation_plans (seller_id);
CREATE INDEX IF NOT EXISTS srp_tenant_idx ON public.seller_remediation_plans (tenant_id);
CREATE INDEX IF NOT EXISTS srp_violation_idx ON public.seller_remediation_plans (violation_id);
