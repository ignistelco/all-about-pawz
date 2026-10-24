-- ==========================================================================
-- 20261176 — Telemedicine §3.3.3 / §3.3.4: pet medications + pet
-- allergies stores.
--
-- The §3.3 census (patients.ts, firsthand 2026-10-14) found NO
-- pet-medications store and NO allergy store or column anywhere in
-- the platform: the patient record's Medications section could only
-- show the pet's prescription record, and Allergies could only state
-- the absence. These are the two stores that close those leaves:
--
--   clinical.pet_medications — the patient's CURRENT medication
--     list: what the pet is on (prescribed here, elsewhere, or
--     over the counter), with dose, frequency, the window it runs,
--     and the prescriber note. Distinct from clinical.prescriptions
--     (documents this platform issued) and from
--     clinical.med_reminders (§9.3 — the owner's dose alarms): this
--     is the chart's med list, written by the attending vet for a
--     patient in their care and by the owner for their own pet;
--     recorded_by_type / recorded_by_id carry which side wrote it.
--
--   clinical.pet_allergies — the patient's allergy record: allergen,
--     the reaction it causes, severity, and when it was noted.
--
-- Posture follows the platform's clinical hardening exactly (the
-- 20261115 / 20261116 stores): composite (tenant_id, pet_id) and
-- (tenant_id, client_id) foreign keys to crm_pets / crm_customers,
-- RLS enabled, NO anon/authenticated grants and NO policies
-- (service-role / direct-pg access only). Scoping is enforced in
-- the API layer's SQL: owners reach rows only through their own
-- CRM id (client_id), vets only through the §3.3 relationship
-- predicate in patients.ts.
--
-- Idempotent: safe to re-run.
-- ==========================================================================

DO $$
DECLARE
  v_tenant uuid := 'b2a3b20c-9816-5518-92db-f9395c063acd';
BEGIN
  CREATE TABLE IF NOT EXISTS clinical.pet_medications (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       uuid NOT NULL,
    pet_id          uuid NOT NULL,
    client_id       uuid NOT NULL,
    medication_name text NOT NULL,
    dose            text,
    frequency       text,
    started_on      date,
    ended_on        date,
    -- The prescriber's note on this medication (why, cautions,
    -- administration) — free text from whoever recorded it.
    prescriber_note text,
    is_active       boolean NOT NULL DEFAULT true,
    recorded_by_type text NOT NULL DEFAULT 'owner'
                    CHECK (recorded_by_type IN ('vet', 'owner')),
    -- The veterinarian row (clinical.veterinarians) or CRM customer
    -- who recorded the entry; provenance only, no FK (polymorphic).
    recorded_by_id  uuid,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pet_medications_window CHECK (
      ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on
    ),
    CONSTRAINT pet_medications_pet_fk
      FOREIGN KEY (tenant_id, pet_id)
      REFERENCES public.crm_pets (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT pet_medications_client_fk
      FOREIGN KEY (tenant_id, client_id)
      REFERENCES public.crm_customers (tenant_id, id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS pet_medications_pet_idx
    ON clinical.pet_medications (tenant_id, pet_id, is_active);
  CREATE INDEX IF NOT EXISTS pet_medications_owner_idx
    ON clinical.pet_medications (tenant_id, client_id, created_at DESC);

  ALTER TABLE clinical.pet_medications ENABLE ROW LEVEL SECURITY;
  -- No GRANTs to anon/authenticated: platform posture (see header).

  CREATE TABLE IF NOT EXISTS clinical.pet_allergies (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       uuid NOT NULL,
    pet_id          uuid NOT NULL,
    client_id       uuid NOT NULL,
    allergen        text NOT NULL,
    reaction        text,
    severity        text
                    CHECK (severity IS NULL OR severity IN
                      ('mild', 'moderate', 'severe', 'life_threatening')),
    -- When the allergy was noted on the record (may be back-dated
    -- by the recorder to when it was first observed).
    noted_at        timestamptz NOT NULL DEFAULT now(),
    recorded_by_type text NOT NULL DEFAULT 'owner'
                    CHECK (recorded_by_type IN ('vet', 'owner')),
    recorded_by_id  uuid,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pet_allergies_pet_fk
      FOREIGN KEY (tenant_id, pet_id)
      REFERENCES public.crm_pets (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT pet_allergies_client_fk
      FOREIGN KEY (tenant_id, client_id)
      REFERENCES public.crm_customers (tenant_id, id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS pet_allergies_pet_idx
    ON clinical.pet_allergies (tenant_id, pet_id, noted_at DESC);
  CREATE INDEX IF NOT EXISTS pet_allergies_owner_idx
    ON clinical.pet_allergies (tenant_id, client_id, created_at DESC);

  ALTER TABLE clinical.pet_allergies ENABLE ROW LEVEL SECURITY;
  -- No GRANTs to anon/authenticated: platform posture (see header).
END $$;
