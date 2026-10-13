-- 20261031_support_events_access.sql
-- Support Desk enterprise schema, build-order STEP 2 (part B) —
-- spec §4 (events deltas) + §5 (access grants + permission vocabulary).
--
-- Verified before locking (§20 discipline): NO shipped code UPDATEs
-- or DELETEs support_ticket_events (grep of src/, 2026-10-13) — the
-- desk's only event write is the INSERT inside logTicketEvent. The
-- immutability lock therefore cannot break the shipped desk.
-- One consequence, by design: support_tickets hard-delete cascades to
-- events and will now RAISE; ticket deletion is a retention operation
-- that must set the app.allow_event_mutation GUC (see below).

-- §4: the full event-type vocabulary (shipped 11 + spec's 28 added).
ALTER TABLE public.support_ticket_events
  DROP CONSTRAINT support_ticket_events_event_type_check;
ALTER TABLE public.support_ticket_events
  ADD CONSTRAINT support_ticket_events_event_type_check CHECK (event_type IN (
    'created','reply','internal_note','status_changed','assigned',
    'priority_changed','category_changed','reminder_sent','merged',
    'dmca_updated','system',
    'team_changed','tag_changed','field_changed','requester_changed',
    'sla_assigned','sla_warning','sla_breached','sla_paused','sla_resumed',
    'escalated','escalated_to_master','macro_applied','automation_fired',
    'action_requested','action_approved','action_executed',
    'follow_up_linked','child_linked','watcher_added','attachment_added',
    'csat_received','reopened','split','spam_flagged',
    'confidential_access','legal_hold_set','redacted',
    'access_granted','access_revoked'
  ));

ALTER TABLE public.support_ticket_events
  ADD COLUMN IF NOT EXISTS actor_type text CHECK (actor_type IS NULL OR actor_type IN ('staff','requester','system','automation','api')),
  ADD COLUMN IF NOT EXISTS actor_id   uuid,
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'internal' CHECK (visibility IN ('internal','public')),
  ADD COLUMN IF NOT EXISTS payload    jsonb,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_id text,
  ADD COLUMN IF NOT EXISTS ip         text,
  ADD COLUMN IF NOT EXISTS user_agent text;

CREATE UNIQUE INDEX IF NOT EXISTS support_ticket_events_idempotency_uidx
  ON public.support_ticket_events (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Insert-time defaults + the payload/detail compatibility shim.
-- SHIM (flagged for the post-step-6 rewire): shipped code writes and
-- reads `detail`; the spec names the column `payload`. Until the
-- rewire, payload mirrors detail on insert (and detail adopts payload
-- when a future writer supplies payload only), so both names always
-- carry the same event data.
CREATE OR REPLACE FUNCTION public.support_ticket_events_defaults()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.actor_type IS NULL THEN
    NEW.actor_type := CASE WHEN NEW.actor_staff_id IS NOT NULL THEN 'staff' ELSE 'system' END;
  END IF;
  IF NEW.actor_id IS NULL THEN
    NEW.actor_id := NEW.actor_staff_id;
  END IF;
  IF NEW.payload IS NULL THEN
    NEW.payload := NEW.detail;
  ELSIF NEW.detail = '{}'::jsonb THEN
    NEW.detail := NEW.payload;
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS support_ticket_events_defaults ON public.support_ticket_events;
CREATE TRIGGER support_ticket_events_defaults
  BEFORE INSERT ON public.support_ticket_events
  FOR EACH ROW EXECUTE FUNCTION public.support_ticket_events_defaults();

-- §4 immutability: the audit trail is append-only. The trigger is the
-- real guard (table-owner connections bypass REVOKE); the only
-- sanctioned mutation path is a retention job that sets
-- app.allow_event_mutation = 'on' for its transaction.
CREATE OR REPLACE FUNCTION public.support_ticket_events_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.allow_event_mutation', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'support_ticket_events is append-only (audit trail); mutation requires the retention path';
END
$$;
DROP TRIGGER IF EXISTS support_ticket_events_no_update ON public.support_ticket_events;
CREATE TRIGGER support_ticket_events_no_update
  BEFORE UPDATE ON public.support_ticket_events
  FOR EACH ROW EXECUTE FUNCTION public.support_ticket_events_immutable();
DROP TRIGGER IF EXISTS support_ticket_events_no_delete ON public.support_ticket_events;
CREATE TRIGGER support_ticket_events_no_delete
  BEFORE DELETE ON public.support_ticket_events
  FOR EACH ROW EXECUTE FUNCTION public.support_ticket_events_immutable();
REVOKE UPDATE, DELETE ON public.support_ticket_events FROM PUBLIC;

-- §5: cross-tenant access grants (view | collaborate) on one ticket.
CREATE TABLE IF NOT EXISTS public.support_ticket_access_grants (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id          uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  grantee_tenant_id  uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  level              text NOT NULL CHECK (level IN ('view','collaborate')),
  granted_by_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  granted_at         timestamptz NOT NULL DEFAULT now(),
  revoked_at         timestamptz,
  revoked_by_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  row_version        integer NOT NULL DEFAULT 1,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_ticket_access_grants_grantee_idx
  ON public.support_ticket_access_grants (grantee_tenant_id, revoked_at);
CREATE INDEX IF NOT EXISTS support_ticket_access_grants_ticket_idx
  ON public.support_ticket_access_grants (ticket_id);

-- §5: the granular support.* permission vocabulary, recorded as data.
-- The app keeps enforcing the coarse 'support' module code
-- (platform_module_permissions) until the rewire phase; this registry
-- is the vocabulary the rewire binds to — seeded, not yet enforced.
CREATE TABLE IF NOT EXISTS public.support_permissions (
  code        text PRIMARY KEY,
  description text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.support_permissions (code, description) VALUES
  ('support.view',          'View tickets in scope'),
  ('support.reply',         'Post public replies'),
  ('support.internal_note', 'Post and read internal notes'),
  ('support.assign',        'Assign and reassign tickets'),
  ('support.merge',         'Merge duplicate tickets'),
  ('support.delete',        'Soft-delete tickets'),
  ('support.admin',         'Administer support configuration'),
  ('support.dmca',          'Read and work DMCA case data'),
  ('support.privacy',       'Read and work privacy-request case data'),
  ('support.export',        'Export ticket data'),
  ('support.macros_manage', 'Create and edit macros'),
  ('support.confidential',  'Access confidential-visibility tickets'),
  ('support.actions_approve','Approve external actions (refunds, takedowns)')
ON CONFLICT (code) DO NOTHING;
