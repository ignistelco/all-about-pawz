-- 20261120 — VET 10-STEP ONBOARDING WIZARD PACKET (Crew C, ship/onb-vet).
-- RECORD ONLY (Sunny's ruling): schema applies directly in Supabase; this
-- file is never the mechanism that pushes schema live.
-- Assumes Crew A migration 20261119 (partner-wizard draft columns) may or
-- may not land first: every statement is IF NOT EXISTS / idempotent, so
-- applying 20261119 and 20261120 in either order converges.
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

-- Partner application documents (Crew A contract shape): one pipeline for
-- every partner kind; application_kind discriminates ('vet' here).
CREATE TABLE IF NOT EXISTS public.partner_application_documents (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  application_kind text NOT NULL,
  application_id uuid NOT NULL,
  document_type text NOT NULL,
  wizard_step int,
  storage_key text NOT NULL,
  filename text,
  mime_declared text,
  mime_detected text,
  size_bytes bigint,
  sha256 text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS partner_application_documents_app_idx
  ON public.partner_application_documents (application_kind, application_id);

-- Private storage bucket for partner application documents (same pattern
-- as support-attachments / staff documents buckets).
INSERT INTO storage.buckets (id, name, public)
VALUES ('partner-application-documents', 'partner-application-documents', false)
ON CONFLICT (id) DO NOTHING;
