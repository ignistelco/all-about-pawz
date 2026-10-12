import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { Sparkle } from "lucide-react"
import { loadPdpData } from "@/lib/shop/pdp"
import type { PdpData } from "@/lib/shop/taxonomy-db"
import { cleanText } from "@/lib/shop/clean-text"
import { SITE_URL } from "@/lib/site-url"
import { PdpExperience, PdpInfoTabs } from "@/components/site/islands/pdp-experience"
import { PdpRailSection, PawzslyPicksHeading } from "@/components/site/islands/pdp-recs"
import { PdpStars, ReviewForm, type BuyBoxProduct } from "@/components/site/islands/product-detail"

// ---------------------------------------------------------------------------
// Product detail — /products/[slug]
//
// Modern Apple-style PDP (rebuilt Oct 2026):
//   TOP    buy box LEFT (40%) · gallery RIGHT (55%) · Pawzsly red tab edge
//   BELOW  AI highlights · details tabs · Customers Also Bought ·
//          Pawzsly Recommends · reviews
//
// Recommendation rails use the EXISTING analytics-driven merch logic
// (alsoBought / mayLike / bestSellersForPet from loadPdpData). Algolia is
// the search bar only — nothing on this page queries Algolia.
//
// Data: loadPdpData() ONLY — cached 5min, pool-budgeted. Never imports
// listCatalogProducts / getNavTree (those exhausted the Supabase session
// pooler once already).
//
// Palette: black #0A0A0A CTAs · red #E53935 (sale / urgency / AI) · white.
// ---------------------------------------------------------------------------

type Params = { params: Promise<{ slug: string }> }

// ISR: Build ZERO product pages. 18k pages × queries = throttled Supabase.
// Render on-demand on first request, cache for 1 hour.
export async function generateStaticParams() {
  return []
}
export const dynamicParams = true
export const revalidate = 3600

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const product = await loadPdpData(slug)
  if (!product) return { title: "Product — All About Pawz Shop" }
  return {
    title: `${product.name} — All About Pawz Shop`,
    description: cleanText(product.shortDescription) || cleanText(product.description?.slice(0, 160)) || product.name,
    alternates: { canonical: `${SITE_URL}/products/${slug}` },
  }
}

// ------------------------------ helpers ------------------------------------

const fmt = (cents: number): string =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })

const hasText = (v: string | null | undefined): v is string =>
  typeof v === "string" && v.trim().length > 0

function fmtDate(iso: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}

/** 3 honest highlight bullets derived from the product's own published copy. */
function aiHighlights(product: PdpData): string[] {
  const out: string[] = []
  const push = (s: string) => {
    const t = s.trim()
    if (t.length > 12 && t.length < 160 && !out.includes(t) && out.length < 3) out.push(t)
  }
  if (hasText(product.specifications)) {
    for (const row of cleanText(product.specifications).split("·")) push(row)
  }
  for (const q of product.qa) {
    if (out.length >= 3) break
    push(cleanText(q.answer).split(/(?<=\.)\s+/)[0] ?? "")
  }
  if (out.length < 3 && hasText(product.shortDescription)) {
    for (const s of cleanText(product.shortDescription).split(/(?<=\.)\s+/)) {
      if (out.length >= 3) break
      push(s)
    }
  }
  return out.slice(0, 3)
}

// ------------------------------ the page ------------------------------------

