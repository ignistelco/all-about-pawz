-- 20261033_support_rls.sql
-- Support Desk enterprise schema, build-order STEPS 1-2 (final slice) —
-- spec §0/§18: RLS on every support table.
--
-- HONEST SCOPE NOTE (read before trusting these policies): the app
-- connects through raw pg (Supavisor) as the postgres role, which
-- BYPASSES RLS (RLS is enabled here, not FORCED — the house
-- convention). These policies therefore bind exactly what the house
-- helpers bind: any PostgREST / auth.uid() connection (anon,
-- authenticated) is restricted to tenants the caller actively belongs
-- to (platform_is_tenant_member includes the platform-admin arm),
-- plus the §5 grant arm where the spec grants cross-tenant sight.
-- Application-path enforcement remains the app layer's tenant
-- scoping until the §20 step-6 fixture suite + rewire. No stronger
-- claim is made.

-- ── Cross-table lookup helpers ─────────────────────────────────────
-- Policies that look sideways (ticket -> grants, dmca -> ticket,
-- grants -> ticket) must NOT subquery the other table directly: the
-- other table's policies look back and Postgres raises 42P17
-- (infinite recursion detected in policy) — proven live in this pass.
-- These SECURITY DEFINER helpers read the row directly (the house
-- platform_is_tenant_member uses the same pattern).
CREATE OR REPLACE FUNCTION public.support_ticket_tenant_id(p_ticket_id uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$ SELECT tenant_id FROM public.support_tickets WHERE id = p_ticket_id $$;

CREATE OR REPLACE FUNCTION public.support_grant_access(p_ticket_id uuid, p_min_level text DEFAULT 'view')
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.support_ticket_access_grants g
     WHERE g.ticket_id = p_ticket_id
       AND g.revoked_at IS NULL
       AND (p_min_level = 'view' OR g.level = 'collaborate')
       AND public.platform_is_tenant_member(g.grantee_tenant_id))
$$;

-- ── Archetype A: plain tenant-owned tables ─────────────────────────
-- own tenant (or platform admin) for all four verbs.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'support_ticket_counters','support_organizations','support_contacts',
    'support_team_members','support_staff_skills','support_signatures',
    'support_drafts','support_notification_prefs'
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

-- ── Archetype B: scoped configuration (master rows tenant_id NULL) ─
-- master-scope rows are readable by any caller and writable only by
-- platform admins; tenant rows follow archetype A.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'support_business_hours','support_holidays','support_sla_policies',
    'support_teams','support_categories','support_channels',
    'support_escalation_rules','support_routing_rules','support_queues',
    'support_macros','support_canned_replies','support_templates',
    'support_automations'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO public USING (tenant_id IS NULL OR public.platform_is_tenant_member(tenant_id))', t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO public WITH CHECK ((tenant_id IS NULL AND public.platform_is_admin()) OR public.platform_is_tenant_member(tenant_id))', t || '_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO public USING ((tenant_id IS NULL AND public.platform_is_admin()) OR public.platform_is_tenant_member(tenant_id)) WITH CHECK ((tenant_id IS NULL AND public.platform_is_admin()) OR public.platform_is_tenant_member(tenant_id))', t || '_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO public USING ((tenant_id IS NULL AND public.platform_is_admin()) OR public.platform_is_tenant_member(tenant_id))', t || '_delete', t);
  END LOOP;
END
$$;

-- ── support_tickets: own tenant + §5 grant arm ─────────────────────
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_tickets_select ON public.support_tickets;
CREATE POLICY support_tickets_select ON public.support_tickets
  FOR SELECT TO public USING (
    public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(id, 'view')
  );
DROP POLICY IF EXISTS support_tickets_insert ON public.support_tickets;
CREATE POLICY support_tickets_insert ON public.support_tickets
  FOR INSERT TO public WITH CHECK (public.platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_tickets_update ON public.support_tickets;
CREATE POLICY support_tickets_update ON public.support_tickets
  FOR UPDATE TO public USING (
    public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(id, 'collaborate')
  ) WITH CHECK (
    public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(id, 'collaborate')
  );
DROP POLICY IF EXISTS support_tickets_delete ON public.support_tickets;
CREATE POLICY support_tickets_delete ON public.support_tickets
  FOR DELETE TO public USING (public.platform_is_tenant_member(tenant_id));

-- ── support_ticket_events: append-only at the policy layer too ────
-- SELECT (own tenant or grant) + INSERT (own tenant). No UPDATE or
-- DELETE policy exists: both verbs are denied for RLS-bound roles,
-- mirroring the immutability trigger.
ALTER TABLE public.support_ticket_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_ticket_events_select ON public.support_ticket_events;
CREATE POLICY support_ticket_events_select ON public.support_ticket_events
  FOR SELECT TO public USING (
    public.platform_is_tenant_member(tenant_id) OR public.support_grant_access(ticket_id, 'view')
  );
DROP POLICY IF EXISTS support_ticket_events_insert ON public.support_ticket_events;
CREATE POLICY support_ticket_events_insert ON public.support_ticket_events
  FOR INSERT TO public WITH CHECK (public.platform_is_tenant_member(tenant_id));

-- ── Ticket-child tables: own tenant; SELECT also via grant ────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'support_attachments','support_ticket_participants',
    'support_links','support_ticket_relations'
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

-- ── dmca_details: tenancy flows through its ticket ────────────────
ALTER TABLE public.dmca_details ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dmca_details_select ON public.dmca_details;
CREATE POLICY dmca_details_select ON public.dmca_details
  FOR SELECT TO public USING (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
    OR public.support_grant_access(ticket_id, 'view')
  );
DROP POLICY IF EXISTS dmca_details_insert ON public.dmca_details;
CREATE POLICY dmca_details_insert ON public.dmca_details
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
  );
