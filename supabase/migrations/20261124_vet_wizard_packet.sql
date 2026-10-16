-- 20261120 — VET 10-STEP ONBOARDING WIZARD PACKET (Crew C, ship/onb-vet).
-- RECORD ONLY (Sunny's ruling): schema applies directly in Supabase; this
-- file is never the mechanism that pushes schema live.
-- Assumes Crew A migration 20261123 (partner-wizard draft columns) may or
-- may not land first: every statement is IF NOT EXISTS / idempotent, so
-- applying 20261123 and 20261120 in either order converges.
-- NO DROP TABLE, no destructive change.
--
-- Drafts ride clinical.vet_partner_applications with status='draft'
-- (status is free text, no CHECK). A draft is NOT an application: every
-- queue read excludes status='draft'. Finalize runs the existing intake
-- insert + VCPR attestation verdict; the wizard packet (wizard_steps)
-- and documents are then copied/repointed onto the final row and the
-- draft row is removed by the finalize code path.

ALTER TABLE clinical.vet_partner_applications
  ADD COLUMN IF NOT EXISTS wizard_steps jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS current_step int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS resume_token text,
  ADD COLUMN IF NOT EXISTS wizard_submitted_application_id uuid;

CREATE INDEX IF NOT EXISTS vet_partner_applications_resume_token_idx
  ON clinical.vet_partner_applications (resume_token)
  WHERE resume_token IS NOT NULL;

-- Partner application documents: created canonically by 20261123
-- (union shape covering this crew's document_type/wizard_step/
-- storage_key/filename/mime_declared/mime_detected/sha256 dialect).

-- Private storage bucket for partner application documents (same pattern
-- as support-attachments / staff documents buckets).
INSERT INTO storage.buckets (id, name, public)
VALUES ('partner-application-documents', 'partner-application-documents', false)
ON CONFLICT (id) DO NOTHING;
