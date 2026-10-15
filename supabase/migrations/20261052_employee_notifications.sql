-- ============================================================================
-- 20261052 · employee_notifications — the K3 staff sibling store
--
-- WHY THIS TABLE (evidence, read from live information_schema 2026-10-14):
-- The Admin Data Graph's K3 contract fans admin notifications/broadcasts
-- out to every portal, each audience reading its OWN notifications store.
-- The platform carries exactly that per-audience pattern for two of the
-- three audiences:
--   public.customer_notifications  (keyed customerId, 1 row)
--   public.seller_notifications    (keyed seller_id, RLS on)
-- An exhaustive sweep of information_schema for '%notif%' across ALL
-- schemas returns only those two plus support_notifications /
-- support_notification_prefs (public) and five lms.* tables. There is NO
-- employee/staff notifications store. support_notifications is NOT it: it
-- is the support desk's ticket-notification log (recipient_staff_id +
-- kind + channel + ticket_id, §12 of the support enterprise build) —
-- ticket events, not staff broadcasts.
--
-- So the employee leg of K3 has no designed store to read. Rather than
-- overload the support log or read the customer/seller tables, this
-- migration creates the missing sibling, shaped column-for-column on
-- seller_notifications (the closest sibling), keyed to crm_staff — the
-- same "designed table never created" class as ai_disclosures.
--
-- The employee READ surface lands with this migration (GET/PATCH
-- /api/employee/notifications). The admin broadcast WRITER (K3 admin
-- tools) is a separate, still-unbuilt surface — until it exists this
-- table is honestly empty and the portal page says so.
-- ============================================================================

CREATE TABLE public.employee_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  staff_id uuid NOT NULL REFERENCES public.crm_staff (id),
  notification_type text NOT NULL,
  title text,
  body text,
  is_read boolean DEFAULT false,
  link text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX employee_notifications_staff_idx
  ON public.employee_notifications (tenant_id, staff_id, created_at DESC);

ALTER TABLE public.employee_notifications ENABLE ROW LEVEL SECURITY;

-- Tenant-member archetype (the platform's current convention — cf.
-- crm_pets_select and the 20261033/20261038 support RLS pass).
CREATE POLICY employee_notifications_select ON public.employee_notifications
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
CREATE POLICY employee_notifications_insert ON public.employee_notifications
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
CREATE POLICY employee_notifications_update ON public.employee_notifications
  FOR UPDATE USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));
CREATE POLICY employee_notifications_delete ON public.employee_notifications
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_notifications TO service_role;
