// ---------------------------------------------------------------------------
// sellers/storefront.ts — the PUBLIC per-seller page (/seller/[slug]).
//
// Sunny (2026-10-14): "we probably need to have seller pages. Where
// people can not only click on the product, but click on that page and
// see all of their associated products. Their go-live dates. The whole
// 9 yards."
//
// What the page dresses with is ONLY what the sellers row honestly
// carries — slug (unique handle), display_name, seller_type, status,
// website, approved_at / created_at. There are NO logo/bio/banner
// columns and NO metadata column on sellers; nothing is invented to
// fill the header.
//
// PUBLIC RULE: a seller page exists only for an APPROVED seller,
// resolved by slug inside the site tenant. Any other status (applied,
// suspended, closed) is not public — the page 404s, the same as an
// unknown slug.
//
// PRODUCTS — the seller's goods from BOTH established reads, unioned
// and deduped by catalog item:
//   A. seller_listings — the governed offer (import-attach + listing
//      writers). Public only when the review decision stamped it
//      'approved' (the admin listings POST writes approved/rejected)
//      and it carries no suppression_reason.
//   B. the seller's single-create catalog items — commerce_catalog_
//      items read by metadata->>'seller_id' (the seller dashboard's
//      established read). Catalog items have NO approval workflow on
//      this platform (the admin catalog queue reports every item
//      "auto-approved"; metadata status is born 'pending_review' and
//      no writer moves it), so this leg's gate is the item being
//      active and not withdrawn (metadata status rejected/suppressed).
// Card fields are the CANONICAL product's real values — name, slug
// (metadata.slug → /products/[slug]), primary media, price — never the
// supplier name (R5) and never the listing's own title.
//
// BRANDS — the seller's APPROVED, in-window brand authorizations
// (seller_brand_authorizations, the brand-gate's own approved shape),
// named from the brands registry.
//
// GO-LIVE / UPCOMING SALES: there is no auction or scheduled-sale
// store on the platform yet (auctions wait on Sunny's schema design).
// The page renders that section as an honest empty state; nothing is
// derived from promotions data to fake a schedule.
// ---------------------------------------------------------------------------

import { cache } from "react"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Sunny's seller-type vocabulary (Tree A), as display labels. */
export const SELLER_TYPE_LABELS: Record<string, string> = {
  manufacturer_brand: "Manufacturer brand",
  supplier: "Supplier",
  reseller: "Reseller",
  drop_shipper: "Drop shipper",
  first_party: "All About Pawz",
}

export type StorefrontProduct = {
  id: string
  slug: string
  name: string
  image: string | null
  imageAlt: string | null
  shortDescription: string | null
  priceCents: number | null
  compareAtPriceCents: number | null
  isBestseller: boolean
  ratingAvg: number | null
  ratingCount: number
}

/** A seller attributable to one canonical product (the PDP door). */
export type ProductSeller = {
  id: string
  displayName: string
  slug: string
}

export type Storefront = {
  seller: {
    id: string
    displayName: string
    slug: string
    sellerType: string | null
    website: string | null
    approvedAt: string | null
    createdAt: string | null
  }
  brands: { id: string; name: string; slug: string | null }[]
  products: StorefrontProduct[]
}

/** Exported for the live-selling layer (lib/sellers/live.ts): the
 * promoted products on a seller's live render through this EXACT card
 * read — the canonical product's real values, one card everywhere. */
