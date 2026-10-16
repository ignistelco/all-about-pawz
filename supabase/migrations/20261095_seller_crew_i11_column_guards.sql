-- ============================================================================
-- 20261082 · Crew I11 column guards — seller docs/account/onboarding code
-- assumes columns beyond the original 2026-10-13 seller-schema artifact
-- (~/workspace/your_files/aapawz-docs/seller-schema-complete.sql):
--
--   seller_doc_articles : body, status, sort_order, updated_at
--     (GET /api/seller/docs SELECTs all four; the §14 seed INSERTs them;
--      'published' = status filter in the docs API)
--   seller_doc_domains  : sort_order
--     (docs API ORDER BY; §14 seed sets it)
--   seller_users        : email, name, status, updated_at
--     (POST/PATCH/DELETE /api/seller/account/users writes them)
--   seller_onboarding_state : updated_at
--     (onboarding-settings POST and documents route UPDATE it)
--
-- Each guard is IF NOT EXISTS: a re-run changes nothing, and tables that
-- already carry the column (a live schema drift the 2026-10-16 checkpoint
-- crew reported) are untouched. Every insert/write the I11 code performs
-- needs exactly these columns, so this file makes the migration files
-- apply cleanly on a database that holds only the original artifact
-- schema — the same one the banked code was written against in the
-- branch but never had a migration for.
--
-- PARENT TO APPLY: with the other pending migrations (Supabase SQL
-- editor or the management API). Idempotent.
-- ============================================================================

ALTER TABLE public.seller_doc_articles
  ADD COLUMN IF NOT EXISTS body text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.seller_doc_domains
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;

ALTER TABLE public.seller_users
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS name text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.seller_onboarding_state
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- The notifications preferences store is created whole by 20261080, so
-- it needs no guards — this migration only covers tables the original
-- artifact created.
