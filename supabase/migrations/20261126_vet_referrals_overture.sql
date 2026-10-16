-- 20261126 — Overture Maps install: referral directory extension.
-- RECORD ONLY (schema applied live via Management API 2026-10-16, Sunny's order).
-- Extends clinical.vet_referrals with the Overture payload mapping Sunny specified:
-- GERS id (stable monthly-refresh key), confidence score, referral notes, taxonomy
-- categories, and claim state for the claim-your-business flow. Zip stays in
-- address_zip (zip-based referral depends on it). Existing 69 rows untouched.
ALTER TABLE clinical.vet_referrals
  ADD COLUMN IF NOT EXISTS overture_id text,
  ADD COLUMN IF NOT EXISTS data_score double precision,
  ADD COLUMN IF NOT EXISTS referral_notes text,
  ADD COLUMN IF NOT EXISTS categories text[],
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS claimed_application_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS uq_vet_referrals_overture
  ON clinical.vet_referrals (overture_id) WHERE overture_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_vet_referrals_zip
  ON clinical.vet_referrals (address_zip) WHERE is_active;
