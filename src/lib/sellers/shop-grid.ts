// ---------------------------------------------------------------------------
// sellers/shop-grid.ts — the seller shop page's product grid, as a
// PAGINATED read shared by the page (batch 1, server-rendered) and
// /api/shop/seller-products (Load More batches). One ordering
// everywhere — name ASC, id ASC across the SAME attribution union the
// storefront loader reads (seller_listings ∪ metadata seller_id) —
// so page 1 and page N can never disagree or double-serve a product.
//
// House rule (first-party): the shop's goods are the catalog items
// stamped with the house seller_id that no OTHER approved seller
// lists — the attribution the Oct 2026 migration wrote.
//
// Kinds ("DOG · FEEDING") + filter tokens ("Dog Feeding") derive from
// each item's live taxonomy (metadata.taxonomy_node_ids →
// taxonomy_nodes depths 1/2), mapped onto the design's category
// vocabulary (Feeding / Play / Care).
// ---------------------------------------------------------------------------

import { pgQuery } from "@/lib/pg"
import { unstable_cache } from "next/cache"
import { TENANT_ID, withPg, withPgStrict } from "@/lib/crm/enterprise"
import { CARD_SQL, toProduct, type StorefrontProduct } from "./storefront"

/* eslint-disable @typescript-eslint/no-explicit-any */

export type ShopSeller = {
  id: string
  displayName: string
  slug: string
  sellerType: string | null
  website: string | null
  approvedAt: string | null
  createdAt: string | null
  /** Seller-managed shop-page fields (Seller Center → Shop page). */
  bannerUrl: string | null
  shopDescription: string | null
}

export type ShopGridProduct = {
  id: string
  slug: string
  name: string
  image: string | null
  imageAlt: string | null
  priceCents: number | null
  ratingAvg: number | null
  ratingCount: number
  badge: string | null
  kindLabel: string
  category: string
}

/** Seller identity + public gate, WITHOUT the product reads (the grid
 *  has its own). Null when the slug is unknown; isPublic=false when
 *  the seller exists but is not approved. */
export async function resolveShopSeller(
  rawSlug: string,
): Promise<{ isPublic: boolean; seller: ShopSeller | null; brands: { id: string; name: string; slug: string | null }[] }> {
  const slug = rawSlug.trim().toLowerCase()
  if (!slug) return { isPublic: false, seller: null, brands: [] }
  // SHARED Next data cache (owner directive 2026-10-21): one execution
  // serves every instance — a shop view must never wait on the database
  // for the seller's identity.
  return resolveShopSellerShared(slug)
}

const resolveShopSellerShared = unstable_cache(
  async (slug: string) => resolveShopSellerFresh(slug),
  ["shop-seller-v2"],
  { revalidate: 300, tags: ["shop", "seller"] },
)

async function resolveShopSellerFresh(
  slug: string,
): Promise<{ isPublic: boolean; seller: ShopSeller | null; brands: { id: string; name: string; slug: string | null }[] }> {
  const tenant = TENANT_ID()
  // STRICT read (withPgStrict, not withPg): this resolver is the
  // existence gate behind the public seller pages' notFound(). The
  // fail-soft withPg converts a database failure into null, which the
  // pages would read as "seller missing" and cache as a 404 for a real
  // shop. Here a failed read throws (the pages error, honestly); a
  // successful read that finds nothing still resolves null → 404.
  const out = await withPgStrict(async (c) => {
    const sRes = await c.query(
      `SELECT id::text AS id, display_name, slug, seller_type, status,
              website, approved_at::text AS approved_at,
              created_at::text AS created_at,
              banner_url, shop_description
         FROM public.sellers
        WHERE tenant_id = $1 AND LOWER(slug) = LOWER($2)
        LIMIT 1`,
      [tenant, slug],
    )
    const s = sRes.rows[0] as any
    if (!s) return null
    if (s.status !== "approved") return { isPublic: false as const, seller: null, brands: [] }
    const sellerId = String(s.id)
    const brandsRes = await c.query(
      `SELECT b.id::text AS id, b.name, b.slug
         FROM public.seller_brand_authorizations a
         JOIN public.brands b ON b.id = a.brand_id
        WHERE a.seller_id = $1::uuid
          AND a.status = 'approved'
          AND (a.valid_from IS NULL OR a.valid_from <= CURRENT_DATE)
          AND (a.valid_until IS NULL OR a.valid_until >= CURRENT_DATE)
        ORDER BY b.name ASC`,
      [sellerId],
    )
    return {
      isPublic: true as const,
      seller: {
        id: sellerId,
        displayName: String(s.display_name ?? s.slug),
        slug: String(s.slug),
        sellerType: s.seller_type ? String(s.seller_type) : null,
        website: s.website ? String(s.website) : null,
        approvedAt: s.approved_at ? String(s.approved_at) : null,
        createdAt: s.created_at ? String(s.created_at) : null,
        bannerUrl: s.banner_url ? String(s.banner_url) : null,
        shopDescription: s.shop_description ? String(s.shop_description) : null,
      } satisfies ShopSeller,
      brands: (brandsRes.rows as any[]).map((b) => ({
        id: String(b.id),
        name: String(b.name),
        slug: b.slug ? String(b.slug) : null,
      })),
    }
  })
  return out ?? { isPublic: false, seller: null, brands: [] }
}

