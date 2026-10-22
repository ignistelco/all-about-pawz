import type { Metadata } from "next"
import { resolveShopSeller, loadShopGridPage } from "@/lib/sellers/shop-grid"
import { loadSellerLiveFace, type PublicLive } from "@/lib/sellers/live"
import { muxPlaybackUrl, muxThumbnailUrl } from "@/lib/streaming/mux"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import { SITE_URL } from "@/lib/site-url"
import { SearchHome, queryFromSegments } from "@/components/site/shop/search-home"
import { unstable_cache } from "next/cache"
import {
  SellerShopExact,
  type ExactLive,
  type ExactReview,
  type ShopPromo,
} from "@/components/site/market/SellerShopExact"
import "./seller-shop.css"

// ---------------------------------------------------------------------------
// /seller/[slug] — the PUBLIC per-seller shop. The page body is the
// owner's uploaded seller_shop_page.html, pixel-for-pixel (his
// sections, his CSS), and per his 2026-10-21 directives it now rides
// INSIDE the site chrome: the global header/footer wrap it, and the
// design's own navigation drops to a secondary nav bar under the
// global header (his LIVE & REPLAYS / SHOP PRODUCTS / REVIEWS /
// COMMUNITY anchors). His file's private header/footer/announcement
// do not render — the chrome owns those.
//
// Production wiring, not just design (owner, 2026-10-21):
// - LIVE & REPLAYS is the real seller_live_streams face: an active
//   stream leads, a prepared (idle) stream is the "next live", and
//   replays stay visible for REPLAY_VISIBILITY_DAYS after the stream
//   ends, then roll off (lib/sellers/live). When the seller has no
//   live data, the section carries the design's editorial cards.
// - The banner under the hero is a real ad slot: the first active
//   CMS banner placed for it (Admin → CMS), else the house Free
//   Shipping Club promo.
// - The product grid paginates for real: batch 1 renders here, Load
//   More pulls /api/shop/seller-products — one paginated read
//   (lib/sellers/shop-grid) behind both.
//
// Only APPROVED sellers are public; anything else serves the search
// home for the slug's words (owner doctrine 2026-10-22: no 404 pages).
// This is NOT the partner landing (/seller — recruitment) and NOT
// the seller portal.
// ---------------------------------------------------------------------------

export const revalidate = 86400
export const dynamicParams = true

export async function generateStaticParams() {
  // Pre-render every APPROVED seller shop at build — the public set is
  // tiny (the house shop plus any approved sellers) — so a shop page
  // never waits on the database to render, and the daily ISR cache
  // keeps the DB out of the per-view path. Freshness inside the day is
  // event-driven, not TTL-driven: catalog/promotion writes bust this
  // route via revalidateShopPaths, and live-status flips bust the
  // seller's own page from lib/sellers/live. Fail-soft: any error
  // yields no pre-renders and shops fall back to on-demand ISR.
  try {
    const rows = await pgQuery<{ slug: string }>(
      `SELECT slug FROM public.sellers
        WHERE status = 'approved' AND slug IS NOT NULL AND slug <> ''
        ORDER BY slug`,
    )
    return rows.map((r) => ({ slug: r.slug }))
  } catch {
    return []
  }
}

const loadLiveFaceShared = unstable_cache(
  async (sellerId: string) =>
    withPg((c) => loadSellerLiveFace(c, TENANT_ID(), sellerId)),
  ["shop-liveface-v1"],
  { revalidate: 60, tags: ["shop", "live"] },
)

type Params = { params: Promise<{ slug: string }> }

