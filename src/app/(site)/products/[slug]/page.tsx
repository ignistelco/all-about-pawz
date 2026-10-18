import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { loadPdpData } from "@/lib/shop/pdp"
import { loadProductSellers } from "@/lib/sellers/storefront"
import { buildNavFromTaxonomyDb } from "@/lib/shop/taxonomy-db"
import type { PdpData } from "@/lib/shop/taxonomy-db"
import { cleanText } from "@/lib/shop/clean-text"
import { SITE_URL } from "@/lib/site-url"
import { PdpOwnerDesign } from "@/components/site/islands/pdp-owner-design"
import { PawzslyPanel } from "@/components/site/islands/pawzsly-chat"
import { type BuyBoxProduct } from "@/components/site/islands/product-detail"

// ---------------------------------------------------------------------------
// Product detail — /products/[slug]
//
// Owner's HTML design converted to React (Oct 2026).
// Dense, cohesive, full-bleed. Lucide icons. Sections flow without gaps:
//   buy box + gallery → benefits → tabs → FBT → Pawz Recommends → reviews →
//   Customers Also Bought → You May Also Like → Things for Your Pet.
// ---------------------------------------------------------------------------

type Params = { params: Promise<{ slug: string }> }

// ISR: Build ZERO product pages. 18k pages × queries = throttled Supabase.
// Render on-demand on first request, cache for 1 hour.
export async function generateStaticParams() {
  return []
}
export const dynamicParams = true
export const revalidate = 86400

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

// ------------------------------ the page ------------------------------------

export default async function ProductPage({ params }: Params) {
  const { slug } = await params
  const product = await loadPdpData(slug)
  if (!product) notFound()

  // Seller-attribution door: approved sellers this product belongs to
  // (governed listing or the seller's own catalog item), each linking
  // to their storefront. Empty for the house catalog — the buy box
  // renders "Sold by Pawz Shop" (the platform is the dropshipper).
  // A FAILED read resolves null instead: the buy box renders nothing
  // rather than claim the house sells a product it could not check.
  // A failed read must never break the PDP. Started now and awaited
  // below so it overlaps the pet-category nav build instead of
  // stacking behind it on the cold-render path.
  const sellersPromise = loadProductSellers(product.id).catch((err) => {
    console.error("[pdp] loadProductSellers failed:", err)
    return null
  })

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
    description: product.description ?? null,
    ingredients: product.ingredients ?? null,
    directions: product.directions ?? null,
    specifications: product.specifications ?? null,
    warranty: product.warranty ?? null,
    breadcrumb: product.breadcrumb,
    ownVariants: product.ownVariants,
    reship: product.reship,
    reviews: product.reviews,
  }

  const highlights = aiHighlights(product)
  const picks = (product.mayLike && product.mayLike.length > 0 ? product.mayLike : product.bestSellersForPet).slice(0, 6)

  // ---- Real category chips for "Things for Your Pet" (item 55) ----
  // Derive the pet from the breadcrumb (e.g. "/shop/dog" -> "dog"),
  // then pull that pet's real subcategories from the taxonomy.
  const petCategoriesPromise = (async (): Promise<{ name: string; path: string }[]> => {
    try {
      const petCrumb = product.breadcrumb.find((b) => b.path.match(/^\/shop\/[^/]+$/))
      if (!petCrumb) return []
      const petSlug = petCrumb.path.split("/").pop() || ""
      const nav = await buildNavFromTaxonomyDb()
      const petNode = nav.find((n) => n.key === petSlug || n.path === petCrumb.path)
      if (!petNode?.children) return []
      const withCounts = petNode.children
        .filter((c) => (c.count ?? 0) > 0)
        .slice(0, 8)
        .map((c) => ({ name: c.displayName, path: c.path }))
      // Fallback: if no counts, take the first 8 children anyway
      if (withCounts.length > 0) return withCounts
      return (petNode.children || [])
        .slice(0, 8)
        .map((c) => ({ name: c.displayName, path: c.path }))
    } catch {
      // Honest empty state: component falls back to "Shop All"
      return []
    }
  })()
  const [sellers, petCategories] = await Promise.all([sellersPromise, petCategoriesPromise])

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
      <PdpOwnerDesign
        product={buyBoxProduct}
        sellers={sellers}
        images={product.media.slice(0, 8).map((m) => ({ url: m.url, alt: m.alt }))}
        alsoBought={product.alsoBought || []}
        mayLike={picks}
        petCategories={petCategories}
      />

      <PawzslyPanel
        product={{
          id: product.id,
          name: product.name,
          brand: product.brand || null,
          priceCents: product.priceCents || null,
        }}
        recommendations={picks}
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
