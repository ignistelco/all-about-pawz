import Link from "next/link"
import { ChevronRight, Search } from "lucide-react"
import { searchEnterpriseProducts } from "@/lib/enterprise/catalog"
import { ProductCard } from "./product-card"
import { displayBrand } from "@/lib/shop/supplier-blocklist"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ""

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

export async function SearchResults({ searchParams }: { searchParams: SP }) {
  const q = one(searchParams.q).trim()
  const brands = [one(searchParams.brand)].filter(Boolean)
  const sort = one(searchParams.sort)
  const minP = Number(one(searchParams.min)) || undefined
  const maxP = Number(one(searchParams.max)) || undefined
  const page = Math.max(1, Number(one(searchParams.page)) || 1)

  const res = await searchEnterpriseProducts({
    q,
    page,
    perPage: 24,
    sort,
    brands,
    minPrice: minP,
    maxPrice: maxP,
  })
  const soldByMap = await loadSoldByForItems(res.items.map((p) => p.id))

  const href = (over: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams()
    const base: Record<string, string | undefined> = {
      q,
      brand: brands[0],
      sort: sort || undefined,
      min: minP ? String(minP) : undefined,
      max: maxP ? String(maxP) : undefined,
    }
    for (const [k, v] of Object.entries({ ...base, ...over })) if (v !== undefined && v !== "") p.set(k, String(v))
    return `/shop?${p.toString()}`
  }

  const filtered = brands.length > 0 || minP || maxP

  return (
    <section className="px-6 py-8 lg:px-12">
      <div className="mx-auto max-w-7xl">
        <nav className="mb-4 flex flex-wrap items-center gap-2 text-[12px] text-ink-soft" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-black">Home</Link>
          <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
          <Link href="/shop" className="hover:text-black">Shop</Link>
          <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
          <span className="text-ink">Search{q ? `: “${q}”` : ""}</span>
        </nav>
        <h1 className="font-display text-[26px] font-bold text-[#0A0A0A] lg:text-[32px]">
          {res.total > 0
            ? `${res.total}${res.total >= 240 ? "+" : ""} result${res.total === 1 ? "" : "s"} for “${q}”`
            : `Search results for “${q}”`}
        </h1>

        <div className="mt-6 grid gap-8 lg:grid-cols-[240px_1fr]">
          <aside className="space-y-6 text-[14px]">
            <form action="/shop" method="get" className="space-y-3">
              <input type="hidden" name="q" value={q} />
              {sort && <input type="hidden" name="sort" value={sort} />}
              {brands[0] && <input type="hidden" name="brand" value={brands[0]} />}
              <p className="font-bold uppercase tracking-[0.1em] text-[#0A0A0A]">Price</p>
              <div className="flex items-center gap-2">
                <input name="min" type="number" min={0} defaultValue={minP} placeholder="Min" className="w-full border border-neutral-300 px-2 py-2" />
                <span>–</span>
                <input name="max" type="number" min={0} defaultValue={maxP} placeholder="Max" className="w-full border border-neutral-300 px-2 py-2" />
              </div>
              <button className="w-full border border-border bg-white px-3 py-2 text-[12px] font-bold uppercase tracking-[0.1em] text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">Apply</button>
            </form>

            {(res.brands.length > 0 || brands[0]) && (
              <div>
                <p className="mb-2 font-bold uppercase tracking-[0.1em] text-[#0A0A0A]">Brand</p>
                <ul className="space-y-1.5">
                  {brands[0] && (
                    <li>
                      <Link href={href({ brand: undefined, page: undefined })} className="font-semibold text-orange-700 underline">
                        Clear brand: {brands[0]}
                      </Link>
                    </li>
                  )}
                  {res.brands.slice(0, 20).map((b) => (
                    <li key={b.name}>
                      <Link
                        href={href({ brand: b.name, page: undefined })}
                        className={`hover:underline ${brands[0] === b.name ? "font-bold text-[#0A0A0A]" : "text-neutral-800"}`}
                      >
                        {b.name} <span className="text-neutral-500">({b.count})</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <p className="mb-2 font-bold uppercase tracking-[0.1em] text-[#0A0A0A]">Sort</p>
              <ul className="space-y-1.5">
                {[
                  ["", "Best match"],
                  ["price-asc", `Price: low to high`],
                  ["price-desc", `Price: high to low`],
                ].map(([v, label]) => (
                  <li key={v}>
                    <Link href={href({ sort: v || undefined, page: undefined })} className={`hover:underline ${sort === v ? "font-bold text-[#0A0A0A]" : "text-neutral-800"}`}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </aside>

          <div>
            {res.items.length === 0 ? (
              <div className="border border-neutral-200 bg-neutral-50 px-6 py-12 text-center">
                <Search className="mx-auto h-8 w-8 text-neutral-400" aria-hidden="true" />
                <p className="mt-3 text-[18px] font-bold text-[#0A0A0A]">No matches{filtered ? " with those filters" : ""}</p>
                <p className="mt-1 text-[14px] text-neutral-600">
                  {filtered ? "Try removing a filter, or " : "Check the spelling, try a broader term, or "}
                  <Link href="/shop" className="font-semibold underline">browse all departments</Link>.
                </p>
                {filtered && (
                  <Link href={href({ brand: undefined, min: undefined, max: undefined, page: undefined })} className="mt-4 inline-block text-[13px] font-bold underline">
                    Clear filters
                  </Link>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                  {res.items.map((p) => (
                    <ProductCard
                      key={p.id}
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
                {res.pages > 1 && (
                  <nav className="mt-8 flex items-center justify-center gap-3 text-[14px]" aria-label="Pagination">
                    {res.page > 1 && <Link href={href({ page: res.page - 1 })} className="border border-neutral-300 px-4 py-2 font-semibold">← Previous</Link>}
                    <span className="text-neutral-600">Page {res.page} of {res.pages}</span>
                    {res.page < res.pages && <Link href={href({ page: res.page + 1 })} className="border border-neutral-300 px-4 py-2 font-semibold">Next →</Link>}
                  </nav>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
