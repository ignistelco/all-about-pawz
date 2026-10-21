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

export async function getLandingProducts(): Promise<LandingProduct[]> {
  // SHARED Next data cache, 10 min (owner directive 2026-10-21): the
  // landing grid's catalog picks are computed once for the whole fleet.
  return getLandingProductsShared()
}

const getLandingProductsShared = unstable_cache(
  async () => getLandingProductsFresh(),
  ["landing-products-v1"],
  { revalidate: 600, tags: ["catalog", "landing"] },
)

async function getLandingProductsFresh(): Promise<LandingProduct[]> {
  try {
    // Warm the tree first (resolveTaxPath needs it; both share one cache).
    await getTaxonomyTree().catch(() => [] as Awaited<ReturnType<typeof getTaxonomyTree>>)

    const perAnimal = await Promise.all(
      ANIMAL_TARGETS.map(async ({ slug, label, per }) => {
        const resolved = await resolveTaxPath([slug]).catch(() => null)
        const nodeIds = resolved?.nodeIds ?? []
        if (nodeIds.length === 0) return []
        const res = await queryEnterpriseTaxProducts({
          nodeIds,
          sort: "best-selling",
          perPage: Math.max(per, 4),
        }).catch(() => null)
        const items = (res?.items ?? [])
          .filter((p) => p.image && p.priceCents > 0)
          .slice(0, per)
        // REAL seller attribution + REAL multi-image media — house shop
        // (ALL About Pawz) today, each seller's own designation the moment
        // they onboard.
        const [soldByMap, mediaMap] = await Promise.all([
          loadSoldByForItems(items.map((p) => p.id)).catch(
            () => new Map<string, ReturnType<typeof soldByAttribution>>(),
          ),
          loadMediaForItems(items.map((p) => p.id)).catch(
            () => new Map<string, { url: string; alt: string | null }[]>(),
          ),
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
      })
    )

    return perAnimal.flat().slice(0, 8)
  } catch {
    // The home page must never fail because the catalog is slow — the
    // grid renders its empty state and the marketplace CTA stays.
    return []
  }
}
