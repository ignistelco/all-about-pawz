-- 20261038_support_steps34_rls.sql
-- Support Desk enterprise schema, build-order STEPS 3-4 (final slice) —
-- spec §0/§18: RLS on every new table, in the exact archetypes of
-- 20261033_support_rls.sql (same honest scope note applies: the app
-- connects as the postgres role via raw pg, which bypasses RLS; these
-- policies bind PostgREST / auth.uid() connections).
--
-- Archetype choices per table:
--   * support_channel_threads — archetype A (tenant-owned). §5 grants
--     are ticket-scoped; a channel-thread map is tenant infrastructure
--     and does not inherit grant sight.
--   * §6/§9 ticket side tables — the ticket-child archetype (SELECT:
--     own tenant OR support_grant_access view; writes: own tenant).
--   * dmca_takedown_log — events archetype (SELECT + INSERT only;
--     UPDATE/DELETE have no policy, mirroring its immutability trigger).
--   * dmca_designated_agent, support_notifications — archetype A.
--   * support_jobs — tightened archetype: tenant member for tenant
--     rows; NULL-tenant (platform-level) rows are admin-only.

-- ── Archetype A tables ─────────────────────────────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'support_channel_threads','dmca_designated_agent','support_notifications'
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

-- ── Ticket-child tables (§6 side tables + §9 actions) ─────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'dmca_counter_notices','dmca_strikes','privacy_request_details',
    'chargeback_details','support_case_details','support_actions'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO public USING (public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(ticket_id, ''view''))', t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO public WITH CHECK (public.platform_is_tenant_member(tenant_id))', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO public USING (public.platform_is_tenant_member(tenant_id)) WITH CHECK (public.platform_is_tenant_member(tenant_id))', t || '_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO public USING (public.platform_is_tenant_member(tenant_id))', t || '_delete', t);
  END LOOP;
END
$$;

-- ── dmca_takedown_log: append-only at the policy layer too ────────
ALTER TABLE public.dmca_takedown_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dmca_takedown_log_select ON public.dmca_takedown_log;
CREATE POLICY dmca_takedown_log_select ON public.dmca_takedown_log
  FOR SELECT TO public USING (
    public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(ticket_id, 'view')
  );
DROP POLICY IF EXISTS dmca_takedown_log_insert ON public.dmca_takedown_log;
CREATE POLICY dmca_takedown_log_insert ON public.dmca_takedown_log
  FOR INSERT TO public WITH CHECK (public.platform_is_tenant_member(tenant_id));

-- ── support_jobs: tenant rows for members, platform rows admin-only
ALTER TABLE public.support_jobs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_jobs_select ON public.support_jobs;
CREATE POLICY support_jobs_select ON public.support_jobs
  FOR SELECT TO public USING (
    public.platform_is_tenant_member(tenant_id)
    OR (tenant_id IS NULL AND public.platform_is_admin())
  );
DROP POLICY IF EXISTS support_jobs_insert ON public.support_jobs;
CREATE POLICY support_jobs_insert ON public.support_jobs
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    OR (tenant_id IS NULL AND public.platform_is_admin())
  );
DROP POLICY IF EXISTS support_jobs_update ON public.support_jobs;
CREATE POLICY support_jobs_update ON public.support_jobs
  FOR UPDATE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    OR (tenant_id IS NULL AND public.platform_is_admin())
  ) WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    OR (tenant_id IS NULL AND public.platform_is_admin())
  );
DROP POLICY IF EXISTS support_jobs_delete ON public.support_jobs;
CREATE POLICY support_jobs_delete ON public.support_jobs
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(tenant_id)
    OR (tenant_id IS NULL AND public.platform_is_admin())
  );
