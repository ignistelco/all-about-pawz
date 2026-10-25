-- 20261197 — Seller settlements + settlement reversals (Marketplace
-- Closed-Loop Commerce contract, step 11: seller settlement/transfer
-- + refund apportionment).
--
-- RECORD ONLY: per the standing schema rule this file is the
-- bookkeeping copy. The coordinator applies it to the live Supabase
-- database separately, on the owner's approval. The code degrades
-- honestly until it lands: src/lib/settlement/settlement.ts probes
-- for these tables (to_regclass) and every writer/reader no-ops or
-- answers an honest empty state — no settlement is ever faked
-- against a missing store.
--
-- seller_settlements: ONE row per (tenant, order, seller) — the
-- per-order settlement record the marketplace money chain was
-- missing. The pre-existing chain keyed everything on ONE seller per
-- order (commerce_orders.metadata.seller_id): the accrual engine
-- (lib/sellers/accrual) claims only orders carrying that stamp, so a
-- multi-seller order accrued to NO ONE, and refunds had no per-seller
-- record to apportion against (accrual's own header names refund
-- clawbacks as not built). This table is written at order
-- finalization (the step-7 webhook worker's paid finalization,
-- alongside the step-8 fulfillment plan) from the order's OWN
-- records: the accepted quote snapshot's per-line seller + per-group
-- charged shipping when one exists, else the persisted order lines
-- resolved through the attribution writer's line-seller resolution.
--
-- Money columns are CENTS (the Stripe/quote layer's unit; the older
-- seller_* money tables are dollars — the read surfaces convert).
--   gross_cents      = items_cents - discount_cents + shipping_cents
--                      (the seller's share of what the customer paid
--                      for the order, before platform fees)
--   commission_cents = the platform commission on that share: the
--                      referral fee resolved through the accrual
--                      engine's own resolver (seller fee schedule ->
--                      tenant-default schedule -> sellers
--                      .commission_rate fallback -> none). On a
--                      destination-charge order it is the application
--                      fee Stripe actually stripped (the order's
--                      metadata.destination_charge stamp) — recorded,
--                      never recomputed.
--   fees_cents       = ALL platform fees stripped (commission plus
--                      any configured fulfillment / storage /
--                      advertising / payment_processing schedules),
--                      with the per-type amounts + sources in
--                      fee_breakdown. fees_cents >= commission_cents;
--                      equal whenever only the referral fee applies.
--   net_cents        = gross_cents - fees_cents (what the seller is
--                      paid on the collect leg).
--
-- via:
--   'collect'            — the charge stayed on the platform
--                          (Separate Charges and Transfers): at
--                          finalization one transfer per seller of
--                          net_cents to their Connect account,
--                          transfer_group = the order id, executed
--                          through the platform payout pipeline
--                          (payout-delay policy sets execute_after;
--                          the payout mode gate governs live keys).
--   'destination_charge' — a single-seller order checkout charged as
--                          a Stripe destination charge: the net
--                          already moved to the seller's connected
--                          account at charge time. The settlement is
--                          the RECORD of that settlement (state
--                          'settled' at creation, stripe_transfer_id
--                          NULL — the charge's transfer belongs to
--                          the charge, named by stripe_charge_id);
--                          no second transfer is ever created.
--
-- state: pending -> settled (transfer executed, or destination
-- record, or a zero-net record with nothing to transfer);
-- pending -> pending with pending_reason set when execution is
-- blocked for a seller-specific reason (no Connect account /
-- payouts not enabled) — never silently skipped, never blocking
-- other sellers; settled -> partially_reversed -> reversed as
-- refunds apportion back (seller_settlement_reversals). A pending
-- settlement hit by a refund is reduced in place (its amounts
-- shrink; the reversal row records state 'no_transfer').
--
-- Idempotency: UNIQUE (tenant_id, order_id, seller_id) is the
-- record identity (a re-driven finalization inserts nothing twice);
-- idempotency_key is the Stripe idempotency key of the transfer
-- ('settlement-transfer:<order>:<seller>'), UNIQUE, so a concurrent
-- or repeated execution resolves to the SAME Stripe transfer.
--
-- settlement_owned: orders carrying >= 1 'collect' settlement are
-- stamped metadata.settlement_owned by the writer, and the accrual
-- engine's claim excludes them — exactly one money path per order,
-- never both (the settlement layer owns per-order money for those
-- orders; accrual keeps its batch role for everything else, and
-- keeps record-only stamps for destination-charge orders, which
-- carry settlements but are NOT settlement_owned).
--
-- seller_settlement_reversals: ONE row per (tenant, stripe refund,
-- settlement) — the refund leg's idempotency identity. A refund
-- apportions across the order's settlements by the refunded lines'
-- seller shares when line detail exists, else by gross share
-- (largest-remainder, so partial refunds accumulate exactly and
-- never reverse more than was transferred / is still owed).
-- commission_reversed_cents reverses the platform commission on the
-- refunded portion at the same effective rate it was charged.
-- stripe_reversal_id is the transfers.createReversal id when money
-- actually moved back; state 'no_transfer' when the settlement was
-- still pending (reduced in place) or destination-charged with no
-- separable transfer on record.

