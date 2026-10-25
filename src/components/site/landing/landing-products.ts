// ---------------------------------------------------------------------------
// landing-products — the REAL catalog picks for the landing page's
// "Good choices for everyday care" grid (owner directive 2026-10-20: the
// sample product switcher is replaced by a product grid by category,
// wired to the live database with the PLP query functions).
//
// Loads a couple of best-sellers from each animal department (dog, cat,
// bird, reptile, small animal) through the same loaders the shop PLP
// uses — getTaxonomyTree + resolveTaxPath + queryEnterpriseTaxProducts —
// so the home grid shows real names, real prices, real review rollups
// and links to the real PDPs. Queries are TTL-cached in-process by the
// data layer, so a burst of home views costs one round trip.
// ---------------------------------------------------------------------------

import "server-only"
import { getTaxonomyTree, resolveTaxPath } from "@/lib/shop/taxonomy-db"
import { unstable_cache } from "next/cache"
import { queryEnterpriseTaxProducts } from "@/lib/enterprise/catalog"
import { eyebrowKind, loadMediaForItems } from "@/lib/shop/market-data"
import { whiteImageFor } from "@/lib/shop/white-images"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"
import { cleanDescription } from "@/components/site/market/market-ui"
import seedData from "@/content/seeds/landing-products.json"

export type LandingProduct = {
  id: string
  slug: string
  name: string
  /** Eyebrow — "DOG · Brand" following the ProductCard convention. */
  kind: string
  animal: "Dog" | "Cat" | "Bird" | "Reptiles" | "Small Animal"
  priceCents: number
  compareAtPriceCents: number | null
  image: string | null
  /** ALL images on the listing (primary first) — the shared card's swipe
   *  strip + gallery dots. Real commerce_product_media rows only. */
  images: { url: string; alt: string | null }[]
  alt: string
  badge: string | null
  ratingAvg: number | null
  ratingCount: number
  description: string | null
  inStock: boolean
  /** REAL seller attribution — the house shop (ALL About Pawz) today, each
   *  seller's own designation once they onboard. */
  sellerName: string
  sellerHref: string | null
}

// Owner ruling (Sunny, 2026-10-24): Warren London lives on its OWN
// brand page — it is never merchandised in the home grid, no matter
// how it ranks in a department. Matched on the item's brand, with the
// product name as fallback (some feed rows carry the brand only in
// the name).
const HOME_EXCLUDED_BRANDS = ["warren london"]
function isHomeExcluded(p: { brand?: string | null; name: string }): boolean {
  const brand = (p.brand || "").trim().toLowerCase()
  if (brand && HOME_EXCLUDED_BRANDS.includes(brand)) return true
  const name = p.name.trim().toLowerCase()
  return HOME_EXCLUDED_BRANDS.some((b) => name.startsWith(b))
}

// The grid is EXACTLY 8 products (owner directive: "the grid is only 8")
// — the comp's own count. 2 dog · 2 cat · 2 bird · 1 reptile · 1 small.
const ANIMAL_TARGETS: { slug: string; label: LandingProduct["animal"]; per: number }[] = [
  { slug: "dog", label: "Dog", per: 2 },
  { slug: "cat", label: "Cat", per: 2 },
  { slug: "bird", label: "Bird", per: 2 },
  { slug: "reptile", label: "Reptiles", per: 1 },
  { slug: "small-pet", label: "Small Animal", per: 1 },
]

function badgeFor(p: { isOnSale: boolean; isBestseller: boolean; isNew: boolean }): string | null {
  if (p.isOnSale) return "Sale"
  if (p.isBestseller) return "Bestseller"
  if (p.isNew) return "New"
  return null
}

// LAST-GOOD snapshot (in-process): the most recent payload the shared
// read returned. A failed read serves this instead of an empty grid —
// the storefront window must never go silently empty because the
// catalog hiccuped (owner evidence 2026-10-22: the homepage returned
// 200 with the section's empty state and zero product links during a
// database episode).
let lastGoodLandingProducts: LandingProduct[] | null = null

// COMMITTED SEED (owner directive 2026-10-25: "the home page should not
// require Supabase to load — that is exactly the problem"). The last
// known-good landing grid, baked from the live catalog, ships with the
// repo. Fallback order in getLandingProducts:
//   1. shared data cache (unstable_cache, 10 min SWR) — the hot path
//   2. this process's last-good snapshot (armed on every success)
//   3. THIS committed seed — so a cold process (fresh deploy, scaled-out
//      lambda, dev with no database, Supabase fully down) renders the
//      full storefront window instead of an empty grid, and the homepage
//      NEVER depends on the database being alive. The next successful
//      read replaces it silently.
// Baked by extracting the live grid from the rendered homepage; refresh
// whenever merchandising changes materially.
const SEED_LANDING_PRODUCTS = seedData as LandingProduct[]

export async function getLandingProducts(): Promise<LandingProduct[]> {
  // SHARED Next data cache, 10 min (owner directive 2026-10-21): the
  // landing grid's catalog picks are computed once for the whole fleet.
  // The cached read THROWS when the catalog read fails (see
  // getLandingProductsFresh), so the data cache never parks a failure:
  // its last-good entry keeps serving stale while revalidation retries.
  try {
    const products = await getLandingProductsShared()
    lastGoodLandingProducts = products
    return products
  } catch (e) {
    // No cached entry to serve stale (cold cache) and the live read just
    // failed — serve this process's last-good snapshot. If even that is
    // missing, serve the committed seed: the storefront window must never
    // go empty and the homepage must never depend on the database. The
    // seed is real, previously-served catalog data, so an errored render
    // still shows genuine products with genuine PDP links.
    if (lastGoodLandingProducts) return lastGoodLandingProducts
    if (SEED_LANDING_PRODUCTS.length > 0) return SEED_LANDING_PRODUCTS
    throw e
  }
}

