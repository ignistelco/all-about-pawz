import { pgQuery } from "@/lib/pg"
import { getTaxonomyTree } from "./taxonomy-db"

// Category tile photos. Each node's photo is a real, sharp product image chosen
// by scripts/build-category-images.ts into shop_category_images. A node with no
// photo returns null, and the tile renders a neutral icon instead of a wrong
// picture. A Shopify CDN url is resized to the tile so it never ships oversized.

const TTL = 5 * 60 * 1000
let cache: { at: number; map: Map<string, string> } | null = null

export function sized(url: string | null | undefined, width = 640): string | null {
  if (!url) return null
  if (!/cdn\.shopify\.com/.test(url)) return url
  return url + (url.includes("?") ? "&" : "?") + `width=${width}`
}

async function index(): Promise<Map<string, string>> {
  if (cache && Date.now() - cache.at < TTL) return cache.map
  let tree: Awaited<ReturnType<typeof getTaxonomyTree>>
  try {
    tree = await getTaxonomyTree()
  } catch (e) {
    // getTaxonomyTree already serves its own last-good tree before
    // throwing; this module's last-good is its built map — serve that
    // when one exists, otherwise let the failure surface.
    if (cache) return cache.map
    throw e
  }
  const rows = await pgQuery<{ node_id: string; image_url: string }>(
    `SELECT node_id, image_url FROM shop_category_images`,
  )
  const byNode = new Map(rows.map((r) => [r.node_id, r.image_url]))
  const map = new Map<string, string>()
  for (const a of tree) {
    let animalPhoto: string | undefined
    for (const g of a.groups) {
      const gp = byNode.get(g.id)
      if (gp) {
        map.set(`${a.slug}/${g.slug}`, gp)
        animalPhoto ??= gp
      }
      for (const s of g.subcategories) {
        const sp = byNode.get(s.id)
        if (sp) map.set(`${a.slug}/${g.slug}/${s.slug}`, sp)
      }
    }
    if (animalPhoto) map.set(a.slug, animalPhoto)
  }
  if (map.size > 0) cache = { at: Date.now(), map }
  return map
}

/** path like "dog/beds-bedding/bolster" → photo url or null. */
export async function categoryPhotos(paths: string[]): Promise<Map<string, string | null>> {
  const idx = await index()
  return new Map(paths.map((p) => [p, sized(idx.get(p))]))
}
