-- 20261203 — functional indexes for the PDP slug/name lookup
-- (Sentry ALLABOUTPAWZ-8 / -7 / -5, 2026-10-28).
--
-- getCatalogProductBySlugStrict (src/lib/enterprise/catalog.ts) finds a
-- product by (LOWER(TRIM(ci.metadata->>'slug')) = $2 OR ci.id::text = $2
-- OR LOWER(TRIM(ci.name)) = $2) over the full LIST_SQL join stack. The
-- id branch rides the PK; the other two are functional expressions with
-- NO matching index, so every product-page load seq-scanned
-- commerce_catalog_items and joined the world per row — the direct
-- cause of the recurring "Query read timeout" failures on
-- /products/[slug] (5,000+ Sentry events in 14 days) whenever the
-- database was under any load. 20261135 indexed seller_id / sku_id /
-- metadata GIN paths; the slug and name expressions were the two hot
-- lookup branches left unindexed.
--
-- Plain CREATE INDEX IF NOT EXISTS, same as 20261135 (no CONCURRENTLY —
-- the Management API applies migrations inside transaction handling;
-- the table is small).

CREATE INDEX IF NOT EXISTS idx_cci_slug_lookup
  ON public.commerce_catalog_items (tenant_id, (LOWER(TRIM(metadata ->> 'slug'))));

CREATE INDEX IF NOT EXISTS idx_cci_name_lookup
  ON public.commerce_catalog_items (tenant_id, (LOWER(TRIM(name))));
