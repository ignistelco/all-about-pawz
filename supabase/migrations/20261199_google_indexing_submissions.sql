-- 20261199 — Google Indexing API submission ledger.
--
-- RECORD ONLY: per the standing schema rule this file is the
-- bookkeeping copy. The coordinator applies it to the live Supabase
-- database separately; applying it IS the arming step for the sweep
-- (the consumer probes to_regclass('public.google_indexing_submissions')
-- and reports installed=false, submitting nothing, until the table
-- exists — without the ledger there is no honest dedupe).
--
-- google_indexing_submissions: one row per notified URL, UNIQUE on
-- url. The row IS the dedupe state: last_submitted_at +
-- content_modified_at (the sitemap lastModified Google was told
-- about) drive the freshness window and the change check in
-- src/lib/google-indexing/core.ts; the daily quota budget counts
-- rows submitted inside the trailing 24 hours. Failures are recorded
-- in place (status='failed', last_error, attempts) and back off
-- exponentially — a failed notification is never silently dropped.
-- Sources: 'sweep' (the cron-driven sitemap sweep) and 'admin' (the
-- explicit single-URL submit in Admin → Settings).

CREATE TABLE IF NOT EXISTS public.google_indexing_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  url text NOT NULL,
  page_type text,
  notify_type text NOT NULL DEFAULT 'URL_UPDATED'
    CHECK (notify_type IN ('URL_UPDATED', 'URL_DELETED')),
  source text NOT NULL DEFAULT 'sweep'
    CHECK (source IN ('sweep', 'admin')),
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'failed')),
  last_error text,
  attempts integer NOT NULL DEFAULT 0,
  last_submitted_at timestamptz,
  content_modified_at timestamptz,
  last_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (url)
);

CREATE INDEX IF NOT EXISTS idx_google_indexing_submissions_recent
  ON public.google_indexing_submissions (status, last_submitted_at);
CREATE INDEX IF NOT EXISTS idx_google_indexing_submissions_status
  ON public.google_indexing_submissions (status, last_attempt_at);

ALTER TABLE public.google_indexing_submissions ENABLE ROW LEVEL SECURITY;