export default async function ProductPage({ params }: Params) {
  const { slug } = await params
  const product = await loadPdpData(slug)
  if (!product) notFound()

  const buyBoxProduct: BuyBoxProduct = {
    id: product.id,
    slug: product.slug,
    name: product.name,
    brand: product.brand,
    price: product.priceCents != null ? fmt(product.priceCents) : "",
    priceCents: product.priceCents,
    compareAtPriceCents: product.compareAtPriceCents,
    isOnSale: product.isOnSale,
    isNew: product.isNew,
    isBestseller: product.isBestseller,
    inStock: product.inStock,
    stockQuantity: product.stockQuantity,
    ratingAvg: product.ratingAvg,
    ratingCount: product.ratingCount,
    image: product.media[0]?.url ?? null,
    alt: product.media[0]?.alt ?? null,
    breadcrumb: product.breadcrumb,
    ownVariants: product.ownVariants,
    reship: product.reship,
  }

  const highlights = aiHighlights(product)
  const picks = (product.mayLike && product.mayLike.length > 0 ? product.mayLike : product.bestSellersForPet).slice(0, 6)

  // Reviews histogram from loaded reviews (honest subset when paginated).
  const histogram = [5, 4, 3, 2, 1].map(
    (star) => ({ star, count: product.reviews.filter((r) => Math.round(r.rating) === star).length }),
  )
  const histMax = Math.max(1, ...histogram.map((h) => h.count))

  // ---- Structured data ----
  const canonicalUrl = `${SITE_URL}/products/${slug}`
  const firstImage = product.media[0]?.url
  const productImage = firstImage
    ? firstImage.startsWith("/")
      ? `${SITE_URL}${firstImage}`
      : firstImage
    : undefined
  const productJsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: cleanText(product.shortDescription) || cleanText(product.description) || product.name,
    url: canonicalUrl,
    sku: product.id,
  }
  if (productImage) productJsonLd.image = productImage
  if (product.brand) productJsonLd.brand = { "@type": "Brand", name: product.brand }
  if (product.priceCents != null) {
    productJsonLd.offers = {
      "@type": "Offer",
      price: product.priceCents / 100,
      priceCurrency: "USD",
      availability: product.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      url: canonicalUrl,
    }
  }
  if (product.ratingCount > 0 && product.ratingAvg != null) {
    productJsonLd.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: product.ratingAvg,
      reviewCount: product.ratingCount,
    }
  }
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      ...product.breadcrumb.map((b, i) => ({
        "@type": "ListItem",
        position: i + 2,
        name: b.name,
        item: b.path.startsWith("/") ? `${SITE_URL}${b.path}` : b.path,
      })),
      {
        "@type": "ListItem",
        position: product.breadcrumb.length + 2,
        name: product.name,
        item: canonicalUrl,
      },
    ],
  }

  return (
    <>
      {/* Above the fold — buy box LEFT, gallery RIGHT (Apple pattern) */}
      <div className="bg-white px-4 pb-4 pt-6 sm:px-6 lg:px-10 lg:pt-10">
        <div className="mx-auto max-w-7xl">
          <PdpExperience
            product={{ ...buyBoxProduct, media: product.media.slice(0, 8) }}
            recommendations={[...product.alsoBought, ...picks].slice(0, 3)}
          />
        </div>
      </div>

      {/* AI Highlights */}
      {highlights.length > 0 && (
        <section className="bg-white px-4 py-10 sm:px-6 lg:px-10 lg:py-14">
          <div className="mx-auto max-w-7xl">
            <div className="max-w-3xl rounded-2xl border border-neutral-200 bg-white p-6 lg:p-8">
              <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#E53935]">
                <Sparkle size={14} aria-hidden /> Highlights
              </p>
              <ul className="mt-4 space-y-3">
                {highlights.map((h) => (
                  <li key={h} className="flex items-start gap-3 text-[15px] leading-relaxed text-neutral-800">
                    <Sparkle size={15} aria-hidden className="mt-1 shrink-0 text-[#E53935]" />
                    {h}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Details tabs */}
      <PdpInfoTabs
        tabs={[
          hasText(product.description)
            ? {
                id: "description",
                label: "Description",
                content: (
                  <div className="max-w-3xl space-y-4 text-[15px] leading-[1.85] text-neutral-700">
                    <p className="whitespace-pre-line">{cleanText(product.description)}</p>
                  </div>
                ),
              }
            : null,
          hasText(product.ingredients)
            ? {
                id: "ingredients",
                label: "Ingredients",
                content: (
                  <div className="max-w-3xl space-y-4 text-[15px] leading-[1.85] text-neutral-700">
                    <p className="whitespace-pre-line">{cleanText(product.ingredients)}</p>
                  </div>
                ),
              }
            : null,
          hasText(product.directions)
            ? {
                id: "feeding",
                label: "Feeding Guide",
                content: (
                  <div className="max-w-3xl space-y-4 text-[15px] leading-[1.85] text-neutral-700">
                    <p className="whitespace-pre-line">{cleanText(product.directions)}</p>
                  </div>
                ),
              }
            : null,
          {
            id: "shipping",
            label: "Shipping & Returns",
            content: (
              <div className="max-w-3xl space-y-4 text-[15px] leading-[1.85] text-neutral-700">
                <p>
                  <strong className="text-neutral-900">Fast, free delivery.</strong> Orders ship from our
                  Memphis, TN shop and arrive in 1–3 days. Free shipping on qualifying orders.
                </p>
                <p>
                  <strong className="text-neutral-900">Pickup available.</strong> Order online and pick up
                  at 699 Waring Rd, Memphis, TN — ready in about 2 hours during store hours.
                </p>
                <p>
                  <strong className="text-neutral-900">365-day returns.</strong> If it&apos;s not right
                  for your pet, return it within a year for a full refund. No hassle, no fine print.
                </p>
              </div>
            ),
          },
        ].filter((t): t is NonNullable<typeof t> => t !== null)}
      />

      {/* Customers Also Bought — analytics co-bought rail */}
      <PdpRailSection
        eyebrow="Complete the routine"
        title="Customers Also Bought"
        items={product.alsoBought}
        tone="muted"
      />

      {/* Pawzsly Recommends — analytics picks, AI Pick badges */}
      <PdpRailSection
        eyebrow="Pawzsly AI"
        title={<PawzslyPicksHeading petKind={product.petKind} />}
        items={picks}
        aiPick
      />

      {/* Reviews */}
      <section id="reviews" className="scroll-mt-24 bg-white px-4 py-12 sm:px-6 lg:px-10 lg:py-16">
        <div className="mx-auto max-w-7xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-neutral-400">
            What pet parents say
          </p>
          <h2 className="mt-2 text-[24px] font-bold tracking-[-0.01em] text-neutral-900 lg:text-[28px]">
            Reviews
          </h2>

          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
            <div className="flex items-center gap-4">
              <span className="text-[48px] font-bold leading-none tracking-[-0.02em] text-neutral-900">
                {product.ratingAvg != null ? product.ratingAvg.toFixed(1) : "—"}
              </span>
              <div>
                <PdpStars value={product.ratingAvg ?? 0} size={18} />
                <p className="mt-1 text-[13.5px] text-neutral-500">
                  {product.ratingCount > 0
                    ? `${product.ratingCount} ${product.ratingCount === 1 ? "review" : "reviews"}`
                    : "No reviews yet"}
                </p>
              </div>
            </div>
            {product.reviews.length > 0 && (
              <div className="min-w-[220px] flex-1 sm:max-w-[320px]" aria-label="Rating distribution">
                {histogram.map((h) => (
                  <div key={h.star} className="flex items-center gap-2.5 py-[3px] text-[12px] text-neutral-500">
                    <span className="w-7 shrink-0 font-semibold">{h.star}★</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100">
                      <div
                        className="h-full rounded-full bg-[#E53935]"
                        style={{ width: `${Math.round((h.count / histMax) * 100)}%` }}
                      />
                    </div>
                    <span className="w-6 shrink-0 text-right">{h.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {product.reviews.length > 0 ? (
            <ul className="mt-8 divide-y divide-neutral-200 border-y border-neutral-200">
              {product.reviews.map((r) => (
                <li key={r.id} className="py-6">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <PdpStars value={r.rating} size={14} />
                    {hasText(r.title) && (
                      <h3 className="text-[15px] font-bold text-neutral-900">{r.title}</h3>
                    )}
                  </div>
                  {hasText(r.body) && (
                    <p className="mt-2 max-w-3xl text-[14.5px] leading-[1.8] text-neutral-700">{r.body}</p>
                  )}
                  <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-neutral-500">
                    <span className="font-bold text-neutral-800">{r.author}</span>
                    {r.verified && (
                      <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-neutral-600">
                        Verified buyer
                      </span>
                    )}
                    {r.createdAt && <span>{fmtDate(r.createdAt)}</span>}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-8 rounded-2xl border border-neutral-200 bg-neutral-50 p-8 text-center text-[14.5px] text-neutral-500">
              No reviews yet — be the first to share how it worked for your pet.
            </p>
          )}

          <div className="mt-8">
            <ReviewForm productId={product.id} />
          </div>
        </div>
      </section>

      {/* Structured data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
    </>
  )
}
