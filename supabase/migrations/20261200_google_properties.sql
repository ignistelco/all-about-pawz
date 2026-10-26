-- 20261200 — Google property consumers: Merchant Center product
-- statuses, Search Console search analytics + sitemaps, GA4 daily
-- commerce/traffic, and the per-leg sync-run record.
--
-- RECORD ONLY: per the standing schema rule this file is the
-- bookkeeping copy. The coordinator applies it to the live Supabase
-- database separately; applying it IS the arming step for the daily
-- sync (the consumers in src/lib/google-properties probe
-- to_regclass per table and report their legs skipped, submitting
-- and storing nothing, until the tables exist).
--
-- google_merchant_product_status: one row per (merchant account,
-- product). The XML feed (src/lib/shop/google-feed.ts) remains the
-- submission path; this table is the READ-BACK the feed can never
-- provide — Google's approval verdict per product (approved /
-- disapproved / …) with the item-level issues verbatim as jsonb.
-- offer_id is the feed's <g:id> (the product slug), parsed out of
-- the Content API's channel:language:country:offerId product id.
-- Re-pulls upsert on (merchant_account_id, product_id).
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
-- google_property_sync_runs: one row per leg per run (merchant /
-- search_console / ga4) with the outcome — ok, disabled (the API
-- is not enabled in the Cloud project yet: 403 SERVICE_DISABLED,
-- an honest recorded state, not a failure), error (with the
-- classified detail), or skipped (not armed / tables missing).
-- The admin status surface reads the latest row per leg as the
-- per-API reachability, so the state is visible without log-diving
-- and lights up on the first run after an API is enabled.

CREATE TABLE IF NOT EXISTS public.google_merchant_product_status (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_account_id text NOT NULL,
  product_id text NOT NULL,
  offer_id text NOT NULL,
  title text,
  destination text,
  approval_status text NOT NULL DEFAULT 'unknown',
  issues jsonb NOT NULL DEFAULT '[]'::jsonb,
  issue_count integer NOT NULL DEFAULT 0,
  pulled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_account_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_google_merchant_status_approval
  ON public.google_merchant_product_status (merchant_account_id, approval_status);
CREATE INDEX IF NOT EXISTS idx_google_merchant_status_offer
  ON public.google_merchant_product_status (offer_id);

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
    CHECK (leg IN ('merchant', 'search_console', 'ga4')),
  status text NOT NULL
    CHECK (status IN ('ok', 'disabled', 'error', 'skipped')),
  detail text,
  rows_upserted integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_google_property_runs_leg_recent
  ON public.google_property_sync_runs (leg, finished_at DESC);

ALTER TABLE public.google_merchant_product_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_search_console_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_search_console_sitemaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_ga4_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_ga4_landing_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.google_property_sync_runs ENABLE ROW LEVEL SECURITY;