const getLandingProductsShared = unstable_cache(
  async () => getLandingProductsFresh(),
  // v2 (2026-10-25): the cross-department dedupe changed the result
  // shape, and the v1 entry — computed by the old code — kept serving
  // the duplicated grid (PETKIT cleaning set + desiccant in both the
  // Dog and Cat slots) fleet-wide past the fix. A logic change that
  // alters the payload bumps the key; stale entries are never a
  // correct cache.
  ["landing-products-v2"],
  { revalidate: 600, tags: ["catalog", "landing"] },
)

async function getLandingProductsFresh(): Promise<LandingProduct[]> {
  // FAILURE SEMANTICS (2026-10-22): the layers below already refuse to
  // cache failures — taxonomy reads throw on a failed fill
  // (taxonomy-db.ts), the enterprise grid throws rather than park an
  // empty result (catalog.ts buildGridResult), and lib/cache never
  // caches rejections. This function used to undo all of that: every
  // throw was caught into [], and the [] was then parked in the shared
  // data cache above for the full 600s — one slow read emptied the
  // homepage grid fleet-wide while the page returned 200. Now a failed
  // read THROWS out of the cached function (nothing is cached; the
  // last-good entry keeps serving), and [] is returned ONLY by a
  // genuinely successful read that found zero sellable products.
  //
  // Warm the tree first (resolveTaxPath needs it; both share one cache).
  // Strict: a failed tree read is a failed catalog read.
  await getTaxonomyTree()

  // Per-department reads keep their partial-degradation shape (a failed
  // department contributes nothing, exactly as before) — but a rejection
  // is RECORDED, so an all-departments-failed read can never pose as a
  // genuinely empty catalog at the end.
  let readFailed = false
  // Departments are read SEQUENTIALLY in ANIMAL_TARGETS order so the
  // grid can dedupe ACROSS departments: a product that wins the Dog
  // slots cannot also fill the Cat slots. (2026-10-25 defect: the
  // PETKIT cleaning set and desiccant ranked top in both departments
  // and rendered TWICE on the home page — the same two products in
  // four of the eight slots.) Earlier departments win; later ones
  // take their next distinct products.
  const usedIds = new Set<string>()
  const perAnimal: LandingProduct[][] = []
  for (const { slug, label, per } of ANIMAL_TARGETS) {
    const dept = await (async (): Promise<LandingProduct[]> => {
      const resolved = await resolveTaxPath([slug]).catch(() => {
        readFailed = true
        return null
      })
      const nodeIds = resolved?.nodeIds ?? []
      if (nodeIds.length === 0) return []
      const res = await queryEnterpriseTaxProducts({
        nodeIds,
        sort: "best-selling",
        // Fetch deeper than the quota so the home-excluded brands
        // below — and the cross-department dedupe — can never starve
        // a department's slots.
        perPage: per + 14,
      }).catch(() => {
        readFailed = true
        return null
      })
      const items = (res?.items ?? [])
        .filter((p) => p.image && p.priceCents > 0 && !isHomeExcluded(p) && !usedIds.has(p.id))
        .slice(0, per)
      for (const p of items) usedIds.add(p.id)
      // REAL seller attribution + REAL multi-image media — house shop
      // (ALL About Pawz) today, each seller's own designation the moment
      // they onboard.
      const [soldByMap, mediaMap] = await Promise.all([
        loadSoldByForItems(items.map((p) => p.id)),
        loadMediaForItems(items.map((p) => p.id)),
      ])
      return items.map((p) => {
        const soldBy = soldByMap.get(p.id) ?? soldByAttribution([])
        // Same white-ground pipeline as the primary image, so the swipe
        // strip's first frame is exactly the image the card leads with.
        const images = (mediaMap.get(p.id) ?? [])
          .slice(0, 5)
          .map((m) => ({ url: whiteImageFor(m.url) ?? m.url, alt: m.alt }))
        return {
          id: p.id,
          slug: p.slug,
          name: p.name,
          kind: eyebrowKind(label, null, p.name),
          animal: label,
          priceCents: p.priceCents,
          compareAtPriceCents: p.compareAtPriceCents,
          // White-background processed copy when the pipeline has one
          // (scripts/whiten-product-images.mjs); the feed URL otherwise.
          image: whiteImageFor(p.image) ?? p.image,
          images,
          alt: p.name,
          badge: badgeFor(p),
          ratingAvg: p.ratingAvg,
          ratingCount: p.ratingCount,
          description: cleanDescription(p.shortDescription, p.name),
          inStock: p.inStock,
          sellerName: soldBy.name,
          sellerHref: soldBy.href,
        } satisfies LandingProduct
      })
    })()
    perAnimal.push(dept)
  }

  const products = perAnimal.flat().slice(0, 8)
  if (products.length === 0 && readFailed) {
    // Every department's read failed — this is NOT a genuinely empty
    // catalog. Throw so the shared data cache parks nothing and keeps
    // serving its last-good entry (and getLandingProducts falls back to
    // its in-process last-good snapshot).
    throw new Error("[landing] catalog read failed — refusing to cache or serve an empty grid")
  }
  return products
}
