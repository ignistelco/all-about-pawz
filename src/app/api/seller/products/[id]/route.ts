import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { brandGate } from "@/lib/sellers/brand-gate"
import { validateTaxonomyNodeIds } from "@/lib/sellers/taxonomy"
import {
  prefilledBrandGate,
  sellerHasVerifiedBrandAuthorization,
  brandHoldMarker,
  hardBanMessage,
  brandHoldMessage,
} from "@/lib/sellers/brand-registry"
import { sellerSectionGuard } from "@/lib/sellers/api-context";
import { bustProductFaces } from "@/lib/sellers/public-bust";

export const dynamic = "force-dynamic"

async function getSellerId(c: any, tenant: string, email: string) {
  const r = await c.query(
    `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
    [tenant, email]
  )
  return r.rows[0]?.id || null
}

function authed(req: NextRequest) {
  return cookies().then(async (store) => {
    const token = store.get(SESSION_COOKIE_NAME)?.value
    const payload = verifySessionToken(token)
    if (!payload) return null
    return (payload as any).email || ""
  })
}

// GET /api/seller/products/[id]
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const email = await authed(req)
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }
      const { rows } = await c.query(
        `SELECT ci.id, ci.name, ci.metadata, ci.active, ci.ecommerce_enabled,
                ROUND(COALESCE((SELECT price FROM public.commerce_prices
                          WHERE catalog_item_id = ci.id ORDER BY valid_from DESC LIMIT 1), 0) * 100)::int AS price_cents,
                (SELECT ROUND(compare_at_price * 100) FROM public.commerce_prices
                  WHERE catalog_item_id = ci.id ORDER BY valid_from DESC LIMIT 1)::int AS compare_at_cents
           FROM public.commerce_catalog_items ci
          WHERE ci.id = $1 AND ci.metadata->>'seller_id' = $2 LIMIT 1`,
        [id, sellerId]
      )
      if (!rows[0]) return { error: "Product not found", status: 404 }
      // The listing's storefront media (commerce_product_media) rides
      // with the product so the editor's media manager edits the same
      // rows the storefront renders.
      const media = await c.query(
        `SELECT id, media_type, url, alt_text, sort_order, is_primary
           FROM public.commerce_product_media
          WHERE tenant_id = $1 AND catalog_item_id = $2::uuid
          ORDER BY sort_order ASC`,
        [tenant, id]
      ).catch(() => ({ rows: [] as unknown[] }))
      return { product: rows[0], media: media.rows }
    })
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error) return NextResponse.json(out, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json({ error: "Failed to load product" }, { status: 500 })
  }
}

// PATCH /api/seller/products/[id]
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const email = await authed(req)
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    const tenant = TENANT_ID()
    const body = await req.json().catch(() => ({}))

    let itemSlug: string | null = null
    const out = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      // Verify ownership
      const own = await c.query(
        `SELECT id, metadata, metadata->>'slug' AS slug FROM public.commerce_catalog_items
          WHERE id = $1 AND metadata->>'seller_id' = $2 LIMIT 1`,
        [id, sellerId]
      )
      if (!own.rows[0]) return { error: "Product not found", status: 404 }
      itemSlug = own.rows[0].slug ?? null

      const meta = { ...(own.rows[0].metadata || {}) }

      // Retire / reactivate (B.10/B.11): the seller-facing on/off
      // switch for their own listing. Retire takes the item off every
      // public face — the catalog item's `active` flag is a gate on
      // the seller storefront (lib/sellers/storefront.ts leg B), the
      // PDP door, and the main shop catalog (lib/enterprise/catalog)
      // alike — and parks the governed listing as 'inactive'. The
      // listing's pre-retire governed status is recorded on the item
      // metadata so reactivate restores exactly it (an approved
      // listing comes back approved, a pending one back to review) —
      // retire/reactivate never invents or destroys a review state.
      // The review state on the item itself (metadata.status) is the
      // platform review's record and is NOT touched here.
      if (body.status !== undefined) {
        if (body.status !== "inactive" && body.status !== "active") {
          return {
            error: "status must be \"inactive\" (retire) or \"active\" (reactivate)",
            status: 400,
          }
        }
        const gov = await c.query(
          `SELECT id, status FROM public.seller_listings
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND product_id = $3::uuid
            LIMIT 1`,
          [tenant, sellerId, id]
        )
        const govRow = gov.rows[0] as { id: string; status: string | null } | undefined
        if (body.status === "inactive") {
          if (govRow && govRow.status !== "inactive") {
            meta.retired_from_status = govRow.status || "pending_review"
          }
          await c.query(
            `UPDATE public.commerce_catalog_items SET active = false, updated_at = now()
              WHERE id = $1::uuid AND tenant_id = $2`,
            [id, tenant]
          )
          if (govRow) {
            await c.query(
              `UPDATE public.seller_listings SET status = 'inactive', updated_at = now()
                WHERE id = $1::uuid`,
              [govRow.id]
            )
          }
        } else {
          const restore =
            typeof meta.retired_from_status === "string" && meta.retired_from_status
              ? meta.retired_from_status
              : "pending_review"
          delete meta.retired_from_status
          await c.query(
            `UPDATE public.commerce_catalog_items SET active = true, updated_at = now()
              WHERE id = $1::uuid AND tenant_id = $2`,
            [id, tenant]
          )
          if (govRow && govRow.status === "inactive") {
            await c.query(
              `UPDATE public.seller_listings SET status = $2, updated_at = now()
                WHERE id = $1::uuid`,
              [govRow.id, restore]
            )
          }
        }
      }

      // Shop category (taxonomy): the item's metadata.taxonomy_node_ids
      // is the predicate the /shop category grids scope by — a listing
      // with no node renders on the seller's shop page but in NO shop
      // category. The form picks from the published tree
      // (/api/seller/taxonomy); ids are validated against that same
      // tree here, so a listing can only be filed under a category the
      // shop actually renders. An empty array clears the filing.
      if (body.taxonomy_node_ids !== undefined) {
        if (!Array.isArray(body.taxonomy_node_ids)) {
          return { error: "taxonomy_node_ids must be an array of category ids", status: 400 }
        }
        const wanted = body.taxonomy_node_ids.filter(
          (x: unknown): x is string => typeof x === "string" && x.length > 0,
        )
        if (wanted.length > 0) {
          const valid = await c.query(
            `SELECT id::text AS id FROM public.taxonomy_nodes
              WHERE tenant_id = $1 AND status = 'published' AND id = ANY($2::uuid[])`,
            [tenant, wanted],
          )
          const validIds = new Set((valid.rows as { id: string }[]).map((r) => r.id))
          const bad = wanted.filter((w: string) => !validIds.has(w))
          if (bad.length > 0) {
            return {
              error: "That category is not a published shop category — pick from the category list.",
              status: 400,
            }
          }
          meta.taxonomy_node_ids = wanted
        } else {
          delete meta.taxonomy_node_ids
        }
      }

      if (body.description !== undefined) meta.description = body.description
      // Prefilled brand registry (2026-10-22): moving a listing under
      // a hard-ban brand is refused; moving it under an authorized-only
      // brand without a verified authorization applies the edit but
      // parks the listing as a held draft (stamped after the governed
      // sync below).
      let brandHold: string | null = null
      if (body.brand !== undefined) {
        const tier = await prefilledBrandGate(c, String(body.brand || ""))
        if (tier?.tier === "hard_ban") {
          return { error: hardBanMessage(tier.brand), status: 403, code: "brand_hard_ban" }
        }
        let tierHeld = false
        if (tier?.tier === "authorized_only") {
          const verified = await sellerHasVerifiedBrandAuthorization(c, tenant, String(sellerId), tier.brand)
          if (!verified) {
            tierHeld = true
            brandHold = tier.brand
          }
        }
        if (!tierHeld) {
          // Brand gate (same rule as listing creation): moving a listing
          // under a registered brand requires an approved authorization.
          const gate = await brandGate(c, tenant, String(sellerId), String(body.brand || ""))
          if (gate.optOut && !gate.allowed) {
            // Brand opt-out refusal — overrides any seller authorization.
            return {
              error: gate.optOut.strength === "ever"
                ? `Brand opt-out: "${gate.brand?.name}" has opted out of being sold on this platform. A brand's opt-out overrides seller authorizations, so listings under this brand are not permitted.`
                : `Brand opt-out: "${gate.brand?.name}" may only be sold with the brand's own approval, and your authorization is ${gate.authorizationStatus || "not on file"}.`,
              status: 403,
            }
          }
          if (gate.governed && !gate.allowed) {
            return {
              error: `Brand authorization required: "${gate.brand?.name}" is a registered brand, and your authorization is ${gate.authorizationStatus || "not on file"}.`,
              status: 403,
            }
          }
        }
        meta.brand = body.brand
      }

      if (body.taxonomy_node_ids !== undefined) {
        // Category move (taxonomy_nodes): every id must be a published
        // node of this tenant. The metadata write below carries the new
        // ids and trg_cci_taxonomy_sync re-materializes the shop's
        // category membership (commerce_catalog_item_taxonomy), so the
        // product leaves the old category page and joins the new one.
        const valid = await validateTaxonomyNodeIds(
          c as any,
          body.taxonomy_node_ids,
        )
        if (!valid) {
          return {
            error: "Unknown category: choose a category from the shop taxonomy.",
            status: 400,
          }
        }
        meta.taxonomy_node_ids = valid
      }

      await c.query(
        `UPDATE public.commerce_catalog_items
            SET name = COALESCE($3, name), metadata = $4, updated_at = now()
          WHERE id = $1 AND tenant_id = $2`,
        [id, tenant, body.name?.trim() || null, JSON.stringify(meta)]
      )

      if (body.price_cents !== undefined && body.price_cents >= 0) {
        // commerce_prices.price_list_id is NOT NULL with no default
        // (live-verified) — every price row must name its list. The
        // seller's prices belong to the tenant's active RETAIL list:
        // the list all 14.5k live rows carry and the storefront's
        // price join prefers. Omitting it made every priced write
        // throw. compare_at_price is the modeled sale price: the shop
        // renders the price as a sale (struck-through compare-at)
        // exactly when compare_at_price > price.
        const compareAt =
          typeof body.compare_at_cents === "number" && body.compare_at_cents > 0
            ? body.compare_at_cents / 100
            : null
        await c.query(
          `INSERT INTO public.commerce_prices
             (tenant_id, price_list_id, catalog_item_id, price, compare_at_price, valid_from)
           VALUES ($1,
                   (SELECT id FROM public.commerce_price_lists
                     WHERE tenant_id = $1 AND code = 'RETAIL' AND active = true LIMIT 1),
                   $2, $3, $4, now())
           ON CONFLICT (catalog_item_id, price_list_id)
           DO UPDATE SET price = EXCLUDED.price,
                         compare_at_price = EXCLUDED.compare_at_price,
                         valid_from = now()`,
          [tenant, id, body.price_cents / 100, compareAt]
        )
      }

      // Keep the governed listing record (seller_listings — the row
      // the review queue, quality, and inventory surfaces read) in step
      // with the storefront item, so an edit here is the same edit
      // everywhere. Only fields the caller actually sent move.
      const govSets: string[] = []
      const govParams: unknown[] = [tenant, sellerId, id]
      const govAdd = (col: string, value: unknown) => {
        govParams.push(value)
        govSets.push(`${col} = $${govParams.length}`)
      }
      if (typeof body.name === "string" && body.name.trim()) govAdd("title", body.name.trim())
      if (body.description !== undefined) govAdd("description", body.description || null)
      if (body.brand !== undefined) govAdd("brand", body.brand || null)
      if (body.price_cents !== undefined && body.price_cents >= 0) {
        govAdd("price", body.price_cents / 100)
      }
      if (govSets.length > 0) {
        await c.query(
          `UPDATE public.seller_listings
              SET ${govSets.join(", ")}, updated_at = now()
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND product_id = $3::uuid`,
          govParams
        )
      }
      if (brandHold) {
        // The edit stands; the listing is parked until the desk
        // verifies the seller's authorization for this brand.
        await c.query(
          `UPDATE public.seller_listings
              SET status = 'pending_review', suppression_reason = $4, updated_at = now()
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND product_id = $3::uuid`,
          [tenant, sellerId, id, brandHoldMarker(brandHold)]
        )
        return { ok: true, held: true, brand: brandHold, message: brandHoldMessage(brandHold) }
      }
      if (body.brand !== undefined) {
        // Brand moved away from a held brand: the hold's reason is
        // gone with the brand — clear the stale marker (the listing's
        // review status itself is left exactly as it stands).
        await c.query(
          `UPDATE public.seller_listings
              SET suppression_reason = NULL, updated_at = now()
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND product_id = $3::uuid
              AND suppression_reason LIKE 'brand_hold:%'
              AND regexp_replace(lower(substring(suppression_reason from 12)), '[^a-z0-9]', '', 'g')
                  <> regexp_replace(lower($4), '[^a-z0-9]', '', 'g')`,
          [tenant, sellerId, id, String(body.brand || "")]
        )
      }
      return { ok: true }
    })
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error) return NextResponse.json(out, { status: (out as any).status || 500 })
    // The edit is public the moment it lands: bust the shop faces so
    // the new price / retire / category shows on the public store and
    // this seller's shop page on the platform's freshness contract,
    // not on the daily ISR TTL.
    bustProductFaces(itemSlug)
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json({ error: "Failed to update product" }, { status: 500 })
  }
}