export const CARD_SQL = `
  SELECT ci.id::text AS id,
         ci.metadata->>'slug' AS slug,
         ci.name AS name,
         ci.short_description AS short_description,
         ci.is_best_seller AS is_bestseller,
         media.url AS image,
         media.alt_text AS image_alt,
         pr.price::int AS price_cents,
         pr.compare_at_price::int AS compare_at_price_cents,
         review.n AS rating_count,
         review.avg AS rating_avg
    FROM public.commerce_catalog_items ci
    LEFT JOIN LATERAL (
      SELECT m.url, m.alt_text
        FROM public.commerce_product_media m
       WHERE m.catalog_item_id = ci.id
       ORDER BY m.is_primary DESC, m.sort_order ASC
       LIMIT 1
    ) media ON true
    LEFT JOIN LATERAL (
      SELECT cp.price, cp.compare_at_price
        FROM public.commerce_prices cp
       WHERE cp.catalog_item_id = ci.id
         AND (cp.valid_to IS NULL OR cp.valid_to >= now())
       ORDER BY (cp.price_list_id IS NOT DISTINCT FROM (
                  SELECT pl.id FROM public.commerce_price_lists pl
                   WHERE pl.tenant_id = ci.tenant_id AND pl.code = 'RETAIL'
                     AND pl.active = true LIMIT 1)) DESC,
                cp.valid_from DESC
       LIMIT 1
    ) pr ON true
    LEFT JOIN (
      SELECT rr."productId" AS pid, count(*)::int AS n, avg(rr.rating) AS avg
        FROM product_reviews rr
       WHERE rr.visible = true
       GROUP BY rr."productId"
    ) review ON review.pid = ci.id::text
`

export function toProduct(r: any): StorefrontProduct {
  return {
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name ?? "Untitled"),
    image: r.image ? String(r.image) : null,
    imageAlt: r.image_alt ? String(r.image_alt) : null,
    shortDescription: r.short_description ? String(r.short_description) : null,
    priceCents: r.price_cents != null ? Number(r.price_cents) : null,
    compareAtPriceCents:
      r.compare_at_price_cents != null ? Number(r.compare_at_price_cents) : null,
    isBestseller: r.is_bestseller === true,
    ratingAvg:
      r.rating_avg != null && Number(r.rating_count ?? 0) > 0
        ? Math.round(Number(r.rating_avg) * 10) / 10
        : null,
    ratingCount: Number(r.rating_count ?? 0),
  }
}

/** Load the public storefront for a slug inside the site tenant.
 * Returns null when no seller carries the slug, and { isPublic: false }
 * when the seller exists but is not approved. */
export const loadSellerStorefront = cache(
  async (rawSlug: string): Promise<{ isPublic: boolean; storefront: Storefront | null }> => {
    const slug = rawSlug.trim().toLowerCase()
    if (!slug) return { isPublic: false, storefront: null }
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sRes = await c.query(
        `SELECT id::text AS id, display_name, slug, seller_type, status,
                website, approved_at::text AS approved_at,
                created_at::text AS created_at
           FROM public.sellers
          WHERE tenant_id = $1 AND LOWER(slug) = LOWER($2)
          LIMIT 1`,
        [tenant, slug],
      )
      const s = sRes.rows[0] as any
      if (!s) return null
      if (s.status !== "approved") return { isPublic: false as const, storefront: null }

      const sellerId = String(s.id)

      const [brandsRes, listingsRes, itemsRes] = await Promise.all([
        c.query(
          `SELECT b.id::text AS id, b.name, b.slug
             FROM public.seller_brand_authorizations a
             JOIN public.brands b ON b.id = a.brand_id
            WHERE a.seller_id = $1::uuid
              AND a.status = 'approved'
              AND (a.valid_from IS NULL OR a.valid_from <= CURRENT_DATE)
              AND (a.valid_until IS NULL OR a.valid_until >= CURRENT_DATE)
            ORDER BY b.name ASC`,
          [sellerId],
        ),
        c.query(
          `${CARD_SQL}
            JOIN public.seller_listings sl ON sl.product_id = ci.id
           WHERE sl.tenant_id = $1 AND sl.seller_id = $2::uuid
             AND sl.status = 'approved'
             AND COALESCE(sl.suppression_reason, '') = ''
             AND ci.tenant_id = $1
             AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> ''
           ORDER BY ci.name ASC
           LIMIT 96`,
          [tenant, sellerId],
        ),
        c.query(
          `${CARD_SQL}
           WHERE ci.tenant_id = $1
             AND ci.metadata->>'seller_id' = $2
             AND ci.active = true
             AND COALESCE(ci.metadata->>'status', '') NOT IN ('rejected', 'suppressed')
             AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> ''
           ORDER BY ci.name ASC
           LIMIT 96`,
          [tenant, sellerId],
        ),
      ])

      const byId = new Map<string, StorefrontProduct>()
      for (const r of listingsRes.rows) {
        const p = toProduct(r)
        byId.set(p.id, p)
      }
      for (const r of itemsRes.rows) {
        const p = toProduct(r)
        if (!byId.has(p.id)) byId.set(p.id, p)
      }

      const brandById = new Map<string, { id: string; name: string; slug: string | null }>()
      for (const b of brandsRes.rows as any[]) {
        brandById.set(String(b.id), {
          id: String(b.id),
          name: String(b.name),
          slug: b.slug ? String(b.slug) : null,
        })
      }

      return {
        isPublic: true as const,
        storefront: {
          seller: {
            id: sellerId,
            displayName: String(s.display_name ?? s.slug),
            slug: String(s.slug),
            sellerType: s.seller_type ? String(s.seller_type) : null,
            website: s.website ? String(s.website) : null,
            approvedAt: s.approved_at ? String(s.approved_at) : null,
            createdAt: s.created_at ? String(s.created_at) : null,
          },
          brands: [...brandById.values()],
          products: [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)),
        } satisfies Storefront,
      }
    })

    return out ?? { isPublic: false, storefront: null }
  },
)

