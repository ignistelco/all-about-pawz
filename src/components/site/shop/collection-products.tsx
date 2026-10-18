import Link from "next/link"
import { ProductCard } from "@/components/site/shop/product-card"
import { getCollectionProducts, type CollectionRule } from "@/lib/shop/collection-products"

// ---------------------------------------------------------------------------
// CollectionProducts — a real product grid for a themed collection page,
// driven by a mechanical catalog rule (see lib/shop/collection-products).
// Renders the products the rule actually returns; when the rule returns
// none, it renders an honest refresh note instead of filler cards.
// With `hideWhenEmpty`, an empty rule renders nothing at all (used for the
// unmapped-products section on the Picks page, which exists only while
// unmapped stock exists).
// ---------------------------------------------------------------------------

export async function CollectionProducts({
  rule,
  heading,
  blurb,
  emptyText = "This collection is being refreshed — check back shortly.",
  hideWhenEmpty = false,
  limit = 48,
}: {
  rule: CollectionRule
  heading?: string
  blurb?: string
  emptyText?: string
  hideWhenEmpty?: boolean
  limit?: number
}) {
  const products = await getCollectionProducts(rule, limit)
  if (products.length === 0 && hideWhenEmpty) return null

  const cards = products.map((f) => ({
    id: f.id,
    name: f.name,
    slug: f.slug,
    price: f.priceCents != null ? `$${(f.priceCents / 100).toFixed(2)}` : "—",
    image: f.image,
    alt: f.brand ? `${f.brand} — ${f.name}` : f.name,
    badge: f.isBestseller ? "BESTSELLER" : null,
    category: f.brand,
    shortDescription: f.shortDescription,
    isOnSale: f.isOnSale,
    isNew: f.isNew,
    isBestseller: f.isBestseller,
    compareAtPriceCents: f.compareAtPriceCents,
    priceCents: f.priceCents,
    rating: { avg: f.ratingAvg ?? 0, count: f.ratingCount },
    soldBy: f.soldBy,
  }))

  return (
    <section className="bg-white px-6 py-10 lg:px-12 lg:py-14">
      <div className="mx-auto max-w-7xl">
        {heading && <h2 className="text-2xl font-black text-stone-950">{heading}</h2>}
        {blurb && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-700">{blurb}</p>}
        {cards.length > 0 ? (
          <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3 xl:grid-cols-4">
            {cards.map((p, i) => (
              <ProductCard key={p.id} product={p as never} priority={i < 4} />
            ))}
          </div>
        ) : (
          <div className="py-16 text-center">
            <p className="text-[14px] text-stone-600">{emptyText}</p>
            <Link
              href="/shop"
              className="mt-6 inline-flex min-h-11 items-center bg-stone-950 px-5 text-sm font-bold text-white transition-colors hover:bg-stone-800"
            >
              Browse the shop
            </Link>
          </div>
        )}
      </div>
    </section>
  )
}