// DELETE /api/seller/products/[id] — remove one of the seller's OWN
// listings end to end: the catalog item, its price history, its
// storefront media, and its governed record (seller_listings plus the
// inventory row, movements, and governed media keyed to it). Ownership
// is the same metadata->>'seller_id' check every other verb here uses;
// another seller's id is a 404, never a delete.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const email = await authed(req)
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    const tenant = TENANT_ID()

    let itemSlug: string | null = null
    const out = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const own = await c.query(
        `SELECT id, metadata->>'slug' AS slug FROM public.commerce_catalog_items
          WHERE id = $1 AND metadata->>'seller_id' = $2 LIMIT 1`,
        [id, sellerId]
      )
      if (!own.rows[0]) return { error: "Product not found", status: 404 }
      itemSlug = own.rows[0].slug ?? null

      // Governed record first (its children key off seller_listings.id).
      const gov = await c.query(
        `SELECT id FROM public.seller_listings
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND product_id = $3::uuid`,
        [tenant, sellerId, id]
      )
      for (const g of gov.rows as { id: string }[]) {
        await c.query(`DELETE FROM public.seller_listing_media WHERE tenant_id = $1 AND listing_id = $2::uuid`, [tenant, g.id])
        await c.query(`DELETE FROM public.seller_inventory_movements WHERE tenant_id = $1 AND seller_id = $2::uuid AND listing_id = $3::uuid`, [tenant, sellerId, g.id])
        await c.query(`DELETE FROM public.seller_inventory WHERE tenant_id = $1 AND seller_id = $2::uuid AND listing_id = $3::uuid`, [tenant, sellerId, g.id])
        await c.query(`DELETE FROM public.seller_replenishment_recommendations WHERE tenant_id = $1 AND seller_id = $2::uuid AND listing_id = $3::uuid`, [tenant, sellerId, g.id])
      }
      await c.query(
        `DELETE FROM public.seller_listings WHERE tenant_id = $1 AND seller_id = $2::uuid AND product_id = $3::uuid`,
        [tenant, sellerId, id]
      )
      await c.query(`DELETE FROM public.commerce_product_media WHERE tenant_id = $1 AND catalog_item_id = $2::uuid`, [tenant, id])
      await c.query(`DELETE FROM public.commerce_prices WHERE tenant_id = $1 AND catalog_item_id = $2::uuid`, [tenant, id])
      await c.query(
        `DELETE FROM public.commerce_catalog_items WHERE id = $1::uuid AND tenant_id = $2 AND metadata->>'seller_id' = $3`,
        [id, tenant, sellerId]
      )
      return { ok: true }
    })
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error) return NextResponse.json(out, { status: (out as any).status || 500 })
    bustProductFaces(itemSlug)
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json({ error: "Failed to delete product" }, { status: 500 })
  }
}
