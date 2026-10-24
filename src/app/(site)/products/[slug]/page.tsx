import type { Metadata } from "next"
import { loadPdpData, loadPdpDataResult } from "@/lib/shop/pdp"
import { loadSoldByForItems, loadHouseShopSlug } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"
import { cleanProductTitle } from "@/lib/shop/product-clean"
import { normalizeProductDescription, stripTagResidue } from "@/lib/shop/catalog-text"
import { cleanText } from "@/lib/shop/clean-text"
import { SITE_URL } from "@/lib/site-url"
import { ProductRouteView, type PdpRouteRecord } from "@/components/site/market/ProductRouteView"
import { SearchHome, queryFromSegments } from "@/components/site/shop/search-home"
import { AdSlot } from "@/components/ads/ad-slot"

// ---------------------------------------------------------------------------
// Product detail ROUTE — /products/[slug] (owner directive 2026-10-21:
// "every goddamn product page has a page route… Where are the fucking
// bread crumbs? You didn't build the HTML for the product page to spec").
//
// The EXACT standalone product page (all_about_pawz_standalone_product_page
// .html) as a real route under the global chrome: breadcrumbs → the .pdp
// grid (gallery + media slots + review panel | buy column) → Pawsly Picks →
// personalization band → Questions & conversation → You may also like →
// seller band. Server-rendered (SEO: clean h1, real description, crumbs,
// JSON-LD in the first paint); the interactive buy box rides in the client
// view fed by this record.
//
// ISR: render on-demand on first request, cache for a day,
// edge-served — the database is out of the per-view path. Build ZERO
// product pages, and that now carries fresh evidence, not just the
// 2026-10-21 incident: on 2026-10-22 a bounded experiment (top-200
// by real demand) was tried on this branch and the preview build
// saturated the Supabase session pooler (EMAXCONN, 200-connection
// limit) alongside the baseline ~1,100-page static set — a PDP
// pre-render exhausted its attempts and the build died at page
// 1224/1310. Until the pooler ceiling or the build's DB footprint
// changes, build-time PDP pre-render stays off; on-demand ISR is
// the mechanism.
// ---------------------------------------------------------------------------

type Params = { params: Promise<{ slug: string }> }

export async function generateStaticParams() {
  return []
}
export const dynamicParams = true
export const revalidate = 86400

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const product = await loadPdpData(slug)
  if (!product) {
    // No such product: the page body serves the search home for the
    // slug's words (owner doctrine 2026-10-22 — no 404 pages). Metadata
    // mirrors /shop?q=: named for the terms, kept out of the index.
    const terms = queryFromSegments([slug])
    return {
      title: `Search: ${terms} | All About Pawz`,
      robots: { index: false, follow: true },
    }
  }
  const cleanName = cleanProductTitle(product.name)
  const desc =
    normalizeProductDescription(product.description, product.name) ??
    normalizeProductDescription(product.shortDescription, product.name) ??
    cleanName
  return {
    title: `${cleanName} — All About Pawz Shop`,
    description: desc.slice(0, 300),
    alternates: { canonical: `${SITE_URL}/products/${slug}` },
    openGraph: {
      url: `${SITE_URL}/products/${slug}`,
      title: `${cleanName} — All About Pawz Shop`,
      description: desc.slice(0, 300),
      images: product.media[0]?.url ? [{ url: product.media[0].url }] : undefined,
    },
  }
}

