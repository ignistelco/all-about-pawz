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
      // SLICE 6 parallelism — orchestration only (no reader internals
      // touched). Previously the chain ran strictly serially: dims
      // query → pick winners → sold-by query, so the hero paid both
      // query latencies end to end. The sold-by lookup needs only the
      // candidate ids, not the dims verdict, so it launches NOW for
      // the top candidates in parallel with the dims query, and the
      // single await below collects both. The prefetch covers the
      // first 12 ranked items — far past the 3 winners in the common
      // case (a winner past 12 would need many sharpness/brand-dupe
      // failures first); any winner outside the prefetch set is
      // fetched afterwards (one extra query, same as the old serial
      // path — never a correctness loss, only a missed saving).
      // loadSoldByForItems never rejects (failures → empty map), so
      // Promise.all here rejects only if readDims does — the same
      // failure surface as before.
      const SOLD_BY_PREFETCH = 12
      const prefetchIds = ranked.slice(0, SOLD_BY_PREFETCH).map((p) => p.id)
      const soldByPrefetch = loadSoldByForItems(prefetchIds)
      const [dims, soldByPrefetchMap] = await Promise.all([
        readDims(ranked.map((p) => p.image as string)),
        soldByPrefetch,
      ])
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
      // Winners outside the prefetch set get one follow-up lookup.
      // (Tracked by id, not by map presence: a prefetched winner with
      // no seller rows legitimately has no map entry and needs no
      // second query.)
      const soldByMap = new Map(soldByPrefetchMap)
      const prefetched = new Set(prefetchIds)
      const missing = chosenItems.filter((p) => !prefetched.has(p.id))
      if (missing.length > 0) {
        const extra = await loadSoldByForItems(missing.map((p) => p.id))
        for (const [k, v] of extra) soldByMap.set(k, v)
      }
      product.forEach((slide, idx) => {
        slide.soldByName = (soldByMap.get(chosenItems[idx].id) ?? soldByAttribution([])).name
      })
    }
  }
  return <ShopHeroView slides={[...product, ...HOUSE_SLIDES]} tiles={TILES} label={heading} />
}
