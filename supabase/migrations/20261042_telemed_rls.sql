-- 20261042_telemed_rls.sql
-- Telemedicine foundation — RLS for the five tables created in
-- 20261041_telemed_foundation_tables.sql, in the house archetype A of
-- 20261033_support_rls.sql: per-verb policies bound to
-- public.platform_is_tenant_member(tenant_id).
--
-- HONEST SCOPE NOTE (same as the support pass): the app connects
-- through raw pg (Supavisor) as the postgres role, which BYPASSES RLS
-- (enabled, not FORCED — the house convention). These policies bind
-- PostgREST / auth.uid() connections to tenants the caller actively
-- belongs to; application-path enforcement remains the app layer's
-- tenant scoping. The pre-existing telemed tables (consultation_sessions,
-- prescriptions, veterinarians, …) already carry RLS with their own
-- original auth.uid()-style policies — untouched by this migration.
-- Pharmacy reads of telemed_incidents / telemed_quality_flags are
-- HIPAA-strict at the APP layer (action gates in
-- portal_action_permissions + pharmacy_audit_log), not widened here.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'telemed_referrals','telemed_insurance_claims','telemed_incidents',
    'telemed_session_assignments','telemed_quality_flags'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO public USING (public.platform_is_tenant_member(tenant_id))', t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO public WITH CHECK (public.platform_is_tenant_member(tenant_id))', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO public USING (public.platform_is_tenant_member(tenant_id)) WITH CHECK (public.platform_is_tenant_member(tenant_id))', t || '_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO public USING (public.platform_is_tenant_member(tenant_id))', t || '_delete', t);
  END LOOP;
END
$$;
