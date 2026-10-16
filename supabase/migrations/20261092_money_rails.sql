-- 20261082 — Money rails: the Connect account stores + payout execution
-- columns the decided money model needs.
--
-- WHAT THIS MIGRATION DOES
--   The money model is DECIDED (Sunny, 2026-10-14, recorded on the E1
--   payout desk): agency model — the platform is Merchant of Record;
--   Stripe Connect Express with destination charges; the platform strips
--   its fees and the net passes to the payee's connected account after
--   the score-keyed delay window (sellers 3/5/7 days; telemed vet delay
--   recorded per payout). Accrual exists on both rails (seller accrual →
--   seller_payouts + wallet credit; telemed §17 → telemed_vet_payouts).
--   What never existed:
--     1. A per-payee CONNECT ACCOUNT store. tenant_stripe_accounts is
--        tenant-keyed (franchise businesses' own accounts); sellers
--        carries no connected-account column (E1 desk census,
--        2026-10-14) and neither does veterinarians. Execution has
--        nowhere to read a destination from. This migration adds
--        public.seller_stripe_accounts (seller-keyed) and
--        public.telemed_vet_stripe_accounts (vet-keyed), both mirroring
--        tenant_stripe_accounts' shape — the codebase's per-domain
--        store precedent (seller_tax_documents / telemed_vet_tax_documents).
--     2. Execution provenance on seller_payouts: the row's columns
--        (verified 2026-10-14: id, tenant_id, seller_id, amount, status,
--        payout_method_id, scheduled_at, paid_at, created_at, updated_at)
--        have nowhere to record WHICH Stripe transfer paid it, WHICH
--        journal entry ties it to the books, or why an execution failed.
--        Additive columns only: stripe_transfer_id, journal_entry_id,
--        executed_at, execution_error. (telemed_vet_payouts already
--        carries stripe_payout_id + released_at from 20261062.)
--
-- POSTURE (20261077): RLS enabled, NO policies, NO anon/authenticated
-- grants on the new tables — service-role / app-server access only.
--
-- Idempotent: safe to re-apply. Zero DROP anything.

-- ---------------------------------------------------------------------------
-- 1. Seller Connect accounts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seller_stripe_accounts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL,
  seller_id           uuid NOT NULL,
  stripe_account_id   text NOT NULL UNIQUE,
  charges_enabled     boolean NOT NULL DEFAULT false,
  payouts_enabled     boolean NOT NULL DEFAULT false,
  onboarding_complete boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, seller_id)
);
CREATE INDEX IF NOT EXISTS seller_stripe_accounts_tenant_seller_idx
  ON public.seller_stripe_accounts (tenant_id, seller_id);
ALTER TABLE public.seller_stripe_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_stripe_accounts FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Telemed vet Connect accounts (vet FK mirrors telemed_vet_payouts)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.telemed_vet_stripe_accounts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL,
  vet_id              uuid NOT NULL REFERENCES clinical.veterinarians(id),
  stripe_account_id   text NOT NULL UNIQUE,
  charges_enabled     boolean NOT NULL DEFAULT false,
  payouts_enabled     boolean NOT NULL DEFAULT false,
  onboarding_complete boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, vet_id)
);
CREATE INDEX IF NOT EXISTS telemed_vet_stripe_accounts_tenant_vet_idx
  ON public.telemed_vet_stripe_accounts (tenant_id, vet_id);
ALTER TABLE public.telemed_vet_stripe_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.telemed_vet_stripe_accounts FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. seller_payouts execution provenance (additive only)
-- ---------------------------------------------------------------------------
ALTER TABLE public.seller_payouts
  ADD COLUMN IF NOT EXISTS stripe_transfer_id text,
  ADD COLUMN IF NOT EXISTS journal_entry_id uuid,
  ADD COLUMN IF NOT EXISTS executed_at timestamptz,
  ADD COLUMN IF NOT EXISTS execution_error text;
