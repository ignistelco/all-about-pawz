-- 20261201 — the dropship order pipe's ledger (lib/dropship-pipe):
-- the automation of the Supplier Orders desk.
--
-- RECORD ONLY: per the standing schema rule this file is the
-- bookkeeping copy. The coordinator applies it to the live Supabase
-- database separately; applying it IS the pipe's arming step (the
-- runner probes to_regclass('dropship_pipe_attempts') and no-ops,
-- placing and recording nothing, until the tables exist).
--
-- dropship_pipe_attempts: one row per supplier-order placement
-- attempt, keyed by the attempt key dropship-place:<supplier order
-- id> — the label system's attempt-key discipline: the ledger row
-- IS the claim, so a supplier order can never be placed twice.
--   state: pending → placing → placed | dry_run | unknown_outcome
--          → reconciled | failed | blocked
--     placed / reconciled are terminal. unknown_outcome means the
--     placement MAY have landed at the supplier: it reconciles from
--     the supplier's own status and NEVER re-enters placing (the
--     double-order path). failed = the placement provably never
--     reached the supplier (config, validation, pre-send refusal) —
--     retryable. blocked = the row's own facts are wrong (bad lines,
--     unparseable address) — rechecked after a human fixes them.
--     dry_run = the supplier's live switch was off; mapped_payload
--     holds the would-be payload that WOULD have been sent.
--   mapped_payload: the validated supplier payload of the latest
--     attempt (the AI mapping step's product, code-validated).
--   supplier_order_ref: the supplier's own order id once known.
--
-- dropship_pipe_mappings: the AI mapping cache — one row per
-- (supplier, product, sku): the supplier sku/options a validated
-- mapping produced, so repeat orders of the same product assemble
-- deterministically and skip the model entirely.

CREATE TABLE IF NOT EXISTS public.dropship_pipe_attempts (
  attempt_key        text PRIMARY KEY,
  supplier_order_id  uuid NOT NULL REFERENCES public.commerce_supplier_orders(id),
  tenant_id          uuid NOT NULL,
  order_id           text NOT NULL,
  supplier_id        text NOT NULL,
  state              text NOT NULL DEFAULT 'pending'
                     CHECK (state IN ('pending','placing','placed','dry_run',
                                      'unknown_outcome','reconciled','failed','blocked')),
  mapped_payload     jsonb,
  supplier_order_ref text,
  last_error         text,
  attempts           int  NOT NULL DEFAULT 0,
  claimed_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dropship_pipe_attempts_state_idx
  ON public.dropship_pipe_attempts (state, updated_at);
CREATE INDEX IF NOT EXISTS dropship_pipe_attempts_supplier_order_idx
  ON public.dropship_pipe_attempts (supplier_order_id);

CREATE TABLE IF NOT EXISTS public.dropship_pipe_mappings (
  supplier_id   text NOT NULL,
  product_id    text NOT NULL,
  sku           text NOT NULL DEFAULT '',
  cache_key     text NOT NULL,
  supplier_sku  text NOT NULL,
  options       jsonb NOT NULL DEFAULT '{}'::jsonb,
  source        text NOT NULL DEFAULT 'model',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (supplier_id, product_id, sku)
);
CREATE INDEX IF NOT EXISTS dropship_pipe_mappings_cache_key_idx
  ON public.dropship_pipe_mappings (cache_key);

ALTER TABLE public.dropship_pipe_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dropship_pipe_mappings ENABLE ROW LEVEL SECURITY;
