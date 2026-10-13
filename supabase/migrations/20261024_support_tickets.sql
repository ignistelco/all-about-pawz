-- 20261024_support_tickets.sql
-- The support chain (Sunny, 2026-10-13): tickets are the spine; the
-- conversation (crm_messages rows sharing one conversation_id) lives ON a
-- ticket; ONE support desk receives tickets from every user type
-- (customer, employee, seller, vet, pharmacy, franchise). The Trust Center
-- stays governance — support does not live there.
--
-- Schema search before creating (2026-10-13): NO designed platform ticket
-- table exists in any schema. lms.support_referrals / lms.support_case_notes
-- are LMS learner-welfare (navigator caseloads), a different domain, and
-- public.order_cases is order-scoped. So this is the smallest real model.
--
-- crm_messages already carries a nullable conversation_id — tickets own one
-- conversation_id each (UNIQUE), and messages join the ticket by carrying
-- it. Existing crm_messages rows (conversation_id NULL) are untouched.

CREATE SEQUENCE IF NOT EXISTS public.support_ticket_ref_seq;

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  ticket_ref text NOT NULL DEFAULT ('SUP-' || nextval('public.support_ticket_ref_seq')),
  requester_type text NOT NULL
    CHECK (requester_type IN ('customer','employee','seller','vet','pharmacy','franchise')),
  requester_customer_id uuid REFERENCES public.crm_customers(id) ON DELETE SET NULL,
  requester_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  requester_seller_id uuid REFERENCES public.sellers(id) ON DELETE SET NULL,
  requester_user_id uuid,
  requester_name text,
  requester_email text,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','pending','resolved','closed')),
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low','normal','high','urgent')),
  assigned_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  conversation_id uuid NOT NULL,
  last_message_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, ticket_ref),
  UNIQUE (conversation_id)
);

CREATE INDEX IF NOT EXISTS support_tickets_tenant_status_idx
  ON public.support_tickets (tenant_id, status);
CREATE INDEX IF NOT EXISTS support_tickets_tenant_customer_idx
  ON public.support_tickets (tenant_id, requester_customer_id);
CREATE INDEX IF NOT EXISTS support_tickets_tenant_staff_idx
  ON public.support_tickets (tenant_id, requester_staff_id);
CREATE INDEX IF NOT EXISTS support_tickets_tenant_seller_idx
  ON public.support_tickets (tenant_id, requester_seller_id);
