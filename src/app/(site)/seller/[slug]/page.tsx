import { notFound } from "next/navigation"
import type { Metadata } from "next"
import {
  loadSellerStorefront,
  CARD_SQL,
  toProduct,
  SELLER_TYPE_LABELS,
  type StorefrontProduct,
} from "@/lib/sellers/storefront"
import { loadSellerLiveFace, type PublicLive } from "@/lib/sellers/live"
import { muxPlaybackUrl, muxThumbnailUrl } from "@/lib/streaming/mux"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import { SITE_URL } from "@/lib/site-url"
import {
  SellerShopView,
  type SellerShopRecord,
  type ShopLive,
  type ShopReview,
} from "@/components/site/market/SellerShopView"
import "./seller-shop.css"

// ---------------------------------------------------------------------------
// /seller/[slug] — the PUBLIC per-seller shop (Sunny, 2026-10-14: "seller
// pages. Where people can not only click on the product, but click on
// that page and see all of their associated products. Their go-live
// dates. The whole 9 yards.").
//
// Design converted 2026-10-20 from the uploaded seller_shop_page.html,
// following the /advertise pattern: the reference's sections (cover +
// profile hero, stats band, live & replays, the product edit, reviews,
// community) in a page-scoped stylesheet, wrapped by the global
// DesignChrome. Every value is the seller's REAL record — the sellers
// row carries no logo/bio/banner, so the avatar is an initial disc, the
// cover is the shop's own first product image, and the description is
// the seller-type fact (the house line for first-party). Reviews are
// the real product_reviews across the shop's products; the stats band
// shows only figures the data carries (no followers / items-sold /
// returning-buyer numbers exist, so none are rendered).
//
// This is NOT the partner landing (/seller — recruitment, untouched)
// and NOT the seller portal. Only APPROVED sellers are public; every
// other status and every unknown slug is a real 404.
//
// HOUSE SHOP: the first-party seller's goods are the platform catalog
// itself (house items carry no seller attribution — the sold-by rule),
// so when the governed reads return nothing for the house seller, the
// grid falls back to the house catalog: active items attributable to
// NO other approved seller, bestsellers first, capped at 24, with the
// full house count in the stats band.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

type Params = { params: Promise<{ slug: string }> }

function monthYear(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
}

function dayLabel(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const { isPublic, storefront } = await loadSellerStorefront(slug)
  if (!isPublic || !storefront) return { title: "Seller — All About Pawz" }
  const { seller } = storefront
  return {
    title: `${seller.displayName} — Seller on All About Pawz`,
    description: `Shop products from ${seller.displayName} on All About Pawz.`,
    alternates: { canonical: `${SITE_URL}/seller/${seller.slug}` },
  }
}

type ShopExtras = {
  products: StorefrontProduct[] | null // house-catalog fallback set
  houseCount: number | null
  reviews: ShopReview[]
  distribution: { stars: number; pct: number }[]
  positivePct: number | null
  reviewRatingAvg: number | null // rating derived from the review rows themselves
  reviewRatingCount: number
}

/** Reviews + (for the house shop) the catalog fallback, in one pg visit.
 *  Fail-soft: any read failure renders the page without that layer. */
