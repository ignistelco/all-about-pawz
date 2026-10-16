-- 20261080 — sync_jobs: the durable record set for the Supabase ↔ Stripe ↔
-- Algolia sync triangle.
--
-- WHAT THIS MIGRATION DOES
--   Creates public.sync_jobs — one row per unit of cross-system sync work
--   (a product's Stripe sync, a product's Algolia reindex, or a feed
--   follow-through fan-out). Until now the triangle had NO record set at
--   all: product→Stripe sync was a manual endpoint that left no trace,
--   feed-sync updated the database and told nobody, and the Algolia
--   indexer was a script run by hand. Every sync now enqueues a job; the
--   job's lifecycle (queued → running → succeeded | failed → dead) is the
--   proof a sync happened, and the admin surface reads these rows.
--
--   Retry profile is the platform's §9.4 event-delivery profile: 5
--   attempts, exponential backoff 1s / 10s / 1m / 10m / 1h, implemented
--   by the runner through scheduled_for; exhaustion lands in 'dead' with
--   last_error holding the final failure.
--
--   Idempotency: idempotency_key is UNIQUE. Producers derive the key from
--   the work itself (e.g. 'stripe:<product_id>:<stripe linkage hash>'),
--   so a replayed producer call converges on the same job instead of
--   duplicating the sync.
--
-- POSTURE (post-hardening, matches 20261077): RLS enabled, NO policies,
-- NO anon/authenticated grants. The table is reachable only by the
-- service role / direct pg (the app server), never by API roles.
--
-- Idempotent: safe to re-apply.

-- ---------------------------------------------------------------------------
-- 1. The job record set
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sync_jobs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  job_type         text NOT NULL CHECK (job_type IN (
                     'stripe_product_sync', 'algolia_reindex', 'feed_followthrough'
                   )),
  payload          jsonb NOT NULL DEFAULT '{}'::jsonb,
  result           jsonb,
  status           text NOT NULL DEFAULT 'queued' CHECK (status IN (
                     'queued', 'running', 'succeeded', 'failed', 'dead'
                   )),
  attempts         integer NOT NULL DEFAULT 0,
  last_error       text,
  idempotency_key  text NOT NULL UNIQUE,
  scheduled_for    timestamptz NOT NULL DEFAULT now(),
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- The runner's claim scan: due, queued work in schedule order.
CREATE INDEX IF NOT EXISTS sync_jobs_due_idx
  ON public.sync_jobs (scheduled_for, created_at)
  WHERE status = 'queued';

-- The admin surface's read: a tenant's recent jobs.
CREATE INDEX IF NOT EXISTS sync_jobs_tenant_recent_idx
  ON public.sync_jobs (tenant_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 2. Lockdown — RLS on, no API-role access (20261077 posture)
-- ---------------------------------------------------------------------------
ALTER TABLE public.sync_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.sync_jobs FROM anon, authenticated;