// ---------------------------------------------------------------------------
// PDP DOOR — which approved sellers a canonical product is attributable
// to, so the product page can link "Sold by {name}" → /seller/{slug}
// (Sunny, 2026-10-14: people can "not only click on the product, but
// click on that page and see all of their associated products").
//
// The SAME two reads the storefront loader unions for a seller's
// products, run in reverse from the product:
//   A. seller_listings — an APPROVED, non-suppressed governed offer on
//      this catalog item.
//   B. the seller's own catalog item — commerce_catalog_items carrying
//      metadata->>'seller_id', the item active and not withdrawn
//      (metadata status rejected/suppressed), exactly leg B's gates.
// A seller is attributable only when PUBLIC by the storefront rule:
// status 'approved' inside the site tenant, with a slug to link to.
// seller_listings carries NO uniqueness on product_id and the data
// names no primary seller, so EVERY attributable approved seller is
// returned (ordered by display name) and the PDP links each one.
// No attributable seller → empty array → the PDP renders nothing
// (the house catalog's honest default state).
// ---------------------------------------------------------------------------

const PRODUCT_SELLERS_SQL = `
  SELECT seller_id, display_name, slug FROM (
    SELECT s.id::text AS seller_id, s.display_name AS display_name, s.slug AS slug
      FROM public.seller_listings sl
      JOIN public.sellers s ON s.id = sl.seller_id
     WHERE sl.tenant_id = $1 AND sl.product_id = $2::uuid
       AND sl.status = 'approved'
       AND COALESCE(sl.suppression_reason, '') = ''
       AND s.tenant_id = $1 AND s.status = 'approved'
       AND COALESCE(s.slug, '') <> ''
    UNION
    SELECT s.id::text AS seller_id, s.display_name AS display_name, s.slug AS slug
      FROM public.commerce_catalog_items ci
      JOIN public.sellers s ON s.id::text = ci.metadata->>'seller_id'
     WHERE ci.id = $2::uuid AND ci.tenant_id = $1
       AND ci.active = true
       AND COALESCE(ci.metadata->>'status', '') NOT IN ('rejected', 'suppressed')
       AND s.tenant_id = $1 AND s.status = 'approved'
       AND COALESCE(s.slug, '') <> ''
  ) attributed
  ORDER BY display_name ASC
`

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Approved sellers attributable to one catalog item in the site tenant. */
export const loadProductSellers = cache(
  async (productId: string): Promise<ProductSeller[]> => {
    if (!productId || !UUID_RE.test(productId)) return []
    const tenant = TENANT_ID()
    const rows =
      (await withPg(async (c) => {
        const res = await c.query(PRODUCT_SELLERS_SQL, [tenant, productId])
        return res.rows as any[]
      })) ?? []
    return rows.map((r) => ({
      id: String(r.seller_id),
      displayName: String(r.display_name ?? r.slug),
      slug: String(r.slug),
    }))
  },
)
