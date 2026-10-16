-- 20261119 — Telemed vet payout execution provenance (owner ruling
-- 2026-10-16: telemedicine money execution is Stripe Connect Express,
-- the same rail as sellers — the payout executor is built to the
-- seller executor's discipline and records the same provenance the
-- seller store carries: the journal entry that ties the release to
-- the books, the execution timestamp, and the repair-path error).
--
-- The payout store's schema is claimed by two records (the §17 estate
-- in clinical; migration 20261062's narrative in public) and the live
-- database was unreachable when this was written, so BOTH candidate
-- stores are covered with IF EXISTS guards — whichever one is live
-- gains the columns; the executor additionally resolves the store's
-- schema at runtime and only writes the columns when present.
-- No table is dropped; no data is touched.

ALTER TABLE IF EXISTS clinical.telemed_vet_payouts
  ADD COLUMN IF NOT EXISTS journal_entry_id uuid,
  ADD COLUMN IF NOT EXISTS executed_at timestamptz,
  ADD COLUMN IF NOT EXISTS execution_error text;

ALTER TABLE IF EXISTS public.telemed_vet_payouts
  ADD COLUMN IF NOT EXISTS journal_entry_id uuid,
  ADD COLUMN IF NOT EXISTS executed_at timestamptz,
  ADD COLUMN IF NOT EXISTS execution_error text;
