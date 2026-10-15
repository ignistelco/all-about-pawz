-- 20261072 — Trust & Safety typed queues (Admin Portal Tree §F).
-- RECORD ONLY: this file documents DDL that was executed directly against
-- the live Supabase database via the Management API on 2026-10-14
-- (Sunny's standing ruling: schema applies in Supabase; migration files
-- are records, never the mechanism).
--
-- §F defect closed: seller_appeals and seller_investigations carried NO
-- type column, so the tree's per-type queues (F2's five appeal types,
-- F3's five investigation types) could not exist.
--
--   seller_appeals.appeal_type — the tree's F2 leaf names:
--     account_suspension · dispute_decision · privacy · reinstatement ·
--     de_escalation. NULL allowed: legacy/untyped filings (none exist —
--     the store was empty) still read in the All view; every writer
--     built with this change always sets the type.
--   seller_appeals.seller_id DROP NOT NULL — F2's Privacy appeals leaf
--     files from the CUSTOMER portal; a customer appeal has no seller.
--     The column carries no FK (verified firsthand: the store's only
--     constraint was its PK), so nullability is the whole change; the
--     customer filing links its privacy-request ticket by reference in
--     evidence_urls and the support desk's DSAR machinery remains the
--     worker on the underlying request.
--   seller_investigations.investigation_type — the tree's F3 leaf names:
--     counterfeit · stolen_property · ip_infringement · fraud_patterns ·
--     safety_incidents. NULL allowed on the same terms as above.

ALTER TABLE public.seller_appeals
  ADD COLUMN IF NOT EXISTS appeal_type text;

ALTER TABLE public.seller_appeals
  ADD CONSTRAINT seller_appeals_appeal_type_check
  CHECK (appeal_type IS NULL OR appeal_type IN (
    'account_suspension', 'dispute_decision', 'privacy',
    'reinstatement', 'de_escalation'
  ));

ALTER TABLE public.seller_appeals
  ALTER COLUMN seller_id DROP NOT NULL;

ALTER TABLE public.seller_investigations
  ADD COLUMN IF NOT EXISTS investigation_type text;

ALTER TABLE public.seller_investigations
  ADD CONSTRAINT seller_investigations_type_check
  CHECK (investigation_type IS NULL OR investigation_type IN (
    'counterfeit', 'stolen_property', 'ip_infringement',
    'fraud_patterns', 'safety_incidents'
  ));