function groupWord(groupName: string | null): string | null {
  if (!groupName) return null
  const g = groupName.toLowerCase()
  if (/food|treat|feed|nutrition|bowl|dental/.test(g)) return "Feeding"
  if (/toy|play|enrich|puzzle|fetch|interactive/.test(g)) return "Play"
  if (/groom|collar|leash|walk|bed|apparel|cloth|care|health|shampoo|hygiene|coat|nail|supplement|calm|litter/.test(g)) return "Care"
  return null
}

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
      const kindLabel = [pet?.toUpperCase(), word?.toUpperCase() ?? group?.toUpperCase()]
        .filter(Boolean)
        .join(" · ")
      const category = [pet, word].filter(Boolean).join(" ")
      out.set(p.id, { kindLabel, category })
    }
  } catch {
    /* kinds are decoration — never break the grid for them */
  }
  return out
}

function shape(p: StorefrontProduct, kinds: Map<string, { kindLabel: string; category: string }>): ShopGridProduct {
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
}

/** One page of the shop grid. Fetches limit+1 rows so hasMore is
 *  exact, and returns the shaped, kind-labeled products. */
export async function loadShopGridPage(
  seller: ShopSeller,
  isHouse: boolean,
  offset: number,
  limit: number,
): Promise<{ products: ShopGridProduct[]; hasMore: boolean }> {
  // SHARED Next data cache per (seller, page) — the catalog CTEs behind
  // the grid are the heaviest queries on the box (pg_stat_statements,
  // Oct 2026); one execution now serves every instance.
  return loadShopGridPageShared(seller, isHouse, offset, limit)
}

const loadShopGridPageShared = unstable_cache(
  async (seller: ShopSeller, isHouse: boolean, offset: number, limit: number) =>
    loadShopGridPageFresh(seller, isHouse, offset, limit),
  // v3 (2026-10-25): the non-house UNION's parameter-type fix below
  // changes what this payload contains for every non-house seller
  // (empty -> their real products) — the key bumps with it, per the
  // standing cache-key rule, which also retires any v2 entry a failed
  // read had poisoned with an empty grid.
  ["shop-grid-v3"],
  { revalidate: 300, tags: ["shop", "grid"] },
)

