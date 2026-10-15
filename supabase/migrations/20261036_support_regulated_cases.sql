-- 20261036_support_regulated_cases.sql
-- Support Desk enterprise schema, build-order STEP 4 (part 1) — spec §6
-- REGULATED CASE DETAILS: 1:1 side tables, tenant_id denormalized with
-- composite FK to support_tickets(tenant_id, id).
--
-- SHIM-1 (named): support_tickets gains UNIQUE (tenant_id, id) so the
-- §6 composite FKs have a referable target. id is already the PK, so
-- the pair is trivially unique; this is additive and changes no reads.
--
-- dmca_details equivalences (NO duplicate columns for existing facts):
--   spec work_description          = existing copyrighted_work_description
--   spec notice_received_via       = existing received_via
--   spec counter_notice_deadline_at = existing counter_notice_due_at
-- Everything else in the §6 (+) list is added below. dmca_details keeps
-- its existing simple ticket FK and RLS (proven live); it gains
-- row_version to meet §0.

-- ── SHIM-1: composite-FK target on the spine ──────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_tenant_id_id_key') THEN
    ALTER TABLE public.support_tickets
      ADD CONSTRAINT support_tickets_tenant_id_id_key UNIQUE (tenant_id, id);
  END IF;
END
$$;

-- ── §6 dmca_details deltas ─────────────────────────────────────────
ALTER TABLE public.dmca_details
  ADD COLUMN IF NOT EXISTS row_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS authorized_agent_for_owner boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rights_owner_name text,
  ADD COLUMN IF NOT EXISTS work_type text,
  ADD COLUMN IF NOT EXISTS registration_number text,
  ADD COLUMN IF NOT EXISTS signature_kind text,
  ADD COLUMN IF NOT EXISTS signature_attachment_id uuid,
  ADD COLUMN IF NOT EXISTS notice_received_at timestamptz,
  ADD COLUMN IF NOT EXISTS target_listing_snapshot jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS takedown_at timestamptz,
  ADD COLUMN IF NOT EXISTS takedown_by uuid,
  ADD COLUMN IF NOT EXISTS restore_not_before_at timestamptz,
  ADD COLUMN IF NOT EXISTS restore_not_after_at timestamptz,
  ADD COLUMN IF NOT EXISTS restored_by uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dmca_details_signature_kind_check') THEN
    ALTER TABLE public.dmca_details
      ADD CONSTRAINT dmca_details_signature_kind_check
      CHECK (signature_kind IS NULL OR signature_kind IN ('electronic','physical'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dmca_details_signature_attachment_id_fkey') THEN
    ALTER TABLE public.dmca_details
      ADD CONSTRAINT dmca_details_signature_attachment_id_fkey
      FOREIGN KEY (signature_attachment_id)
      REFERENCES public.support_attachments(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dmca_details_takedown_by_fkey') THEN
    ALTER TABLE public.dmca_details
      ADD CONSTRAINT dmca_details_takedown_by_fkey
      FOREIGN KEY (takedown_by) REFERENCES public.crm_staff(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dmca_details_restored_by_fkey') THEN
    ALTER TABLE public.dmca_details
      ADD CONSTRAINT dmca_details_restored_by_fkey
      FOREIGN KEY (restored_by) REFERENCES public.crm_staff(id) ON DELETE SET NULL;
  END IF;
END
$$;

-- ── §6 dmca_counter_notices (1:N from the notice) ─────────────────
CREATE TABLE IF NOT EXISTS public.dmca_counter_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  dmca_details_id uuid NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  submitter_name text,
  submitter_email text,
  submitter_address text,
  submitter_phone text,
  submitter_signature_text text,
  signed_at timestamptz,
  prior_location text,
  jurisdiction_consent boolean NOT NULL DEFAULT false,
  perjury_attested boolean NOT NULL DEFAULT false,
  elements_complete boolean NOT NULL DEFAULT false,
  missing_elements jsonb NOT NULL DEFAULT '[]',
  forwarded_to_complainant_at timestamptz,
  complainant_suit_notice_at timestamptz,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dmca_counter_notices_ticket_fkey
    FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT dmca_counter_notices_details_fkey
    FOREIGN KEY (dmca_details_id)
    REFERENCES public.dmca_details(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS dmca_counter_notices_ticket_idx
  ON public.dmca_counter_notices (tenant_id, ticket_id);
CREATE INDEX IF NOT EXISTS dmca_counter_notices_details_idx
  ON public.dmca_counter_notices (dmca_details_id);

-- ── §6 dmca_strikes — repeat-infringer tracking ────────────────────
CREATE TABLE IF NOT EXISTS public.dmca_strikes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  seller_id uuid,
  strike_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','rescinded','expired')),
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dmca_strikes_ticket_fkey
    FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT dmca_strikes_seller_fkey
    FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS dmca_strikes_seller_idx
  ON public.dmca_strikes (tenant_id, seller_id, status);

-- ── §6 dmca_designated_agent — one registered agent per tenant ────
CREATE TABLE IF NOT EXISTS public.dmca_designated_agent (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  agent_name text,
  agent_email text,
  agent_address text,
  agent_phone text,
  registered_at timestamptz,
  renewal_due_at timestamptz,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dmca_designated_agent_tenant_uniq UNIQUE (tenant_id)
);

-- ── §6 dmca_takedown_log — APPEND-ONLY ─────────────────────────────
-- Mirrors the support_ticket_events immutability pattern (§4): a
-- raising trigger on UPDATE/DELETE with a named retention-path escape
-- hatch (app.allow_takedown_log_mutation).
CREATE OR REPLACE FUNCTION public.dmca_takedown_log_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF current_setting('app.allow_takedown_log_mutation', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'dmca_takedown_log is append-only; mutation requires the retention path';
END
$function$;

CREATE TABLE IF NOT EXISTS public.dmca_takedown_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  dmca_details_id uuid,
  action text NOT NULL,
  listing_ref text,
  seller_id uuid,
  actor_staff_id uuid,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dmca_takedown_log_ticket_fkey
    FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT dmca_takedown_log_details_fkey
    FOREIGN KEY (dmca_details_id)
    REFERENCES public.dmca_details(id) ON DELETE SET NULL,
  CONSTRAINT dmca_takedown_log_seller_fkey
    FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE SET NULL,
  CONSTRAINT dmca_takedown_log_actor_fkey
    FOREIGN KEY (actor_staff_id) REFERENCES public.crm_staff(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS dmca_takedown_log_ticket_idx
  ON public.dmca_takedown_log (ticket_id, created_at);

DROP TRIGGER IF EXISTS dmca_takedown_log_no_update ON public.dmca_takedown_log;
CREATE TRIGGER dmca_takedown_log_no_update
  BEFORE UPDATE ON public.dmca_takedown_log
  FOR EACH ROW EXECUTE FUNCTION public.dmca_takedown_log_immutable();
DROP TRIGGER IF EXISTS dmca_takedown_log_no_delete ON public.dmca_takedown_log;
CREATE TRIGGER dmca_takedown_log_no_delete
  BEFORE DELETE ON public.dmca_takedown_log
  FOR EACH ROW EXECUTE FUNCTION public.dmca_takedown_log_immutable();

-- ── §6 privacy_request_details (1:1) ───────────────────────────────
CREATE TABLE IF NOT EXISTS public.privacy_request_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  request_type text NOT NULL
    CHECK (request_type IN ('access','deletion','correction','opt_out')),
  identity_verified_at timestamptz,
  verification_method text,
  statutory_due_at timestamptz,
  extension_granted_at timestamptz,
  fulfillment_log jsonb NOT NULL DEFAULT '[]',
  outcome text,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT privacy_request_details_ticket_key UNIQUE (ticket_id),
  CONSTRAINT privacy_request_details_ticket_fkey
    FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets(tenant_id, id) ON DELETE CASCADE
);

-- ── §6 chargeback_details (1:1) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.chargeback_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  dispute_id text,
  processor text,
  amount numeric(12,2),
  processor_deadline_at timestamptz,
  evidence_package_ref text,
  outcome text,
  outcome_at timestamptz,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chargeback_details_ticket_key UNIQUE (ticket_id),
  CONSTRAINT chargeback_details_ticket_fkey
    FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets(tenant_id, id) ON DELETE CASCADE
);

-- ── §6 support_case_details — generic legal/law-enforcement/T&S ───
CREATE TABLE IF NOT EXISTS public.support_case_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  case_type text NOT NULL
    CHECK (case_type IN ('legal','law_enforcement','trust_safety')),
  deadline_at timestamptz,
  status text NOT NULL DEFAULT 'open',
  payload jsonb NOT NULL DEFAULT '{}',
  legal_hold boolean NOT NULL DEFAULT false,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_case_details_ticket_key UNIQUE (ticket_id),
  CONSTRAINT support_case_details_ticket_fkey
    FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets(tenant_id, id) ON DELETE CASCADE
);
