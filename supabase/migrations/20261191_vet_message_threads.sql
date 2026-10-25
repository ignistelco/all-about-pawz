-- 20261191 — Customer <-> vet message threads (decision sweep 2026-10-25,
-- item 6: customer messages stop being sellers-only; a customer gets a
-- working thread with their groomer — the existing crm_messages store —
-- and with their VET, which had no store at all).
--
-- RECORD ONLY: this schema was applied directly to the live Supabase
-- database on 2026-10-25 per the standing schema rule; this file is the
-- bookkeeping copy.
--
-- Shape mirrors the proven seller pair (seller_message_threads /
-- seller_messages): tenant-scoped, RLS enabled with no policies (the app
-- role bypasses, exactly as the seller pair operates), gen_random_uuid
-- ids, 'open' status default.
-- vet_id      -> clinical.veterinarians(id)  (the vet's clinical record)
-- customer_id -> public.crm_customers(id)    (the same identity the
--                clinical layer keys consults on: consultation_sessions
--                .client_id IS a crm_customers id)

CREATE TABLE public.vet_message_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vet_id uuid NOT NULL REFERENCES clinical.veterinarians(id),
  customer_id uuid NOT NULL REFERENCES public.crm_customers(id),
  subject text,
  status text NOT NULL DEFAULT 'open',
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.vet_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  thread_id uuid NOT NULL REFERENCES public.vet_message_threads(id),
  sender_type text NOT NULL,
  sender_id uuid,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_vet_message_threads_tenant_vet ON public.vet_message_threads (tenant_id, vet_id);
CREATE INDEX idx_vet_message_threads_tenant_customer ON public.vet_message_threads (tenant_id, customer_id);
CREATE INDEX idx_vet_messages_tenant_thread ON public.vet_messages (tenant_id, thread_id);
CREATE INDEX idx_vet_messages_sender ON public.vet_messages (sender_id);

ALTER TABLE public.vet_message_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vet_messages ENABLE ROW LEVEL SECURITY;
