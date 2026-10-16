-- 20261134_seller_email_templates_record.sql
-- Seller email templates (Seller Center §10.1, quick action J.2): the
-- seller_email_templates store already exists live (verified against
-- the catalog 2026-10-16: id, tenant_id, seller_id NULLABLE — NULL =
-- platform-provided template, name, subject, body, template_type,
-- is_active, timestamps; RLS enabled, zero policies — house pattern).
-- No migration file recorded it and no code read or wrote it, so the
-- J.2 leaf had no surface. This file is the idempotent record of the
-- live shape; running it against the live database is a no-op.
-- Applied live via Management API 2026-10-16 (record file).

CREATE TABLE IF NOT EXISTS public.seller_email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid,
  name text NOT NULL,
  subject text,
  body text,
  template_type text,
  is_active boolean DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.seller_email_templates ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS seller_email_templates_seller_idx
  ON public.seller_email_templates (tenant_id, seller_id);
