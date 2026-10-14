-- 20261047_support_ticket_relations_tenant_fk.sql
-- Support Desk enterprise schema — DESK REWIRE (§20 step 6 rewire):
-- support_ticket_relations gets the 20261043 composite-FK treatment on
-- BOTH ticket ends.
--
-- 20261043 bound the four step-2 child tables (attachments, events,
-- participants, links) to their ticket's tenancy with composite
-- (tenant_id, ticket_id) FKs. support_ticket_relations was the one
-- ticket-child table left with plain FKs: both ticket_id and
-- related_ticket_id referenced support_tickets(id) alone, so a relation
-- row stamped with tenant A's id could point either end at tenant B's
-- ticket (the step-6 suite never probed this table's FK layer; its RLS
-- policies, composed by 20261045, test membership + visibility but not
-- the tickets' tenants).
--
-- Fix, the same two layers as 20261043:
--   1. Composite FKs (tenant_id, ticket_id) and
--      (tenant_id, related_ticket_id) -> support_tickets(tenant_id, id),
--      replacing the plain FKs (ON DELETE CASCADE preserved). Binds
--      every writer, including service-role writers that bypass RLS.
--      The table holds 0 rows — no data migration.
--   2. INSERT/UPDATE policies additionally require BOTH tickets' tenants
--      (via the existing SECURITY DEFINER helper
--      support_ticket_tenant_id) to equal the row's tenant_id, so
--      RLS-bound writers are denied 42501 at the policy layer, before
--      the FK fires. The 20261045 visibility terms are preserved
--      verbatim in the composed text below.

ALTER TABLE public.support_ticket_relations
  DROP CONSTRAINT support_ticket_relations_ticket_id_fkey;
ALTER TABLE public.support_ticket_relations
  ADD CONSTRAINT support_ticket_relations_ticket_tenant_fk
  FOREIGN KEY (tenant_id, ticket_id)
  REFERENCES public.support_tickets (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE public.support_ticket_relations
  DROP CONSTRAINT support_ticket_relations_related_ticket_id_fkey;
ALTER TABLE public.support_ticket_relations
  ADD CONSTRAINT support_ticket_relations_related_tenant_fk
  FOREIGN KEY (tenant_id, related_ticket_id)
  REFERENCES public.support_tickets (tenant_id, id) ON DELETE CASCADE;

-- ── INSERT policy: membership + both ticket-tenant ties + visibility ──
DROP POLICY IF EXISTS support_ticket_relations_insert ON public.support_ticket_relations;
CREATE POLICY support_ticket_relations_insert ON public.support_ticket_relations
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_tenant_id(related_ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
    AND public.support_ticket_visibility_ok(related_ticket_id)
  );

-- ── UPDATE policy: a row may not be re-pointed at another tenant's
--    ticket on either end ─────────────────────────────────────────────
DROP POLICY IF EXISTS support_ticket_relations_update ON public.support_ticket_relations;
CREATE POLICY support_ticket_relations_update ON public.support_ticket_relations
  FOR UPDATE TO public
  USING (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_tenant_id(related_ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
    AND public.support_ticket_visibility_ok(related_ticket_id)
  )
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
    AND public.support_ticket_tenant_id(related_ticket_id) = tenant_id
    AND public.support_ticket_visibility_ok(ticket_id)
    AND public.support_ticket_visibility_ok(related_ticket_id)
  );
