import { queryEnterpriseTaxProducts } from "@/lib/enterprise/catalog"
import { DealsSlider, type DealSlide } from "./deals-slider"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"

/** 3–4 slides for a category scope: on-sale and best-seller items first, then the rest, one per brand. */
export async function FeaturedDeals({ nodeIds, heading }: { nodeIds: string[]; heading: string }) {
  if (nodeIds.length === 0) return null
  const res = await queryEnterpriseTaxProducts({ nodeIds, perPage: 48 }).catch(() => null)
  if (!res) return null
  const ranked = [...res.items].filter((p) => p.image && p.priceCents > 0).sort(
    (a, b) => Number(b.isOnSale) - Number(a.isOnSale) || Number(b.isBestseller) - Number(a.isBestseller),
  )
  const seen = new Set<string>()
  const chosen: typeof ranked = []
  for (const p of ranked) {
    const key = p.brand || p.slug
    if (seen.has(key)) continue
    seen.add(key)
    chosen.push(p)
    if (chosen.length === 4) break
  }
  const soldByMap = await loadSoldByForItems(chosen.map((p) => p.id))
  const slides: DealSlide[] = chosen.map((p) => ({
    slug: p.slug,
    name: p.name,
    brand: p.brand,
    image: p.image as string,
    priceCents: p.priceCents,
    compareAtCents: p.isOnSale ? p.compareAtPriceCents : null,
    soldByName: (soldByMap.get(p.id) ?? soldByAttribution([])).name,
  }))
  return <DealsSlider slides={slides} heading={heading} />
}