function dayLabel(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const { isPublic, seller } = await resolveShopSeller(slug)
  if (!isPublic || !seller) {
    // Not a public seller: the page body serves the search home for
    // the slug's words (owner doctrine 2026-10-22 — no 404 pages).
    const terms = queryFromSegments([slug])
    return {
      title: `Search: ${terms} | All About Pawz`,
      robots: { index: false, follow: true },
    }
  }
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
 *  on their grid products. Fail-soft throughout. */
async function loadExtras(
  gridProducts: { id: string; name: string; slug: string }[],
  isHouse: boolean,
): Promise<Extras> {
  const productIds = gridProducts.map((p) => p.id)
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
              [productIds],
            ),
            c.query(
              `SELECT rr.rating, count(*)::int AS n
                 FROM public.product_reviews rr
                WHERE rr.visible = true AND rr."productId" = ANY($1::text[])
                GROUP BY rr.rating`,
              [productIds],
            ),
          ])
      const nameById = new Map(gridProducts.map((p) => [p.id, { name: p.name, slug: p.slug }]))
      const reviews: ExactReview[] = (revRes.rows as any[]).flatMap((r) => {
        const productName = r.product_name ? String(r.product_name) : nameById.get(String(r.product_id))?.name
        const productSlug = r.product_slug ? String(r.product_slug) : nameById.get(String(r.product_id))?.slug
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

/** The under-hero ad slot: the first active CMS banner placed for
 *  seller shops (or site-wide), inside its schedule window. Null →
 *  the view renders the house promo. Fail-soft. */
async function loadShopPromo(): Promise<ShopPromo | null> {
  return loadShopPromoShared()
}

const loadShopPromoShared = unstable_cache(
  async () => loadShopPromoFresh(),
  ["shop-promo-v1"],
  { revalidate: 300, tags: ["shop", "promo"] },
)

async function loadShopPromoFresh(): Promise<ShopPromo | null> {
  try {
    const rows = await pgQuery<{
      headline: string | null
      subheadline: string | null
      cta_label: string | null
      cta_url: string | null
      image_url: string | null
    }>(
      `SELECT headline, subheadline, cta_label, cta_url, image_url
         FROM public.cms_banners
        WHERE tenant_id = $1 AND is_active = true
          AND COALESCE(banner_type, '') <> 'promo_bar'
          AND COALESCE(placement, 'all_pages') IN ('all_pages', 'seller_shop')
          AND (starts_at IS NULL OR starts_at <= now())
          AND (ends_at IS NULL OR ends_at >= now())
        ORDER BY sort_order ASC, created_at ASC
        LIMIT 1`,
      [TENANT_ID()],
    )
    const b = rows[0]
    if (!b || !b.headline) return null
    return {
      headline: b.headline,
      subheadline: b.subheadline,
      ctaLabel: b.cta_label,
      ctaUrl: b.cta_url,
      imageUrl: b.image_url,
    }
  } catch {
    return null
  }
}

/** The seller's uploaded shop videos (Seller Center → Shop page),
 *  ready and playable only. Fail-soft. */
async function loadShopVideos(sellerId: string): Promise<{ title: string; playbackId: string }[]> {
  return loadShopVideosShared(sellerId)
}

const loadShopVideosShared = unstable_cache(
  async (sellerId: string) => loadShopVideosFresh(sellerId),
  ["shop-videos-v1"],
  { revalidate: 300, tags: ["shop", "videos"] },
)

async function loadShopVideosFresh(sellerId: string): Promise<{ title: string; playbackId: string }[]> {
  try {
    const rows = await pgQuery<{ title: string; playback_id: string }>(
      `SELECT title, playback_id
         FROM public.seller_shop_videos
        WHERE seller_id = $1::uuid AND status = 'ready' AND playback_id IS NOT NULL
        ORDER BY created_at DESC
        LIMIT 6`,
      [sellerId],
    )
    return rows.map((r) => ({ title: r.title, playbackId: r.playback_id }))
  } catch {
    return []
  }
}

function toLive(live: PublicLive | null, isActive: boolean): ExactLive | null {
  if (!live) return null
  return {
    id: live.id,
    title: live.title,
    videoUrl: muxPlaybackUrl(live.playbackId),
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
  const { isPublic, seller } = await resolveShopSeller(slug)
  // Unknown or non-public seller: no dead end — the address serves the
  // shop search for the slug's words in place (owner doctrine
  // 2026-10-22: everything routes and has a home; no 404 pages).
  if (!isPublic || !seller) return <SearchHome query={queryFromSegments([slug])} />

  const isHouse = seller.sellerType === "first_party"

  const grid = await loadShopGridPage(seller, isHouse, 0, 24)
  const liveFace = await loadLiveFaceShared(seller.id)
  const extras = await loadExtras(grid.products, isHouse)
  const promo = await loadShopPromo()
  const shopVideos = await loadShopVideos(seller.id)

  return (
    <SellerShopExact
      name={seller.displayName}
      slug={seller.slug}
      isHouse={isHouse}
      bannerUrl={seller.bannerUrl}
      shopVideos={shopVideos}
      description={
        seller.shopDescription ??
        (isHouse
          ? "The All About Pawz house shop — the same team behind the Memphis salon at 699 Waring Rd, selling the platform catalog directly."
          : "Every product below is this seller's own listing on the All About Pawz marketplace.")
      }
      locationLabel={isHouse ? "Memphis, Tennessee" : null}
      memberSinceYear={(seller.approvedAt ?? seller.createdAt)?.slice(0, 4) ?? null}
      ratingAvg={extras.reviewRatingAvg}
      ratingCount={extras.reviewRatingCount}
      positivePct={extras.positivePct}
      distribution={extras.distribution}
      reviews={extras.reviews}
      products={grid.products}
      initialHasMore={grid.hasMore}
      liveActive={toLive(liveFace?.active ?? null, true)}
      liveNext={liveFace?.next ?? null}
      liveReplays={(liveFace?.replays ?? []).map((r) => toLive(r, false)).filter((x): x is ExactLive => x != null)}
      promo={promo}
    />
  )
}
