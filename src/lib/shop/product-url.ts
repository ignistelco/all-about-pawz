import "server-only"

// ---------------------------------------------------------------------------
// Canonical product URLs — the revert of the flat /products/[slug] temp fix.
//
// Products' SEO home is the category path: /shop/{animal}/{dept}/{sub}/{slug}
// (full category context for search engines). The canonical prefix is the
// taxonomy chain of the item's FIRST taxonomy_node_id, resolved in ONE
// recursive SQL pass over the sellable catalog, cached 5 min. Items without
// taxonomy data stay on /products/{slug} (fallback, still 200).
// ---------------------------------------------------------------------------

import { cached } from "@/lib/cache"
import { pgQuery } from "@/lib/pg"
import { DEFAULT_TENANT } from "@/lib/enterprise/catalog"

/**
 * Map<product-slug, "/shop/animal/dept/sub"> (the canonical category prefix,
 * no trailing slash). Cached 5 min; ~12k entries.
 */
function pathMap() {
  return cached("prod:canonical-paths", 300_000, async () => {
  const rows = await pgQuery<{ slug: string; cat_path: string }>(
    // BUG FIX 2026-10-20: this query NEVER succeeded — two defects:
    //  1) `ci.metadata->'taxonomy_node_ids'->>0` yields TEXT, and the final
    //     join `c.leaf = i.node_id` compared uuid = text → Postgres rejects
    //     with "operator does not exist: uuid = text" → pgQuery fail-soft
    //     returned [] → EVERY product fell back to /products/{slug} (the
    //     canonical /shop/{chain}/{slug} prefix map was always empty) and
    //     every cold render raised the red "1 Issue" dev badge.
    //  2) the self-referencing `chain` CTE lacked WITH RECURSIVE, so even
    //     with (1) fixed Postgres answers "relation chain does not exist".
    // Fix: WITH RECURSIVE + cast node_id to uuid (regex-guarded so a bad
    // metadata value can never poison the cast). Verified against the live
    // DB: 11,327 canonical paths in ~1.5s.
    `WITH RECURSIVE items AS (
       SELECT ci.metadata->>'slug' AS slug,
              (ci.metadata->'taxonomy_node_ids'->>0)::uuid AS node_id
         FROM commerce_catalog_items ci
        WHERE ci.tenant_id = $1::uuid
          AND ci.active = true AND ci.sellable = true AND ci.ecommerce_enabled = true
          AND COALESCE(ci.metadata->>'slug', '') <> ''
          AND jsonb_array_length(COALESCE(ci.metadata->'taxonomy_node_ids', '[]'::jsonb)) > 0
          AND ci.metadata->'taxonomy_node_ids'->>0 ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     ),
     chain AS (
       SELECT n.id, n.parent_id, n.slug, ARRAY[n.slug]::text[] AS segs, n.id AS leaf
         FROM taxonomy_nodes n
        WHERE n.status = 'published'
          AND n.id IN (SELECT DISTINCT node_id FROM items)
        UNION ALL
       SELECT p.id, p.parent_id, p.slug, p.slug || c.segs, c.leaf
         FROM taxonomy_nodes p
         JOIN chain c ON p.id = c.parent_id
        WHERE p.status = 'published'
     )
     SELECT i.slug, array_to_string(c.segs, '/') AS cat_path
       FROM items i
       JOIN chain c ON c.leaf = i.node_id AND c.parent_id IS NULL`,
    [DEFAULT_TENANT()],
  )
    const m = new Map<string, string>()
    for (const r of rows) {
      if (r.slug && r.cat_path) m.set(r.slug, `/shop/${r.cat_path}`)
    }
    return m
  })
}

/** Canonical /shop/<chain>/{slug} URL for a product, or null when it has no
 *  taxonomy home (caller falls back to /products/{slug}). */
export async function canonicalProductPath(slug: string): Promise<string | null> {
  const clean = slug.trim().toLowerCase()
  if (!clean) return null
  const prefix = (await pathMap()).get(clean)
  return prefix ? `${prefix}/${clean}` : null
}

/** Canonical URL or the flat fallback — for link/canonical-tag sites. */
export async function productUrl(slug: string): Promise<string> {
  return (await canonicalProductPath(slug)) ?? `/products/${slug}`
}
