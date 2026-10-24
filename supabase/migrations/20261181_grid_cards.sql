-- 20261181 — materialized storefront grid read-model (shop_grid_cards).
--
-- The taxonomy grid core (src/lib/enterprise/catalog.ts gridCoreSql +
-- gridRowsTail) runs TWICE per uncached render (rows + count) over the
-- full in-scope catalog with joins + slug window dedup, and the
-- homepage fresh path runs 6 department grids. This table materializes
-- exactly one row per deduped card — the cheapest active listing per
-- slug, the same canonical-card rule the grid core applies — so the
-- grid readers can serve rows + count from a small indexed table and
-- fall back to the live grid path whenever the table is empty.
--
-- RECORD ONLY — applied directly against the live Supabase database
-- via the Management API SQL endpoint, per the house migration rule;
-- verified in the LIVE catalog, never from this file alone.
-- Posture: FK item_id -> commerce_catalog_items(id) (the PK is id
-- alone; (tenant_id, id) is only a UNIQUE key, so a single-column FK
-- is valid and does not block the refresh swap — no table references
-- shop_grid_cards, so TRUNCATE on it is unblocked), RLS enabled (zero
-- policies — the app reaches it through the owner-role pool, the house
-- discipline), GIN on taxonomy_node_ids, B-Tree on seller_id and price.
--
-- REFRESH (idempotent, re-runnable — run the block at the end of this
-- file, or re-run it any time the catalog moves): one transaction,
-- TRUNCATE first, then a single INSERT...SELECT from the grid core's
-- own items CTE (slug_rn = 1) + the primary-image subquery + the
-- visible-review aggregates. Readers block briefly during the swap,
-- then see the new data whole. Price is DOLLARS, matching grid
-- semantics (gridFilterWhere compares dollar bounds). The storefront
-- is single-tenant (SUPABASE_TENANT_ID); the refresh covers the
-- catalog the site tenant's grid reads — see the tenant note on the
-- INSERT, which the runner scopes to the site tenant before running
-- when the database holds more than one tenant's catalog rows.

CREATE TABLE IF NOT EXISTS public.shop_grid_cards (
  item_id uuid NOT NULL REFERENCES public.commerce_catalog_items(id),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  brand text,
  short_description text,
  image text,
  price numeric NOT NULL,
  compare_at numeric,
  in_stock boolean NOT NULL DEFAULT true,
  is_new boolean NOT NULL DEFAULT false,
  is_best_seller boolean NOT NULL DEFAULT false,
  is_salon_favorite boolean NOT NULL DEFAULT false,
  option_size text,
  option_color text,
  rating_avg numeric,
  rating_count integer NOT NULL DEFAULT 0,
  taxonomy_node_ids text[] NOT NULL DEFAULT '{}',
  seller_id text,
  created_at timestamptz,
  refreshed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shop_grid_cards_taxonomy_idx
  ON public.shop_grid_cards USING gin (taxonomy_node_ids);
CREATE INDEX IF NOT EXISTS shop_grid_cards_seller_idx
  ON public.shop_grid_cards (seller_id);
CREATE INDEX IF NOT EXISTS shop_grid_cards_price_idx
  ON public.shop_grid_cards (price);
ALTER TABLE public.shop_grid_cards ENABLE ROW LEVEL SECURITY;

-- REFRESH — idempotent, re-runnable. Tenant scope: the site tenant's
-- catalog is the grid's scope (the app's grid core filters
-- ci.tenant_id = the SUPABASE_TENANT_ID tenant). When this block is run
-- through the Management API, the runner first confirms the live
-- tenant distribution; if exactly one tenant holds catalog rows the
-- unscoped form below is that tenant's catalog, and if more than one
-- does, the runner adds `AND ci.tenant_id = '<site tenant>'` to the
-- items WHERE clause before running — the table carries no tenant
-- column by design (it is the single-tenant storefront read-model).
BEGIN;
TRUNCATE TABLE public.shop_grid_cards;
INSERT INTO public.shop_grid_cards (
  item_id, slug, name, brand, short_description, image, price, compare_at,
  in_stock, is_new, is_best_seller, is_salon_favorite, option_size,
  option_color, rating_avg, rating_count, taxonomy_node_ids, seller_id,
  created_at, refreshed_at
)
WITH items AS (
  SELECT
    ci.id,
    ci.metadata->>'slug' AS slug,
    ci.name,
    ci.brand,
    ci.short_description,
    ci.created_at,
    COALESCE(cp.price, es.unit_price) AS price,
    cp.compare_at_price AS compare_at,
    COALESCE((ev.attributes->>'in_stock')::bool, true) AS in_stock,
    ev.attributes->>'option_size' AS option_size,
    ev.attributes->>'option_color' AS option_color,
    COALESCE((ep.metadata->>'is_new')::bool, (ci.metadata->>'is_new')::bool, false) AS is_new,
    COALESCE((ep.metadata->>'is_best_seller')::bool, (ci.metadata->>'is_best_seller')::bool, false) AS is_best_seller,
    COALESCE((ep.metadata->>'is_salon_favorite')::bool, (ci.metadata->>'is_salon_favorite')::bool, false) AS is_salon_favorite,
    ci.metadata->>'seller_id' AS seller_id,
    ARRAY(SELECT jsonb_array_elements_text(ci.metadata->'taxonomy_node_ids')) AS taxonomy_node_ids,
    ROW_NUMBER() OVER (
      PARTITION BY ci.metadata->>'slug'
      ORDER BY COALESCE(cp.price, es.unit_price) ASC NULLS LAST, ci.created_at DESC
    ) AS slug_rn
  FROM commerce_catalog_items ci
  JOIN erp_product_skus es ON es.id = ci.sku_id
  JOIN erp_products ep ON ep.id = es.product_id
  LEFT JOIN erp_product_variants ev ON ev.id = es.variant_id
  LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
    AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
    AND (cp.valid_to IS NULL OR cp.valid_to >= now())
  WHERE ci.active = true
    AND ci.sellable = true
    AND ci.ecommerce_enabled = true
    AND COALESCE(ci.metadata->>'slug', '') <> ''
    AND COALESCE(cp.price, es.unit_price) > 0
    AND (ci.metadata->>'seller_id' IS NULL OR EXISTS (
      SELECT 1 FROM public.sellers ps
       WHERE ps.id::text = ci.metadata->>'seller_id' AND ps.status = 'approved'))
),
ranked AS (
  SELECT * FROM items WHERE slug_rn = 1
)
SELECT
  r.id, r.slug, r.name, r.brand, r.short_description,
  (SELECT m.url FROM commerce_product_media m
    WHERE m.catalog_item_id = r.id
    ORDER BY m.is_primary DESC, m.sort_order ASC NULLS LAST
    LIMIT 1) AS image,
  r.price, r.compare_at, r.in_stock, r.is_new, r.is_best_seller,
  r.is_salon_favorite, r.option_size, r.option_color,
  review.avg AS rating_avg, COALESCE(review.n, 0) AS rating_count,
  r.taxonomy_node_ids, r.seller_id, r.created_at, now()
FROM ranked r
LEFT JOIN (
  SELECT rr."productId" AS pid, count(*)::int AS n, avg(rr.rating) AS avg
    FROM product_reviews rr
   WHERE rr.visible = true
   GROUP BY rr."productId"
) review ON review.pid = r.id::text;
COMMIT;
