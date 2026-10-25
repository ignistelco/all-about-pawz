// ---------------------------------------------------------------------------
// landing-products — the REAL catalog picks for the landing page's
// "Good choices for everyday care" grid (owner directive 2026-10-20: the
// sample product switcher is replaced by a product grid by category,
// wired to the live database with the PLP query functions).
//
// Loads best-sellers from each animal department (dog, cat, bird,
// reptile, small animal) through the same loaders the shop PLP uses —
// getTaxonomyTree + resolveTaxPath + queryEnterpriseTaxProducts — so
// the home grid shows real names, real prices, real review rollups and
// links to the real PDPs. Queries are TTL-cached in-process by the data
// layer, so a burst of home views costs one round trip.
//
// PER-ANIMAL BUCKETS (owner rule 2026-10-25: "the whole idea is that
// every last one of these had eight products"): the grid renders EXACTLY
// 8 under EVERY filter — All and each animal — so the loader returns 8
// per animal, and the All bucket is the mixed showcase composed from
// them (2 dog · 2 cat · 2 bird · 1 reptile · 1 small animal). The old
// single pool of 8 starved every animal view to 1–2 cards.
//
// IMAGE GROUND (owner decision 2026-10-25): the background is GRAY —
// one decided ground, rendered by the shared card (contain on the gray
// field in market.css). The white-background swap (white-images) is
// RETIRED here: its partial coverage is what made the grid alternate
// pure-white processed copies with gray supplier originals. The grid
// serves the original catalog images, like the shop does.
// ---------------------------------------------------------------------------

import "server-only"
import { getTaxonomyTree, resolveTaxPath } from "@/lib/shop/taxonomy-db"
import { unstable_cache } from "next/cache"
import { queryEnterpriseTaxProducts } from "@/lib/enterprise/catalog"
import { eyebrowKind, loadMediaForItems } from "@/lib/shop/market-data"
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

/** One bucket per grid filter — every bucket holds the grid's 8. */
export type LandingBuckets = Record<"All" | LandingProduct["animal"], LandingProduct[]>

export const EMPTY_LANDING_BUCKETS: LandingBuckets = {
  All: [],
  Dog: [],
  Cat: [],
  Bird: [],
  Reptiles: [],
  "Small Animal": [],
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

// The departments behind the grid's filters, in grid order. `per` is
// each department's share of the mixed All showcase (2·2·2·1·1 = 8);
// every department bucket itself holds a full 8.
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
let lastGoodLandingProducts: LandingBuckets | null = null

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
// whenever merchandising changes materially. The seed predates the
// per-animal buckets, so its animal buckets hold only the showcase's
// share for that animal — it is the DB-down last resort, never the
// hot path.
const SEED_LANDING_PRODUCTS = seedData as LandingProduct[]

function seedBuckets(): LandingBuckets {
  const buckets: LandingBuckets = {
    All: [...SEED_LANDING_PRODUCTS],
    Dog: [],
    Cat: [],
    Bird: [],
    Reptiles: [],
    "Small Animal": [],
  }
  for (const p of SEED_LANDING_PRODUCTS) buckets[p.animal].push(p)
  return buckets
}

export async function getLandingProducts(): Promise<LandingBuckets> {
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
    if (SEED_LANDING_PRODUCTS.length > 0) return seedBuckets()
    throw e
  }
}

const getLandingProductsShared = unstable_cache(
  async () => getLandingProductsFresh(),
  // v3 (2026-10-25): the payload shape changed from one flat pool of 8
  // to per-animal buckets of 8 — a logic change that alters the payload
  // bumps the key; stale entries are never a correct cache. (v2 was the
  // cross-department dedupe fix earlier the same day.)
  ["landing-products-v3"],
  { revalidate: 600, tags: ["catalog", "landing"] },
)

