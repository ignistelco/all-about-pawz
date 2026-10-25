-- 20261194 — Durable Stripe webhook inbox + effect dedupe (Marketplace
-- Closed-Loop Commerce contract, step 7: durable event intake +
-- background finalization worker).
--
-- RECORD ONLY: per the standing schema rule this file is the
-- bookkeeping copy. The coordinator applies it to the live Supabase
-- database separately; applying it IS the cutover (the intake route
-- auto-detects the table — see src/lib/stripe-webhook/core.ts
-- intakeModeFor — and STRIPE_WEBHOOK_INTAKE can force either mode).
--
-- stripe_webhook_events: one row per provider event, UNIQUE on the
-- provider event id — intake persists with ON CONFLICT DO NOTHING, so
-- a duplicate Stripe delivery acks without ever re-entering the
-- worker. The worker claims rows SKIP LOCKED under a lease (claimed_at
-- / claimed_by), settles them processed, or failed under the §9.4
-- backoff with dead-letter at the attempt ceiling. `progress` carries
-- finalization markers (the paid-flip claim) so a crash between the
-- flip and the effect emits re-drives with repair instead of losing
-- the effects.
--
-- The outbox partial unique index makes effect emission race-proof:
-- webhook effects (receipts, membership notifications) carry
-- payload.data.dedupe_key; store.emitWebhookEffect checks the key
-- before insert, and this index is the arbiter when two finalizers
-- race the check. Scope: only rows that carry a dedupe_key (the
-- platform's §1.1 registry events carry none and are untouched).
--
-- The inventory index backs the decrement's source dedupe lookup
-- (lib/enterprise/catalog decrementInventoryForCartItems). It is
-- deliberately NON-unique: past redeliveries may already have written
-- duplicate movements, and a unique index would fail to build on
-- them; the code-level check is the guard, a unique variant can
-- follow a one-time movement cleanup.

CREATE TABLE public.stripe_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'stripe',
  provider_event_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  api_version text,
  livemode boolean,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'processed', 'failed', 'dead')),
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  claimed_by text,
  progress jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE INDEX idx_stripe_webhook_events_claim
  ON public.stripe_webhook_events (status, available_at, received_at);
CREATE INDEX idx_stripe_webhook_events_type_received
  ON public.stripe_webhook_events (event_type, received_at);

ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX idx_outbox_effect_dedupe_key
  ON public.commerce_outbox_events ((payload->'data'->>'dedupe_key'))
  WHERE payload->'data'->>'dedupe_key' IS NOT NULL;

CREATE INDEX idx_erp_inventory_movements_source_sku
  ON public.erp_inventory_movements (tenant_id, source_type, source_id, sku_id)
  WHERE source_type = 'ecommerce_order';
