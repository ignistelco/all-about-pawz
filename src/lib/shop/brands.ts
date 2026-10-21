import "server-only"
import { pgQueryStrict } from "@/lib/pg"
import { unstable_cache } from "next/cache"
import { DEFAULT_TENANT } from "@/lib/enterprise/catalog"

export type ShopBrand = { name: string; slug: string; count: number }

export const brandSlug = (name: string) =>
  name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

/** Every brand with at least one sellable product, from the enterprise
 *  catalog. SHARED Next data cache (owner directive 2026-10-21): the
 *  GROUP BY scan behind this must run once for the whole fleet, not per
 *  instance per request — it previously ran UNCACHED on every call. */
export async function listShopBrands(): Promise<ShopBrand[]> {
  return listShopBrandsShared()
}

const listShopBrandsShared = unstable_cache(
  async (): Promise<ShopBrand[]> => listShopBrandsFresh(),
  ["shop-brands-v2"],
  { revalidate: 600, tags: ["catalog", "brands"] },
)

async function listShopBrandsFresh(): Promise<ShopBrand[]> {
  const rows = await pgQueryStrict<{ brand: string; n: number }>(
    `SELECT ci.brand, COUNT(DISTINCT ci.metadata->>'slug')::int AS n
       FROM commerce_catalog_items ci
      WHERE ci.tenant_id = $1::uuid
        AND ci.active = true AND ci.sellable = true AND ci.ecommerce_enabled = true
        AND COALESCE(ci.brand, '') <> ''
        AND COALESCE(ci.metadata->>'slug', '') <> ''
      GROUP BY ci.brand
      ORDER BY n DESC, ci.brand`,
    [DEFAULT_TENANT()],
  )
  const seen = new Set<string>()
  const out: ShopBrand[] = []
  for (const r of rows) {
    const slug = brandSlug(r.brand)
    if (!slug || seen.has(slug)) continue
    seen.add(slug)
    out.push({ name: r.brand, slug, count: Number(r.n) || 0 })
  }
  return out
}

export async function findShopBrand(slug: string): Promise<ShopBrand | null> {
  return (await listShopBrands()).find((b) => b.slug === slug) ?? null
}
