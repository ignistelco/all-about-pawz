import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { brandGate } from "@/lib/sellers/brand-gate"
import {
  ensureSellerListingRow,
  ensureSellerInventoryRow,
} from "@/lib/sellers/inventory-entrance"
import type { SellerQueryFn } from "@/lib/sellers/attribution"
import { sellerSectionGuard } from "@/lib/sellers/api-context";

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
                  COALESCE((SELECT price FROM public.commerce_prices
                            WHERE catalog_item_id = ci.id
                            ORDER BY valid_from DESC LIMIT 1), 0)::int AS price_cents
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
                COALESCE((SELECT price FROM public.commerce_prices
                          WHERE catalog_item_id = ci.id
                          ORDER BY valid_from DESC LIMIT 1), 0)::int AS price_cents,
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
                (SELECT min(p.price)::int
                   FROM public.commerce_catalog_items o
                   JOIN public.commerce_prices p ON p.catalog_item_id = o.id
                  WHERE o.tenant_id = ci.tenant_id
                    AND COALESCE(NULLIF(o.sku, ''), o.metadata->>'sku', '') <> ''
                    AND COALESCE(NULLIF(o.sku, ''), o.metadata->>'sku', '')
                        = COALESCE(NULLIF(ci.sku, ''), ci.metadata->>'sku', '')) AS lowest_price_cents
           FROM public.commerce_catalog_items ci
          WHERE ci.metadata->>'seller_id' = $1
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

// POST /api/seller/products — create a product listing (goes to review queue)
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
        `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
        [tenant, email]
      )
      const seller = sellerRes.rows[0]
      if (!seller) return { error: "Seller not found", status: 404 }

      // Match Catalog attach (B.4): the catalog is canonical — when
      // the seller matches a product the platform already carries,
      // their offer ATTACHES to that product as a governed listing
      // (seller_listings.product_id) at their price, pending review;
      // no competing duplicate item is created. This is the imports
      // route's matched leg, exposed to the interactive Match Catalog
      // surface. The seller's own item (metadata->>'seller_id' = them)
      // is not a match — it is already theirs.
      if (matchProductId) {
        const mRes = await c.query(
          `SELECT ci.id, ci.name, ci.sku, ci.brand, ci.metadata,
                  COALESCE((SELECT price FROM public.commerce_prices
                            WHERE catalog_item_id = ci.id
                            ORDER BY valid_from DESC LIMIT 1), 0)::int AS price_cents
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
          status: "pending_review",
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

      // Create catalog item with seller attribution, pending review
      const slug = name.toLowerCase().trim()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/[\s_]+/g, "-")
        .replace(/-+/g, "-")
        .substring(0, 120)

      const { rows } = await c.query(
        `INSERT INTO public.commerce_catalog_items
           (tenant_id, sku, name, metadata)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [
          tenant,
          String(sku || ""),
          name.trim(),
          JSON.stringify({
            slug,
            seller_id: seller.id,
            brand: brand || "",
            sku: sku || "",
            description: description || "",
            status: "pending_review",
          }),
        ]
      )
      const itemId = rows[0].id

      // Create initial price if provided. commerce_prices
      // .price_list_id is NOT NULL with no default (live-verified) —
      // the row must name the tenant's active RETAIL list, the list
      // every live price row carries and the storefront prefers;
      // omitting it made every priced create throw.
      if (price_cents > 0) {
        const compareAt =
          typeof body.compare_at_cents === "number" && body.compare_at_cents > 0
            ? Math.round(body.compare_at_cents)
            : null
        await c.query(
          `INSERT INTO public.commerce_prices
             (tenant_id, price_list_id, catalog_item_id, price, compare_at_price, valid_from)
           VALUES ($1,
                   (SELECT id FROM public.commerce_price_lists
                     WHERE tenant_id = $1 AND code = 'RETAIL' AND active = true LIMIT 1),
                   $2, $3, $4, now())`,
          [tenant, itemId, price_cents, compareAt]
        )
      }

      // Inventory entrance (tree §3): the listing gets its governed
      // listing record (seller_listings — the row every inventory reader
      // joins on, and the review/quality readers besides) and its
      // seller_inventory row at zero stock, so the stock editor has a
      // row to adjust from the moment the listing exists. Failure-
      // isolated: the listing was created; a failed entrance is logged,
      // never a failed listing.
      try {
        const q: SellerQueryFn = async (sql, params) =>
          (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[]
        const listing = await ensureSellerListingRow(q, {
          tenantId: tenant,
          sellerId: String(seller.id),
          productId: String(itemId),
          sku: String(sku || ""),
          title: name.trim(),
          description: description || null,
          brand: brand || null,
          priceDollars: price_cents > 0 ? price_cents / 100 : null,
          stock: 0,
          status: "pending_review",
        })
        await ensureSellerInventoryRow(q, {
          tenantId: tenant,
          sellerId: String(seller.id),
          listingId: listing.listingId,
          sku: String(sku || ""),
          initialAvailable: 0,
        })
      } catch (e) {
        console.error(
          "[seller/products] inventory entrance failed:",
          e instanceof Error ? e.message : e,
        )
      }

      return { id: itemId, slug }
    })

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    if ((out as any).error) {
      return NextResponse.json(out, { status: (out as any).status || 500 })
    }
    return NextResponse.json(out, { status: 201 })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create product" },
      { status: 500 }
    )
  }
}
