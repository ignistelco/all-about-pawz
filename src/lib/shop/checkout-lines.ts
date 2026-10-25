import "server-only"
import { pgQuery } from "@/lib/pg"
import { getCatalogProductById, type CatalogProduct } from "@/lib/enterprise/catalog"

// ============================================================================
// shop/checkout-lines.ts — server-side bag-line resolution, shared by the
// shop checkout route and the coupon validation endpoint so a quoted
// discount and the charged discount can never drift apart (the same
// doctrine promotions.ts applies to the POS pre-check vs the register).
//
// Every price is re-verified SERVER-SIDE (client prices are never
// trusted). The storefront sells the LIVE feed catalog (products +
// product_variants — the same uuid ids every card and PDP links to), so
// every bag item is resolved there FIRST in one batched query. Legacy
// enterprise ids fall back to getCatalogProductById.
//
// A third bridge covers CJ variant records: each variant of a CJ family
// is its own commerce_catalog_items record — the PDP buy box sells the
// SELECTED variant by that record's id — but non-canonical records are
// inactive as standalone listings by design, so neither listing bridge
// above can see them. The family-variant bridge resolves such a record
// at its OWN price/name/image, only while its family has a live
// canonical listing (active + ecommerce-enabled + sellable sibling with
// the same cj_pid); a variant of a delisted family stays unresolvable.
// ============================================================================

export type ResolvedShopLine = {
  productId: string
  name: string
  quantity: number
  // Server-verified unit price in cents. Null only in the legacy corner
  // where a managed Stripe price exists but no catalog price is on file —
  // the subtotal treats it as 0, exactly as the checkout always has.
  unitCents: number | null
  image: string | null
  stripePriceId: string | null
  // commerce_catalog_items id — the id promotion scope targets resolve
  // against (null when the line could not be bridged to the catalog).
  catalogItemId: string | null
  // Reship (subscribe & save) eligibility — the catalog's
  // autoship_eligible flag, the same signal the retired express route
  // read as `consumable`. The intent route applies the Reship discount
  // only to a single-line order whose line carries this flag.
  reshipEligible?: boolean
}

export type ResolveShopLinesResult =
  | { ok: true; lines: ResolvedShopLine[]; subtotalCents: number }
  | { ok: false; status: number; error: string }

// The enterprise CatalogProduct already carries the active price
// (priceCents), the compare-at reference, stock-on-hand, and the Stripe
// price id. No client-side price parsing is trusted.
function activePriceCents(p: CatalogProduct): number | null {
  return p.priceCents > 0 ? p.priceCents : null
}

