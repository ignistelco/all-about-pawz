-- 20261047_support_ticket_relations_tenant_fk.sql
-- Support Desk enterprise schema — DESK REWIRE (§20 step 6 rewire):
-- support_ticket_relations gets the 20261043 composite-FK treatment on
-- its SOURCE ticket end.
--
-- 20261043 bound the four step-2 child tables (attachments, events,
-- participants, links) to their ticket's tenancy with composite
-- (tenant_id, ticket_id) FKs. support_ticket_relations was the one
-- ticket-child table left with plain FKs: its source ticket_id
-- referenced support_tickets(id) alone, so a relation row stamped with
-- tenant A's id could claim tenant B's ticket as its source (the step-6
-- suite never probed this table's FK layer; its RLS policies, composed
-- by 20261045, test membership + visibility but not the tickets'
-- tenants).
--
-- Fix:
--   1. Composite FK (tenant_id, ticket_id) ->
--      support_tickets(tenant_id, id), replacing the plain source FK
--      (ON DELETE CASCADE preserved). Binds every writer, including
--      service-role writers that bypass RLS. The table holds 0 rows —
--      no data migration.
--   2. INSERT/UPDATE policies recreated with the terms migration
--      20261045 composed (membership + both-ends tenant tie + both-ends
--      visibility), preserved verbatim below.
--
-- The RELATED end deliberately keeps its plain FK to
-- support_tickets(id): relations legitimately point ACROSS tenants —
-- the platform desk links a franchise ticket to a master ticket — and
-- the gate suite encodes exactly that as its valid case (S5b,
-- "relations: valid relation accepted": tenant A's relation from A's
-- ticket to tenant B's ticket). Existence integrity is the FK's job
-- on that end; who may create such a link is the RLS layer's job.
--
-- CORRECTION NOTE (same day, pre-ship): the first applied version of
-- this migration also bound the related end compositely. The gate
-- suite rejected that shape (S5b valid case raised 23503; 297/299),
-- and the related-end constraint was corrected to the plain FK below
-- before the branch shipped. The suite is the encoded contract; it
-- was not edited.

ALTER TABLE public.support_ticket_relations
  DROP CONSTRAINT support_ticket_relations_ticket_id_fkey;
ALTER TABLE public.support_ticket_relations
  ADD CONSTRAINT support_ticket_relations_ticket_tenant_fk
  FOREIGN KEY (tenant_id, ticket_id)
  REFERENCES public.support_tickets (tenant_id, id) ON DELETE CASCADE;

-- (related_ticket_id keeps its original plain FK,
--  support_ticket_relations_related_ticket_id_fkey ->
--  support_tickets(id) ON DELETE CASCADE, by design — see header.)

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