DROP POLICY IF EXISTS dmca_details_update ON public.dmca_details;
CREATE POLICY dmca_details_update ON public.dmca_details
  FOR UPDATE TO public USING (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
  ) WITH CHECK (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
  );

-- ── Contact children: tenancy flows through the contact ───────────
-- (support_contacts policies are self-contained, so a direct EXISTS
-- is safe here — no cycle.)
ALTER TABLE public.support_contact_orgs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_contact_orgs_select ON public.support_contact_orgs;
CREATE POLICY support_contact_orgs_select ON public.support_contact_orgs
  FOR SELECT TO public USING (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_orgs.contact_id AND public.platform_is_tenant_member(c.tenant_id)));
DROP POLICY IF EXISTS support_contact_orgs_insert ON public.support_contact_orgs;
CREATE POLICY support_contact_orgs_insert ON public.support_contact_orgs
  FOR INSERT TO public WITH CHECK (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_orgs.contact_id AND public.platform_is_tenant_member(c.tenant_id)));
DROP POLICY IF EXISTS support_contact_orgs_update ON public.support_contact_orgs;
CREATE POLICY support_contact_orgs_update ON public.support_contact_orgs
  FOR UPDATE TO public USING (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_orgs.contact_id AND public.platform_is_tenant_member(c.tenant_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_orgs.contact_id AND public.platform_is_tenant_member(c.tenant_id)));
DROP POLICY IF EXISTS support_contact_orgs_delete ON public.support_contact_orgs;
CREATE POLICY support_contact_orgs_delete ON public.support_contact_orgs
  FOR DELETE TO public USING (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_orgs.contact_id AND public.platform_is_tenant_member(c.tenant_id)));

ALTER TABLE public.support_contact_notes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_contact_notes_select ON public.support_contact_notes;
CREATE POLICY support_contact_notes_select ON public.support_contact_notes
  FOR SELECT TO public USING (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_notes.contact_id AND public.platform_is_tenant_member(c.tenant_id)));
DROP POLICY IF EXISTS support_contact_notes_insert ON public.support_contact_notes;
CREATE POLICY support_contact_notes_insert ON public.support_contact_notes
  FOR INSERT TO public WITH CHECK (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_notes.contact_id AND public.platform_is_tenant_member(c.tenant_id)));
DROP POLICY IF EXISTS support_contact_notes_update ON public.support_contact_notes;
CREATE POLICY support_contact_notes_update ON public.support_contact_notes
  FOR UPDATE TO public USING (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_notes.contact_id AND public.platform_is_tenant_member(c.tenant_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_notes.contact_id AND public.platform_is_tenant_member(c.tenant_id)));
DROP POLICY IF EXISTS support_contact_notes_delete ON public.support_contact_notes;
CREATE POLICY support_contact_notes_delete ON public.support_contact_notes
  FOR DELETE TO public USING (EXISTS (SELECT 1 FROM public.support_contacts c WHERE c.id = support_contact_notes.contact_id AND public.platform_is_tenant_member(c.tenant_id)));

-- ── support_ticket_access_grants: the ticket's tenant or grantee ──
ALTER TABLE public.support_ticket_access_grants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_ticket_access_grants_select ON public.support_ticket_access_grants;
CREATE POLICY support_ticket_access_grants_select ON public.support_ticket_access_grants
  FOR SELECT TO public USING (
    public.platform_is_tenant_member(grantee_tenant_id)
    OR public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
  );
DROP POLICY IF EXISTS support_ticket_access_grants_insert ON public.support_ticket_access_grants;
CREATE POLICY support_ticket_access_grants_insert ON public.support_ticket_access_grants
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
  );
DROP POLICY IF EXISTS support_ticket_access_grants_update ON public.support_ticket_access_grants;
CREATE POLICY support_ticket_access_grants_update ON public.support_ticket_access_grants
  FOR UPDATE TO public USING (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
  ) WITH CHECK (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
  );
DROP POLICY IF EXISTS support_ticket_access_grants_delete ON public.support_ticket_access_grants;
CREATE POLICY support_ticket_access_grants_delete ON public.support_ticket_access_grants
  FOR DELETE TO public USING (
    public.platform_is_tenant_member(public.support_ticket_tenant_id(ticket_id))
  );

-- ── support_permissions: readable vocabulary, admin-written ───────
ALTER TABLE public.support_permissions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS support_permissions_select ON public.support_permissions;
CREATE POLICY support_permissions_select ON public.support_permissions
  FOR SELECT TO public USING (true);
DROP POLICY IF EXISTS support_permissions_insert ON public.support_permissions;
CREATE POLICY support_permissions_insert ON public.support_permissions
  FOR INSERT TO public WITH CHECK (public.platform_is_admin());
DROP POLICY IF EXISTS support_permissions_update ON public.support_permissions;
CREATE POLICY support_permissions_update ON public.support_permissions
  FOR UPDATE TO public USING (public.platform_is_admin()) WITH CHECK (public.platform_is_admin());
DROP POLICY IF EXISTS support_permissions_delete ON public.support_permissions;
CREATE POLICY support_permissions_delete ON public.support_permissions
  FOR DELETE TO public USING (public.platform_is_admin());
