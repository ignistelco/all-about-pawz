-- 20261024_support_ticket_events_dmca.sql
-- Research-aligned additions to the support desk (2026-10-13 ticketing
-- research): an append-only ticket_events audit trail (status changes,
-- assignments, merges are EVENTS, never overloaded onto messages),
-- first-response + last-requester-reply stamps on the ticket (durations
-- are computed, never stored as progress), a merge link for the v1
-- "close as duplicate" merge, a 'payments' category for webhook-filed
-- tickets (chargebacks/disputes), and the 1:1 dmca_details side table
-- holding the §512(c)(3)(A) notice elements off the ticket row.

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS first_public_reply_at timestamptz;
ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS last_requester_reply_at timestamptz;
ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS merged_into_id uuid
  REFERENCES public.support_tickets(id) ON DELETE SET NULL;

ALTER TABLE public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_category_check;
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_category_check
  CHECK (category IN ('general','billing','technical','seller_support','payments','dmca'));

CREATE TABLE IF NOT EXISTS public.support_ticket_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  ticket_id       uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  actor_staff_id  uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  actor_label     text,
  event_type      text NOT NULL CHECK (event_type IN (
    'created','reply','internal_note','status_changed','assigned',
    'priority_changed','category_changed','reminder_sent','merged',
    'dmca_updated','system'
  )),
  detail          jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_ticket_events_ticket_idx
  ON public.support_ticket_events (ticket_id, created_at);

CREATE TABLE IF NOT EXISTS public.dmca_details (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                uuid NOT NULL,
  ticket_id                uuid NOT NULL UNIQUE REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  notice_kind              text NOT NULL DEFAULT 'takedown' CHECK (notice_kind IN ('takedown','counter_notice')),
  received_via             text NOT NULL DEFAULT 'form',
  complainant_name         text,
  complainant_email        text,
  complainant_address      text,
  complainant_phone        text,
  complainant_is_agent     boolean NOT NULL DEFAULT false,
  represented_owner        text,
  signature_text           text,
  signed_at                timestamptz,
  copyrighted_work_description text,
  copyrighted_work_url     text,
  infringing_urls          jsonb NOT NULL DEFAULT '[]'::jsonb,
  good_faith_attested      boolean NOT NULL DEFAULT false,
  perjury_attested         boolean NOT NULL DEFAULT false,
  elements_complete        boolean NOT NULL DEFAULT false,
  missing_elements         jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_seller_id         uuid REFERENCES public.sellers(id) ON DELETE SET NULL,
  target_listing_ref       text,
  workflow_status          text NOT NULL DEFAULT 'under_review' CHECK (workflow_status IN (
    'needs_info','under_review','actioned_takedown','rejected_no_action',
    'uploader_notified','counter_notice_window','restored','closed_no_restore','closed'
  )),
  acknowledged_at          timestamptz,
  reviewed_at              timestamptz,
  actioned_at              timestamptz,
  uploader_notified_at     timestamptz,
  counter_notice_due_at    timestamptz,
  restored_at              timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
