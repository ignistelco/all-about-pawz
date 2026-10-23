-- RECORD ONLY (schema applied directly to live Supabase 2026-10-23, BL-4).
-- Affiliate money spine support (src/lib/affiliate.ts):
--   * affiliate_commissions.payout_id — the exact set of commissions a
--     payout covers, so a payout request attaches its commissions and
--     execution flips exactly those rows to 'paid'.
--   * affiliate_payouts.stripe_transfer_id — the execution leg's repair
--     anchor (seller-rail pattern: a recorded transfer id means the
--     money moved; re-execution completes the ledger leg only).
--   * Partial unique index on affiliate_conversions(order_id) — one
--     conversion per order, so Stripe webhook retries can never
--     double-write a conversion or its commission.
ALTER TABLE public.affiliate_commissions
  ADD COLUMN IF NOT EXISTS payout_id uuid REFERENCES public.affiliate_payouts(id);
ALTER TABLE public.affiliate_payouts
  ADD COLUMN IF NOT EXISTS stripe_transfer_id text;
CREATE UNIQUE INDEX IF NOT EXISTS affiliate_conversions_order_uidx
  ON public.affiliate_conversions (order_id) WHERE order_id IS NOT NULL;
