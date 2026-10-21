import { notFound } from "next/navigation"
import type { Metadata } from "next"
import {
  loadSellerStorefront,
  CARD_SQL,
  toProduct,
  type StorefrontProduct,
} from "@/lib/sellers/storefront"
import { loadSellerLiveFace, type PublicLive } from "@/lib/sellers/live"
import { muxPlaybackUrl, muxThumbnailUrl } from "@/lib/streaming/mux"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import { SITE_URL } from "@/lib/site-url"
import {
  SellerShopExact,
  type ExactProduct,
  type ExactReview,
  type ExactLive,
} from "@/components/site/market/SellerShopExact"
import "./seller-shop.css"

// ---------------------------------------------------------------------------
// /seller/[slug] — the PUBLIC per-seller shop, PIXEL-FOR-PIXEL the
// owner's uploaded seller_shop_page.html (owner directive 2026-10-20:
// "every section, pixel by pixel. Perfect, exactly."). The route lives
// OUTSIDE the (site) group on purpose: the reference page carries its
// own announcement bar, header, and footer, so the global DesignChrome
// does NOT wrap it — the file is the page. Only the DATA slots are
// real: seller name/verified/meta, the stats the data can fill, the
// shop's real products (names cleaned with the marketplace's own
// displayTitle discipline in the view), real reviews with the real
// distribution, and the live section rendered only when the seller
// has a real stream or replay (Mux) — the reference's demo streams,
// demo reviews, and demo products do NOT ship.
//
// Stats the platform has no source for (followers, items sold,
// returning buyers) render the reference slot with "—" rather than an
// invented figure. Only APPROVED sellers are public; anything else is
// a real 404. This is NOT the partner landing (/seller — recruitment)
// and NOT the seller portal.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

type Params = { params: Promise<{ slug: string }> }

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

type Extras = {
  reviews: ExactReview[]
  distribution: { stars: number; pct: number }[]
  positivePct: number | null
  reviewRatingAvg: number | null
  reviewRatingCount: number
}

/** The shop's real reviews + distribution. House reviews key on
 *  commerce_products (the PDP's id space); other sellers' reviews key
 *  on their storefront products. Fail-soft throughout. */
