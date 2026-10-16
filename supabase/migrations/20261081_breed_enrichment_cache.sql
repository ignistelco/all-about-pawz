-- 20261081 — Breed enrichment cache (framework I-6 breed leg).
--
-- WHAT THIS MIGRATION DOES
--   Adds public.breed_enrichment_cache — the read-through cache behind
--   src/lib/pets/breed-enrichment.ts, which enriches the platform's own
--   public.breeds catalogue records with attributed data from The Dog
--   API / The Cat API. One row per (species, normalized breed key):
--   the raw API breed entry is stored verbatim in payload (jsonb) so
--   the attribution (source column: 'The Dog API' | 'The Cat API') and
--   the fetch time travel with the data; readers treat rows older than
--   30 days as stale and refresh them. Enrichment is an additive layer
--   over owned catalogue data — this table is a cache, never a record
--   of the platform's own facts.
--
-- Security follows the 20261077 lockdown pattern: RLS on with no
-- anon/authenticated policies or grants (deny-all for PostgREST roles);
-- the app's server-side pg layer is the only reader/writer.
--
-- Idempotent: safe to re-apply.

CREATE TABLE IF NOT EXISTS public.breed_enrichment_cache (
  species text NOT NULL,
  breed_key text NOT NULL,
  payload jsonb NOT NULL,
  source text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (species, breed_key)
);

CREATE INDEX IF NOT EXISTS breed_enrichment_cache_fetched_idx
  ON public.breed_enrichment_cache (fetched_at);

ALTER TABLE public.breed_enrichment_cache ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.breed_enrichment_cache FROM anon, authenticated, PUBLIC;
