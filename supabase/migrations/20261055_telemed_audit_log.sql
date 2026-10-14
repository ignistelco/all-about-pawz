-- 20261055 — telemed_audit_log: the consult/record side of the telemedicine
-- HIPAA-standard audit trail.
--
-- Sunny's ruling (2026-10-14): telemedicine builds to the HIPAA standard
-- even though HIPAA is not required — every PHI action is tagged with an ID
-- (the ID of the record it touched) in an audit trail.
--
-- EVIDENCE (live information_schema / pg_catalog reads, 2026-10-14):
--   * pharmacy_audit_log EXISTS and is correctly shaped for PRESCRIPTION
--     actions — tenant_id, portal_user_id, action, prescription_id,
--     patient_ref, reason, ip_address, user_agent, created_at — but it is
--     Rx-keyed (prescription_id is its only record column) and carries no
--     actor_type. It had ZERO writers anywhere in the codebase and 0 rows.
--     Prescription actions (transfer / refill requests) now write THERE —
--     this migration does not touch it.
--   * NO consult-side audit store exists. The platform's audit tables are
--     acct_audit_log, commerce_audit_log, crm_audit_log, doc_audit_log,
--     erp_audit_log, pharmacy_audit_log, portal_permission_audit_log,
--     seller_audit_log — none is clinical, and consultation_sessions /
--     prescriptions have no audit companion. Stretching pharmacy_audit_log
--     to hold consult events would leave its one record column NULL on
--     every consult row — the wrong shape. Hence this table.
--   * Append-only discipline: pharmacy_audit_log itself has no
--     immutability trigger (append-by-convention). The platform's
--     regulated-log pattern (support_ticket_events, migration 20261031)
--     enforces append-only with an immutability trigger whose only escape
--     is a retention job setting app.allow_event_mutation = 'on' for its
--     transaction. A HIPAA-standard trail follows THAT pattern — the
--     trigger below mirrors it, including the retention path.
--
-- SHAPE (mirrors pharmacy_audit_log's column discipline, extended for the
-- consult side): tenant_id, actor_id (the actor's auth user id) +
-- actor_type (pet_owner | vet | pharmacy | admin | system), action,
-- consultation_session_id (THE record id the action touched), patient_ref
-- (the pet's crm_pets.id, as text — pharmacy_audit_log's convention),
-- reason, details jsonb (event facts: book/request mode, share recipient,
-- provider message id), ip_address, user_agent, created_at.
-- NO foreign key on consultation_session_id — deliberately, exactly like
-- pharmacy_audit_log (which carries no FKs): the trail must survive the
-- record it describes.

CREATE TABLE IF NOT EXISTS public.telemed_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  actor_id uuid,
  actor_type text NOT NULL DEFAULT 'system'
    CHECK (actor_type IN ('pet_owner', 'vet', 'pharmacy', 'admin', 'system')),
  action text NOT NULL,
  consultation_session_id uuid,
  patient_ref text,
  reason text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS telemed_audit_log_tenant_session_idx
  ON public.telemed_audit_log (tenant_id, consultation_session_id);
CREATE INDEX IF NOT EXISTS telemed_audit_log_tenant_created_idx
  ON public.telemed_audit_log (tenant_id, created_at);

-- RLS: enabled, service-role only (the same "service_role all" policy the
-- clinical tables carry). An audit trail is not end-user readable or
-- writable through PostgREST — no owner/actor policies, by design.
ALTER TABLE public.telemed_audit_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "service_role all" ON public.telemed_audit_log;
CREATE POLICY "service_role all" ON public.telemed_audit_log
  FOR ALL USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
GRANT SELECT, INSERT ON public.telemed_audit_log TO service_role;

-- Append-only: the trigger is the real guard (table-owner connections
-- bypass REVOKE); the only sanctioned mutation path is a retention job
-- that sets app.allow_event_mutation = 'on' for its transaction.
-- Mirrors public.support_ticket_events_immutable (migration 20261031).
CREATE OR REPLACE FUNCTION public.telemed_audit_log_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.allow_event_mutation', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'telemed_audit_log is append-only (HIPAA-standard audit trail); mutation requires the retention path';
END
$$;
DROP TRIGGER IF EXISTS telemed_audit_log_no_update ON public.telemed_audit_log;
CREATE TRIGGER telemed_audit_log_no_update
  BEFORE UPDATE ON public.telemed_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.telemed_audit_log_immutable();
DROP TRIGGER IF EXISTS telemed_audit_log_no_delete ON public.telemed_audit_log;
CREATE TRIGGER telemed_audit_log_no_delete
  BEFORE DELETE ON public.telemed_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.telemed_audit_log_immutable();
REVOKE UPDATE, DELETE ON public.telemed_audit_log FROM PUBLIC;