CREATE TABLE public.seller_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  order_id text NOT NULL REFERENCES public.commerce_orders(id),
  seller_order_id text,
  via text NOT NULL DEFAULT 'collect'
    CHECK (via IN ('collect', 'destination_charge')),
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'settled', 'partially_reversed', 'reversed')),
  pending_reason text,
  items_cents bigint NOT NULL DEFAULT 0,
  shipping_cents bigint NOT NULL DEFAULT 0,
  discount_cents bigint NOT NULL DEFAULT 0,
  gross_cents bigint NOT NULL DEFAULT 0,
  commission_cents bigint NOT NULL DEFAULT 0,
  fees_cents bigint NOT NULL DEFAULT 0,
  fee_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  net_cents bigint NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'usd',
  stripe_account_id text,
  stripe_transfer_id text,
  stripe_charge_id text,
  transfer_group text,
  idempotency_key text NOT NULL,
  execute_after timestamptz,
  executed_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, order_id, seller_id),
  UNIQUE (idempotency_key)
);

CREATE INDEX idx_seller_settlements_seller
  ON public.seller_settlements (tenant_id, seller_id, created_at DESC);
CREATE INDEX idx_seller_settlements_order
  ON public.seller_settlements (tenant_id, order_id);
CREATE INDEX idx_seller_settlements_due
  ON public.seller_settlements (tenant_id, execute_after)
  WHERE state = 'pending';

ALTER TABLE public.seller_settlements ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.seller_settlement_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  settlement_id uuid NOT NULL REFERENCES public.seller_settlements(id),
  order_id text NOT NULL,
  seller_id uuid NOT NULL,
  stripe_refund_id text NOT NULL,
  stripe_reversal_id text,
  amount_cents bigint NOT NULL DEFAULT 0,
  commission_reversed_cents bigint NOT NULL DEFAULT 0,
  net_reversed_cents bigint NOT NULL DEFAULT 0,
  state text NOT NULL DEFAULT 'recorded'
    CHECK (state IN ('recorded', 'transfer_reversed', 'no_transfer')),
  idempotency_key text NOT NULL,
  error text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, stripe_refund_id, settlement_id),
  UNIQUE (idempotency_key)
);

CREATE INDEX idx_seller_settlement_reversals_settlement
  ON public.seller_settlement_reversals (tenant_id, settlement_id);
CREATE INDEX idx_seller_settlement_reversals_order
  ON public.seller_settlement_reversals (tenant_id, order_id);

ALTER TABLE public.seller_settlement_reversals ENABLE ROW LEVEL SECURITY;