async function loadShopExtras(
  sellerId: string,
  sellerProducts: StorefrontProduct[],
  isHouse: boolean,
): Promise<ShopExtras> {
  const empty: ShopExtras = {
    products: null,
    houseCount: null,
    reviews: [],
    distribution: [],
    positivePct: null,
    reviewRatingAvg: null,
    reviewRatingCount: 0,
  }
  try {
    const out = await withPg(async (c) => {
      const tenant = TENANT_ID()
      let products = sellerProducts
      let houseCount: number | null = null

      if (isHouse && sellerProducts.length === 0) {
        const houseRes = await c.query(
          `${CARD_SQL}
            WHERE ci.tenant_id = $1 AND ci.active = true
              AND COALESCE(ci.metadata->>'status', '') NOT IN ('rejected', 'suppressed')
              AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> ''
              AND NOT EXISTS (
                SELECT 1 FROM public.seller_listings sl
                  JOIN public.sellers s ON s.id = sl.seller_id
                 WHERE sl.product_id = ci.id AND sl.tenant_id = $1
                   AND sl.status = 'approved'
                   AND COALESCE(sl.suppression_reason, '') = ''
                   AND s.tenant_id = $1 AND s.status = 'approved' AND s.id <> $2::uuid)
              AND NOT EXISTS (
                SELECT 1 FROM public.sellers s
                 WHERE s.id::text = ci.metadata->>'seller_id'
                   AND s.tenant_id = $1 AND s.status = 'approved' AND s.id <> $2::uuid)
            ORDER BY ci.is_best_seller DESC, review.avg DESC NULLS LAST, ci.name ASC
            LIMIT 24`,
          [tenant, sellerId],
        )
        products = (houseRes.rows as any[]).map(toProduct)
        const countRes = await c.query(
          `SELECT count(*)::int AS n
             FROM public.commerce_catalog_items ci
            WHERE ci.tenant_id = $1 AND ci.active = true
              AND COALESCE(ci.metadata->>'status', '') NOT IN ('rejected', 'suppressed')
              AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> ''
              AND NOT EXISTS (
                SELECT 1 FROM public.seller_listings sl
                  JOIN public.sellers s ON s.id = sl.seller_id
                 WHERE sl.product_id = ci.id AND sl.tenant_id = $1
                   AND sl.status = 'approved'
                   AND COALESCE(sl.suppression_reason, '') = ''
                   AND s.tenant_id = $1 AND s.status = 'approved' AND s.id <> $2::uuid)
              AND NOT EXISTS (
                SELECT 1 FROM public.sellers s
                 WHERE s.id::text = ci.metadata->>'seller_id'
                   AND s.tenant_id = $1 AND s.status = 'approved' AND s.id <> $2::uuid)`,
          [tenant, sellerId],
        )
        houseCount = Number((countRes.rows[0] as any)?.n ?? 0)
      }

      const byId = new Map(products.map((p) => [p.id, p]))
      const ids = [...byId.keys()]
      let reviews: ShopReview[] = []
      let distribution: { stars: number; pct: number }[] = []
      let positivePct: number | null = null
      let reviewRatingAvg: number | null = null
      let reviewRatingCount = 0
      if (ids.length > 0) {
        // A seller's reviews live on THEIR products (the storefront
        // card read's id space). The house shop's reviews live on the
        // house's own product line — product_reviews keys on
        // commerce_products ids (the Pawz signature line, a separate
        // table from the catalog), which is also the id space the PDP
        // reads reviews in. Join there, or the house shows no reviews
        // at all despite having them.
        const [revRes, distRes] = isHouse
          ? await Promise.all([
              c.query(
                `SELECT rr.rating, rr.title, rr.body, rr.author, rr.verified,
                        rr."createdAt"::text AS created_at,
                        cp.name AS product_name, cp.slug AS product_slug
                   FROM public.product_reviews rr
                   JOIN public.commerce_products cp ON cp.id::text = rr."productId"
                  WHERE rr.visible = true AND cp.tenant_id = $1
                    AND cp.visible = true AND cp.is_hidden = false
                  ORDER BY rr."createdAt" DESC
                  LIMIT 6`,
                [tenant],
              ),
              c.query(
                `SELECT rr.rating, count(*)::int AS n
                   FROM public.product_reviews rr
                   JOIN public.commerce_products cp ON cp.id::text = rr."productId"
                  WHERE rr.visible = true AND cp.tenant_id = $1
                    AND cp.visible = true AND cp.is_hidden = false
                  GROUP BY rr.rating`,
                [tenant],
              ),
            ])
          : await Promise.all([
              c.query(
                `SELECT rr.rating, rr.title, rr.body, rr.author, rr.verified,
                        rr."createdAt"::text AS created_at, rr."productId" AS product_id
                   FROM public.product_reviews rr
                  WHERE rr.visible = true AND rr."productId" = ANY($1::text[])
                  ORDER BY rr."createdAt" DESC
                  LIMIT 6`,
                [ids],
              ),
              c.query(
                `SELECT rr.rating, count(*)::int AS n
                   FROM public.product_reviews rr
                  WHERE rr.visible = true AND rr."productId" = ANY($1::text[])
                  GROUP BY rr.rating`,
                [ids],
              ),
            ])
        reviews = (revRes.rows as any[]).flatMap((r) => {
          const productName = r.product_name
            ? String(r.product_name)
            : byId.get(String(r.product_id))?.name
          const productSlug = r.product_slug
            ? String(r.product_slug)
            : byId.get(String(r.product_id))?.slug
          if (!productName || !productSlug) return []
          return [
            {
              author: String(r.author ?? "Verified buyer"),
              rating: Number(r.rating ?? 5),
              title: r.title ? String(r.title) : null,
              body: String(r.body ?? ""),
              verified: r.verified === true,
              dateLabel:
                dayLabel(r.created_at ? String(r.created_at) : null) ?? "",
              productName,
              productSlug,
            } satisfies ShopReview,
          ]
        })
        const dist = new Map<number, number>()
        let total = 0
        let weighted = 0
        for (const r of distRes.rows as any[]) {
          dist.set(Number(r.rating), Number(r.n))
          total += Number(r.n)
          weighted += Number(r.rating) * Number(r.n)
        }
        if (total > 0) {
          distribution = [5, 4, 3, 2, 1].map((s) => ({
            stars: s,
            pct: Math.round(((dist.get(s) ?? 0) / total) * 100),
          }))
          const positive = (dist.get(5) ?? 0) + (dist.get(4) ?? 0)
          positivePct = Math.round((positive / total) * 100)
          reviewRatingAvg = Math.round((weighted / total) * 10) / 10
          reviewRatingCount = total
        }
      }

      return {
        products: isHouse && sellerProducts.length === 0 ? products : null,
        houseCount,
        reviews,
        distribution,
        positivePct,
        reviewRatingAvg,
        reviewRatingCount,
      } satisfies ShopExtras
    })
    return out ?? empty
  } catch {
    return empty
  }
}

