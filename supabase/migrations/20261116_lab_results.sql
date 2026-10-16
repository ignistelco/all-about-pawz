-- ==========================================================================
-- 20261083 — Telemedicine §4.2: lab results store.
--
-- The census found NO lab-results store in the clinical schema: a vet
-- could order nothing, result nothing, and an owner could see
-- nothing. This adds clinical.lab_results — one row per test ordered
-- for a pet (optionally tied to the consult that ordered it), moving
-- pending → resulted → reviewed as the vet enters results.
--
-- Posture follows the platform's clinical hardening exactly: RLS
-- enabled, NO anon/authenticated grants and NO policies (service-role
-- / direct-pg access only). Owner and vet scoping is enforced in the
-- API layer's SQL.
--
-- Idempotent: safe to re-run.
-- ==========================================================================

DO $$
DECLARE
  v_tenant uuid := 'b2a3b20c-9816-5518-92db-f9395c063acd';
BEGIN
  CREATE TABLE IF NOT EXISTS clinical.lab_results (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id      uuid NOT NULL,
    pet_id         uuid NOT NULL,
    client_id      uuid NOT NULL,
    session_id     uuid,
    ordered_by_vet_id uuid,
    test_name      text NOT NULL,
    status         text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'resulted', 'reviewed')),
    result_summary text,
    -- Structured values when the lab reports them (panel rows, flags).
    results        jsonb NOT NULL DEFAULT '{}'::jsonb,
    ordered_at     timestamptz NOT NULL DEFAULT now(),
    resulted_at    timestamptz,
    reviewed_at    timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT lab_results_results_object CHECK (jsonb_typeof(results) = 'object'),
    CONSTRAINT lab_results_pet_fk
      FOREIGN KEY (tenant_id, pet_id)
      REFERENCES public.crm_pets (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT lab_results_client_fk
      FOREIGN KEY (tenant_id, client_id)
      REFERENCES public.crm_customers (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT lab_results_session_fk
      FOREIGN KEY (tenant_id, session_id)
      REFERENCES clinical.consultation_sessions (tenant_id, id) ON DELETE SET NULL
  );

  CREATE INDEX IF NOT EXISTS lab_results_owner_idx
    ON clinical.lab_results (tenant_id, client_id, ordered_at DESC);
  CREATE INDEX IF NOT EXISTS lab_results_pet_idx
    ON clinical.lab_results (tenant_id, pet_id, ordered_at DESC);

  ALTER TABLE clinical.lab_results ENABLE ROW LEVEL SECURITY;
  -- No GRANTs to anon/authenticated: platform posture (see header).
END $$;
