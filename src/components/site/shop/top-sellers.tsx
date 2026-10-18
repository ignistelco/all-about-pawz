import { queryEnterpriseTaxProducts } from "@/lib/enterprise/catalog"
import { ProductCard } from "./product-card"
import { displayBrand } from "@/lib/shop/supplier-blocklist"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"

const money = (c: number) => `$${(c / 100).toFixed(2)}`

/** Top sellers for a scope: best-seller flagged / behavior-ranked items first, one row of cards. */
export async function TopSellers({ nodeIds, title, limit = 6 }: { nodeIds: string[]; title: string; limit?: number }) {
  if (nodeIds.length === 0) return null
  const res = await queryEnterpriseTaxProducts({ nodeIds, sort: "best-selling", perPage: limit }).catch(() => null)
  const items = (res?.items ?? []).filter((p) => p.image && p.priceCents > 0).slice(0, limit)
  if (items.length === 0) return null
  const soldByMap = await loadSoldByForItems(items.map((p) => p.id))
  return (
    <section className="px-4 py-8 lg:px-12">
      <div className="mx-auto max-w-7xl">
        <h2 className="font-display text-[22px] font-bold text-[#0A0A0A] lg:text-[26px]">{title}</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {items.map((p, i) => (
            <ProductCard
              key={p.id}
              priority={i < 3}
              product={{
                id: p.id,
                name: p.name,
                slug: p.slug,
                price: money(p.priceCents),
                priceCents: p.priceCents,
                basePriceCents: p.priceCents,
                compareAtPriceCents: p.compareAtPriceCents,
                image: p.image,
                alt: p.name,
                category: displayBrand(p.brand),
                shortDescription: p.shortDescription,
                isOnSale: p.isOnSale,
                isNew: p.isNew,
                isBestseller: p.isBestseller,
                ratingAvg: p.ratingAvg,
                ratingCount: p.ratingCount,
                soldBy: soldByMap.get(p.id) ?? soldByAttribution([]),
              }}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