async function getLandingProductsFresh(): Promise<LandingBuckets> {
  // FAILURE SEMANTICS (2026-10-22): the layers below already refuse to
  // cache failures — taxonomy reads throw on a failed fill
  // (taxonomy-db.ts), the enterprise grid throws rather than park an
  // empty result (catalog.ts buildGridResult), and lib/cache never
  // caches rejections. This function used to undo all of that: every
  // throw was caught into [], and the [] was then parked in the shared
  // data cache above for the full 600s — one slow read emptied the
  // homepage grid fleet-wide while the page returned 200. Now a failed
  // read THROWS out of the cached function (nothing is cached; the
  // last-good entry keeps serving), and empty buckets are returned ONLY
  // by a genuinely successful read that found zero sellable products.
  //
  // Warm the tree first (resolveTaxPath needs it; both share one cache).
  // Strict: a failed tree read is a failed catalog read.
  await getTaxonomyTree()

  // Per-department reads keep their partial-degradation shape (a failed
  // department contributes an empty bucket, exactly as before) — but a
  // rejection is RECORDED, so an all-departments-failed read can never
  // pose as a genuinely empty catalog at the end.
  let readFailed = false
  const buckets: LandingBuckets = {
    All: [],
    Dog: [],
    Cat: [],
    Bird: [],
    Reptiles: [],
    "Small Animal": [],
  }

  // Departments are read SEQUENTIALLY in ANIMAL_TARGETS order. Each
  // bucket dedupes WITHIN itself only: an item genuinely assigned to
  // two departments may headline both (it is really sold in both) —
  // the cross-department dedupe applies to the mixed All showcase,
  // where the same product must never render twice (2026-10-25 defect:
  // the PETKIT cleaning set and desiccant ranked top in both the dog
  // and cat reads and rendered TWICE on the home page).
  for (const { slug, label } of ANIMAL_TARGETS) {
    const resolved = await resolveTaxPath([slug]).catch(() => {
      readFailed = true
      return null
    })
    const nodeIds = resolved?.nodeIds ?? []
    if (nodeIds.length === 0) continue
    const res = await queryEnterpriseTaxProducts({
      nodeIds,
      sort: "best-selling",
      // Fetch deeper than the bucket so the home-excluded brands below
      // can never starve a department's 8.
      perPage: 8 + 14,
    }).catch(() => {
      readFailed = true
      return null
    })
    const seen = new Set<string>()
    const items = (res?.items ?? []).filter((p) => {
      if (!p.image || p.priceCents <= 0 || isHomeExcluded(p) || seen.has(p.id)) return false
      seen.add(p.id)
      return true
    }).slice(0, 8)
    if (items.length === 0) continue
    // REAL seller attribution + REAL multi-image media — house shop
    // (ALL About Pawz) today, each seller's own designation the moment
    // they onboard.
    const [soldByMap, mediaMap] = await Promise.all([
      loadSoldByForItems(items.map((p) => p.id)),
      loadMediaForItems(items.map((p) => p.id)),
    ])
    buckets[label] = items.map((p) => {
      const soldBy = soldByMap.get(p.id) ?? soldByAttribution([])
      // The listing's OWN catalog images, unprocessed — the decided
      // gray ground comes from the card's field (market.css), not from
      // swapping the photo (owner decision 2026-10-25).
      const images = (mediaMap.get(p.id) ?? [])
        .slice(0, 5)
        .map((m) => ({ url: m.url, alt: m.alt }))
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        kind: eyebrowKind(label, null, p.name),
        animal: label,
        priceCents: p.priceCents,
        compareAtPriceCents: p.compareAtPriceCents,
        image: p.image,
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
  }

  // The All showcase: each department's share (2·2·2·1·1), deduped
  // across departments, backfilled from the buckets until it holds 8.
  const usedIds = new Set<string>()
  const all: LandingProduct[] = []
  const take = (list: LandingProduct[], n: number) => {
    for (const p of list) {
      if (n <= 0 || all.length >= 8) break
      if (usedIds.has(p.id)) continue
      usedIds.add(p.id)
      all.push(p)
      n--
    }
  }
  for (const { label, per } of ANIMAL_TARGETS) take(buckets[label], per)
  if (all.length < 8) {
    for (const { label } of ANIMAL_TARGETS) take(buckets[label], 8)
  }
  buckets.All = all

  if (buckets.All.length === 0 && readFailed) {
    // Every department's read failed — this is NOT a genuinely empty
    // catalog. Throw so the shared data cache parks nothing and keeps
    // serving its last-good entry (and getLandingProducts falls back to
    // its in-process last-good snapshot).
    throw new Error("[landing] catalog read failed — refusing to cache or serve an empty grid")
  }
  return buckets
}
