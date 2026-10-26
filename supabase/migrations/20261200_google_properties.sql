-- 20261200 — Google property consumers: Search Console analytics
-- + sitemaps, GA4 daily commerce/traffic, the per-leg sync-run
-- record, and the Merchant API v1 product-sync ledger
-- (lib/google-merchant).
--
-- RECORD ONLY: per the standing schema rule this file is the
-- bookkeeping copy. The coordinator applies it to the live Supabase
-- database separately; applying it IS the arming step for the syncs
-- (the consumers probe to_regclass per table and report their legs
-- skipped, submitting and storing nothing, until the tables exist).
--
-- google_merchant_sync_state: the Merchant API v1 sync ledger — one
-- row per offer_id pushed to the platform's API-input data source
-- (accounts/5879428613/dataSources/10786941263). offer_id is the
-- catalog slug, or slug[0:38] + "-" + sha256(slug)[0:8] when the
-- slug exceeds the API's 50-char offerId limit. content_hash is the
-- hash of the exact attributes last pushed: the incremental sync
-- re-pushes only when it differs, and deletes a product input when
-- its catalog item departs the feed's sellable set. state is
-- pushed / failed (last_error kept) / deleted.
--
-- google_merchant_sync_runs: one row per merchant sync run with
-- the mode and the counts (inserted / updated / deleted / failed /
-- skipped) — the run record the admin surface reads.
--
-- google_search_console_daily: one row per (property, page, date)
-- from searchanalytics.query with dimensions [page, date]. The
-- daily pull covers a trailing 7-day window ending 3 days back
-- (Search Console's reporting lag), so rows are re-pulled and
-- upserted in place as late data lands — never duplicated.
--
-- google_search_console_sitemaps: one row per (property, sitemap):
-- submitted vs last downloaded + the warning/error counts Google
-- reports, so a sitemap that stops being downloaded is visible.
--
-- google_ga4_daily / google_ga4_landing_pages: the headline GA4
-- commerce/traffic report — sessions, users, conversions, revenue
-- per date, plus top landing pages per date — for the trailing 30
-- days, upserted on (property_id, report_date[, landing_page]).
--
-- google_property_sync_runs: one row per properties leg per run
-- (search_console / ga4) with the outcome — ok, disabled (the API
-- is not enabled in the Cloud project yet: 403 SERVICE_DISABLED,
-- an honest recorded state, not a failure), error (with the
-- classified detail), or skipped (not armed / tables missing).
-- The admin status surface reads the latest row per leg as the
-- per-API reachability, so the state is visible without log-diving
-- and lights up on the first run after an API is enabled.
--
-- The merchant seed rows at the bottom record the platform's
-- Merchant Center account id + API data-source id in app_settings
-- (google.merchant_account_id / google.merchant_data_source_id) —
-- identifiers, not credentials; the sync reads them at runtime
-- with the same values as code-level fallback constants.

CREATE TABLE IF NOT EXISTS public.google_merchant_sync_state (
  offer_id text PRIMARY KEY,
  catalog_item_id text NOT NULL,
  content_hash text NOT NULL,
  state text NOT NULL DEFAULT 'pushed'
    CHECK (state IN ('pushed', 'failed', 'deleted')),
  google_product_name text,
  last_error text,
  pushed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_google_merchant_sync_state
  ON public.google_merchant_sync_state (state);

CREATE TABLE IF NOT EXISTS public.google_merchant_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL CHECK (mode IN ('full', 'incremental')),
  inserted integer NOT NULL DEFAULT 0,
  updated integer NOT NULL DEFAULT 0,
  deleted integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  skipped integer NOT NULL DEFAULT 0,
  detail text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_google_merchant_runs_recent
  ON public.google_merchant_sync_runs (finished_at DESC);

CREATE TABLE IF NOT EXISTS public.google_search_console_daily (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_url text NOT NULL,
  page_url text NOT NULL,
  report_date date NOT NULL,
  clicks integer NOT NULL DEFAULT 0,
  impressions integer NOT NULL DEFAULT 0,
  ctr double precision NOT NULL DEFAULT 0,
  position double precision NOT NULL DEFAULT 0,
  pulled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_url, page_url, report_date)
);

CREATE INDEX IF NOT EXISTS idx_google_sc_daily_date
  ON public.google_search_console_daily (property_url, report_date);

CREATE TABLE IF NOT EXISTS public.google_search_console_sitemaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_url text NOT NULL,
  sitemap_path text NOT NULL,
  last_submitted timestamptz,
  last_downloaded timestamptz,
  is_pending boolean NOT NULL DEFAULT false,
  warnings integer NOT NULL DEFAULT 0,
  errors integer NOT NULL DEFAULT 0,
  pulled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_url, sitemap_path)
);

CREATE TABLE IF NOT EXISTS public.google_ga4_daily (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id text NOT NULL,
  report_date date NOT NULL,
  sessions integer NOT NULL DEFAULT 0,
  users integer NOT NULL DEFAULT 0,
  conversions numeric NOT NULL DEFAULT 0,
  revenue numeric NOT NULL DEFAULT 0,
  pulled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, report_date)
);

CREATE TABLE IF NOT EXISTS public.google_ga4_landing_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id text NOT NULL,
  report_date date NOT NULL,
  landing_page text NOT NULL,
  sessions integer NOT NULL DEFAULT 0,
  pulled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, report_date, landing_page)
);

CREATE INDEX IF NOT EXISTS idx_google_ga4_landing_date
  ON public.google_ga4_landing_pages (property_id, report_date);

CREATE TABLE IF NOT EXISTS public.google_property_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leg text NOT NULL
    CHECK (leg IN ('search_console', 'ga4')),
  status text NOT NULL
    CHECK (status IN ('ok', 'disabled', 'error', 'skipped')),
  detail text,
  rows_upserted integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_google_property_runs_leg_recent
  ON public.google_property_sync_runs (leg, finished_at DESC);

ALTER TABLE public.google_merchant_sync_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_merchant_sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_search_console_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_search_console_sitemaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_ga4_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_ga4_landing_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_property_sync_runs ENABLE ROW LEVEL SECURITY;

INSERT INTO app_settings (key, value, description, updated_at)
VALUES
  ('google.merchant_account_id', '"5879428613"'::jsonb,
   'Google Merchant Center account id', now()),
  ('google.merchant_data_source_id', '"10786941263"'::jsonb,
   'Google Merchant API (v1) primary API-input data source id', now())
ON CONFLICT (key) DO NOTHING;