async function loadExtras(
  products: StorefrontProduct[],
  isHouse: boolean,
): Promise<Extras> {
  const empty: Extras = {
    reviews: [],
    distribution: [],
    positivePct: null,
    reviewRatingAvg: null,
    reviewRatingCount: 0,
  }
  try {
    const out = await withPg(async (c) => {
      const tenant = TENANT_ID()
      const byId = new Map(products.map((p) => [p.id, p]))
      const ids = [...byId.keys()]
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
      const reviews: ExactReview[] = (revRes.rows as any[]).flatMap((r) => {
        const productName = r.product_name ? String(r.product_name) : byId.get(String(r.product_id))?.name
        const productSlug = r.product_slug ? String(r.product_slug) : byId.get(String(r.product_id))?.slug
        if (!productName || !productSlug) return []
        return [
          {
            author: String(r.author ?? "Verified buyer"),
            rating: Number(r.rating ?? 5),
            title: r.title ? String(r.title) : null,
            body: String(r.body ?? ""),
            verified: r.verified === true,
            dateLabel: dayLabel(r.created_at ? String(r.created_at) : null) ?? "",
            productName,
            productSlug,
          } satisfies ExactReview,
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
      let distribution: { stars: number; pct: number }[] = []
      let positivePct: number | null = null
      let reviewRatingAvg: number | null = null
      if (total > 0) {
        distribution = [5, 4, 3, 2, 1].map((s) => ({
          stars: s,
          pct: Math.round(((dist.get(s) ?? 0) / total) * 100),
        }))
        positivePct = Math.round((((dist.get(5) ?? 0) + (dist.get(4) ?? 0)) / total) * 100)
        reviewRatingAvg = Math.round((weighted / total) * 10) / 10
      }
      return { reviews, distribution, positivePct, reviewRatingAvg, reviewRatingCount: total }
    })
    return out ?? empty
  } catch {
    return empty
  }
}

/** House fallback: if the governed storefront read ever returns no
 *  products for the house seller, read the house catalog directly
 *  (active items attributable to no OTHER approved seller). */
async function houseFallback(sellerId: string): Promise<StorefrontProduct[]> {
  try {
    const out = await withPg(async (c) => {
      const res = await c.query(
        `${CARD_SQL}
          WHERE ci.tenant_id = $1 AND ci.active = true
            AND COALESCE(ci.metadata->>'status', '') NOT IN ('rejected', 'suppressed')
            AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> ''
            AND NOT EXISTS (
              SELECT 1 FROM public.sellers s
               WHERE s.id::text = ci.metadata->>'seller_id'
                 AND s.tenant_id = $1 AND s.status = 'approved' AND s.id <> $2::uuid)
          ORDER BY ci.is_best_seller DESC, review.avg DESC NULLS LAST, ci.name ASC
          LIMIT 24`,
        [TENANT_ID(), sellerId],
      )
      return (res.rows as any[]).map(toProduct) as StorefrontProduct[]
    })
    return out ?? []
  } catch {
    return []
  }
}

function groupWord(groupName: string | null): string | null {
  if (!groupName) return null
  const g = groupName.toLowerCase()
  if (/food|treat|feed|nutrition|bowl|dental/.test(g)) return "Feeding"
  if (/toy|play|enrich|puzzle|fetch|interactive/.test(g)) return "Play"
  if (/groom|care|health|shampoo|hygiene|coat|nail|supplement|calm|litter|walk|bed|apparel|cloth/.test(g)) return "Care"
  return null
}

/** Per-product kind label ("DOG · FEEDING") + filter tokens ("Dog
 *  Feeding"), from the item's live taxonomy (metadata.taxonomy_node_ids
 *  → taxonomy_nodes depths 1/2). Fail-soft: unlabeled when unknown. */
async function loadKinds(
  products: StorefrontProduct[],
): Promise<Map<string, { kindLabel: string; category: string }>> {
  const out = new Map<string, { kindLabel: string; category: string }>()
  try {
    const ids = products.map((p) => p.id)
    if (ids.length === 0) return out
    const itemRows = await pgQuery<{ id: string; node_ids: unknown }>(
      `SELECT id::text AS id, metadata->'taxonomy_node_ids' AS node_ids
         FROM public.commerce_catalog_items
        WHERE id = ANY($1::uuid[])`,
      [ids],
    )
    const nodeIds = new Set<string>()
    const perItem = new Map<string, string[]>()
    for (const r of itemRows) {
      const arr = Array.isArray(r.node_ids) ? r.node_ids.map(String) : []
      perItem.set(r.id, arr)
      arr.forEach((n) => nodeIds.add(n))
    }
    if (nodeIds.size === 0) return out
    const nodes = await pgQuery<{ id: string; parent_id: string | null; name: string; depth: number }>(
      `SELECT id::text AS id, parent_id::text AS parent_id, name, depth
         FROM public.taxonomy_nodes
        WHERE id = ANY($1::uuid[])`,
      [[...nodeIds]],
    )
    const byId = new Map(nodes.map((n) => [n.id, n]))
    for (const p of products) {
      const itemNodes = (perItem.get(p.id) ?? []).map((id) => byId.get(id)).filter(Boolean)
      const animal = itemNodes.find((n) => n!.depth === 1)?.name ?? null
      const group = itemNodes.find((n) => n!.depth === 2)?.name ?? null
      const word = groupWord(group)
      const pet = animal ? animal.charAt(0).toUpperCase() + animal.slice(1).toLowerCase() : null
      const kindLabel = [pet?.toUpperCase(), word?.toUpperCase() ?? group?.toUpperCase()].filter(Boolean).join(" · ")
      const category = [pet, word].filter(Boolean).join(" ")
      out.set(p.id, { kindLabel, category })
    }
  } catch {
    /* kinds are decoration — never break the page for them */
  }
  return out
}

function toLive(live: PublicLive | null, isActive: boolean): ExactLive | null {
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
    isActive,
  }
}

export default async function SellerShopPage({ params }: Params) {
  const { slug } = await params
  const { isPublic, storefront } = await loadSellerStorefront(slug)
  if (!isPublic || !storefront) notFound()

  const { seller } = storefront
  const isHouse = seller.sellerType === "first_party"

  let products = storefront.products.slice(0, 24)
  if (products.length === 0 && isHouse) products = await houseFallback(seller.id)

  const liveFace = await withPg((c) => loadSellerLiveFace(c, TENANT_ID(), seller.id))
  const extras = await loadExtras(products, isHouse)
  const kinds = await loadKinds(products)

  // Shop rating: the review rows' own aggregate is the honest figure
  // (the grid is a 24-item edit of the catalog, not the shop's whole
  // reviewed set).
  const ratingAvg = extras.reviewRatingAvg
  const ratingCount = extras.reviewRatingCount

  const exactProducts: ExactProduct[] = products.map((p) => {
    const k = kinds.get(p.id)
    const badge = p.isBestseller
      ? "BESTSELLER"
      : p.compareAtPriceCents != null && p.priceCents != null && p.compareAtPriceCents > p.priceCents
        ? "SALE"
        : p.ratingAvg != null && p.ratingAvg >= 4.8 && p.ratingCount >= 10
          ? "TOP RATED"
          : null
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      image: p.image,
      imageAlt: p.imageAlt,
      priceCents: p.priceCents,
      ratingAvg: p.ratingAvg,
      ratingCount: p.ratingCount,
      badge,
      kindLabel: k?.kindLabel ?? "",
      category: k?.category ?? "",
    }
  })

  const liveActive = toLive(liveFace?.active ?? null, true)
  const liveReplay = toLive(liveFace?.replay ?? null, false)

  return (
    <SellerShopExact
      name={seller.displayName}
      slug={seller.slug}
      isHouse={isHouse}
      description={
        isHouse
          ? "The All About Pawz house shop — the same team behind the Memphis salon at 699 Waring Rd, selling the platform catalog directly."
          : "Every product below is this seller's own listing on the All About Pawz marketplace."
      }
      locationLabel={isHouse ? "Memphis, Tennessee" : null}
      memberSinceYear={(seller.approvedAt ?? seller.createdAt)?.slice(0, 4) ?? null}
      ratingAvg={ratingAvg}
      ratingCount={ratingCount}
      positivePct={extras.positivePct}
      distribution={extras.distribution}
      reviews={extras.reviews}
      products={exactProducts}
      liveActive={liveActive}
      liveReplay={liveReplay}
    />
  )
}
