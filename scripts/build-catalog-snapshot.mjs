#!/usr/bin/env node
// ---------------------------------------------------------------------------
// build-catalog-snapshot — the BOUNDED BUILD PASS for the category set
// (owner doctrine, 2026-10-22: "the cards are already there" — pull them
// ONCE, build the pages from memory).
//
// WHY: prerendering the ~422 category pages used to fan out to the
// database PER PAGE (~8 statements × 422 pages ≈ 3.4k statements across 7
// static-generation workers whose in-process caches share nothing, and
// whose unstable_cache keys embed the page's own node set — so every
// page was a cold execution by construction). Two production builds
// (dpl_4djZ6MQWHWXjezA2pGJageVh5MiS, dpl_BqUE4KTVEenvCfvMMG6QbJRMnXA9)
// died on pooler connection timeouts mid-generation.
//
// WHAT: this script runs BEFORE `next build` (wired into the build
// command) and loads the ENTIRE build-time catalog dataset in a CONSTANT
// number of statements (9 — enumerated below), written to
// .build-snapshot/catalog-snapshot.json. During static generation the
// data layer (src/lib/shop/build-snapshot.ts) slices pages from that
// file in memory: zero database statements per page, in every worker.
//
// FAILURE DOCTRINE: any failure here exits non-zero, the `&&` chain
// stops, and the build fails LOUD — it never silently un-prerenders the
// category set and never bakes empty pages. The snapshot is a
// BUILD-TIME source only: at runtime (ISR revalidation, event busts,
// on-demand renders) the data layer takes the live path unchanged —
// the app-side gate requires AAP_BUILD_SNAPSHOT=1 (set only by the
// build command) and refuses to engage under the production/dev server
// phases even if the variable leaks.
//
// The statements mirror the live queries they replace:
//   S1 published taxonomy nodes        — taxonomy-db fetchTree nodes +
//                                        getNodeIndex rows (one set)
//   S2 ALL taxonomy nodes (id,parent,path,depth) — enterprise
//                                        loadScopeChildren map + the
//                                        facet-section ancestor walk
//   S3 per-node item counts            — fetchNodeCountsShared
//   S4 the sellable catalog, one row per item (its cheapest price row —
//      the row the grid's slug-partition ROW_NUMBER ranks first for
//      that item), with taxonomy_node_ids — enterprise gridCoreSql's
//      items CTE, unscoped
//   S5 primary media url per item      — gridRowsTail's image subquery
//   S6 visible-review aggregates       — gridRowsTail's review join
//   S7 v_node_filter_spec, all nodes   — fetchNodeFacetSections
//   S8 seller attribution rows         — sold-by SOLD_BY_SQL, tenant-wide
//   S9 image dimensions                — shop-hero readDims
// ---------------------------------------------------------------------------

import { writeFileSync, mkdirSync } from "node:fs"
import path from "node:path"
import pg from "pg"

// --- connection: mirror src/lib/pg.ts exactly (env chain + the
// session→transaction pooler port swap for Supavisor hosts) ---
function toTransactionPooler(cs) {
  if (!cs.includes("pooler.supabase.com")) return cs
  return cs.replace(/:5432(?=\/)/, ":6543")
}
const rawConnectionString =
  process.env.SUPABASE_TX_POOLER ||
  process.env.SUPABASE_SESSION_POOLER ||
  process.env.SUPABASE_DIRECT_CONNECTION ||
  ""
if (!rawConnectionString) {
  console.error(
    "[build-snapshot] FATAL: no database connection string in env " +
      "(SUPABASE_TX_POOLER / SUPABASE_SESSION_POOLER / SUPABASE_DIRECT_CONNECTION). " +
      "The category build pass cannot run — failing the build loud instead of fanning out per page.",
  )
  process.exit(1)
}
// --- tenant: mirror src/lib/crm/enterprise.ts TENANT_ID() ---
const TENANT =
  process.env.SUPABASE_TENANT_ID || "b2a3b20c-9816-5518-92db-f9395c063acd"

const num = (v) => (v == null ? null : Number(v))

