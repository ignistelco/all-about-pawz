import { pgQuery } from "@/lib/pg"
import { getTaxonomyTree, resolveTaxPath } from "@/lib/shop/taxonomy-db"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { ensureDims } from "./image-probe"
import { isSharp, type Dims } from "@/lib/shop/image-quality"

// Picks one real, sharp product photo per taxonomy node (animal, department,
// subcategory) and stores it in shop_category_images. Siblings never share a
// photo. Rows with source='manual' are left alone.
//   NODE_OPTIONS="-r /tmp/loadenv.cjs" npx tsx --conditions=react-server scripts/build-category-images.ts

type Cand = { url: string }
const used = new Set<string>()

async function candidates(scope: string[]): Promise<Cand[]> {
  return pgQuery<Cand>(
    `SELECT m.url
       FROM commerce_catalog_items ci
       JOIN commerce_product_media m ON m.catalog_item_id = ci.id AND m.is_primary
      WHERE ci.tenant_id = $2::uuid AND ci.active AND ci.sellable AND ci.ecommerce_enabled
        AND COALESCE(ci.metadata->>'slug','') <> '' AND m.url LIKE 'https://%'
        AND ci.metadata->'taxonomy_node_ids' ?| $1::text[]
      GROUP BY m.url
      ORDER BY md5(m.url)
      LIMIT 14`,
    [scope, TENANT_ID()],
  )
}

async function pick(nodeId: string, scope: string[], label: string) {
  const existing = await pgQuery<{ source: string }>(`SELECT source FROM shop_category_images WHERE node_id = $1`, [nodeId])
  if (existing[0]?.source === "manual") return "manual"
  const cands = (await candidates(scope)).map((c) => c.url)
  if (!cands.length) return "no products"
  const dims = await ensureDims(cands)
  const ok = cands
    .filter((u) => isSharp(dims.get(u), 700) && !used.has(u))
    .sort((a, b) => {
      const da = dims.get(a) as Dims, db = dims.get(b) as Dims
      return Math.min(db.width, db.height) - Math.min(da.width, da.height)
    })
  const best = ok[0]
  if (!best) return "no sharp image"
  used.add(best)
  const d = dims.get(best) as Dims
  await pgQuery(
    `INSERT INTO shop_category_images (node_id, image_url, width, height, source) VALUES ($1,$2,$3,$4,'auto')
     ON CONFLICT (node_id) DO UPDATE SET image_url = EXCLUDED.image_url, width = EXCLUDED.width, height = EXCLUDED.height, updated_at = now()
     WHERE shop_category_images.source <> 'manual'`,
    [nodeId, best, d.width, d.height],
  )
  return `${d.width}x${d.height}`
}

async function main() {
  const tree = await getTaxonomyTree()
  let done = 0, missing = 0
  for (const a of tree) {
    for (const g of a.groups) {
      const jobs: { id: string; path: string[] }[] = [{ id: g.id, path: [a.slug, g.slug] }]
      for (const s of g.subcategories) jobs.push({ id: s.id, path: [a.slug, g.slug, s.slug] })
      for (const j of jobs) {
        const r = await resolveTaxPath(j.path)
        if (!r || !r.nodeIds.length) continue
        const res = await pick(j.id, r.nodeIds, j.path.join("/"))
        if (/^\d+x\d+$/.test(res) || res === "manual") done++
        else {
          missing++
          console.log("MISS", j.path.join("/"), res)
        }
      }
    }
    // Animal tile: reuse its best department photo is handled in the loader.
  }
  console.log({ done, missing })
  process.exit(0)
}
main()
