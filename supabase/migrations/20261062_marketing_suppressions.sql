-- 20261062: marketing suppression store (Customer Portal §6.17.1.4).
-- Opt-outs were recorded as preferences (crm_customers flags) and, on
-- the public form, as a desk ticket — with no enforced suppression
-- store behind marketing sends. This table is that store: one row per
-- (contact, channel) suppression, written by the preferences surface
-- and the public marketing-preferences form, and consulted by the
-- mailer before any marketing send. Applied live via the Supabase
-- Management API on 2026-10-23; this file is the record.
CREATE TABLE IF NOT EXISTS public.marketing_suppressions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  contact text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email', 'sms')),
  source text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, contact, channel)
);
CREATE INDEX IF NOT EXISTS marketing_suppressions_lookup_idx
  ON public.marketing_suppressions (tenant_id, channel, contact);
