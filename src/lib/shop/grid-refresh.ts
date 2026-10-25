// ---------------------------------------------------------------------------
// grid-refresh — server-side rebuild of shop_grid_cards (20261181).
//
// WHY THIS ROUTE EXISTS: the table was built but left EMPTY because
// the Supabase Management API SQL endpoint spent the day in 544
// outage ("Connection terminated due to connection timeout" —
// verified again 2026-10-24, even for a one-row COUNT), and the
// full refresh trips that endpoint's ~100s cap. The storefront grid
// reader already falls back to the live grid while the table is
// empty, so the empty table costs speed, not correctness — but the
// fill has to come from somewhere the database is actually reachable:
// the Vercel runtime, over the app's own pooler connection, with a
// dedicated long-timeout client (never the shared 8s render pool).
//
// SAFETY (the partial-fill rule): the refresh fills a STAGING table
// and verifies it BEFORE touching the live table. The swap
// (TRUNCATE live + INSERT...SELECT from staging) runs in ONE
// transaction, so readers see the old table whole until the commit,
// then the new table whole — a partial or failed fill is never
// served. The fill statement itself returns inserted vs expected
// (the ranked CTE is materialized once and counted both ways), and
// any mismatch aborts with the live table untouched. A session
// advisory lock serializes concurrent refreshes.
//
// The fill SELECT is the migration's own refresh (20261181), plus
// the site-tenant scope the migration's runner note requires (the
// grid reader serves the site tenant's catalog only).
// ---------------------------------------------------------------------------

import type { PoolClient } from "pg"

export const GRID_CARDS_TABLE = "public.shop_grid_cards"
const STAGING_TABLE = "public.shop_grid_cards_staging"
const REFRESH_LOCK_KEY = 20261181

const FILL_SQL = `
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
    AND ci.tenant_id = $1::uuid
    AND COALESCE(ci.metadata->>'slug', '') <> ''
    AND COALESCE(cp.price, es.unit_price) > 0
    AND (ci.metadata->>'seller_id' IS NULL OR EXISTS (
      SELECT 1 FROM public.sellers ps
       WHERE ps.id::text = ci.metadata->>'seller_id' AND ps.status = 'approved'))
),
ranked AS (
  SELECT * FROM items WHERE slug_rn = 1
),
fresh AS (
  SELECT
    r.id, r.slug, r.name, r.brand, r.short_description,
    (SELECT m.url FROM commerce_product_media m
      WHERE m.catalog_item_id = r.id
      ORDER BY m.is_primary DESC, m.sort_order ASC NULLS LAST
      LIMIT 1) AS image,
    r.price, r.compare_at, r.in_stock, r.is_new, r.is_best_seller,
    r.is_salon_favorite, r.option_size, r.option_color,
    review.avg AS rating_avg, COALESCE(review.n, 0) AS rating_count,
    r.taxonomy_node_ids, r.seller_id, r.created_at, now() AS refreshed_at
  FROM ranked r
  LEFT JOIN (
    SELECT rr."productId" AS pid, count(*)::int AS n, avg(rr.rating) AS avg
      FROM product_reviews rr
     WHERE rr.visible = true
     GROUP BY rr."productId"
  ) review ON review.pid = r.id::text
),
ins AS (
  INSERT INTO ${STAGING_TABLE} (
    item_id, slug, name, brand, short_description, image, price, compare_at,
    in_stock, is_new, is_best_seller, is_salon_favorite, option_size,
    option_color, rating_avg, rating_count, taxonomy_node_ids, seller_id,
    created_at, refreshed_at
  )
  SELECT
    id, slug, name, brand, short_description, image, price, compare_at,
    in_stock, is_new, is_best_seller, is_salon_favorite, option_size,
    option_color, rating_avg, rating_count, taxonomy_node_ids, seller_id,
    created_at, refreshed_at
  FROM fresh
  RETURNING 1
)
SELECT (SELECT count(*)::int FROM ins) AS inserted, (SELECT count(*)::int FROM fresh) AS expected
`

export type GridRefreshOutcome = {
  status: "refreshed" | "busy" | "failed"
  inserted?: number
  expected?: number
  error?: string
}

/** Rebuild shop_grid_cards from the live catalog. Uses the caller's
 *  dedicated client (long statement timeout): this analytical fill
 *  must never run on the shared 8s render pool. */
export async function refreshGridCards(client: PoolClient, tenantId: string): Promise<GridRefreshOutcome> {
  try {
    const lock = await client.query(`SELECT pg_try_advisory_lock($1) AS got`, [REFRESH_LOCK_KEY])
    if (!lock.rows[0]?.got) return { status: "busy" }
    try {
      await client.query(`DROP TABLE IF EXISTS ${STAGING_TABLE}`)
      await client.query(
        `CREATE TABLE ${STAGING_TABLE} (
          item_id uuid NOT NULL, slug text NOT NULL UNIQUE, name text NOT NULL, brand text,
          short_description text, image text, price numeric NOT NULL, compare_at numeric,
          in_stock boolean NOT NULL DEFAULT true, is_new boolean NOT NULL DEFAULT false,
          is_best_seller boolean NOT NULL DEFAULT false, is_salon_favorite boolean NOT NULL DEFAULT false,
          option_size text, option_color text, rating_avg numeric, rating_count integer NOT NULL DEFAULT 0,
          taxonomy_node_ids text[] NOT NULL DEFAULT '{}', seller_id text, created_at timestamptz,
          refreshed_at timestamptz NOT NULL DEFAULT now()
        )`,
      )
      const res = await client.query(FILL_SQL, [tenantId])
      const inserted = Number(res.rows[0]?.inserted ?? -1)
      const expected = Number(res.rows[0]?.expected ?? -1)
      if (inserted <= 0 || inserted !== expected) {
        await client.query(`DROP TABLE IF EXISTS ${STAGING_TABLE}`)
        return { status: "failed", inserted, expected, error: "staging count mismatch — live table untouched" }
      }
      // Atomic swap: readers see the old table whole until this commits.
      await client.query("BEGIN")
      try {
        await client.query(`TRUNCATE TABLE ${GRID_CARDS_TABLE}`)
        await client.query(
          `INSERT INTO ${GRID_CARDS_TABLE} (
            item_id, slug, name, brand, short_description, image, price, compare_at,
            in_stock, is_new, is_best_seller, is_salon_favorite, option_size,
            option_color, rating_avg, rating_count, taxonomy_node_ids, seller_id,
            created_at, refreshed_at
          ) SELECT
            item_id, slug, name, brand, short_description, image, price, compare_at,
            in_stock, is_new, is_best_seller, is_salon_favorite, option_size,
            option_color, rating_avg, rating_count, taxonomy_node_ids, seller_id,
            created_at, refreshed_at FROM ${STAGING_TABLE}`,
        )
        await client.query("COMMIT")
      } catch (e) {
        await client.query("ROLLBACK").catch(() => null)
        throw e
      }
      await client.query(`DROP TABLE IF EXISTS ${STAGING_TABLE}`)
      return { status: "refreshed", inserted, expected }
    } finally {
      await client.query(`SELECT pg_advisory_unlock($1)`, [REFRESH_LOCK_KEY]).catch(() => null)
    }
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message.slice(0, 500) : "grid refresh failed" }
  }
}
