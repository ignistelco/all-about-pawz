-- 20261079 — Alerts pattern + feedback pattern (newsletter as reference
-- instance).
--
-- WHAT THIS MIGRATION DOES
--   1. newsletter_subscribers: adds the UNIQUE (tenant_id, email) index
--      the subscribe route's upsert has always assumed. Without it,
--      `ON CONFLICT (tenant_id, email)` throws 42P10 on EVERY insert —
--      the route 500'd, no subscriber row ever landed, and no
--      confirmation email was ever sent (table measured at 0 rows with
--      the defect live in production).
--   2. Adds public.feedback_submissions — the feedback store of record
--      (the platform had NO feedback store at all). Tenant-scoped, RLS
--      on, tenant-member policies in the 20261078 pattern. Each row may
--      carry the support ticket it filed into the desk (category
--      'feedback'), so the desk queue is the operator's window and this
--      table is the submission's home.
--   3. support_categories: adds the master 'feedback' category code so
--      support_tickets.category (FK to this table) can carry feedback
--      tickets and the desk's category filter can see them.
--
-- Idempotent throughout: safe to re-apply.

-- ---------------------------------------------------------------------------
-- 1. Newsletter upsert target
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS newsletter_subscribers_tenant_email_key
  ON public.newsletter_subscribers (tenant_id, email);

-- ---------------------------------------------------------------------------
-- 2. Feedback store
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.feedback_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  name text,
  email text NOT NULL,
  topic text NOT NULL DEFAULT 'general',
  rating integer CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  message text NOT NULL,
  source text NOT NULL DEFAULT 'site',
  page_path text,
  support_ticket_id uuid REFERENCES public.support_tickets(id),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewed', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS feedback_submissions_tenant_created_idx
  ON public.feedback_submissions (tenant_id, created_at DESC);

ALTER TABLE public.feedback_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS feedback_submissions_select ON public.feedback_submissions;
CREATE POLICY feedback_submissions_select ON public.feedback_submissions
  FOR SELECT USING (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS feedback_submissions_insert ON public.feedback_submissions;
CREATE POLICY feedback_submissions_insert ON public.feedback_submissions
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS feedback_submissions_update ON public.feedback_submissions;
CREATE POLICY feedback_submissions_update ON public.feedback_submissions
  FOR UPDATE USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS feedback_submissions_delete ON public.feedback_submissions;
CREATE POLICY feedback_submissions_delete ON public.feedback_submissions
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------
-- 3. Desk category: feedback
-- ---------------------------------------------------------------------------
INSERT INTO public.support_categories (code, scope, tenant_id, name, regulated, is_active, sort_order)
VALUES ('feedback', 'master', NULL, 'Feedback', false, true, 120)
ON CONFLICT (code) DO NOTHING;
