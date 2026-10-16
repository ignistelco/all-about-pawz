-- 20261089 — F5 content moderation: the message flag store.
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- crm_messages carries no flag/report column and no flag store existed —
-- the F5 Message Flag Review page served a stated absence. This table is
-- that store: one row per flag of a crm_messages message, written by the
-- message surfaces (first writer: the customer's support thread, via
-- POST /api/customer/messages action=flag) and worked by Trust & Safety
-- (/api/admin/trust-safety/moderation/flags). reporter_id carries no FK
-- on purpose: reporters span identity stores (crm customers today;
-- seller/staff reporters ride the same column with reporter_type saying
-- which store the id belongs to). A partial unique index keeps one OPEN
-- flag per message — repeat reports of a message already in the queue
-- return the existing flag instead of stacking duplicates.
-- Idempotent, additive, zero DROP TABLE.

CREATE TABLE IF NOT EXISTS public.message_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  message_id uuid NOT NULL REFERENCES public.crm_messages(id),
  reporter_type text NOT NULL CHECK (reporter_type IN ('customer','seller','staff')),
  reporter_id uuid,
  reason text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','dismissed','actioned')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS message_flags_one_open_per_message
  ON public.message_flags (message_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS message_flags_tenant_status_idx
  ON public.message_flags (tenant_id, status, created_at DESC);
ALTER TABLE public.message_flags ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS message_flags_select ON public.message_flags;
CREATE POLICY message_flags_select ON public.message_flags FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS message_flags_insert ON public.message_flags;
CREATE POLICY message_flags_insert ON public.message_flags FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS message_flags_update ON public.message_flags;
CREATE POLICY message_flags_update ON public.message_flags FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS message_flags_delete ON public.message_flags;
CREATE POLICY message_flags_delete ON public.message_flags FOR DELETE USING (platform_is_tenant_member(tenant_id));
