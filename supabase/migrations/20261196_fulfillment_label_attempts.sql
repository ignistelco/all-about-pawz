-- 20261196 — Fulfillment label purchase attempts (Marketplace
-- Closed-Loop Commerce contract, step 9: label purchase / reprint /
-- unknown-outcome recovery).
--
-- RECORD ONLY: per the standing schema rule this file is the
-- bookkeeping copy. The coordinator applies it to the live Supabase
-- database separately, on the owner's approval. The code degrades
-- honestly until it lands: src/lib/fulfillment/label.ts probes for
-- this table (to_regclass) alongside the step-8 plan store and the
-- purchase endpoints answer 503 until both stores exist — no label
-- is ever faked against a missing attempt record.
--
-- fulfillment_label_attempts: ONE row per fulfillment package (the
-- UNIQUE package_id is structural: a package can carry at most one
-- label purchase, ever). The row is written BEFORE the provider
-- call (status 'started', attempt_key = 'label-purchase:<package>')
-- and carries every provider reference the flow obtains — shipment
-- id and chosen rate id are recorded BEFORE the transaction buy, so
-- an unknown outcome (timeout / 5xx after the request may have
-- landed) reconciles against exactly those references: the retry
-- asks the provider what exists for the attempt and adopts it
-- instead of buying again.
--
-- attempt_key is also stamped as provider metadata on the shipment
-- and the transaction, which is the lookup key when the shipment
-- response itself was lost.
--
-- Statuses: started → shipment_recorded → confirmed (a label exists
-- on the package). 'unknown' marks an attempt whose provider outcome
-- is unresolved — the package sits in label_requested and the next
-- purchase reconciles. 'failed' marks a definite provider refusal;
-- the package returns to ready_for_label and a later purchase resets
-- this same row in place (started again, references cleared).

CREATE TABLE public.fulfillment_label_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  package_id uuid NOT NULL REFERENCES public.fulfillment_packages(id) ON DELETE CASCADE,
  order_id text NOT NULL REFERENCES public.commerce_orders(id) ON DELETE CASCADE,
  attempt_key text NOT NULL,
  provider text NOT NULL DEFAULT 'shippo',
  status text NOT NULL DEFAULT 'started'
    CHECK (status IN ('started', 'shipment_recorded', 'unknown', 'confirmed', 'failed')),
  shipment_id text,
  rate_id text,
  transaction_id text,
  error text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, package_id),
  UNIQUE (attempt_key)
);

CREATE INDEX idx_fulfillment_label_attempts_order
  ON public.fulfillment_label_attempts (tenant_id, order_id);
CREATE INDEX idx_fulfillment_label_attempts_status
  ON public.fulfillment_label_attempts (tenant_id, status);

ALTER TABLE public.fulfillment_label_attempts ENABLE ROW LEVEL SECURITY;
