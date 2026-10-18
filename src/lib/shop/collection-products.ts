import "server-only"
import { pgQuery } from "@/lib/pg"
import { cached } from "@/lib/cache"
import type { SalonFavorite } from "@/lib/shop/salon-favorites"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"

// ---------------------------------------------------------------------------
// collection-products — real product sets for the themed collection pages
// (/shop/collections/*) and the Picks overflow surface.
//
// Every rule reads the live catalog with the enterprise PLP shape (same
// joins as salon-favorites.ts): commerce_catalog_items + erp skus/products,
// price from commerce_prices (RETAIL), image from commerce_product_media,
// one card per slug, tenant-scoped, sellable + priced only.
//
// Rules are mechanical and truthful by construction:
//   picks       — the owner-curated salon-favorite flag (All About Pawz Picks)
//   under-20    — priced under $20 (the theme's own stated promise)
//   low-price   — the catalog ordered by price, lowest first
//   newest      — the catalog ordered by arrival, newest first
//   bestsellers — the catalog's own is_best_seller flag (Trending Now)
//   unmapped    — sellable products with NO taxonomy assignment: they map
//                 to no category route, so per owner ruling they surface on
//                 the Picks collection instead of being undiscoverable.
//
// Fail-soft: a database error returns an empty set and the page renders its
// honest empty state — a collection page never 500s on a data outage.
// ---------------------------------------------------------------------------

export type CollectionRule = "picks" | "under-20" | "low-price" | "newest" | "bestsellers" | "unmapped"

export type CollectionProduct = SalonFavorite

const BASE_SQL = `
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
    COALESCE((ep.metadata->>'is_new')::bool, (ci.metadata->>'is_new')::bool, false) AS is_new,
    COALESCE((ep.metadata->>'is_best_seller')::bool, (ci.metadata->>'is_best_seller')::bool, false) AS is_best_seller,
    COALESCE((ep.metadata->>'is_salon_favorite')::bool, (ci.metadata->>'is_salon_favorite')::bool, false) AS is_salon_favorite,
    jsonb_array_length(COALESCE(ci.metadata->'taxonomy_node_ids', '[]'::jsonb)) AS mapped_nodes,
    (SELECT mm.url FROM commerce_product_media mm
      WHERE mm.catalog_item_id = ci.id
      ORDER BY mm.is_primary DESC, mm.sort_order ASC NULLS LAST
      LIMIT 1) AS image,
    ROW_NUMBER() OVER (
      PARTITION BY ci.metadata->>'slug'
      ORDER BY COALESCE((ep.metadata->>'is_best_seller')::bool, false) DESC,
               COALESCE(cp.price, es.unit_price) ASC NULLS LAST,
               ci.created_at DESC
    ) AS rn
  FROM commerce_catalog_items ci
  JOIN erp_product_skus es ON es.id = ci.sku_id
  JOIN erp_products ep ON ep.id = es.product_id
  LEFT JOIN erp_product_variants ev ON ev.id = es.variant_id
  LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
    AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
    AND (cp.valid_to IS NULL OR cp.valid_to >= now())
  WHERE ci.tenant_id = $1::uuid
    AND ci.active = true AND ci.sellable = true AND ci.ecommerce_enabled = true
    AND COALESCE(ci.metadata->>'slug', '') <> ''
    AND COALESCE(cp.price, es.unit_price) > 0
`

const RULE_FILTER: Record<CollectionRule, string> = {
  picks: "AND is_salon_favorite = true",
  "under-20": "AND price < 20",
  "low-price": "",
  newest: "",
  bestsellers: "AND is_best_seller = true",
  unmapped: "AND mapped_nodes = 0",
}

const RULE_ORDER: Record<CollectionRule, string> = {
  picks: "is_best_seller DESC, created_at DESC NULLS LAST",
  "under-20": "created_at DESC NULLS LAST",
  "low-price": "price ASC NULLS LAST, created_at DESC NULLS LAST",
  newest: "created_at DESC NULLS LAST",
  bestsellers: "created_at DESC NULLS LAST",
  unmapped: "created_at DESC NULLS LAST",
}

function toCents(value: unknown): number | null {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.round(n * 100)
}

function mapRow(r: Record<string, unknown>): CollectionProduct {
  const priceCents = toCents(r.price)
  const compareAtCents = toCents(r.compare_at)
  const isOnSale = compareAtCents != null && priceCents != null && compareAtCents > priceCents
  return {
    id: String(r.id),
    slug: String(r.slug ?? ""),
    name: String(r.name ?? ""),
    brand: (r.brand as string) || null,
    image: (r.image as string) || null,
    shortDescription: ((r.short_description as string) || null),
    priceCents,
    compareAtPriceCents: isOnSale ? compareAtCents : null,
    isOnSale,
    isNew: r.is_new === true,
    isBestseller: r.is_best_seller === true,
    inStock: r.in_stock !== false,
    ratingAvg: null,
    ratingCount: 0,
    // Stamped by queryRule after the page resolves (bulk sold-by);
    // the house default stands if resolution finds no seller.
    soldBy: soldByAttribution([]),
  }
}

async function queryRule(rule: CollectionRule, limit: number): Promise<CollectionProduct[]> {
  const tenant = process.env.SUPABASE_TENANT_ID || "b2a3b20c-9816-5518-92db-f9395c063acd"
  const rows = await pgQuery<Record<string, unknown>>(
    `SELECT * FROM (${BASE_SQL}) ranked WHERE rn = 1 ${RULE_FILTER[rule]}
     ORDER BY ${RULE_ORDER[rule]}
     LIMIT $2`,
    [tenant, limit],
  )
  const items = rows.map(mapRow)
  const soldByMap = await loadSoldByForItems(items.map((i) => i.id))
  for (const it of items) {
    const s = soldByMap.get(it.id)
    if (s) it.soldBy = s
  }
  return items
}

/** Products for a collection rule (deduped per slug). Cached 5 min; fail-soft to []. */
export async function getCollectionProducts(rule: CollectionRule, limit = 48): Promise<CollectionProduct[]> {
  return cached(`ent:collection-products:${rule}:${limit}`, 5 * 60_000, async () => {
    try {
      return await queryRule(rule, limit)
    } catch (err) {
      console.error(`[collection-products] rule ${rule} failed`, err)
      return []
    }
  })
}

/** Count for a collection rule (header copy). Fail-soft to 0. */
export async function getCollectionProductsCount(rule: CollectionRule): Promise<number> {
  return cached(`ent:collection-products:count:${rule}`, 5 * 60_000, async () => {
    try {
      const tenant = process.env.SUPABASE_TENANT_ID || "b2a3b20c-9816-5518-92db-f9395c063acd"
      const rows = await pgQuery<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM (${BASE_SQL}) ranked WHERE rn = 1 ${RULE_FILTER[rule]}`,
        [tenant],
      )
      return rows[0]?.n ?? 0
    } catch (err) {
      console.error(`[collection-products] count ${rule} failed`, err)
      return 0
    }
  })
}
