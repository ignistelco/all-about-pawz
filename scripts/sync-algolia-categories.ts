// ---------------------------------------------------------------------------
// scripts/sync-algolia-categories.ts
//
// Syncs the Supabase category tree into the Algolia `aapawz_categories`
// index for browse/search.
//
// Source tables (Supabase):
//   pet_product_categories  — 90 rows (11 top-level + 79 subcategories)
//   taxonomy_nodes          — 436 nodes (the live shop route tree)
//
// Target index: aapawz_categories
//   Record: { objectID, slug, name, display_name, parent_id, level,
//             path, path_slugs, product_count, hero_image_url }
//
// Usage:
//   ALGOLIA_ADMIN_API_KEY=<admin-key> \
//   SUPABASE_SESSION_POOLER=<pooler-url> \
//   npx tsx scripts/sync-algolia-categories.ts
//
// The Admin API key is REQUIRED for write operations. It is NEVER committed.
// Get it from the Algolia dashboard: Settings → API Keys → Admin API Key.
// ---------------------------------------------------------------------------

import { algoliasearch } from "algoliasearch"
import pg from "pg"

const ALGOLIA_APP_ID = process.env.ALGOLIA_APP_ID || ""
const ALGOLIA_ADMIN_KEY = process.env.ALGOLIA_ADMIN_API_KEY || ""
const POOLER = process.env.SUPABASE_SESSION_POOLER || process.env.SUPABASE_DIRECT_CONNECTION || ""
const TENANT_ID = process.env.SUPABASE_TENANT_ID || ""

if (!ALGOLIA_ADMIN_KEY) {
  console.error("ERROR: ALGOLIA_ADMIN_API_KEY is required (Admin key, not Search key).")
  console.error("Get it from: Algolia Dashboard → Settings → API Keys → Admin API Key")
  process.exit(1)
}
if (!ALGOLIA_APP_ID) {
  console.error("ERROR: ALGOLIA_APP_ID is required (no hardcoded fallback).")
  process.exit(1)
}
if (!TENANT_ID) {
  console.error("ERROR: SUPABASE_TENANT_ID is required (no hardcoded fallback).")
  process.exit(1)
}
if (!POOLER) {
  console.error("ERROR: SUPABASE_SESSION_POOLER or SUPABASE_DIRECT_CONNECTION is required.")
  process.exit(1)
}

type CatRow = {
  id: string
  slug: string
  name: string
  display_name: string | null
  parent_id: string | null
  hero_image_url: string | null
  status: string | null
}

async function main() {
  const client = new pg.Client({ connectionString: POOLER })
  await client.connect()

  // 1) Pull the live category tree from taxonomy_nodes (the shop route source).
  //    Fall back to pet_product_categories if taxonomy_nodes is empty.
  let rows: CatRow[] = []
  try {
    const r = await client.query<CatRow>(
      `SELECT id::text AS id, slug, name, display_name, parent_id::text AS parent_id,
              hero_image_url, status
         FROM taxonomy_nodes
        WHERE status = 'published' OR status IS NULL
        ORDER BY name`,
    )
    rows = r.rows
    console.log(`taxonomy_nodes: ${rows.length} rows`)
  } catch (e) {
    console.log("taxonomy_nodes query failed, trying pet_product_categories:", (e as Error).message)
  }
  if (!rows.length) {
    const r = await client.query(
      `SELECT id::text AS id, slug, name,
              COALESCE(display_name, name) AS display_name,
              parent_id::text AS parent_id,
              hero_image_url, COALESCE(status, 'published') AS status
         FROM pet_product_categories
        ORDER BY name`,
    )
    rows = r.rows as CatRow[]
    console.log(`pet_product_categories: ${rows.length} rows`)
  }

  // 2) Build parent chains for path + level.
  const byId = new Map(rows.map((r) => [r.id, r]))
  const chainOf = (id: string): CatRow[] => {
    const chain: CatRow[] = []
    let cur = byId.get(id)
    const seen = new Set<string>()
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id)
      chain.unshift(cur)
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined
    }
    return chain
  }

  // 3) Per-node product counts from commerce_catalog_items via
  //    metadata.taxonomy_node_ids (the live catalog link).
  const countByNode = new Map<string, number>()
  try {
    const cr = await client.query<{ node_id: string; n: number }>(
      `SELECT node_id, count(*)::int AS n
         FROM commerce_catalog_items ci,
              LATERAL jsonb_array_elements_text(ci.metadata->'taxonomy_node_ids') AS node_id
        WHERE ci.tenant_id = $1::uuid
        GROUP BY node_id`,
      [TENANT_ID],
    )
    for (const r of cr.rows) countByNode.set(r.node_id, r.n)
    console.log(`product counts: ${countByNode.size} nodes have products`)
  } catch (e) {
    console.log("product count query failed (non-fatal):", (e as Error).message)
  }

  await client.end()

  // 4) Build Algolia records.
  const records = rows.map((r) => {
    const chain = chainOf(r.id)
    return {
      objectID: `cat:${r.id}`,
      slug: r.slug,
      name: r.name,
      display_name: r.display_name || r.name,
      parent_id: r.parent_id,
      level: chain.length - 1,
      path: chain.map((c) => c.display_name || c.name).join(" > "),
      path_slugs: chain.map((c) => c.slug),
      product_count: countByNode.get(r.id) || 0,
      hero_image_url: r.hero_image_url || null,
    }
  })
  console.log(`Built ${records.length} Algolia records`)

  // 5) Push to Algolia (replace-all for a clean sync).
  const algolia = algoliasearch(ALGOLIA_APP_ID, ALGOLIA_ADMIN_KEY)
  await algolia.replaceAllObjects({
    indexName: "aapawz_categories",
    objects: records,
  })
  console.log("Pushed to aapawz_categories (replaceAllObjects)")

  // 6) Apply recommended index settings.
  await algolia.setSettings({
    indexName: "aapawz_categories",
    indexSettings: {
      searchableAttributes: ["name", "display_name", "path", "slug"],
      attributesForFaceting: ["level", "parent_id", "path_slugs"],
      ranking: ["typo", "words", "proximity", "attribute", "exact", "custom"],
      customRanking: ["desc(product_count)"],
      hitsPerPage: 20,
    },
  })
  console.log("Applied aapawz_categories settings")
  console.log("DONE")
}

main().catch((e) => {
  console.error("FATAL:", e)
  process.exit(1)
})
