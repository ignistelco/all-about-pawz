-- 20261043_support_child_tenant_fk.sql
-- Support Desk enterprise schema — STEP 6 GATE FIX 1 (cross-tenant child writes).
-- Spec §0/§2: a child row's tenancy must be bound to its TICKET's tenancy,
-- the way the §6 side tables already are (composite FK, proven 23503 by the
-- step-6 suite). The four step-2 child tables (attachments, events,
-- participants, links) carried only a plain ticket_id FK and an INSERT
-- WITH CHECK that tested the row's own tenant_id — so a member of tenant B
-- could INSERT a row stamped tenant_id = B onto tenant A's ticket.
--
-- Fix, two layers:
--   1. Composite FK (tenant_id, ticket_id) -> support_tickets(tenant_id, id)
--      replacing the plain FK (same name root, ON DELETE CASCADE preserved,
--      matching the original constraints). Binds every writer, including
--      service-role writers that bypass RLS. All four tables hold 0 rows —
--      no data migration.
--   2. INSERT/UPDATE WITH CHECK additionally requires the ticket's tenant
--      (via the existing SECURITY DEFINER helper support_ticket_tenant_id)
--      to equal the row's tenant_id, so RLS-bound writers are denied 42501
--      at the policy layer, before the FK ever fires.
-- support_ticket_events keeps NO update/delete policies (append-only,
-- immutability trigger untouched).

ALTER TABLE public.support_attachments
  DROP CONSTRAINT support_attachments_ticket_id_fkey;
ALTER TABLE public.support_attachments
  ADD CONSTRAINT support_attachments_ticket_tenant_fk
  FOREIGN KEY (tenant_id, ticket_id)
  REFERENCES public.support_tickets (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE public.support_ticket_events
  DROP CONSTRAINT support_ticket_events_ticket_id_fkey;
ALTER TABLE public.support_ticket_events
  ADD CONSTRAINT support_ticket_events_ticket_tenant_fk
  FOREIGN KEY (tenant_id, ticket_id)
  REFERENCES public.support_tickets (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE public.support_ticket_participants
  DROP CONSTRAINT support_ticket_participants_ticket_id_fkey;
ALTER TABLE public.support_ticket_participants
  ADD CONSTRAINT support_ticket_participants_ticket_tenant_fk
  FOREIGN KEY (tenant_id, ticket_id)
  REFERENCES public.support_tickets (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE public.support_links
  DROP CONSTRAINT support_links_ticket_id_fkey;
ALTER TABLE public.support_links
  ADD CONSTRAINT support_links_ticket_tenant_fk
  FOREIGN KEY (tenant_id, ticket_id)
  REFERENCES public.support_tickets (tenant_id, id) ON DELETE CASCADE;

-- ── INSERT policies: membership + ticket-tenant tie ──────────────────
DROP POLICY IF EXISTS support_attachments_insert ON public.support_attachments;
CREATE POLICY support_attachments_insert ON public.support_attachments
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
  );

DROP POLICY IF EXISTS support_ticket_events_insert ON public.support_ticket_events;
CREATE POLICY support_ticket_events_insert ON public.support_ticket_events
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
  );

DROP POLICY IF EXISTS support_ticket_participants_insert ON public.support_ticket_participants;
CREATE POLICY support_ticket_participants_insert ON public.support_ticket_participants
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
  );

DROP POLICY IF EXISTS support_links_insert ON public.support_links;
CREATE POLICY support_links_insert ON public.support_links
  FOR INSERT TO public WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
  );

-- ── UPDATE policies: a row may not be re-pointed at another tenant's
--    ticket (USING unchanged; WITH CHECK gains the tie) ───────────────
DROP POLICY IF EXISTS support_attachments_update ON public.support_attachments;
CREATE POLICY support_attachments_update ON public.support_attachments
  FOR UPDATE TO public
  USING (public.platform_is_tenant_member(tenant_id))
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
  );

DROP POLICY IF EXISTS support_ticket_participants_update ON public.support_ticket_participants;
CREATE POLICY support_ticket_participants_update ON public.support_ticket_participants
  FOR UPDATE TO public
  USING (public.platform_is_tenant_member(tenant_id))
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
  );

DROP POLICY IF EXISTS support_links_update ON public.support_links;
CREATE POLICY support_links_update ON public.support_links
  FOR UPDATE TO public
  USING (public.platform_is_tenant_member(tenant_id))
  WITH CHECK (
    public.platform_is_tenant_member(tenant_id)
    AND public.support_ticket_tenant_id(ticket_id) = tenant_id
  );