function toShopLive(live: PublicLive | null, isActive: boolean): ShopLive | null {
  if (!live) return null
  return {
    title: live.title,
    videoUrl: isActive ? muxPlaybackUrl(live.playbackId) : null,
    posterUrl: muxThumbnailUrl(live.playbackId),
    whenLabel: live.endedAt
      ? `Streamed ${dayLabel(live.endedAt) ?? ""}`
      : live.startedAt
        ? `Started ${dayLabel(live.startedAt) ?? ""}`
        : null,
    products: live.products,
  }
}

export default async function SellerStorefrontPage({ params }: Params) {
  const { slug } = await params
  const { isPublic, storefront } = await loadSellerStorefront(slug)
  if (!isPublic || !storefront) notFound()

  const { seller, brands } = storefront
  const isHouse = seller.sellerType === "first_party"
  const typeLabel = seller.sellerType ? SELLER_TYPE_LABELS[seller.sellerType] : null

  const liveFace = await withPg((c) => loadSellerLiveFace(c, TENANT_ID(), seller.id))
  const extras = await loadShopExtras(seller.id, storefront.products, isHouse)
  const products = extras.products ?? storefront.products

  // Aggregate rating across the shop's products (review-count weighted).
  let ratingAvg: number | null = null
  let ratingCount = 0
  {
    let weighted = 0
    for (const p of products) {
      if (p.ratingAvg != null && p.ratingCount > 0) {
        weighted += p.ratingAvg * p.ratingCount
        ratingCount += p.ratingCount
      }
    }
    if (ratingCount > 0) ratingAvg = Math.round((weighted / ratingCount) * 10) / 10
  }
  // Fallback: the review rows' own aggregate (the house grid shows 24
  // of ~11k items — its reviewed products may sit outside the grid).
  if (ratingAvg == null && extras.reviewRatingAvg != null) {
    ratingAvg = extras.reviewRatingAvg
    ratingCount = extras.reviewRatingCount
  }

  const since = monthYear(seller.approvedAt) ?? monthYear(seller.createdAt)
  const sinceYear = (seller.approvedAt ?? seller.createdAt)?.slice(0, 4) ?? null
  const websiteLabel = seller.website
    ? seller.website.replace(/^https?:\/\//, "").replace(/\/$/, "")
    : null

  const productCount = extras.houseCount ?? products.length
  const stats: SellerShopRecord["stats"] = [
    { value: productCount.toLocaleString(), label: isHouse ? "Products in the shop" : "Products" },
  ]
  if (ratingAvg != null) {
    stats.push({ value: `${ratingAvg.toFixed(1)} / 5`, label: "Shop rating" })
    stats.push({ value: ratingCount.toLocaleString(), label: "Reviews" })
  }
  if (extras.positivePct != null) {
    stats.push({ value: `${extras.positivePct}%`, label: "Positive reviews" })
  }
  if (brands.length > 0) {
    stats.push({ value: String(brands.length), label: brands.length === 1 ? "Brand sold" : "Brands sold" })
  }
  if (sinceYear) {
    stats.push({ value: sinceYear, label: "Selling since" })
  }

  const record: SellerShopRecord = {
    name: seller.displayName,
    slug: seller.slug,
    isHouse,
    typeLabel,
    description: isHouse
      ? "The All About Pawz house shop — the same team behind the Memphis salon at 699 Waring Rd, selling the platform catalog directly."
      : `${typeLabel ?? "Marketplace seller"} selling on the All About Pawz marketplace. Every product below is this seller's own listing.`,
    sinceLabel: since,
    website: seller.website,
    websiteLabel,
    coverImage: products[0]?.image ?? null,
    coverLabel: isHouse
      ? "The house shop · All About Pawz"
      : `${typeLabel ?? "Marketplace seller"} · All About Pawz marketplace`,
    stats: stats.slice(0, 5),
    brands,
    ratingAvg,
    ratingCount,
    positivePct: extras.positivePct,
    distribution: extras.distribution,
    reviews: extras.reviews,
    products,
    productsNote: isHouse
      ? "The house catalog — platform stock sold by All About Pawz itself, bestsellers first. Every card routes to the product's own page."
      : null,
    live: {
      active: toShopLive(liveFace?.active ?? null, true),
      replay: toShopLive(liveFace?.replay ?? null, false),
    },
  }

  return <SellerShopView record={record} />
}
