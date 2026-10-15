-- 20261053_telemed_onboarding_packet.sql
-- Telemedicine Module 1 — Onboarding & Credentialing (Sunny's Telemedicine
-- Portal tree §§1.2, 1.3, 1.4, 1.7; delivered 2026-10-14).
--
-- NET END STATE — this file is the only migration for this change:
--
-- 1) PHARMACY PARTNER PACKET (§1.7: state license, DEA, Vet-VIPPS,
--    insurance, W-9) on public.pharmacy_profiles — the record of the ONE
--    national fulfillment partner (Sunny's single-partner ruling,
--    2026-10-14 06:48 CDT: §1.7 pharmacy onboarding, §12.5 pharmacy
--    agreement, and §22.1 invite-a-pharmacy collapse into a single
--    partner agreement + one partner profile). State license already
--    existed on the profile (license_number / license_state /
--    license_expires_at); DEA, Vet-VIPPS, insurance, and W-9 had NO
--    fields anywhere in the family. dea_number_on_file stays as the
--    platform's on-file attestation flag, set true when a DEA number is
--    present on the record.
--
-- 2) veterinarians.source_application_id — the deterministic link from a
--    clinical roster record back to the vet_partner_applications row it
--    was credentialed from, plus a partial index on it. veterinarians had
--    NO application link (user_id is the only identity), so the
--    credentialing desk could not deterministically join an applicant to
--    their roster record or their veterinarian_licenses rows (which hang
--    off veterinarians.id). Nullable: roster rows created any other way
--    simply carry no source application.
--
-- HISTORY (the auditor trail — read before renumbering anything): this
-- change was applied live on 2026-10-14 via the Management API in two
-- steps. Step one added the packet columns to BOTH
-- pharmacy_partner_applications and pharmacy_profiles under the filename
-- 20261052_telemed_onboarding_packet.sql. Later the same morning, Sunny's
-- single-partner ruling withdrew the applications-table half: the nine
-- packet columns were dropped from pharmacy_partner_applications (as
-- 20261053_pharmacy_packet_profile_only.sql), leaving that table
-- identical to its pre-task shape — it held 0 rows throughout, the
-- columns were never read or written by any code, and nothing was lost.
-- The two steps are now collapsed into this single file stating the net
-- end state, renumbered 20261053 because 20261052 in this repo belongs to
-- employee_notifications (the employee-portal crew's migration, applied
-- live the same morning). This project has no supabase_migrations
-- tracking table — migration numbers exist only as repo filenames — so
-- the live schema already equals this file's statements (verified
-- against information_schema 2026-10-14) and no database action remains.
--
-- No existing columns, rows, constraints, or RLS policies are changed by
-- the net end state beyond what is stated above. Every statement is
-- idempotent so the file can be re-run safely.

ALTER TABLE public.pharmacy_profiles
  ADD COLUMN IF NOT EXISTS dea_number text,
  ADD COLUMN IF NOT EXISTS dea_expires_at date,
  ADD COLUMN IF NOT EXISTS vet_vipps_accredited boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vet_vipps_expires_at date,
  ADD COLUMN IF NOT EXISTS insurance_provider text,
  ADD COLUMN IF NOT EXISTS insurance_policy_number text,
  ADD COLUMN IF NOT EXISTS insurance_expires_at date,
  ADD COLUMN IF NOT EXISTS w9_on_file boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS w9_received_at timestamptz;

ALTER TABLE public.veterinarians
  ADD COLUMN IF NOT EXISTS source_application_id uuid
    REFERENCES public.vet_partner_applications(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS veterinarians_source_application_idx
  ON public.veterinarians (source_application_id)
  WHERE source_application_id IS NOT NULL;
