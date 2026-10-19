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
import { queryEnterpriseTaxProducts } from "@/lib/enterprise/catalog"
import { displayBrand, isSupplierName } from "@/lib/shop/supplier-blocklist"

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
  alt: string
  badge: string | null
  ratingAvg: number | null
  ratingCount: number
  description: string | null
  inStock: boolean
}

const ANIMAL_TARGETS: { slug: string; label: LandingProduct["animal"]; per: number }[] = [
  { slug: "dog", label: "Dog", per: 2 },
  { slug: "cat", label: "Cat", per: 2 },
  { slug: "bird", label: "Bird", per: 2 },
  { slug: "reptile", label: "Reptiles", per: 1 },
  { slug: "small-pet", label: "Small Animal", per: 2 },
]

function badgeFor(p: { isOnSale: boolean; isBestseller: boolean; isNew: boolean }): string | null {
  if (p.isOnSale) return "Sale"
  if (p.isBestseller) return "Bestseller"
  if (p.isNew) return "New"
  return null
}

export async function getLandingProducts(): Promise<LandingProduct[]> {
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
        return items.map((p) => {
          const brand = p.brand ? displayBrand(p.brand) : null
          const cleanBrand = brand && !isSupplierName(brand) ? brand : null
          return {
            id: p.id,
            slug: p.slug,
            name: p.name,
            kind: cleanBrand ? `${label} · ${cleanBrand}` : label,
            animal: label,
            priceCents: p.priceCents,
            compareAtPriceCents: p.compareAtPriceCents,
            image: p.image,
            alt: p.name,
            badge: badgeFor(p),
            ratingAvg: p.ratingAvg,
            ratingCount: p.ratingCount,
            description: p.shortDescription,
            inStock: p.inStock,
          } satisfies LandingProduct
        })
      })
    )

    return perAnimal.flat().slice(0, 9)
  } catch {
    // The home page must never fail because the catalog is slow — the
    // grid renders its empty state and the marketplace CTA stays.
    return []
  }
}
