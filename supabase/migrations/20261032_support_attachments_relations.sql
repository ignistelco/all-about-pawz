-- 20261032_support_attachments_relations.sql
-- Support Desk enterprise schema, build-order STEP 2 (part C) —
-- spec §7 (attachments) + §8 (participants, entity links, relations).
-- Schema only: bucket wiring, scanning and upload flows are app-phase;
-- size/extension caps live per-channel in support_channels (§10).

CREATE TABLE IF NOT EXISTS public.support_attachments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  ticket_id       uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  message_id      uuid REFERENCES public.crm_messages(id) ON DELETE SET NULL,
  event_id        uuid REFERENCES public.support_ticket_events(id) ON DELETE SET NULL,
  storage_key     text NOT NULL,
  filename        text,
  mime_declared   text,
  mime_detected   text,
  size_bytes      bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  sha256          text CHECK (sha256 IS NULL OR char_length(sha256) = 64),
  visibility      text NOT NULL DEFAULT 'internal' CHECK (visibility IN ('public','internal')),
  scan_status     text NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending','clean','infected','failed')),
  uploaded_by_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  row_version     integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_attachments_ticket_idx
  ON public.support_attachments (ticket_id);
CREATE INDEX IF NOT EXISTS support_attachments_tenant_idx
  ON public.support_attachments (tenant_id);

-- Participants beyond the requester: cc / watcher / collaborator.
CREATE TABLE IF NOT EXISTS public.support_ticket_participants (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  ticket_id        uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  participant_kind text NOT NULL CHECK (participant_kind IN ('requester','cc','watcher','collaborator')),
  contact_id       uuid REFERENCES public.support_contacts(id) ON DELETE SET NULL,
  staff_id         uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  email            text,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_ticket_participants_ticket_idx
  ON public.support_ticket_participants (ticket_id);

-- Typed links from a ticket to the platform entity it is about.
-- EXACTLY ONE FK is set, and it is the one link_type names — the
-- CHECK below is the whole contract.
CREATE TABLE IF NOT EXISTS public.support_links (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  ticket_id        uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  link_type        text NOT NULL CHECK (link_type IN ('order','payment','listing','seller','appointment','prescription')),
  order_id         text REFERENCES public.commerce_orders(id) ON DELETE SET NULL,
  payment_id       uuid REFERENCES public.commerce_payments(id) ON DELETE SET NULL,
  listing_id       uuid REFERENCES public.seller_listings(id) ON DELETE SET NULL,
  seller_id        uuid REFERENCES public.sellers(id) ON DELETE SET NULL,
  appointment_id   uuid REFERENCES public.crm_appointments(id) ON DELETE SET NULL,
  prescription_id  uuid REFERENCES public.prescriptions(id) ON DELETE SET NULL,
  created_by_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (link_type = 'order'        AND order_id IS NOT NULL        AND payment_id IS NULL AND listing_id IS NULL AND seller_id IS NULL AND appointment_id IS NULL AND prescription_id IS NULL)
    OR (link_type = 'payment'      AND payment_id IS NOT NULL      AND order_id IS NULL AND listing_id IS NULL AND seller_id IS NULL AND appointment_id IS NULL AND prescription_id IS NULL)
    OR (link_type = 'listing'      AND listing_id IS NOT NULL      AND order_id IS NULL AND payment_id IS NULL AND seller_id IS NULL AND appointment_id IS NULL AND prescription_id IS NULL)
    OR (link_type = 'seller'       AND seller_id IS NOT NULL       AND order_id IS NULL AND payment_id IS NULL AND listing_id IS NULL AND appointment_id IS NULL AND prescription_id IS NULL)
    OR (link_type = 'appointment'  AND appointment_id IS NOT NULL  AND order_id IS NULL AND payment_id IS NULL AND listing_id IS NULL AND seller_id IS NULL AND prescription_id IS NULL)
    OR (link_type = 'prescription' AND prescription_id IS NOT NULL AND order_id IS NULL AND payment_id IS NULL AND listing_id IS NULL AND seller_id IS NULL AND appointment_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS support_links_ticket_idx
  ON public.support_links (ticket_id);
CREATE INDEX IF NOT EXISTS support_links_tenant_idx
  ON public.support_links (tenant_id);

-- Ticket-to-ticket relations (distinct from merged_into_id, which is
-- the destructive duplicate resolution; relations are navigational).
CREATE TABLE IF NOT EXISTS public.support_ticket_relations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  ticket_id        uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  related_ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  relation_type    text NOT NULL CHECK (relation_type IN ('duplicate_of','related','child','problem_incident')),
  row_version      integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (ticket_id <> related_ticket_id),
  UNIQUE (ticket_id, related_ticket_id, relation_type)
);
CREATE INDEX IF NOT EXISTS support_ticket_relations_ticket_idx
  ON public.support_ticket_relations (ticket_id);
