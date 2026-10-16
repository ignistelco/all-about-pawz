-- 20261120_partner_application_documents.sql
-- RECORD ONLY (Sunny's ruling: schema applies run directly in Supabase;
-- migration files in the repo are bookkeeping, never the mechanism).
--
-- partner_application_documents — the partner-wizard document store
-- (Crew A pipeline contract, carried by Crew B for seller onboarding):
-- one row per REAL uploaded document. The file itself lives in private
-- Supabase Storage; this row records where, alongside the
-- verification_tasks row (evidence_url = storage_path) the admin
-- verification desk already reads.
--
-- application_kind 'seller' + application_id = the
-- seller_partner_applications id (that table is matched by email and
-- has no seller_id column, so seller_id is carried here directly too).

CREATE TABLE IF NOT EXISTS public.partner_application_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  application_kind text NOT NULL,
  application_id uuid NULL,
  seller_id uuid NULL,
  document_kind text NOT NULL,
  file_name text NOT NULL,
  mime_type text NULL,
  size_bytes integer NULL,
  bucket text NOT NULL,
  storage_path text NOT NULL,
  verification_task_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS partner_application_documents_seller_idx
  ON public.partner_application_documents (tenant_id, seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS partner_application_documents_application_idx
  ON public.partner_application_documents (application_kind, application_id, created_at DESC);
