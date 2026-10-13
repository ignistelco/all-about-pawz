-- 20261030_support_ticket_deltas.sql
-- Support Desk enterprise schema, build-order STEP 2 (part A) —
-- spec §2 deltas on support_tickets + §19 indexes.
--
-- CONVERSATION RULE (§2, config in support_channels.reopen_window_days,
-- default 14): a requester writing on a resolved/closed ticket WITHIN
-- the window reopens that ticket (reopened_count + 1, reopened_at
-- stamped, 'reopened' event); AFTER the window the desk opens a new
-- ticket carrying follow_up_of_id -> the closed ticket and a NEW
-- conversation_id. The schema enablers (follow_up_of_id,
-- reopened_count, reopened_at) land here; the behavior is app-phase.
--
-- REQUESTER IDENTITY CHECK — shaped to the SHIPPED create paths
-- (verified in src/lib/support + intake routes, 2026-10-13):
--   customer  -> requester_customer_id (portal + SMS/webhook matches)
--   employee  -> requester_staff_id (the employee route ALSO sets
--                requester_user_id — the auth identity — so the check
--                constrains the three TYPED FKs and treats
--                requester_user_id as auxiliary, never as the match)
--   seller    -> requester_seller_id
--   vet | pharmacy | franchise -> requester_user_id (no typed FK
--                exists for these types; no portal shell creates them
--                yet — the check is their contract when they land)
--   external  -> no typed FK, and a reachable identity: email
--                snapshot (DMCA form), phone snapshot, the phone the
--                SMS intake stores in metadata, or webhook provenance
--                (a chargeback whose customer could not be resolved
--                still files — metadata.source = 'webhook').
-- In every branch the two NON-matching typed FKs must be NULL:
-- exactly one identity home per ticket.

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS contact_id      uuid REFERENCES public.support_contacts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.support_organizations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS requester_phone  text,
  ADD COLUMN IF NOT EXISTS requester_locale text,
  ADD COLUMN IF NOT EXISTS requester_timezone text,
  ADD COLUMN IF NOT EXISTS subcategory_id  uuid REFERENCES public.support_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ticket_type     text CHECK (ticket_type IS NULL OR ticket_type IN ('question','incident','problem','task')),
  ADD COLUMN IF NOT EXISTS severity_impact text CHECK (severity_impact IS NULL OR severity_impact IN ('single_user','multi_user','outage')),
  ADD COLUMN IF NOT EXISTS source_channel  text CHECK (source_channel IS NULL OR source_channel IN ('web_form','email','in_app','api','phone','chat','staff_created','system')),
  ADD COLUMN IF NOT EXISTS tags            text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS visibility_level text NOT NULL DEFAULT 'standard' CHECK (visibility_level IN ('standard','restricted','confidential')),
  ADD COLUMN IF NOT EXISTS restricted_team_id uuid REFERENCES public.support_teams(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_team_id   uuid REFERENCES public.support_teams(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pending_reason  text CHECK (pending_reason IS NULL OR pending_reason IN ('awaiting_requester','awaiting_third_party','awaiting_internal')),
  ADD COLUMN IF NOT EXISTS on_hold         boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS follow_up_of_id  uuid REFERENCES public.support_tickets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS parent_ticket_id uuid REFERENCES public.support_tickets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS problem_ticket_id uuid REFERENCES public.support_tickets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS incident_id     uuid,  -- FK lands with §11 support_incidents in v1.1
  ADD COLUMN IF NOT EXISTS spam_flag       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS locked_by_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS locked_until    timestamptz,
  ADD COLUMN IF NOT EXISTS first_response_due_at    timestamptz,
  ADD COLUMN IF NOT EXISTS next_reply_due_at        timestamptz,
  ADD COLUMN IF NOT EXISTS resolution_due_at        timestamptz,
  ADD COLUMN IF NOT EXISTS first_response_breached_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolution_breached_at     timestamptz,
  ADD COLUMN IF NOT EXISTS reopened_count  integer NOT NULL DEFAULT 0 CHECK (reopened_count >= 0),
  ADD COLUMN IF NOT EXISTS reopened_at     timestamptz,
  ADD COLUMN IF NOT EXISTS auto_close_at   timestamptz,
  ADD COLUMN IF NOT EXISTS sla_policy_id   uuid REFERENCES public.support_sla_policies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS business_hours_id uuid REFERENCES public.support_business_hours(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS csat_score      integer CHECK (csat_score IS NULL OR csat_score BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS csat_comment    text,
  ADD COLUMN IF NOT EXISTS csat_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS csat_answered_at  timestamptz,
  ADD COLUMN IF NOT EXISTS time_spent_seconds bigint NOT NULL DEFAULT 0 CHECK (time_spent_seconds >= 0),
  ADD COLUMN IF NOT EXISTS message_count      integer NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  ADD COLUMN IF NOT EXISTS public_reply_count integer NOT NULL DEFAULT 0 CHECK (public_reply_count >= 0),
  ADD COLUMN IF NOT EXISTS search_vector   tsvector,
  ADD COLUMN IF NOT EXISTS row_version     integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS deleted_at      timestamptz;

ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_requester_identity_check CHECK (
    CASE requester_type
      WHEN 'customer' THEN
        requester_customer_id IS NOT NULL
        AND requester_staff_id IS NULL AND requester_seller_id IS NULL
      WHEN 'employee' THEN
        requester_staff_id IS NOT NULL
        AND requester_customer_id IS NULL AND requester_seller_id IS NULL
      WHEN 'seller' THEN
        requester_seller_id IS NOT NULL
        AND requester_customer_id IS NULL AND requester_staff_id IS NULL
      WHEN 'vet' THEN
        requester_user_id IS NOT NULL
        AND requester_customer_id IS NULL AND requester_staff_id IS NULL AND requester_seller_id IS NULL
      WHEN 'pharmacy' THEN
        requester_user_id IS NOT NULL
        AND requester_customer_id IS NULL AND requester_staff_id IS NULL AND requester_seller_id IS NULL
      WHEN 'franchise' THEN
        requester_user_id IS NOT NULL
        AND requester_customer_id IS NULL AND requester_staff_id IS NULL AND requester_seller_id IS NULL
      WHEN 'external' THEN
        requester_customer_id IS NULL AND requester_staff_id IS NULL AND requester_seller_id IS NULL
        -- COALESCE is load-bearing: with no identity signal present
        -- every term is NULL, the OR is NULL, and a CHECK passes on
        -- NULL. The identity requirement must evaluate to FALSE.
        AND COALESCE(requester_email IS NOT NULL
             OR requester_phone IS NOT NULL
             OR (metadata ->> 'phone') IS NOT NULL
             OR (metadata ->> 'source') = 'webhook', false)
    END
  );

-- Merge integrity: never into self (CHECK), never into a ticket that
-- is itself merged away (trigger — a CHECK cannot see the target row).
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_merged_not_self_check
  CHECK (merged_into_id IS NULL OR merged_into_id <> id);

CREATE OR REPLACE FUNCTION public.support_tickets_merge_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_target_merged uuid;
BEGIN
  IF NEW.merged_into_id IS NOT NULL THEN
    SELECT merged_into_id INTO v_target_merged
      FROM public.support_tickets WHERE id = NEW.merged_into_id;
    IF v_target_merged IS NOT NULL THEN
      RAISE EXCEPTION 'support_tickets: merge target % is itself merged (chains are not allowed)', NEW.merged_into_id;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS support_tickets_merge_guard ON public.support_tickets;
CREATE TRIGGER support_tickets_merge_guard
  BEFORE INSERT OR UPDATE OF merged_into_id ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.support_tickets_merge_guard();

-- Optimistic concurrency + freshness + search, one BEFORE trigger.
-- The message-rollup maintenance sets a transaction-local flag so its
-- counter-only updates do not churn row_version.
CREATE OR REPLACE FUNCTION public.support_tickets_touch()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF current_setting('app.support_rollup', true) IS DISTINCT FROM 'on' THEN
      NEW.row_version := OLD.row_version + 1;
    END IF;
    NEW.updated_at := now();
  END IF;
  NEW.search_vector :=
       setweight(to_tsvector('english', coalesce(NEW.ticket_ref, '')), 'A')
    || setweight(to_tsvector('english', coalesce(NEW.subject, '')), 'A')
    || setweight(to_tsvector('english', coalesce(NEW.requester_name, '') || ' ' || coalesce(NEW.requester_email, '')), 'B')
    || setweight(to_tsvector('english', coalesce(NEW.category, '')), 'C');
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS support_tickets_touch ON public.support_tickets;
CREATE TRIGGER support_tickets_touch
  BEFORE INSERT OR UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.support_tickets_touch();

-- Rollup maintenance from the conversation spine: message_count counts
-- every crm_messages row on the ticket's conversation; public_reply_
-- count excludes internal notes (metadata.internal_note = true, the
-- shipped convention). Recount-style: idempotent, order-proof.
CREATE OR REPLACE FUNCTION public.support_recount_ticket_messages(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_conversation_id IS NULL THEN RETURN; END IF;
  PERFORM set_config('app.support_rollup', 'on', true);
  UPDATE public.support_tickets t
     SET message_count = (SELECT count(*) FROM public.crm_messages m WHERE m.conversation_id = p_conversation_id),
         public_reply_count = (SELECT count(*) FROM public.crm_messages m
                                WHERE m.conversation_id = p_conversation_id
                                  AND NOT (m.metadata @> '{"internal_note":true}'::jsonb))
   WHERE t.conversation_id = p_conversation_id;
END
$$;

CREATE OR REPLACE FUNCTION public.support_messages_rollup()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.support_recount_ticket_messages(OLD.conversation_id);
    RETURN OLD;
  END IF;
  PERFORM public.support_recount_ticket_messages(NEW.conversation_id);
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS support_messages_rollup_ins ON public.crm_messages;
CREATE TRIGGER support_messages_rollup_ins
  AFTER INSERT ON public.crm_messages
  FOR EACH ROW EXECUTE FUNCTION public.support_messages_rollup();
DROP TRIGGER IF EXISTS support_messages_rollup_del ON public.crm_messages;
CREATE TRIGGER support_messages_rollup_del
  AFTER DELETE ON public.crm_messages
  FOR EACH ROW EXECUTE FUNCTION public.support_messages_rollup();

-- §19 indexes for the new shape.
CREATE INDEX IF NOT EXISTS support_tickets_tenant_user_idx
  ON public.support_tickets (tenant_id, requester_user_id);
CREATE INDEX IF NOT EXISTS support_tickets_tenant_assigned_status_idx
  ON public.support_tickets (tenant_id, assigned_staff_id, status);
CREATE INDEX IF NOT EXISTS support_tickets_tenant_team_status_idx
  ON public.support_tickets (tenant_id, assigned_team_id, status);
CREATE INDEX IF NOT EXISTS support_tickets_tenant_contact_idx
  ON public.support_tickets (tenant_id, contact_id);
CREATE INDEX IF NOT EXISTS support_tickets_open_resolution_due_idx
  ON public.support_tickets (resolution_due_at)
  WHERE status IN ('open','pending') AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS support_tickets_open_first_response_due_idx
  ON public.support_tickets (first_response_due_at)
  WHERE status IN ('open','pending') AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS support_tickets_tags_gin_idx
  ON public.support_tickets USING gin (tags);
CREATE INDEX IF NOT EXISTS support_tickets_search_gin_idx
  ON public.support_tickets USING gin (search_vector);
