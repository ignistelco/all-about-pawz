import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { Bone, Leaf, Prohibit, Barbell, PawPrint } from "@phosphor-icons/react"
import { loadPdpData } from "@/lib/shop/pdp"
import type { PdpData } from "@/lib/shop/taxonomy-db"
import { cleanText } from "@/lib/shop/clean-text"
import { SITE_URL } from "@/lib/site-url"
import { PdpExperience, PdpInfoTabs } from "@/components/site/islands/pdp-experience"
import { PdpRailSection, FbtSection } from "@/components/site/islands/pdp-recs"
import { PdpReviews } from "@/components/site/islands/pdp-reviews"
import { type BuyBoxProduct } from "@/components/site/islands/product-detail"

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

/** Honest highlight bullets derived from the product's own published copy. */
function aiHighlights(product: PdpData): string[] {
  const out: string[] = []
  const push = (s: string) => {
    const t = s.trim()
    if (t.length > 12 && t.length < 160 && !out.includes(t) && out.length < 4) out.push(t)
  }
  if (hasText(product.specifications)) {
    for (const row of cleanText(product.specifications).split("·")) push(row)
  }
  for (const q of product.qa) {
    if (out.length >= 4) break
    push(cleanText(q.answer).split(/(?<=\.)\s+/)[0] ?? "")
  }
  if (out.length < 4 && hasText(product.shortDescription)) {
    for (const s of cleanText(product.shortDescription).split(/(?<=\.)\s+/)) {
      if (out.length >= 4) break
      push(s)
    }
  }
  return out.slice(0, 4)
}

/** Split a highlight sentence into a short title + body for the love-it card. */
function splitHighlight(h: string): { title: string; body: string } {
  const t = h.trim()
  // Prefer an explicit "Title: body" or "Title — body" split.
  const m = t.match(/^(.{4,48}?)\s*[:—–]\s*(.+)$/)
  if (m) return { title: m[1].trim(), body: m[2].trim() }
  // Else: first sentence as title when short, remainder as body.
  const dot = t.indexOf(". ")
  if (dot > 4 && dot <= 48) return { title: t.slice(0, dot).trim(), body: t.slice(dot + 1).trim() }
  if (t.length <= 48) return { title: t, body: "" }
  const cut = t.lastIndexOf(" ", 44)
  return { title: t.slice(0, cut > 0 ? cut : 44).trim(), body: t.slice(cut > 0 ? cut : 44).trim() }
}

const LOVE_ICONS = [Leaf, Barbell, Prohibit, Bone]

function WhyPetParentsLoveIt({ highlights }: { highlights: string[] }) {
  const items = highlights.slice(0, 4).map(splitHighlight)
  if (items.length === 0) return null
  return (
    <section className="bg-white px-4 pt-2 sm:px-6 lg:px-10" aria-label="Why pet parents love it">
      <div className="mx-auto max-w-7xl">
        <div className="rounded-2xl bg-[#FDF8F1] px-6 py-6 lg:px-8">
          <h2 className="text-[17px] font-bold text-neutral-900">Why pet parents love it</h2>
          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((it, i) => {
              const Icon = LOVE_ICONS[i % LOVE_ICONS.length]
              return (
                <div key={it.title} className="flex gap-3">
                  <Icon size={26} weight="regular" className="mt-0.5 shrink-0 text-neutral-900" aria-hidden />
                  <div>
                    <p className="text-[13.5px] font-bold text-neutral-900">{it.title}</p>
                    {it.body && <p className="mt-1 text-[12.5px] leading-relaxed text-neutral-500">{it.body}</p>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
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
    shortDescription: product.shortDescription ?? null,
    breadcrumb: product.breadcrumb,
    ownVariants: product.ownVariants,
    reship: product.reship,
  }

  const highlights = aiHighlights(product)
  const picks = (product.mayLike && product.mayLike.length > 0 ? product.mayLike : product.bestSellersForPet).slice(0, 6)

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
      {/* Above the fold — buy box LEFT, gallery RIGHT */}
      <div className="bg-white px-4 pb-4 pt-5 sm:px-6 lg:px-10 lg:pt-7">
        <div className="mx-auto max-w-7xl">
          {product.breadcrumb.length > 0 && (
            <nav aria-label="Breadcrumb" className="mb-4">
              <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-neutral-400">
                <li>
                  <a href="/" className="hover:text-neutral-900 hover:underline">
                    Home
                  </a>
                </li>
                {product.breadcrumb.slice(0, 4).map((b) => (
                  <li key={b.path} className="flex items-center gap-1.5">
                    <span aria-hidden>›</span>
                    <a href={b.path} className="hover:text-neutral-900 hover:underline">
                      {b.name}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          <PdpExperience
            product={{ ...buyBoxProduct, media: product.media.slice(0, 8) }}
            recommendations={[...product.alsoBought, ...picks].slice(0, 3)}
          />
        </div>
      </div>

      {/* Why pet parents love it */}
      <WhyPetParentsLoveIt highlights={highlights} />

      {/* Details tabs */}
      <PdpInfoTabs
        tabs={[
          hasText(product.description)
            ? {
                id: "details",
                label: "Details",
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

      {/* Frequently Bought Together */}
      <FbtSection items={product.frequentlyBoughtTogether} />

      {/* Customers Also Bought — analytics co-bought rail */}
      <PdpRailSection
        eyebrow="Complete the routine"
        title="Customers Also Bought"
        items={product.alsoBought}
        tone="muted"
      />

      {/* Pawz Recommends — analytics picks, AI Pick badges */}
      <PdpRailSection
        eyebrow="Pawz AI"
        title={
          <span className="flex items-center gap-2">
            <PawPrint size={22} weight="fill" className="text-[#E53935]" aria-hidden />
            Pawz Recommends
          </span>
        }
        subtitle="Complete the routine"
        items={picks}
        aiPick
        seeAllHref="/shop"
      />

      {/* Reviews */}
      <PdpReviews
        productId={product.id}
        ratingAvg={product.ratingAvg}
        ratingCount={product.ratingCount}
        reviews={product.reviews}
      />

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
