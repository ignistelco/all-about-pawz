-- ==========================================================================
-- 20261082 — Telemedicine §9.3: medication reminders store.
--
-- The census found NO medication-reminder store anywhere in the
-- clinical schema: owners could be prescribed for their pets but
-- nothing could remind them. This adds clinical.med_reminders — one
-- row per reminder an owner sets for one of their pets (or a care
-- team member sets on their behalf).
--
-- Posture follows the platform's clinical hardening exactly: RLS
-- enabled, NO anon/authenticated grants and NO policies (service-role
-- / direct-pg access only, like the other clinical tables). The
-- owner scoping (client_id = the signed-in customer's CRM id) is
-- enforced in the API layer's SQL, the same discipline as
-- consultation_sessions.
--
-- Idempotent: safe to re-run.
-- ==========================================================================

DO $$
DECLARE
  v_tenant uuid := 'b2a3b20c-9816-5518-92db-f9395c063acd';
BEGIN
  CREATE TABLE IF NOT EXISTS clinical.med_reminders (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       uuid NOT NULL,
    pet_id          uuid NOT NULL,
    client_id       uuid NOT NULL,
    medication_name text NOT NULL,
    dosage          text,
    frequency       text,
    -- Local wall-clock times the reminder fires, e.g. {"08:00","20:00"}.
    times_of_day    jsonb NOT NULL DEFAULT '[]'::jsonb,
    starts_on       date NOT NULL DEFAULT CURRENT_DATE,
    ends_on         date,
    is_active       boolean NOT NULL DEFAULT true,
    notes           text,
    -- Set by the reminder pass so a slot never fires twice.
    last_sent_on    date,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT med_reminders_times_array CHECK (jsonb_typeof(times_of_day) = 'array'),
    CONSTRAINT med_reminders_pet_fk
      FOREIGN KEY (tenant_id, pet_id)
      REFERENCES public.crm_pets (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT med_reminders_client_fk
      FOREIGN KEY (tenant_id, client_id)
      REFERENCES public.crm_customers (tenant_id, id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS med_reminders_owner_idx
    ON clinical.med_reminders (tenant_id, client_id, is_active);
  CREATE INDEX IF NOT EXISTS med_reminders_due_idx
    ON clinical.med_reminders (tenant_id, is_active, starts_on, ends_on);

  ALTER TABLE clinical.med_reminders ENABLE ROW LEVEL SECURITY;
  -- No GRANTs to anon/authenticated: platform posture (see header).
END $$;