async function main() {
  const client = new pg.Client({
    connectionString: toTransactionPooler(rawConnectionString),
  })
  await client.connect()
  try {
    // S1 — published taxonomy nodes (tree + node index share this set).
    const nodes = (
      await client.query(
        `SELECT id, parent_id, node_type, name, display_name, slug, depth, sort_order, hero_image_url, path
           FROM taxonomy_nodes
          WHERE status = 'published'
          ORDER BY sort_order, name`,
      )
    ).rows
    if (nodes.length === 0) {
      throw new Error("taxonomy_nodes returned zero published rows — refusing to snapshot an empty taxonomy")
    }

    // S2 — every taxonomy node (scope expansion mirrors the recursive
    // CTE / loadScopeChildren, which carry NO status filter; the facet
    // ancestor walk also ranges over all nodes).
    const allNodes = (
      await client.query(`SELECT id, parent_id, path, depth FROM taxonomy_nodes`)
    ).rows

    // S3 — per-node counts from the materialized membership table.
    const nodeCounts = (
      await client.query(
        `SELECT node_id, COUNT(*)::int AS n
           FROM public.commerce_catalog_item_taxonomy
          WHERE tenant_id = $1::uuid
          GROUP BY node_id`,
        [TENANT],
      )
    ).rows.map((r) => [r.node_id, Number(r.n) || 0])

    // S4 — the whole sellable catalog, one row per catalog item: the
    // items CTE of gridCoreSql with no scope predicate, collapsed by
    // DISTINCT ON (ci.id) to the item's cheapest price row (the row
    // the grid's per-slug ROW_NUMBER partition ranks first for the
    // item; the in-memory slicer re-runs the slug dedupe per scope,
    // exactly as the SQL does — the CTE's scope predicate is applied
    // BEFORE the partition, so the dedupe is scope-dependent and
    // cannot be pre-baked).
    const items = (
      await client.query(
        `SELECT DISTINCT ON (ci.id)
                ci.id,
                ci.metadata->>'slug' AS slug,
                ci.name,
                ci.brand,
                ci.short_description,
                ci.created_at,
                COALESCE(cp.price, es.unit_price) AS price,
                cp.compare_at_price AS compare_at,
                COALESCE((ev.attributes->>'in_stock')::bool, true) AS in_stock,
                COALESCE((ep.metadata->>'is_new')::bool, (ci.metadata->>'is_new')::bool, false) AS is_new,
                COALESCE((ep.metadata->>'is_best_seller')::bool, (ci.metadata->>'is_best_seller')::bool, false) AS is_best_seller,
                COALESCE((ep.metadata->>'is_salon_favorite')::bool, (ci.metadata->>'is_salon_favorite')::bool, false) AS is_salon_favorite,
                COALESCE(ci.metadata->'taxonomy_node_ids', '[]'::jsonb) AS taxonomy_node_ids
           FROM commerce_catalog_items ci
           JOIN erp_product_skus es ON es.id = ci.sku_id
           JOIN erp_products ep ON ep.id = es.product_id
           LEFT JOIN erp_product_variants ev ON ev.id = es.variant_id
           LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
             AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
             AND (cp.valid_to IS NULL OR cp.valid_to >= now())
          WHERE ci.tenant_id = $1::uuid
            AND ci.active = true
            AND ci.sellable = true
            AND ci.ecommerce_enabled = true
            AND COALESCE(ci.metadata->>'slug', '') <> ''
            AND COALESCE(cp.price, es.unit_price) > 0
          ORDER BY ci.id, COALESCE(cp.price, es.unit_price) ASC NULLS LAST, ci.created_at DESC`,
        [TENANT],
      )
    ).rows.map((r) => ({
      id: String(r.id),
      slug: String(r.slug),
      name: String(r.name || ""),
      brand: r.brand || null,
      short_description: r.short_description || null,
      created_at: r.created_at ? new Date(r.created_at).toISOString() : null,
      price: Number(r.price),
      compare_at: num(r.compare_at),
      in_stock: r.in_stock !== false,
      is_new: r.is_new === true,
      is_best_seller: r.is_best_seller === true,
      is_salon_favorite: r.is_salon_favorite === true,
      taxonomy_node_ids: Array.isArray(r.taxonomy_node_ids)
        ? r.taxonomy_node_ids.map(String)
        : [],
    }))
    if (items.length === 0) {
      throw new Error("the sellable catalog query returned zero items — refusing to snapshot an empty catalog")
    }

    // S5 — primary media per item (gridRowsTail's subquery, fleet-wide).
    const media = {}
    for (const r of (
      await client.query(
        `SELECT DISTINCT ON (catalog_item_id) catalog_item_id, url
           FROM commerce_product_media
          ORDER BY catalog_item_id, is_primary DESC, sort_order ASC NULLS LAST`,
      )
    ).rows) {
      media[String(r.catalog_item_id)] = String(r.url)
    }

    // S6 — visible review aggregates per product (gridRowsTail's join).
    const reviews = {}
    for (const r of (
      await client.query(
        `SELECT "productId" AS pid, count(*)::int AS n, avg(rating) AS avg
           FROM product_reviews
          WHERE visible = true
          GROUP BY "productId"`,
      )
    ).rows) {
      reviews[String(r.pid)] = { n: Number(r.n) || 0, avg: num(r.avg) }
    }

    // S7 — the owner's facet translation layer, every node.
    const facetSpec = (
      await client.query(
        `SELECT node_id, query_param, filter, sort_order, is_searchable, is_expanded_default, allowed_values
           FROM v_node_filter_spec
          ORDER BY node_id, sort_order`,
      )
    ).rows

    // S8 — seller attribution, tenant-wide (SOLD_BY_SQL minus the
    // per-page ANY($1) filter; the slicer groups per item in the
    // SQL's ORDER BY item_id, display_name order).
    const soldBy = {}
    for (const r of (
      await client.query(
        `SELECT item_id, display_name, slug FROM (
           SELECT sl.product_id::text AS item_id, s.display_name AS display_name, s.slug AS slug
             FROM public.seller_listings sl
             JOIN public.sellers s ON s.id = sl.seller_id
            WHERE sl.tenant_id = $1 AND sl.status = 'approved'
              AND COALESCE(sl.suppression_reason, '') = ''
              AND s.tenant_id = $1 AND s.status = 'approved'
              AND COALESCE(s.slug, '') <> ''
           UNION
           SELECT ci.id::text AS item_id, s.display_name AS display_name, s.slug AS slug
             FROM public.commerce_catalog_items ci
             JOIN public.sellers s ON s.id::text = ci.metadata->>'seller_id'
            WHERE ci.tenant_id = $1 AND ci.active = true
              AND COALESCE(ci.metadata->>'status', '') NOT IN ('rejected', 'suppressed')
              AND s.tenant_id = $1 AND s.status = 'approved'
              AND COALESCE(s.slug, '') <> ''
         ) attributed
         ORDER BY item_id ASC, display_name ASC`,
        [TENANT],
      )
    ).rows) {
      const list = soldBy[String(r.item_id)] ?? []
      list.push({ displayName: String(r.display_name ?? r.slug), slug: String(r.slug) })
      soldBy[String(r.item_id)] = list
    }

    // S9 — image dimensions for the hero's sharpness filter.
    const imageDims = {}
    for (const r of (
      await client.query(
        `SELECT url, width, height FROM shop_image_dims WHERE width IS NOT NULL`,
      )
    ).rows) {
      if (r.width && r.height) {
        imageDims[String(r.url)] = { width: Number(r.width), height: Number(r.height) }
      }
    }

    const snapshot = {
      version: 1,
      generatedAt: new Date().toISOString(),
      tenant: TENANT,
      nodes,
      allNodes,
      nodeCounts,
      items,
      media,
      reviews,
      facetSpec,
      soldBy,
      imageDims,
    }

    const dir = path.join(process.cwd(), ".build-snapshot")
    mkdirSync(dir, { recursive: true })
    const file = path.join(dir, "catalog-snapshot.json")
    writeFileSync(file, JSON.stringify(snapshot))
    console.log(
      `[build-snapshot] wrote ${file}: ${nodes.length} published nodes, ` +
        `${items.length} catalog items, ${facetSpec.length} facet-spec rows, ` +
        `${Object.keys(soldBy).length} attributed items (9 statements, constant in page count)`,
    )
  } finally {
    await client.end()
  }
}

main().catch((e) => {
  console.error("[build-snapshot] FATAL: the catalog snapshot pass failed — failing the build loud.", e)
  process.exit(1)
})
