-- 20261198 — Durable PayPal webhook inbox (PayPal custom payment
-- method for the custom checkout page; the step-7 intake discipline
-- applied to the business's own PayPal account).
--
-- RECORD ONLY: per the standing schema rule this file is the
-- bookkeeping copy. The coordinator applies it to the live Supabase
-- database separately; applying it IS the cutover (the intake route
-- probes for the table — src/lib/paypal-webhook/store.ts
-- probePaypalWebhookStore — and processes inline, with every effect
-- idempotent, until it exists).
--
-- paypal_webhook_events: one row per provider event, UNIQUE on the
-- provider event id — intake persists with ON CONFLICT DO NOTHING,
-- so a duplicate PayPal delivery acks without ever re-entering
-- processing. Processing (in-route, after the ack) settles the row
-- processed, or failed with the error retained; a failed row is
-- evidence for the desk, never a stranded order — the buyer's
-- return/status reads reconcile the order against PayPal
-- independently of webhook delivery.

CREATE TABLE public.paypal_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'paypal',
  provider_event_id text NOT NULL UNIQUE,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processed', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE INDEX idx_paypal_webhook_events_type_received
  ON public.paypal_webhook_events (event_type, received_at);

ALTER TABLE public.paypal_webhook_events ENABLE ROW LEVEL SECURITY;
