import { queryEnterpriseTaxProducts } from "@/lib/enterprise/catalog"
import { readDims, isSharp } from "@/lib/shop/image-quality"
import { ShopHeroView, type HeroSlide, type HeroTile } from "./shop-hero-view"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"

const usd = (c: number) => `$${(c / 100).toFixed(2)}`

const HOUSE_SLIDES: HeroSlide[] = [
  {
    key: "club",
    image: "/images/golden_portrait.jpg",
    fit: "cover",
    eyebrow: "Free Shipping Club",
    title: "Free shipping on food, treats & essentials",
    sub: "Join the club and your reship orders ship free, every time.",
    cta: { label: "See the club", href: "/free-shipping" },
  },
  {
    key: "gift",
    image: "/images/orange_cat.jpg",
    fit: "cover",
    eyebrow: "Gift cards",
    title: "The easiest gift for any pet parent",
    sub: "Send a gift card by email in seconds. Good in the shop and at the salon.",
    cta: { label: "Send a gift card", href: "/gift-cards" },
  },
]

const TILES: HeroTile[] = [
  { key: "groom", image: "/images/hero_grooming_dog_1791411047518.jpg", title: "Book a groom", body: "Same-week appointments at our Memphis salon.", cta: "Book now", href: "/book/appointment" },
  { key: "vet", image: "/images/vet_cat_checkup.jpg", title: "Talk to a vet", body: "Describe what's going on and a partner vet follows up.", cta: "Get started", href: "/book/vet" },
]

/**
 * Hero for shop pages: a rotating promo slider with two stacked tiles beside it.
 * Slides are house promos plus, when a category scope is given, up to 3 popular
 * products whose photo is large enough to render sharp (small supplier
 * thumbnails are skipped instead of stretched).
 */
export async function ShopHero({ nodeIds = [], heading }: { nodeIds?: string[]; heading: string }) {
  const product: HeroSlide[] = []
  const chosenItems: { id: string }[] = []
  if (nodeIds.length > 0) {
    const res = await queryEnterpriseTaxProducts({ nodeIds, perPage: 48 }).catch(() => null)
    if (res) {
      const ranked = res.items
        .filter((p) => p.image && p.priceCents > 0)
        .sort((a, b) => Number(b.isOnSale) - Number(a.isOnSale) || Number(b.isBestseller) - Number(a.isBestseller))
      const dims = await readDims(ranked.map((p) => p.image as string))
      const seen = new Set<string>()
      for (const p of ranked) {
        const key = p.brand || p.slug
        if (seen.has(key) || !isSharp(dims.get(p.image as string), 600)) continue
        seen.add(key)
        chosenItems.push(p)
        const pct = p.isOnSale && p.compareAtPriceCents ? Math.round((1 - p.priceCents / p.compareAtPriceCents) * 100) : 0
        product.push({
          key: p.slug,
          image: p.image as string,
          fit: "contain",
          eyebrow: pct ? `${pct}% off${p.brand ? ` · ${p.brand}` : ""}` : p.brand || "Popular pick",
          title: p.name,
          price: usd(p.priceCents),
          compare: pct && p.compareAtPriceCents ? usd(p.compareAtPriceCents) : undefined,
          cta: { label: "Shop now", href: `/products/${p.slug}` },
        })
        if (product.length === 3) break
      }
      // Sold-by for the featured products (seller's shop or Pawz Shop).
      const soldByMap = await loadSoldByForItems(chosenItems.map((p) => p.id))
      product.forEach((slide, idx) => {
        slide.soldByName = (soldByMap.get(chosenItems[idx].id) ?? soldByAttribution([])).name
      })
    }
  }
  return <ShopHeroView slides={[...product, ...HOUSE_SLIDES]} tiles={TILES} label={heading} />
}
