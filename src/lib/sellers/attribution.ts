// ---------------------------------------------------------------------------
// sellers/attribution.ts — THE seller-order attribution writer (tree §5).
//
// The break this closes: every seller order surface reads attribution from
// commerce_orders.metadata->>'seller_id' (orders list, order detail, the
// four order actions, the earnings accrual engine) and the platform's
// designed attribution bridge is the seller_orders row (analytics
// denominators, ship-from scope, the Late page's is_late merge) — and no
// code anywhere WROTE either one, so 0 of the platform's orders carried
// attribution and every seller order surface was permanently empty.
//
// The contract, followed exactly as the readers resolve it:
//   - A product's seller is commerce_catalog_items.metadata->>'seller_id'
//     (the stamp the seller listing writers put on their own items).
//   - A buyer's cart line names products by the ids the storefront sells:
//     the feed product id (erp_products.id, bridged to the catalog item
//     through erp_product_skus) or the catalog item id itself. Resolution
//     follows both bridges.
//   - The readers' contract carries ONE seller per order (a single
//     metadata value; the detail surface returns the order's lines whole).
//     An order whose lines resolve to exactly one seller is stamped. An
//     order with no seller-attributed lines is a platform order and stays
//     unstamped. A MIXED-seller order cannot be represented by the
//     contract and is left unattributed (reported by the caller), rather
//     than mis-stamped to one of its sellers.
//   - seller_orders gets one row per attributed order (insert-if-absent on
//     order_id), with is_late=false — lateness is computed by its own
//     leg; this writer records attribution, not lateness.
//
// Callers (shop checkout, express checkout, the Stripe webhook's paid
// backfill) failure-isolate this writer: attribution must never break a
// checkout or a webhook.
// ---------------------------------------------------------------------------

/** Minimal query surface every data layer in this app can adapt to. */
export type SellerQueryFn = (
  sql: string,
  params: unknown[],
) => Promise<Record<string, unknown>[]>

export type AttributionResult =
  | { attributed: true; sellerId: string }
  | {
      attributed: false
      reason: "order-missing" | "no-seller" | "mixed"
      sellerIds: string[]
    }

/** The order number every surface derives for a commerce order. */
export function orderNumberFor(orderId: string): string {
  return `ORD-${orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`
}

/** "$25.00" | 25 → cents. First number only, matching parseMoney's rule. */
export function moneyToCents(v: unknown): number {
  const m = String(v ?? "").match(/\d+(\.\d+)?/)
  if (!m) return 0
  return Math.round(parseFloat(m[0]) * 100)
}

/**
 * The distinct sellers a set of cart product ids belongs to, resolved
 * through both id bridges the storefront sells by.
 */
export async function resolveOrderSellerIds(
  q: SellerQueryFn,
  tenantId: string,
  productIds: string[],
): Promise<string[]> {
  const ids = [...new Set(productIds.map((p) => String(p || "")).filter(Boolean))]
  if (ids.length === 0) return []
  const rows = await q(
    `SELECT DISTINCT ci.metadata->>'seller_id' AS seller_id
       FROM public.commerce_catalog_items ci
      WHERE ci.tenant_id = $1
        AND COALESCE(ci.metadata->>'seller_id', '') <> ''
        AND ( ci.id::text = ANY($2::text[])
           OR ci.sku_id IN (SELECT es.id FROM public.erp_product_skus es
                             WHERE es.product_id::text = ANY($2::text[])) )`,
    [tenantId, ids],
  )
  return rows.map((r) => String(r.seller_id || "")).filter(Boolean)
}

/**
 * Stamp one commerce order with its seller attribution — the metadata
 * value the §5 readers and the accrual engine gate on, plus the
 * seller_orders bridge row — when (and only when) the order's lines
 * resolve to exactly one seller. Idempotent: an already-stamped order
 * keeps its stamp and gains its bridge row if it somehow lacks one.
 */
export async function attributeCommerceOrder(
  q: SellerQueryFn,
  args: {
    tenantId: string
    orderId: string
    productIds: string[]
    customerName?: string | null
  },
): Promise<AttributionResult> {
  const orderRows = await q(
    `SELECT metadata, customer_id, customer_email, email, subtotal, total_amount
       FROM public.commerce_orders
      WHERE id::text = $1
      LIMIT 1`,
    [args.orderId],
  )
  const order = orderRows[0]
  if (!order) return { attributed: false, reason: "order-missing", sellerIds: [] }

  let metadata: Record<string, unknown> = {}
  if (typeof order.metadata === "string") {
    try {
      metadata = JSON.parse(order.metadata) as Record<string, unknown>
    } catch {
      metadata = {}
    }
  } else if (order.metadata && typeof order.metadata === "object") {
    metadata = order.metadata as Record<string, unknown>
  }

  let sellerId = String(metadata.seller_id || "")
  if (!sellerId) {
    const sellerIds = await resolveOrderSellerIds(q, args.tenantId, args.productIds)
    if (sellerIds.length === 0) {
      return { attributed: false, reason: "no-seller", sellerIds }
    }
    if (sellerIds.length > 1) {
      return { attributed: false, reason: "mixed", sellerIds }
    }
    sellerId = sellerIds[0]
    await q(
      `UPDATE public.commerce_orders
          SET metadata = COALESCE(metadata, '{}'::jsonb)
                         || jsonb_build_object('seller_id', $2::text),
              updated_at = now()
        WHERE id::text = $1`,
      [args.orderId, sellerId],
    )
  }

  // The designed attribution bridge: one seller_orders row per order.
  const subtotalCents = moneyToCents(order.subtotal)
  const totalCents = moneyToCents(order.total_amount ?? order.subtotal)
  await q(
    `INSERT INTO public.seller_orders
       (tenant_id, seller_id, order_id, order_number, customer_id,
        customer_name, customer_email, status, subtotal, shipping_cost,
        tax, total, is_late)
     SELECT $1, $2::uuid, $3::uuid, $4, $5::uuid, $6, $7,
            'unshipped', $8, 0, 0, $9, false
      WHERE NOT EXISTS (
        SELECT 1 FROM public.seller_orders WHERE order_id = $3::uuid
      )`,
    [
      args.tenantId,
      sellerId,
      args.orderId,
      orderNumberFor(args.orderId),
      order.customer_id ? String(order.customer_id) : null,
      args.customerName || null,
      (order.customer_email as string) || (order.email as string) || null,
      subtotalCents / 100,
      totalCents / 100,
    ],
  )
  return { attributed: true, sellerId }
}
