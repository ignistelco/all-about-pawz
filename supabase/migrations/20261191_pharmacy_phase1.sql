-- 20261191: Pharmacy Phase-1 (manual path) — formulary + payout batches.
--
-- The gap (deficit ledger, pharmacy): the fulfillment ENGINE was built
-- (prescriptions written -> transmitted -> partner queue -> accept /
-- verify / ship / deliver, every step in clinical.pharmacy_audit_log),
-- but §15.2/§15.3 had no formulary or pricing store anywhere and §17 had
-- no payout record at all — billing.ts states it plainly: "No pharmacy
-- margin is recorded anywhere ... no pricing/margin store exists
-- (§15.3)." Phase 1 is the manual path for the single national partner:
--
--   clinical.pharmacy_formulary — the partner's own catalog: what they
--     stock, in what strength/form, at what unit price, and its stock
--     state. The partner maintains it by hand (that IS the §15.3 manual
--     pricing/inventory sync); nothing here pretends to be a feed.
--
--   clinical.pharmacy_payout_batches + _items — a manual payout record:
--     a set of fulfilled prescriptions reconciled in one batch at the
--     contract's per-Rx dispensing fee, with the external payment
--     reference. A prescription may sit in at most one batch (unique
--     index on items.prescription_id), so a fill can never be paid
--     twice. Money never moves through these tables — the payment is
--     executed outside the platform and recorded here (§17, manual
--     reconciliation).
--
-- Applied live via the Management API 2026-10-25 (schema changes are
-- executed against live Supabase; this file is the record). Seeded the
-- same day with the partner's two actually-dispensed medications
-- (Apoquel 16 mg, Carprofen Chewable 75 mg).

CREATE TABLE clinical.pharmacy_formulary (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  pharmacy_profile_id uuid NOT NULL REFERENCES clinical.pharmacy_profiles(id),
  medication_name text NOT NULL,
  strength text,
  form text,
  unit_price_cents integer,
  stock_status text NOT NULL DEFAULT 'in_stock'
    CHECK (stock_status IN ('in_stock','low_stock','out_of_stock')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pharmacy_formulary_profile_idx
  ON clinical.pharmacy_formulary (pharmacy_profile_id);
ALTER TABLE clinical.pharmacy_formulary ENABLE ROW LEVEL SECURITY;

CREATE TABLE clinical.pharmacy_payout_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  pharmacy_profile_id uuid NOT NULL REFERENCES clinical.pharmacy_profiles(id),
  period_start date NOT NULL,
  period_end date NOT NULL,
  rx_count integer NOT NULL CHECK (rx_count > 0),
  fee_per_rx_cents integer NOT NULL CHECK (fee_per_rx_cents >= 0),
  total_cents integer NOT NULL CHECK (total_cents >= 0),
  external_ref text,
  note text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pharmacy_payout_batches_profile_idx
  ON clinical.pharmacy_payout_batches (pharmacy_profile_id, created_at DESC);
ALTER TABLE clinical.pharmacy_payout_batches ENABLE ROW LEVEL SECURITY;

CREATE TABLE clinical.pharmacy_payout_batch_items (
  batch_id uuid NOT NULL REFERENCES clinical.pharmacy_payout_batches(id) ON DELETE CASCADE,
  prescription_id uuid NOT NULL REFERENCES clinical.prescriptions(id),
  PRIMARY KEY (batch_id, prescription_id)
);
CREATE UNIQUE INDEX pharmacy_payout_batch_items_rx_uniq
  ON clinical.pharmacy_payout_batch_items (prescription_id);
ALTER TABLE clinical.pharmacy_payout_batch_items ENABLE ROW LEVEL SECURITY;
