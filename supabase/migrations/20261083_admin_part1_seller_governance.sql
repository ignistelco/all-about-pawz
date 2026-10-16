-- 20261083 — Admin Part 1: Seller Review Queue / Governance / Performance
-- + Trademark verification + Dispute evidence / Stripe reconciliation
-- (census §14.15, A1, A3, A4, B4, C3).
--
-- RECORD + FORWARD DDL. Per the platform's standing pattern, schema applies
-- in Supabase; this file is the repo record and the idempotent forward
-- definition. ZERO DROP TABLE, zero destructive statements: every change
-- is CREATE TABLE IF NOT EXISTS or ADD COLUMN IF NOT EXISTS.
--
-- A3 Reinstatements: NO new store. seller_appeals.appeal_type already
-- carries 'reinstatement' in its CHECK-enforced vocabulary (DDL
-- 20261072, census F2 — SHIPPED). The reinstatement desk built with this
-- migration reads/decides those rows; deciding an approved reinstatement
-- flips sellers.status back to 'approved' and writes seller_audit_log.
--
-- A4 Performance alerts: seller_performance_alerts exists live (census:
-- 0 rows, no writer). Its exact live column set could not be re-read
-- while the database was degraded (Management API 544 timeouts), so the
-- table is defined here IF NOT EXISTS and every column the writer uses
-- is also added IF NOT EXISTS — applying this over the live table only
-- ever ADDS what is missing, never alters what stands.
--
-- B4 Trademark verification: trademark registrations are recorded on
-- brand_opt_outs.trademark_registration (public intake) and, after this
-- migration, optionally on brands.trademark_registration. Verification
-- is a RECORDED REVIEW (a named reviewer, a date, a decision) — there is
-- no USPTO/external call anywhere in this build and none is implied.
-- brand_opt_outs already carries verified_by / verified_at for the
-- CLAIM decision; the trademark_* columns below are the separate
-- trademark-specific review record so the two decisions never blur.
--
-- C3 Dispute evidence: commerce_disputes gains the evidence-submission
-- record (when evidence was submitted to Stripe, by whom, and the exact
-- evidence payload that was sent) so a submission is provable from the
-- local row, not just from Stripe's console.

-- ── A4 · seller_performance_alerts ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.seller_performance_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  kpi_key text NOT NULL,
  metric_value numeric,
  threshold numeric,
  status text NOT NULL DEFAULT 'open',
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.seller_performance_alerts
  ADD COLUMN IF NOT EXISTS tenant_id uuid,
  ADD COLUMN IF NOT EXISTS seller_id uuid,
  ADD COLUMN IF NOT EXISTS kpi_key text,
  ADD COLUMN IF NOT EXISTS metric_value numeric,
  ADD COLUMN IF NOT EXISTS threshold numeric,
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS detail jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS acknowledged_by text,
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

CREATE INDEX IF NOT EXISTS seller_performance_alerts_tenant_seller_idx
  ON public.seller_performance_alerts (tenant_id, seller_id, kpi_key, status);

ALTER TABLE public.seller_performance_alerts ENABLE ROW LEVEL SECURITY;

-- ── B4 · Trademark verification (recorded review) ──────────────────────
ALTER TABLE public.brands
  ADD COLUMN IF NOT EXISTS trademark_registration text,
  ADD COLUMN IF NOT EXISTS trademark_verification_status text DEFAULT 'not_submitted',
  ADD COLUMN IF NOT EXISTS trademark_verified_by text,
  ADD COLUMN IF NOT EXISTS trademark_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS trademark_verification_notes text;

ALTER TABLE public.brand_opt_outs
  ADD COLUMN IF NOT EXISTS trademark_verification_status text DEFAULT 'pending_review',
  ADD COLUMN IF NOT EXISTS trademark_verified_by text,
  ADD COLUMN IF NOT EXISTS trademark_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS trademark_verification_notes text;

-- ── C3 · Dispute evidence submission record ────────────────────────────
ALTER TABLE public.commerce_disputes
  ADD COLUMN IF NOT EXISTS evidence_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS evidence_submitted_by text,
  ADD COLUMN IF NOT EXISTS evidence_payload jsonb,
  ADD COLUMN IF NOT EXISTS evidence_stripe_status text;
