-- ==========================================================================
-- 20261123 — Partner onboarding wizard: shared core (Crew A, ship/onb-core).
--
-- Sunny's ruling: partner onboarding (sellers, vets, groomers) is a
-- 10-step, bank-grade, document-forward wizard replacing the flat intake
-- forms — application → document review → activate. This migration is
-- the shared data foundation the three audience wizards build on:
--
--   (a) public.partner_application_documents — every document filed with
--       a partner application (tax ID, government ID, resale
--       certificate, plus audience documents), one row per stored file.
--       Files live in the private `partner-documents` Supabase Storage
--       bucket (provisioned below); rows record the storage path, never
--       a public URL.
--   (b) Draft/resume columns on the three application tables so a
--       wizard can start BEFORE an account exists and resume from a
--       token link: wizard_steps (per-step payloads, keyed by step
--       key), current_step (1-based), resume_token.
--   (c) Application status 'draft': VERIFIED FROM CODE — status is
--       free text on all three tables. The creating schemas
--       (aapawz-docs/partner-applications-schema.sql and
--       seller-partner-applications-schema.sql) declare
--       `status text NOT NULL DEFAULT 'new'` with NO CHECK constraint,
--       and every reader/writer in src/ treats it as free text (the
--       only CHECKs on these tables are on partner_type). 'draft'
--       therefore needs NO constraint change; the DO block at the end
--       defensively extends any status CHECK that might exist on a
--       given database, idempotently, and is a no-op where there is
--       none.
--
-- WRITE-ONLY RECORD: schema applies in Supabase on Sunny's approval;
-- this file is never the mechanism that pushes schema live.
-- Idempotent throughout; additive only; ZERO DROP TABLE.
-- Posture follows the platform hardening: RLS enabled on the new
-- table, NO anon/authenticated grants and NO policies (service-role /
-- direct-pg access only — the app's server code is the only reader).
-- ==========================================================================

-- ── (a) partner_application_documents ───────────────────────────────

-- CANONICAL SHAPE (integration, 2026-10-16): the four onboarding crews
-- each built a document helper against this one table with a different
-- column dialect (doc_type/document_kind/document_type for the kind of
-- document; storage_path/storage_key for the object path; file_name/
-- filename). The table is therefore the UNION of every column any
-- crew's verified code writes or reads; each audience's rows populate
-- its own dialect and its own list helper reads it back. Everything is
-- nullable except application_kind so no crew's insert can fail on a
-- sibling dialect's column.
CREATE TABLE IF NOT EXISTS public.partner_application_documents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid,
  application_kind text NOT NULL,
  application_id  uuid,
  seller_id       uuid,
  doc_type        text,
  document_kind   text,
  document_type   text,
  wizard_step     int,
  step            int,
  file_name       text,
  filename        text,
  storage_path    text,
  storage_key     text,
  bucket          text,
  storage_bucket  text DEFAULT 'partner-documents',
  mime_type       text,
  mime_declared   text,
  mime_detected   text,
  size_bytes      bigint,
  sha256          text,
  status          text DEFAULT 'uploaded',
  verification_task_id uuid,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_application_documents_app_idx
  ON public.partner_application_documents (application_kind, application_id, created_at);

CREATE INDEX IF NOT EXISTS partner_application_documents_tenant_idx
  ON public.partner_application_documents (tenant_id, application_kind, created_at);

CREATE INDEX IF NOT EXISTS partner_application_documents_seller_idx
  ON public.partner_application_documents (tenant_id, seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_partner_app_docs_application
  ON public.partner_application_documents (application_kind, application_id, step);

ALTER TABLE public.partner_application_documents ENABLE ROW LEVEL SECURITY;
-- No GRANTs to anon/authenticated: platform posture (see header).

COMMENT ON TABLE public.partner_application_documents IS
  'Documents filed with partner applications (seller / vet / groomer wizards). One row per file stored in the private partner-documents bucket; storage_path is the bucket object path, served only via server-minted signed URLs.';

-- The private bucket the document pipeline writes to (same shape as
-- 20261113_staff_documents_bucket.sql). Private: files are only ever
-- served through short-lived signed URLs minted server-side at read.
INSERT INTO storage.buckets (id, name, public)
VALUES ('partner-documents', 'partner-documents', false)
ON CONFLICT (id) DO NOTHING;

-- ── (b) wizard draft / resume columns ───────────────────────────────

ALTER TABLE public.seller_partner_applications
  ADD COLUMN IF NOT EXISTS wizard_steps jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS current_step int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS resume_token text;

ALTER TABLE public.grooming_partner_applications
  ADD COLUMN IF NOT EXISTS wizard_steps jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS current_step int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS resume_token text;

ALTER TABLE clinical.vet_partner_applications
  ADD COLUMN IF NOT EXISTS wizard_steps jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS current_step int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS resume_token text;

CREATE INDEX IF NOT EXISTS seller_partner_apps_resume_token_idx
  ON public.seller_partner_applications (resume_token) WHERE resume_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS grooming_partner_apps_resume_token_idx
  ON public.grooming_partner_applications (resume_token) WHERE resume_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS vet_partner_apps_resume_token_idx
  ON clinical.vet_partner_applications (resume_token) WHERE resume_token IS NOT NULL;

-- ── (b2) draft-row defaults (vet + groomer — the pre-account drafts) ─
-- A draft application exists BEFORE step 1 supplies the applicant's
-- identity, but the creating schemas declare practice_name /
-- business_name, contact_name, email and partner_type NOT NULL with no
-- defaults, so a bare draft INSERT would violate them. These defaults
-- let a status='draft' row exist honestly: the empty strings are only
-- ever seen on draft rows (the wizard's steps record the real values),
-- and 'lead_only' is a member of both tables' partner_type CHECK
-- vocabularies — the applicant's actual partner type is recorded in
-- wizard_steps at the step that asks for it. Existing rows and the
-- flat-form inserts (which always supply real values) are unaffected.
ALTER TABLE clinical.vet_partner_applications
  ALTER COLUMN practice_name SET DEFAULT '',
  ALTER COLUMN contact_name SET DEFAULT '',
  ALTER COLUMN email SET DEFAULT '',
  ALTER COLUMN partner_type SET DEFAULT 'lead_only';

ALTER TABLE public.grooming_partner_applications
  ALTER COLUMN business_name SET DEFAULT '',
  ALTER COLUMN contact_name SET DEFAULT '',
  ALTER COLUMN email SET DEFAULT '',
  ALTER COLUMN partner_type SET DEFAULT 'lead_only';

-- ── (c) status 'draft' — defensive CHECK extension ──────────────────
-- No-op on databases matching the creating schemas (status is free
-- text there). If a status CHECK exists on any of the three tables and
-- does not already admit 'draft', it is rebuilt with its existing
-- values plus 'draft'. Unparseable definitions are left untouched and
-- reported via NOTICE rather than guessed at.
DO $$
DECLARE
  r record;
  vals text[];
BEGIN
  FOR r IN
    SELECT n.nspname AS schema_name, t.relname AS table_name,
           c.conname AS constraint_name, pg_get_constraintdef(c.oid) AS def
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE c.contype = 'c'
       AND (n.nspname, t.relname) IN (
             ('public', 'seller_partner_applications'),
             ('public', 'grooming_partner_applications'),
             ('clinical', 'vet_partner_applications'))
       AND pg_get_constraintdef(c.oid) ILIKE '%status%'
       AND pg_get_constraintdef(c.oid) NOT ILIKE '%draft%'
  LOOP
    SELECT array_agg(m[1]) INTO vals
      FROM regexp_matches(r.def, '''([^'']+)''', 'g') AS m;
    IF vals IS NULL OR array_length(vals, 1) IS NULL THEN
      RAISE NOTICE '20261123: status CHECK % on %.% not in a parseable IN/ANY list — left unchanged; add ''draft'' manually if needed.',
        r.constraint_name, r.schema_name, r.table_name;
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I', r.schema_name, r.table_name, r.constraint_name);
    EXECUTE format('ALTER TABLE %I.%I ADD CONSTRAINT %I CHECK (status IN (%s, ''draft''))',
      r.schema_name, r.table_name, r.constraint_name,
      (SELECT string_agg(quote_literal(v), ', ') FROM unnest(vals) AS v));
    RAISE NOTICE '20261123: extended status CHECK % on %.% to include ''draft''.',
      r.constraint_name, r.schema_name, r.table_name;
  END LOOP;
END $$;
