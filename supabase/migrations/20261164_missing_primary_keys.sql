-- 20261164 — the three app tables that shipped without primary keys get them
-- (audit finding, fixes specced in AUDIT_READINESS_2026-10-19; key candidates
-- verified against the live catalog 2026-10-23 before applying):
--   marketplace_revenue: 0 rows, has id            -> PK (id)
--   breed_enrichment_cache: 0 rows, species + breed_key both NOT NULL
--                                                  -> PK (species, breed_key)
--   stg_feed: 1,340 rows; (supplier, source_product_id, source_variant_id)
--   is distinct on every row with zero nulls       -> PK on the triple
-- Idempotent: each add is guarded so a re-run is a no-op.

DO $$
BEGIN
  ALTER TABLE public.marketplace_revenue ADD PRIMARY KEY (id);
EXCEPTION WHEN duplicate_object OR invalid_table_definition THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.breed_enrichment_cache ADD PRIMARY KEY (species, breed_key);
EXCEPTION WHEN duplicate_object OR invalid_table_definition THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.stg_feed ADD PRIMARY KEY (supplier, source_product_id, source_variant_id);
EXCEPTION WHEN duplicate_object OR invalid_table_definition THEN NULL;
END $$;
