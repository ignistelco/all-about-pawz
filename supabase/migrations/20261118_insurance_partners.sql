-- ==========================================================================
-- 20261085 — Telemedicine §7.2: insurance partners store.
--
-- The census (and insurance.ts's own header) found NO insurance
-- partner store anywhere: claims exist (clinical.telemed_insurance_claims)
-- but the insurers themselves had no record — no name, no contact,
-- no claims portal. This adds clinical.insurance_partners as a plain
-- reference store the admin desk maintains and the care team reads.
-- It records facts about real partners only; it ships empty.
--
-- Posture follows the platform's clinical hardening exactly: RLS
-- enabled, NO anon/authenticated grants and NO policies (service-role
-- / direct-pg access only). Idempotent: safe to re-run.
-- ==========================================================================

DO $$
DECLARE
  v_tenant uuid := 'b2a3b20c-9816-5518-92db-f9395c063acd';
BEGIN
  CREATE TABLE IF NOT EXISTS clinical.insurance_partners (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        uuid NOT NULL,
    name             text NOT NULL,
    status           text NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active', 'inactive')),
    contact_name     text,
    contact_email    text,
    contact_phone    text,
    website          text,
    claims_portal_url text,
    notes            text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS insurance_partners_tenant_idx
    ON clinical.insurance_partners (tenant_id, status, name);

  ALTER TABLE clinical.insurance_partners ENABLE ROW LEVEL SECURITY;
  -- No GRANTs to anon/authenticated: platform posture (see header).
END $$;
