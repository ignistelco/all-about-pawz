-- 20261096 — S4 per-tenant authoring: the master sign-off state on
-- doc_articles. WRITTEN, NOT APPLIED (DB degraded at build time; apply
-- via Management API).
-- A tenant's policy-class articles (content_type='policy', tenant is not
-- the master tenant) may not publish until the master tenant signs off —
-- the marketplace governance pattern (submit → sign_off) applied to the
-- Document Center. signoff_status lifecycle for tenant policy articles:
-- 'pending' at creation → 'approved' / 'rejected' by a master session
-- (POST /api/admin/docs/signoff); editing title/body after approval
-- returns it to 'pending'. Everything else carries 'not_required'
-- (master's own articles, and all non-policy content, publish freely).
-- The publish route enforces the gate at publish time; readers enforce
-- shadowing at read time — master rows are never mutated by either.
-- Idempotent, additive, zero DROP TABLE.

ALTER TABLE public.doc_articles
  ADD COLUMN IF NOT EXISTS signoff_status text NOT NULL DEFAULT 'not_required';
ALTER TABLE public.doc_articles
  ADD COLUMN IF NOT EXISTS signoff_by uuid;
ALTER TABLE public.doc_articles
  ADD COLUMN IF NOT EXISTS signoff_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'doc_articles_signoff_status_check'
  ) THEN
    ALTER TABLE public.doc_articles
      ADD CONSTRAINT doc_articles_signoff_status_check
      CHECK (signoff_status IN ('not_required','pending','approved','rejected'));
  END IF;
END $$;

-- Existing tenant policy drafts predate the gate: they start at
-- 'pending' (never silently approved). Master rows stay 'not_required'.
UPDATE public.doc_articles a
   SET signoff_status = 'pending'
 WHERE a.content_type = 'policy'
   AND a.signoff_status = 'not_required'
   AND a.tenant_id <> (SELECT id FROM public.tenants WHERE slug = 'all-about-pawz' LIMIT 1);

CREATE INDEX IF NOT EXISTS doc_articles_signoff_idx
  ON public.doc_articles (signoff_status) WHERE content_type = 'policy';