export default async function ProductPage({ params }: Params) {
  const { slug } = await params
  const result = await loadPdpDataResult(slug)
  // A transient load failure must NEVER become a cached 404 (the Oops-page
  // regression) — and it must not be waited out inside the request either.
  // The old retry loop re-ran the whole load up to four times with growing
  // backoff (700ms/2s/4s), multiplying a slow spell into a minute-long
  // hang on top of the loader's own (now removed) 20s race. An errored
  // render is never cached as the page, so the honest move is to throw
  // immediately and let the next visit retry clean.
  if (result.status === "error") throw new Error(`[pdp] product load failed for ${slug}`)
  // "missing" is a DETERMINED verdict (the load succeeded; no such
  // product): the address gets a home in place — the shop search for
  // the slug's own words (owner doctrine 2026-10-22: no 404 pages; a
  // stale or garbled product address lands on its closest products).
  // The "error" path above still throws on purpose: a transient load
  // failure must never be ISR-cached as a wrong render for a real
  // product (the Oops-page regression this retry loop exists to kill).
  if (result.status === "missing") return <SearchHome query={queryFromSegments([slug])} />
  const product = result.data

  // REAL seller attribution (sold-by map; house shop when unassigned —
  // never a hardcoded seller string).
  const soldByMap = await loadSoldByForItems([product.id])
  const soldBy = soldByMap.get(product.id) ?? soldByAttribution([])
  // The PDP seller door routes to a shop for EVERY product: the
  // attributed seller's storefront, or — for platform stock — the
  // house shop (soldByAttribution leaves the house line unlinked on
  // cards/grids by design; the PDP door is the deliberate exception).
  const houseSlug = soldBy.href ? null : await loadHouseShopSlug()
  const sellerHref = soldBy.href ?? (houseSlug ? `/seller/${houseSlug}` : null)

  // Breadcrumb chain — the loader's real taxonomy path (crumbs render Home
  // first, so a leading "Shop" entry is folded into the chain naturally).
  const breadcrumb = product.breadcrumb.map((b) => ({ name: b.name, path: b.path || "/shop" }))
  const categoryLabel =
    breadcrumb.length > 0 ? breadcrumb[breadcrumb.length - 1].name : null

  // REAL description only — the catalog-text normalizer nulls supplier
  // rows whose "description" is just the name echoed back (owner: no
  // placeholder text, no name-echo under the title) and strips the
  // markup residue (entities, broken-tag tails like "br/&gt;") that the
  // old echo-only gate let through to the rendered page.
  const description =
    normalizeProductDescription(product.description, product.name) ??
    normalizeProductDescription(product.shortDescription, product.name)

  // The remaining prose fields render verbatim in the details
  // accordions — give them the same entity/tag hygiene at this single
  // composition point (both loader sources pass through here).
  const prose = (v: string | null): string | null => {
    const t = v ? stripTagResidue(cleanText(v)).replace(/ {2,}/g, " ").trim() : ""
    return t ? t : null
  }

  // Related — the record's real "customers also bought" rail (same
  // category), clean titles, real prices.
  const related = product.alsoBought.slice(0, 4).map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    brand: r.brand,
    image: r.image,
    priceCents: r.priceCents,
    kind: product.petKind ?? "Marketplace",
  }))

  // Pawsly Picks — REAL products, never editorial stock cards: the
  // catalog's best sellers for this pet kind, backfilled from the
  // trending rail, deduped against the product itself and the related
  // rail. The view renders the rail only when at least 2 resolve.
  const relatedIds = new Set(related.map((r) => r.id))
  const pickPool = [...product.bestSellersForPet, ...product.trending]
  const picks = pickPool
    .filter((r) => r.id !== product.id && !relatedIds.has(r.id))
    .filter((r, i, arr) => arr.findIndex((x) => x.id === r.id) === i)
    .slice(0, 3)
    .map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      brand: r.brand,
      image: r.image,
      priceCents: r.priceCents,
      kind: product.petKind ?? "Marketplace",
    }))

  // Media slots (restored 2026-10-24): the product's media rows carry
  // their commerce_product_media type through the loader. A 'video'
  // row is the seller-video source; 'customer_photo' rows are the
  // customer-photo source. Every live row today is 'image' (60,825
  // rows), so both slots stay absent until real media is supplied —
  // the gallery below keeps the image rows only, so a future video
  // never renders as a broken <img>.
  const sellerVideo = product.media.find((m) => m.type === "video")
  const customerPhotos = product.media
    .filter((m) => m.type === "customer_photo")
    .map((m) => ({ url: m.url, alt: m.alt || cleanProductTitle(product.name) }))
  const galleryMedia = product.media.filter((m) => m.type !== "video" && m.type !== "customer_photo")

  const record: PdpRouteRecord = {
    slug: product.slug,
    id: product.id,
    rawName: product.name,
    petKind: product.petKind,
    categoryLabel,
    badge: product.isBestseller ? "Bestseller" : product.isNew ? "New" : null,
    priceCents: product.priceCents,
    compareAtPriceCents: product.compareAtPriceCents,
    description,
    specifications: prose(product.specifications),
    ingredients: prose(product.ingredients),
    directions: prose(product.directions),
    media: galleryMedia.slice(0, 6).map((m) => ({ url: m.url, alt: m.alt || cleanProductTitle(product.name) })),
    breadcrumb,
    ratingAvg: product.ratingAvg,
    ratingCount: product.ratingCount,
    // The product's REAL published reviews (the loader's visible-only,
    // newest-first set) — the review panel renders these, not a
    // placeholder.
    reviews: product.reviews.map((r) => ({
      id: r.id,
      author: r.author,
      rating: r.rating,
      title: r.title,
      body: r.body,
      createdAt: r.createdAt,
      verified: r.verified,
    })),
    sellerVideoUrl: sellerVideo?.url ?? null,
    customerPhotos,
    inStock: product.inStock,
    options: [...product.ownVariants, ...product.siblingOptions]
      .slice(0, 8)
      .map((o) => ({ label: o.label, priceCents: o.priceCents, inStock: o.inStock })),
    sellerName: soldBy.name,
    sellerHref,
    related,
    picks,
  }

  // JSON-LD — Product schema with the CLEAN name, real price, real ratings
  // (unrated products omit the aggregateRating block entirely — no
  // fabricated scores).
  const cleanName = cleanProductTitle(product.name)
  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: cleanName,
    image: product.media.slice(0, 4).map((m) => m.url),
    description: description ?? undefined,
    sku: product.id,
    brand: product.brand ? { "@type": "Brand", name: product.brand } : undefined,
    // An Offer without a positive price is INVALID structured data
    // (Google flags the item in the Product snippets report) — emit
    // offers only when a real price exists; the Product itself stays.
    ...(product.priceCents != null && product.priceCents > 0
      ? {
          offers: {
            "@type": "Offer",
            url: `${SITE_URL}/products/${product.slug}`,
            priceCurrency: "USD",
            price: (product.priceCents / 100).toFixed(2),
            availability: product.inStock
              ? "https://schema.org/InStock"
              : "https://schema.org/BackOrder",
          },
        }
      : {}),
    ...(product.ratingAvg != null && product.ratingCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: product.ratingAvg.toFixed(1),
            reviewCount: product.ratingCount,
          },
        }
      : {}),
  }
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      ...breadcrumb.map((b, i) => ({
        "@type": "ListItem",
        position: i + 2,
        name: b.name,
        item: `${SITE_URL}${b.path}`,
      })),
      {
        "@type": "ListItem",
        position: breadcrumb.length + 2,
        name: cleanName,
        item: `${SITE_URL}/products/${product.slug}`,
      },
    ],
  }

  return (
    <div className="pawz-market">
      <div className="pdp-route-wrap">
        <ProductRouteView record={record} />
        {/* Ad Center slot — renders nothing unless an active campaign
            targets the pdp_below_gallery placement. */}
        <AdSlot placement="pdp_below_gallery" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
        />
      </div>
    </div>
  )
}