async function loadShopGridPageFresh(
  seller: ShopSeller,
  isHouse: boolean,
  offset: number,
  limit: number,
): Promise<{ products: ShopGridProduct[]; hasMore: boolean }> {
  const tenant = TENANT_ID()
  // STRICT read: withPg's fail-soft turned a stalled grid query into
  // an EMPTY grid — which the shared cache above then served as the
  // shop's truth for five minutes. A failed read throws (the shop page
  // errors honestly, the API answers 500); only a completed read may
  // say a shop is empty. Same rule resolveShopSeller already follows.
  const rows =
    (await withPgStrict(async (c) => {
      // MATERIALIZED GRID FIRST, house leg only (20261181): the house
      // shop's cards come from shop_grid_cards by seller_id — one
      // indexed read instead of the CARD_SQL join fan-out. Fallback
      // rule, same as the taxonomy grid: the table must be present AND
      // non-empty, else the existing CARD_SQL leg below runs. The
      // other-seller-listing exclusion from the live leg is preserved
      // (a house-stamped item another approved seller also lists is
      // not house goods); the non-house leg is untouched.
      if (isHouse) {
        let tableReady = false
        try {
          const { rows: probe } = await c.query(
            `SELECT EXISTS (SELECT 1 FROM public.shop_grid_cards LIMIT 1) AS has`,
          )
          tableReady = probe[0]?.has === true
        } catch {
          tableReady = false
        }
        if (tableReady) {
          const res = await c.query(
            `SELECT item_id::text AS id, slug, name, short_description,
                    image, NULL AS image_alt,
                    ROUND(price * 100)::int AS price_cents,
                    CASE WHEN compare_at IS NULL THEN NULL ELSE ROUND(compare_at * 100)::int END AS compare_at_price_cents,
                    is_best_seller AS is_bestseller,
                    rating_avg, rating_count
               FROM public.shop_grid_cards
              WHERE seller_id = $1
                AND NOT EXISTS (
                  SELECT 1 FROM public.seller_listings sl
                    JOIN public.sellers s ON s.id = sl.seller_id
                   WHERE sl.product_id = shop_grid_cards.item_id AND sl.tenant_id = $2
                     AND sl.status = 'approved'
                     AND COALESCE(sl.suppression_reason, '') = ''
                     AND s.tenant_id = $2 AND s.status = 'approved' AND s.id <> $1::uuid)
              ORDER BY name ASC, id ASC
              LIMIT $3 OFFSET $4`,
            [seller.id, tenant, limit + 1, offset],
          )
          return res.rows as any[]
        }
      }
      const res = isHouse
        ? await c.query(
            `SELECT * FROM (
               ${CARD_SQL}
               WHERE ci.tenant_id = $1
                 AND ci.metadata->>'seller_id' = $2::text
                 AND ci.active = true
                 AND COALESCE(ci.metadata->>'status', '') NOT IN ('rejected', 'suppressed')
                 AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> ''
                 AND NOT EXISTS (
                   SELECT 1 FROM public.seller_listings sl
                     JOIN public.sellers s ON s.id = sl.seller_id
                    WHERE sl.product_id = ci.id AND sl.tenant_id = $1
                      AND sl.status = 'approved'
                      AND COALESCE(sl.suppression_reason, '') = ''
                      AND s.tenant_id = $1 AND s.status = 'approved' AND s.id <> $2::uuid)
             ) u
             ORDER BY u.name ASC, u.id ASC
             LIMIT $3 OFFSET $4`,
            [tenant, seller.id, limit + 1, offset],
          )
        : await c.query(
            `SELECT * FROM (
               ( ${CARD_SQL}
                   JOIN public.seller_listings sl ON sl.product_id = ci.id
                  WHERE sl.tenant_id = $1 AND sl.seller_id = $2::uuid
                    AND sl.status = 'approved'
                    AND COALESCE(sl.suppression_reason, '') = ''
                    AND ci.tenant_id = $1
                    AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> '' )
               UNION
               ( ${CARD_SQL}
                  WHERE ci.tenant_id = $1
                    -- $2::text PIN (proven defect, 2026-10-25): this
                    -- UNION is ONE statement in which $2 also appears
                    -- as $2::uuid (the listings leg above). node-pg
                    -- sends parameters untyped; Postgres deduced uuid
                    -- from the cast and the bare text compare died with
                    -- 42883 "operator does not exist: text = uuid" —
                    -- so EVERY non-house shop grid read errored, the
                    -- fail-soft wrapper folded it to an empty grid, and
                    -- non-house shops rendered zero products while
                    -- their PDPs sold fine. Literal-substituted SQL can
                    -- never see this; verified in parameterized form
                    -- (original: 42883; pinned: the seller's rows).
                    -- The house CARD_SQL leg above carries the same pin
                    -- for the same reason (its NOT EXISTS compares
                    -- $2::uuid too). 'pending_review' joins the status
                    -- exclusion in THIS leg only: the listings leg
                    -- already requires an approved listing, and a
                    -- brand-held / in-review item must not leak onto
                    -- the public shop through the metadata leg.
                    AND ci.metadata->>'seller_id' = $2::text
                    AND ci.active = true
                    AND COALESCE(ci.metadata->>'status', '') NOT IN ('rejected', 'suppressed', 'pending_review')
                    AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> '' )
             ) u
             ORDER BY u.name ASC, u.id ASC
             LIMIT $3 OFFSET $4`,
            [tenant, seller.id, limit + 1, offset],
          )
      return res.rows as any[]
    })) ?? []
  const hasMore = rows.length > limit
  const products = rows.slice(0, limit).map(toProduct)
  const kinds = await loadKinds(products)
  return { products: products.map((p) => shape(p, kinds)), hasMore }
}
