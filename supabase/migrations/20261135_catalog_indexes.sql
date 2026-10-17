-- 20261135_catalog_indexes.sql
-- Catalog/seller search-path indexes, per the owner's standing mandates:
-- (1) strict indexing — B-Tree on the foreign keys marketplace and
-- seller queries filter/join by, GIN where JSONB / text search is the
-- access path; a marketplace search must never seq-scan. (2) All app
-- traffic already reaches Postgres through Supavisor transaction
-- pooling (:6543, src/lib/pg.ts) — unchanged by this file.
--
-- Coverage verified against the live catalog BEFORE writing (pg_indexes,
-- 2026-10-16): seller_listings(seller_id), seller_inventory(seller_id,
-- sku), commerce_catalog_items(tenant_id, sku_id),
-- commerce_prices(catalog_item_id, price_list_id) [as the unique
-- uq_commerce_prices_item_list], commerce_catalog_items.metadata [GIN,
-- default opclass], and commerce_catalog_items taxonomy GIN already
-- exist — they are NOT duplicated here. What was missing, and is added:
--
--   * seller_listings(category_id) — seller catalog filters by
--     category; only (seller_id)/(sku)/(status) indexes existed.
--   * commerce_catalog_items ((metadata->>'seller_id')) — the
--     storefront seller strip (src/lib/sellers/storefront.ts) and the
--     seller dashboard filter catalog items on this expression; only
--     the erp_product_id expression had an index.
--   * commerce_catalog_items (sku_id) — bare-SKU joins from
--     erp_product_skus (LIST_SQL / PDP / checkout) without a tenant
--     predicate leading.
--   * commerce_prices (catalog_item_id, price_list_id) — the price
--     read every storefront query makes; added as a plain B-Tree
--     alongside the existing unique index of the same columns.
--   * commerce_catalog_items metadata GIN (jsonb_path_ops) — the
--     containment (@>) access path for metadata predicates.
--   * erp_products name/brand/description GIN (pg_trgm) — the
--     enterprise search function search_enterprise_products matches
--     with similarity() + ILIKE over exactly these three columns of
--     erp_products (verified from its live definition); a tsvector
--     index over commerce_catalog_items is NOT what that search uses,
--     so none is added. (The feed stack's products.search_vector is
--     maintained by the feed sync and already exists.)
--
-- Plain CREATE INDEX IF NOT EXISTS (no CONCURRENTLY — the Management
-- API applies migrations inside transaction handling; the tables are
-- small). Applied live via Management API 2026-10-16 and verified via
-- pg_indexes (see verification note at the foot of this file).

CREATE INDEX IF NOT EXISTS idx_seller_listings_category_id
  ON public.seller_listings (category_id);

CREATE INDEX IF NOT EXISTS idx_cci_seller_id_expr
  ON public.commerce_catalog_items ((metadata ->> 'seller_id'));

CREATE INDEX IF NOT EXISTS idx_cci_sku_id
  ON public.commerce_catalog_items (sku_id);

CREATE INDEX IF NOT EXISTS idx_commerce_prices_item_list
  ON public.commerce_prices (catalog_item_id, price_list_id);

CREATE INDEX IF NOT EXISTS idx_cci_metadata_gin_pathops
  ON public.commerce_catalog_items USING gin (metadata jsonb_path_ops);

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_erp_products_name_trgm
  ON public.erp_products USING gin (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_erp_products_brand_trgm
  ON public.erp_products USING gin (brand gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_erp_products_description_trgm
  ON public.erp_products USING gin (description gin_trgm_ops);

-- Verification (Management API, 2026-10-16): all eight indexes
-- confirmed present in pg_indexes after application
-- (idx_seller_listings_category_id,
-- idx_cci_seller_id_expr, idx_cci_sku_id, idx_commerce_prices_item_list,
-- idx_cci_metadata_gin_pathops, idx_erp_products_name_trgm,
-- idx_erp_products_brand_trgm, idx_erp_products_description_trgm).
