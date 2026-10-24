import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { brandGate } from "@/lib/sellers/brand-gate"
import {
  prefilledBrandGate,
  sellerHasVerifiedBrandAuthorization,
  markListingBrandHeld,
  hardBanMessage,
  brandHoldMessage,
} from "@/lib/sellers/brand-registry"
import {
  ensureSellerListingRow,
  ensureSellerInventoryRow,
} from "@/lib/sellers/inventory-entrance"
import { provisionSellerListing } from "@/lib/sellers/listing-provision"
import { validateTaxonomyNodeIds } from "@/lib/sellers/taxonomy"
import type { SellerQueryFn } from "@/lib/sellers/attribution"
import { sellerSectionGuard } from "@/lib/sellers/api-context";
import { bustPublicShopFaces } from "@/lib/sellers/public-bust";

export const dynamic = "force-dynamic"

// GET /api/seller/products — seller's product catalog
export async function GET(req: NextRequest) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
    const payload = verifySessionToken(token)
    if (!payload) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    }

    const email = (payload as any).email || ""
    const tenant = TENANT_ID()
    const scope = req.nextUrl.searchParams.get("scope") || ""
    const q = (req.nextUrl.searchParams.get("q") || "").trim()

    const out = await withPg(async (c) => {
      const sellerRes = await c.query(
        `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
        [tenant, email]
      )
      const seller = sellerRes.rows[0]
      if (!seller) return { products: [] }

      // Match Catalog: search the PLATFORM catalog (this tenant's items
      // from every seller) so a seller can base a listing on an existing
      // product. Read-only search — creating still goes through POST.
      if (scope === "platform") {
        const { rows } = await c.query(
          `SELECT ci.id, ci.name, ci.metadata->>'slug' AS slug,
                  ci.metadata->>'status' AS status,
                  ci.metadata->>'brand' AS brand,
                  (ci.metadata->>'seller_id' = $2) AS mine,
                  ROUND(COALESCE((SELECT price FROM public.commerce_prices
                            WHERE catalog_item_id = ci.id
                            ORDER BY valid_from DESC LIMIT 1), 0) * 100)::int AS price_cents
             FROM public.commerce_catalog_items ci
            WHERE ci.tenant_id = $1
              AND ($3 = '' OR ci.name ILIKE '%' || $3 || '%')
            ORDER BY ci.name
            LIMIT 25`,
          [tenant, seller.id, q]
        )
        return { products: rows }
      }

      const { rows } = await c.query(
        `SELECT ci.id, ci.name, ci.metadata->>'slug' AS slug,
                ci.metadata->>'status' AS status,
                ci.active AS active,
                COALESCE(NULLIF(ci.sku, ''), ci.metadata->>'sku', '') AS sku,
                COALESCE((SELECT url FROM public.commerce_product_media
                          WHERE catalog_item_id = ci.id AND is_primary
                          ORDER BY sort_order LIMIT 1), '') AS image,
                ROUND(COALESCE((SELECT price FROM public.commerce_prices
                          WHERE catalog_item_id = ci.id
                          ORDER BY valid_from DESC LIMIT 1), 0) * 100)::int AS price_cents,
                -- Stock + health come from the governed record
                -- (seller_listings → seller_inventory): the same rows
                -- the inventory and quality surfaces read, so the
                -- listings table never disagrees with them. NULL when
                -- the listing has no governed record yet.
                (SELECT inv.available
                   FROM public.seller_listings sl
                   JOIN public.seller_inventory inv
                     ON inv.listing_id = sl.id
                    AND inv.tenant_id = sl.tenant_id
                    AND inv.seller_id = sl.seller_id
                  WHERE sl.product_id = ci.id AND sl.seller_id = $1::uuid
                  LIMIT 1) AS stock,
                (SELECT sl.health_score
                   FROM public.seller_listings sl
                  WHERE sl.product_id = ci.id AND sl.seller_id = $1::uuid
                  LIMIT 1) AS health_score,
                -- Buy-box posture for this SKU: how many offers in the
                -- tenant carry the same SKU (the platform's canonical
                -- match key) and the lowest live price among them.
                (SELECT count(*)::int
                   FROM public.commerce_catalog_items o
                  WHERE o.tenant_id = ci.tenant_id
                    AND COALESCE(NULLIF(o.sku, ''), o.metadata->>'sku', '') <> ''
                    AND COALESCE(NULLIF(o.sku, ''), o.metadata->>'sku', '')
                        = COALESCE(NULLIF(ci.sku, ''), ci.metadata->>'sku', '')) AS offers_count,
                (SELECT ROUND(min(p.price) * 100)::int
                   FROM public.commerce_catalog_items o
                   JOIN public.commerce_prices p ON p.catalog_item_id = o.id
                  WHERE o.tenant_id = ci.tenant_id
                    AND COALESCE(NULLIF(o.sku, ''), o.metadata->>'sku', '') <> ''
                    AND COALESCE(NULLIF(o.sku, ''), o.metadata->>'sku', '')
                        = COALESCE(NULLIF(ci.sku, ''), ci.metadata->>'sku', '')) AS lowest_price_cents
           FROM public.commerce_catalog_items ci
          WHERE ci.metadata->>'seller_id' = $1::text
          ORDER BY ci.name
          LIMIT 200`,
        [seller.id]
      )
      return { products: rows }
    })

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load products" },
      { status: 500 }
    )
  }
}

// POST /api/seller/products — create a product listing. Owner policy
// (2026-10-16): seller approval is the only gate — an approved seller's
// listing publishes immediately at creation, fully provisioned into
// the main shop by lib/sellers/listing-provision.ts. No review queue.
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
    const payload = verifySessionToken(token)
    if (!payload) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    }

    const email = (payload as any).email || ""
    const tenant = TENANT_ID()
    const body = await req.json().catch(() => ({}))
    const { name, description, price_cents, brand, sku } = body
    const matchProductId =
      typeof body.match_product_id === "string" ? body.match_product_id : ""

    if (!matchProductId && !name?.trim()) {
      return NextResponse.json({ error: "Product name is required" }, { status: 400 })
    }

    const out = await withPg(async (c) => {
      const sellerRes = await c.query(
        `SELECT id, status FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
        [tenant, email]
      )
      const seller = sellerRes.rows[0]
      if (!seller) return { error: "Seller not found", status: 404 }
      // The only gate (owner policy): the seller's own approval. An
      // approved seller's listings are born live ('approved' — the
      // state every public reader requires); anyone else's wait in
      // 'pending_review' because THEY are not yet approved to sell.
      const sellerApproved = String(seller.status || "") === "approved"
      const bornStatus = sellerApproved ? "approved" : "pending_review"

      // Match Catalog attach (B.4): the catalog is canonical — when
      // the seller matches a product the platform already carries,
      // their offer ATTACHES to that product as a governed listing
      // (seller_listings.product_id) at their price; no competing
      // duplicate item is created. This is the imports route's matched
      // leg, exposed to the interactive Match Catalog surface. The
      // seller's own item (metadata->>'seller_id' = them) is not a
      // match — it is already theirs.
      if (matchProductId) {
        const mRes = await c.query(
          `SELECT ci.id, ci.name, ci.sku, ci.brand, ci.metadata,
                  ROUND(COALESCE((SELECT price FROM public.commerce_prices
                            WHERE catalog_item_id = ci.id
                            ORDER BY valid_from DESC LIMIT 1), 0) * 100)::int AS price_cents
             FROM public.commerce_catalog_items ci
            WHERE ci.id = $1::uuid AND ci.tenant_id = $2 LIMIT 1`,
          [matchProductId, tenant]
        )
        const item = mRes.rows[0] as Record<string, unknown> | undefined
        if (!item) return { error: "That product is no longer in the catalog", status: 404 }
        const itemMeta = (item.metadata || {}) as Record<string, unknown>
        if (String(itemMeta.seller_id || "") === String(seller.id)) {
          return { error: "That product is already your own listing", status: 409 }
        }
        const itemBrand = String(item.brand || itemMeta.brand || "")
        // Prefilled brand registry (2026-10-22): a hard-ban brand is
        // blocked outright; an authorized-only brand without a
        // verified authorization attaches as a HELD offer.
        const tier = await prefilledBrandGate(c, itemBrand)
        if (tier?.tier === "hard_ban") {
          return { error: hardBanMessage(tier.brand), status: 403, code: "brand_hard_ban" }
        }
        if (tier?.tier === "authorized_only") {
          const verified = await sellerHasVerifiedBrandAuthorization(c, tenant, String(seller.id), tier.brand)
          if (!verified) {
            const q: SellerQueryFn = async (sql, params) =>
              (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[]
            const offerPriceCents =
              typeof price_cents === "number" && price_cents > 0
                ? Math.round(price_cents)
                : Number(item.price_cents ?? 0)
            const listing = await ensureSellerListingRow(q, {
              tenantId: tenant,
              sellerId: String(seller.id),
              productId: String(item.id),
              sku: String(item.sku || itemMeta.sku || ""),
              title: String(item.name || ""),
              description: typeof itemMeta.description === "string" ? itemMeta.description : null,
              brand: itemBrand || null,
              priceDollars: offerPriceCents > 0 ? offerPriceCents / 100 : null,
              stock: 0,
              status: "pending_review",
            })
            await ensureSellerInventoryRow(q, {
              tenantId: tenant,
              sellerId: String(seller.id),
              listingId: listing.listingId,
              sku: String(item.sku || itemMeta.sku || ""),
              initialAvailable: 0,
            })
            await markListingBrandHeld(c, tenant, String(seller.id), listing.listingId, tier.brand)
            return {
              id: String(item.id), matched: true, listing_id: listing.listingId,
              held: true, brand: tier.brand, message: brandHoldMessage(tier.brand),
            }
          }
        }
        const gate = await brandGate(c, tenant, String(seller.id), itemBrand)
        if (gate.optOut && !gate.allowed) {
          return {
            error: gate.optOut.strength === "ever"
              ? `Brand opt-out: "${gate.brand?.name}" has opted out of being sold on this platform. A brand's opt-out overrides seller authorizations, so listings under this brand are not permitted.`
              : `Brand opt-out: "${gate.brand?.name}" may only be sold with the brand's own approval. Your authorization is ${gate.authorizationStatus || "not on file"} — once an approved authorization is on file, you can list under this brand.`,
            status: 403,
          }
        }
        if (gate.governed && !gate.allowed) {
          return {
            error: `Brand authorization required: "${gate.brand?.name}" is a registered brand, and your authorization is ${gate.authorizationStatus || "not on file"}. Request authorization under Brands → Authorizations — once the platform approves it, you can list under this brand.`,
            status: 403,
          }
        }
        const offerPriceCents =
          typeof price_cents === "number" && price_cents > 0
            ? Math.round(price_cents)
            : Number(item.price_cents ?? 0)
        const q: SellerQueryFn = async (sql, params) =>
          (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[]
        const listing = await ensureSellerListingRow(q, {
          tenantId: tenant,
          sellerId: String(seller.id),
          productId: String(item.id),
          sku: String(item.sku || itemMeta.sku || ""),
          title: String(item.name || ""),
          description: typeof itemMeta.description === "string" ? itemMeta.description : null,
          brand: itemBrand || null,
          priceDollars: offerPriceCents > 0 ? offerPriceCents / 100 : null,
          stock: 0,
          status: bornStatus,
        })
        await ensureSellerInventoryRow(q, {
          tenantId: tenant,
          sellerId: String(seller.id),
          listingId: listing.listingId,
          sku: String(item.sku || itemMeta.sku || ""),
          initialAvailable: 0,
        })
        return { id: String(item.id), matched: true, listing_id: listing.listingId }
      }

      // Prefilled brand registry (2026-10-22) — consulted FIRST:
      // hard-ban brands are blocked outright (nothing is written);
      // authorized-only brands without a verified authorization are
      // saved as a HELD draft (the bare shape, parked at
      // pending_review with the hold marker) and release when the desk
      // verifies the seller's proof.
      const tier = await prefilledBrandGate(c, brand)
      if (tier?.tier === "hard_ban") {
        return { error: hardBanMessage(tier.brand), status: 403, code: "brand_hard_ban" }
      }
      if (tier?.tier === "authorized_only") {
        const verified = await sellerHasVerifiedBrandAuthorization(c, tenant, String(seller.id), tier.brand)
        if (!verified) {
          const q: SellerQueryFn = async (sql, params) =>
            (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[]
          const heldProvision = await provisionSellerListing(q, {
            tenantId: tenant,
            sellerId: String(seller.id),
            sellerApproved: false,
            title: name.trim(),
            brand: brand || null,
            sku: typeof sku === "string" ? sku : null,
            gtin: typeof body.gtin === "string" ? body.gtin : null,
            description: description || null,
            priceDollars:
              typeof price_cents === "number" && price_cents > 0 ? price_cents / 100 : null,
            compareAtDollars:
              typeof body.compare_at_cents === "number" && body.compare_at_cents > 0
                ? body.compare_at_cents / 100
                : null,
            taxonomyNodeIds: Array.isArray(body.taxonomy_node_ids)
              ? body.taxonomy_node_ids.filter((x: unknown): x is string => typeof x === "string")
              : null,
            stock: 0,
          })
          if ("conflict" in heldProvision) {
            return { error: heldProvision.conflict, status: 409 }
          }
          await markListingBrandHeld(c, tenant, String(seller.id), heldProvision.listingId, tier.brand)
          const existingGate = await brandGate(c, tenant, String(seller.id), tier.brand)
          return {
            id: heldProvision.catalogItemId,
            slug: heldProvision.slug,
            listing_id: heldProvision.listingId,
            held: true,
            brand: tier.brand,
            authorization_status: existingGate.authorizationStatus,
            message: brandHoldMessage(tier.brand),
          }
        }
      }

      // Brand gate: a brand in the platform registry may only be
      // listed under with an approved authorization (the platform
      // decides who may sell a brand — no authorization, no listing).
      const gate = await brandGate(c, tenant, String(seller.id), brand)
      if (gate.optOut && !gate.allowed) {
        // Brand opt-out refusal — the opt-out layer decided this, and
        // it overrides any seller authorization (Sunny's ordering).
        return {
          error: gate.optOut.strength === "ever"
            ? `Brand opt-out: "${gate.brand?.name}" has opted out of being sold on this platform. A brand's opt-out overrides seller authorizations, so listings under this brand are not permitted.`
            : `Brand opt-out: "${gate.brand?.name}" may only be sold with the brand's own approval. Your authorization is ${gate.authorizationStatus || "not on file"} — once an approved authorization is on file, you can list under this brand.`,
          status: 403,
        }
      }
      if (gate.governed && !gate.allowed) {
        return {
          error: `Brand authorization required: "${gate.brand?.name}" is a registered brand, and your authorization is ${gate.authorizationStatus || "not on file"}. Request authorization under Brands → Authorizations — once the platform approves it, you can list under this brand.`,
          status: 403,
        }
      }

      // Create + provision (owner policy: publish at creation for an
      // approved seller). listing-provision.ts owns the whole write:
      // the catalog item with seller attribution, the ERP chain and
      // shop flags when the seller is approved, the RETAIL price row
      // in dollars (price_list_id named — the earlier repair — and the
      // price converted from the API's cents, matching
      // seller_listings.price's dollars), and the governed listing +
      // inventory entrance (tree §3: seller_listings is the row every
      // inventory reader joins on, and seller_inventory the row the
      // stock editor adjusts from the moment the listing exists).
      // Idempotent on SKU: re-creating with an existing seller SKU
      // links/updates that listing instead of duplicating it.
      const q: SellerQueryFn = async (sql, params) =>
        (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[]
      // Category (taxonomy_nodes) — the product's shop address. When the
      // payload names categories, every id must be a published node of
      // this tenant; an unknown id fails the publish instead of filing
      // the product where no shop category page will ever render it.
      let taxonomyNodeIds: string[] | null = null
      if (body.taxonomy_node_ids !== undefined && body.taxonomy_node_ids !== null) {
        taxonomyNodeIds = await validateTaxonomyNodeIds(
          c as any,
          body.taxonomy_node_ids,
        )
        if (!taxonomyNodeIds) {
          return {
            error: "Unknown category: choose a category from the shop taxonomy.",
            status: 400,
          }
        }
      }
      const provisioned = await provisionSellerListing(q, {
        tenantId: tenant,
        sellerId: String(seller.id),
        sellerApproved,
        title: name.trim(),
        brand: brand || null,
        sku: typeof sku === "string" ? sku : null,
        gtin: typeof body.gtin === "string" ? body.gtin : null,
        description: description || null,
        priceDollars:
          typeof price_cents === "number" && price_cents > 0
            ? price_cents / 100
            : null,
        compareAtDollars:
          typeof body.compare_at_cents === "number" && body.compare_at_cents > 0
            ? body.compare_at_cents / 100
            : null,
        taxonomyNodeIds,
        stock: 0,
      })
      if ("conflict" in provisioned) {
        return { error: provisioned.conflict, status: 409 }
      }
      return {
        id: provisioned.catalogItemId,
        slug: provisioned.slug,
        listing_id: provisioned.listingId,
        shop_linked: provisioned.shopLinked,
      }
    })

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    if ((out as any).error) {
      return NextResponse.json(out, { status: (out as any).status || 500 })
    }
    // A new listing is public at creation (the writer busts the shop
    // paths, but the seller signature + governed-listing stamps land
    // after the writer returns) — bust again so the finished record is
    // what the public faces re-render.
    bustPublicShopFaces()
    return NextResponse.json(out, { status: 201 })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create product" },
      { status: 500 }
    )
  }
}