export async function resolveShopLines(
  items: Array<{ productId?: unknown; id?: unknown; quantity?: unknown; qty?: unknown }>,
  opts: { freeShipping: boolean },
): Promise<ResolveShopLinesResult> {
  // ------------------------------------------------------------------
  // Server-side product + price verification (client prices are NEVER
  // trusted). The storefront sells the LIVE feed catalog, whose ids hit
  // BOTH bridges of the normalized enterprise catalog:
  //   - ep.id = the original feed products.id (migration preserved ids),
  //     so erp_products.id = ANY(ids) resolves every feed item.
  //   - ci.id = the storefront PK for hand-curated items.
  // Price = commerce_prices on the active RETAIL list, falling back to
  // erp_product_skus.unit_price; image = primary commerce_product_media.
  // ------------------------------------------------------------------
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const itemIds = items.map((it) => String(it.productId || it.id || ""))
  const feedIds = [...new Set(itemIds.filter((id: string) => isUuid.test(id)))]

  const entRows = feedIds.length
    ? await pgQuery<Record<string, unknown>>(
        `SELECT ep.id::text AS id, ci.id::text AS catalog_item_id, ci.name AS name,
                (SELECT mm.url FROM commerce_product_media mm
                  WHERE mm.catalog_item_id = ci.id
                  ORDER BY mm.is_primary DESC, mm.sort_order ASC NULLS LAST
                  LIMIT 1) AS image,
                COALESCE(cp.price, es.unit_price) AS price,
                COALESCE(cp.shipping_cost, 0) AS ship,
                COALESCE((ep.metadata->>'autoship_eligible')::bool, false) AS consumable
           FROM erp_products ep
           JOIN erp_product_skus es ON es.product_id = ep.id AND es.is_active = true
           JOIN commerce_catalog_items ci ON ci.sku_id = es.id
             AND ci.active = true AND ci.ecommerce_enabled = true AND ci.sellable = true
           LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
             AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
             AND (cp.valid_to IS NULL OR cp.valid_to >= now())
          WHERE ep.id = ANY($1::uuid[]) AND ep.is_active = true
          ORDER BY ep.id, COALESCE(cp.price, es.unit_price) ASC`,
        [feedIds],
      )
    : []
  const entRows2 = feedIds.length
    ? await pgQuery<Record<string, unknown>>(
        `SELECT ci.id::text AS id, ci.id::text AS catalog_item_id, ci.name AS name,
                (SELECT mm.url FROM commerce_product_media mm
                  WHERE mm.catalog_item_id = ci.id
                  ORDER BY mm.is_primary DESC, mm.sort_order ASC NULLS LAST
                  LIMIT 1) AS image,
                COALESCE(cp.price, es.unit_price) AS price,
                COALESCE(cp.shipping_cost, 0) AS ship,
                COALESCE((SELECT (epx.metadata->>'autoship_eligible')::bool FROM erp_products epx WHERE epx.id = es.product_id), false) AS consumable
           FROM commerce_catalog_items ci
           JOIN erp_product_skus es ON es.id = ci.sku_id AND es.is_active = true
           LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
             AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
             AND (cp.valid_to IS NULL OR cp.valid_to >= now())
          WHERE ci.id = ANY($1::uuid[]) AND ci.active = true AND ci.ecommerce_enabled = true AND ci.sellable = true`,
        [feedIds],
      )
    : []
  // Family-variant bridge (see header): CJ variant records are inactive
  // standalone listings, so the two bridges above miss them. Resolve a
  // variant record at its own price only while its family is live.
  const variantRows = feedIds.length
    ? await pgQuery<Record<string, unknown>>(
        `SELECT ci.id::text AS id, ci.id::text AS catalog_item_id, ci.name AS name,
                (SELECT mm.url FROM commerce_product_media mm
                  WHERE mm.catalog_item_id = ci.id
                  ORDER BY mm.is_primary DESC, mm.sort_order ASC NULLS LAST
                  LIMIT 1) AS image,
                COALESCE(cp.price, es.unit_price) AS price,
                COALESCE(cp.shipping_cost, 0) AS ship,
                COALESCE((SELECT (epx.metadata->>'autoship_eligible')::bool FROM erp_products epx WHERE epx.id = es.product_id), false) AS consumable
           FROM commerce_catalog_items ci
           JOIN erp_product_skus es ON es.id = ci.sku_id AND es.is_active = true
           LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
             AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
             AND (cp.valid_to IS NULL OR cp.valid_to >= now())
          WHERE ci.id = ANY($1::uuid[])
            AND COALESCE(ci.metadata->>'cj_pid', ci.metadata->>'family_key') IS NOT NULL
            AND EXISTS (SELECT 1 FROM commerce_catalog_items sib
                         WHERE sib.tenant_id = ci.tenant_id
                           AND COALESCE(sib.metadata->>'cj_pid', sib.metadata->>'family_key') = COALESCE(ci.metadata->>'cj_pid', ci.metadata->>'family_key')
                           AND sib.active = true AND sib.ecommerce_enabled = true AND sib.sellable = true)`,
        [feedIds],
      )
    : []
  const feedById = new Map<string, Record<string, unknown>>()
  // Rows arrive cheapest-first per product — keep the FIRST (canonical) row.
  for (const r of entRows) if (!feedById.has(String(r.id))) feedById.set(String(r.id), r)
  for (const r of entRows2) if (!feedById.has(String(r.id))) feedById.set(String(r.id), r)
  // Variant rows share the feed rows' column shape; they are consulted
  // only for ids neither listing bridge resolved.
  for (const r of variantRows) if (!feedById.has(String(r.id))) feedById.set(String(r.id), r)

  const lines: ResolvedShopLine[] = []
  let subtotalCents = 0

  for (const it of items) {
    const pid = String(it.productId || it.id || "")
    const qty = Math.max(1, Math.min(20, Number(it.quantity ?? it.qty) || 1))

    // Feed catalog first — the universe the storefront actually sells.
    let name: string
    let cents: number | null
    let stripePriceId: string | null
    let image: string | null
    let catalogItemId: string | null
    let reshipEligible = false
    const feed = feedById.get(pid)
    if (feed) {
      name = String(feed.name ?? "")
      reshipEligible = feed.consumable === true
      const fp = Number(feed.price)
      cents = Number.isFinite(fp) && fp > 0 ? Math.round(fp * 100) : null
      const shipCents = Math.round(Number(feed.ship || 0) * 100)
      // Free Shipping Club / Bath Club members get the baked-in shipping
      // credited back per unit on consumables.
      if (opts.freeShipping && feed.consumable === true && cents != null && shipCents > 0) {
        cents = Math.max(50, cents - shipCents)
      }
      stripePriceId = null
      image = (feed.image as string) || null
      catalogItemId = feed.catalog_item_id ? String(feed.catalog_item_id) : null
    } else {
      // Legacy enterprise fallback (hand-curated items).
      const legacy: CatalogProduct | null = await getCatalogProductById(pid)
      if (!legacy || !legacy.visible) {
        return { ok: false, status: 404, error: "One of the products in your bag is no longer available." }
      }
      name = legacy.name
      cents = activePriceCents(legacy)
      stripePriceId = legacy.stripePriceId
      image = typeof legacy.image === "string" ? legacy.image : null
      catalogItemId = legacy.id
      reshipEligible = !!(legacy as unknown as Record<string, unknown>)?.consumable
    }

    if (!stripePriceId && cents == null) {
      return { ok: false, status: 400, error: `"${name}" is not available for online purchase yet.` }
    }

    subtotalCents += (cents || 0) * qty
    lines.push({
      productId: pid,
      name,
      quantity: qty,
      unitCents: cents,
      image,
      stripePriceId,
      catalogItemId,
      reshipEligible,
    })
  }

  return { ok: true, lines, subtotalCents }
}
