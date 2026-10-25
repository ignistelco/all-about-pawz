-- 20261190: v2 billing marker table (ads v2 billing writer, report-first).
--
-- The gap: POST /api/ads/billing/charge settles legacy campaigns only.
-- ad_transactions.campaign_id is UUID (the legacy campaign key) and
-- cannot hold a v2 integer campaign id, and no billed marker exists
-- for the millicent ledger (ad_campaigns.lifetime_spend_millicents).
--
-- Shape (least invasive): one marker row per v2 campaign, keyed by the
-- v2 campaign id itself. billed_millicents advances only on a
-- succeeded Stripe charge; pending_millicents + pending_transaction_id
-- hold an in-flight charge so a concurrent or retried run can never
-- double-charge (the same succeeded-plus-pending discipline the
-- legacy leg gets from summing ad_transactions). A failed charge
-- clears pending without advancing billed, so it is re-collectible
-- on the next run. The money trail itself still lives in
-- ad_transactions (campaign_id NULL, v2 ids in metadata) — the UUID
-- column's meaning is unchanged, and no legacy row is read or
-- written by this table.
--
-- No rows are seeded: marker rows are created lazily by the writer
-- at claim time. Report mode reads lifetime spend minus the marker
-- (missing marker = zero billed) and writes nothing.

CREATE TABLE IF NOT EXISTS public.ad_v2_campaign_billing (
  campaign_id            BIGINT PRIMARY KEY
    REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
  account_id             UUID
    REFERENCES public.ad_accounts(id) ON DELETE SET NULL,
  billed_millicents      BIGINT NOT NULL DEFAULT 0
    CHECK (billed_millicents >= 0),
  pending_millicents     BIGINT NOT NULL DEFAULT 0
    CHECK (pending_millicents >= 0),
  pending_transaction_id UUID
    REFERENCES public.ad_transactions(id) ON DELETE SET NULL,
  last_transaction_id    UUID
    REFERENCES public.ad_transactions(id) ON DELETE SET NULL,
  last_charged_at        TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (pending_millicents = 0 OR pending_transaction_id IS NOT NULL)
);

ALTER TABLE public.ad_v2_campaign_billing ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS ad_v2_campaign_billing_account_idx
  ON public.ad_v2_campaign_billing (account_id);
