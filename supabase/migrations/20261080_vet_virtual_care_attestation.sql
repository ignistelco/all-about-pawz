-- 20261080 — VET VIRTUAL-CARE (VCPR) ATTESTATION AT ONBOARDING.
--
-- OWNER MODEL (Sunny, 2026-10-16): there is NO 50-state API gate at
-- onboarding. The referral directory (clinical.vet_referrals) is the
-- vet-acquisition engine, and the VET attests at onboarding whether
-- their state(s) of licensure allow a veterinarian-client-patient
-- relationship (VCPR) to be established through virtual care.
-- clinical.state_vcpr_rules stays REFERENCE data only — this migration
-- adds no enforcement against it and the booking VCPR gate is untouched.
--
-- EVIDENCE (live information_schema read, 2026-10-16, firsthand):
--   * clinical.vet_partner_applications (19 cols incl. the 20261063
--     converted_at / telemedicine_waitlisted_at stamps, 0 rows) carries
--     state + license_state but NO attestation anywhere.
--   * clinical.veterinarians (21 cols, 0 rows) is the roster record the
--     credentialing desk creates FROM an application
--     (POST /api/admin/telemed/credentialing/vet/[id],
--     action create_veterinarian, source_application_id) — so the
--     attestation is mirrored there and copied at roster creation.
--
-- THE COLUMNS (both tables, identical shape):
--   vcpr_attestations         jsonb array, one entry per state of
--                             licensure the vet attested for:
--                             {"state": "TN", "virtual_care_permitted": true}
--   vcpr_attestation_version  the version of the attestation text the
--                             vet agreed to (code constant
--                             VCPR_ATTESTATION_VERSION in
--                             src/lib/telemed/shared.ts)
--   vcpr_attested_at          when the attestation was recorded
--   vcpr_attested_by_name     the name the vet attested under
--
-- Idempotent throughout: safe to re-apply.

ALTER TABLE clinical.vet_partner_applications
  ADD COLUMN IF NOT EXISTS vcpr_attestations jsonb,
  ADD COLUMN IF NOT EXISTS vcpr_attestation_version text,
  ADD COLUMN IF NOT EXISTS vcpr_attested_at timestamptz,
  ADD COLUMN IF NOT EXISTS vcpr_attested_by_name text;

ALTER TABLE clinical.veterinarians
  ADD COLUMN IF NOT EXISTS vcpr_attestations jsonb,
  ADD COLUMN IF NOT EXISTS vcpr_attestation_version text,
  ADD COLUMN IF NOT EXISTS vcpr_attested_at timestamptz,
  ADD COLUMN IF NOT EXISTS vcpr_attested_by_name text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'vet_partner_applications_vcpr_attestations_array'
       AND conrelid = 'clinical.vet_partner_applications'::regclass
  ) THEN
    ALTER TABLE clinical.vet_partner_applications
      ADD CONSTRAINT vet_partner_applications_vcpr_attestations_array
      CHECK (vcpr_attestations IS NULL OR jsonb_typeof(vcpr_attestations) = 'array');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'veterinarians_vcpr_attestations_array'
       AND conrelid = 'clinical.veterinarians'::regclass
  ) THEN
    ALTER TABLE clinical.veterinarians
      ADD CONSTRAINT veterinarians_vcpr_attestations_array
      CHECK (vcpr_attestations IS NULL OR jsonb_typeof(vcpr_attestations) = 'array');
  END IF;
END $$;
