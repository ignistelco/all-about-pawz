-- 20261058_support_time_entries.sql
-- Support Desk §14: the time-entry store the tree specifies
-- (ticket_id · staff_id · seconds · billable · note) — never created when
-- the §20 schema landed, so support_tickets.time_spent_seconds has been
-- maintained by nothing and §17's time-spent metric has reported a
-- structural zero (B9/B13 censuses, verified live).
-- APPROVED by Sunny 2026-10-14 (the B13 specification, as drawn).
--
-- Delete actions reasoned as controls (Sunny's hardened-design rule):
--   ticket -> CASCADE: entries are the ticket's own work record; B10's
--     retention already purges a ticket's records by cascade.
--   staff  -> RESTRICT: a person who logged time does not silently
--     vanish from the audit trail.
-- RLS per-command policies mirror the support_notifications sibling
-- idiom, read from the live catalog: writes/deletes are tenant-member
-- only; SELECT additionally honors an active ticket access grant and
-- the ticket visibility policy, like every ticket-linked support row.

CREATE TABLE public.support_time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  seconds integer NOT NULL CHECK (seconds > 0),
  billable boolean NOT NULL DEFAULT false,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  row_version integer NOT NULL DEFAULT 1,
  CONSTRAINT support_time_entries_ticket_fk FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT support_time_entries_staff_fk FOREIGN KEY (tenant_id, staff_id)
    REFERENCES public.crm_staff (tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX support_time_entries_ticket_idx
  ON public.support_time_entries (tenant_id, ticket_id);
CREATE INDEX support_time_entries_staff_idx
  ON public.support_time_entries (tenant_id, staff_id);

ALTER TABLE public.support_time_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY support_time_entries_select ON public.support_time_entries
  FOR SELECT
  USING ((support_grant_access(ticket_id, 'view'::text)
          OR platform_is_tenant_member(tenant_id))
         AND support_ticket_visibility_ok(ticket_id));

CREATE POLICY support_time_entries_insert ON public.support_time_entries
  FOR INSERT
  WITH CHECK (platform_is_tenant_member(tenant_id));

CREATE POLICY support_time_entries_update ON public.support_time_entries
  FOR UPDATE
  USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));

CREATE POLICY support_time_entries_delete ON public.support_time_entries
  FOR DELETE
  USING (platform_is_tenant_member(tenant_id));
