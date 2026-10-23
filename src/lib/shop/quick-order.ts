import "server-only"

import { repo } from "@/lib/repo"
import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { attributeCommerceOrder } from "@/lib/sellers/attribution"
import { resolveTenantId } from "@/lib/tenant-id";

// ---------------------------------------------------------------------------
// Quick order — the shared single-product order writer. Consumers: the
// unified intent route (its gift-card-only finalize) and the legacy
// /api/paypal/* server routes (no UI consumes those since the checkout
// unification — PayPal runs through Stripe now).
//
// Extracted from the proven pattern of the retired express route:
//   1. Server-side price verification against commerce_catalog_items
//      (client prices are NEVER trusted) — the same dual id-space
//      resolution the express route runs (erp_products id first, then
//      the commerce_catalog_items id the cards/PDP carry).
//   2. commerce_orders + commerce_order_items written pending/unpaid.
//   3. Seller attribution through the same writer (failure-isolated).
//
// finalizeQuickOrderPaid() is the paid-flip for provider flows that have
// no webhook of their own (PayPal capture): order status flip + the
// unified payment_transactions ledger row, in the exact shapes the
// Stripe webhook writes. It is idempotent — an already-paid order is a
// no-op. (Stripe quick checkout finalizes through the webhook's
// mark-paid path, which also decrements inventory and posts GL; the
// PayPal path flips + ledgers here and the order's metadata.cart_items
// lets a backfill reconcile inventory, the same as any paid order.)
// ---------------------------------------------------------------------------

const TENANT_ID = resolveTenantId()
const MAX_QTY = 10

const fmt = (cents: number) => `$${(cents / 100).toFixed(2)}`

export class QuickOrderError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

/** Parse a stored money value ("$1,240.50", "24.00", 24) into cents. */
export function parseMoneyToCents(v: unknown): number | null {
  if (v == null) return null
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v * 100)
  const cleaned = String(v).replace(/[^0-9.]/g, "")
  if (!cleaned) return null
  const n = parseFloat(cleaned)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

// Server-side product + price verification — the express route's queries
// verbatim (feed catalog first, commerce_catalog_items-space fallback).
async function resolveQuickProduct(productId: string): Promise<{ name: string; priceCents: number } | null> {
  const rows = await pgQuery<Record<string, unknown>>(
    `SELECT ep.id::text AS id, ci.name AS name,
            COALESCE(cp.price, es.unit_price) AS price,
            COALESCE((ep.metadata->>'autoship_eligible')::bool, false) AS reship_eligible
       FROM erp_products ep
       JOIN erp_product_skus es ON es.product_id = ep.id AND es.is_active = true
       JOIN commerce_catalog_items ci ON ci.sku_id = es.id
         AND ci.active = true AND ci.ecommerce_enabled = true AND ci.sellable = true
       LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
         AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
         AND (cp.valid_to IS NULL OR cp.valid_to >= now())
      WHERE ep.id = $1::uuid AND ep.is_active = true
      ORDER BY COALESCE(cp.price, es.unit_price) ASC
      LIMIT 1`,
    [productId],
  )
  const ciRows = rows.length
    ? []
    : await pgQuery<Record<string, unknown>>(
        `SELECT ci.id::text AS id, ci.name AS name,
                COALESCE(cp.price, es.unit_price) AS price,
                COALESCE((epx.metadata->>'autoship_eligible')::bool, false) AS reship_eligible
           FROM commerce_catalog_items ci
           JOIN erp_product_skus es ON es.id = ci.sku_id AND es.is_active = true
           LEFT JOIN erp_products epx ON epx.id = es.product_id
           LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
             AND cp.price_list_id = (SELECT id FROM commerce_price_lists WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
             AND (cp.valid_to IS NULL OR cp.valid_to >= now())
          WHERE ci.id = $1::uuid
            AND ( (ci.active = true AND ci.ecommerce_enabled = true AND ci.sellable = true)
                  OR ( ci.metadata->>'cj_pid' IS NOT NULL
                       AND EXISTS (SELECT 1 FROM commerce_catalog_items sib
                                    WHERE sib.tenant_id = ci.tenant_id
                                      AND sib.metadata->>'cj_pid' = ci.metadata->>'cj_pid'
                                      AND sib.active = true AND sib.ecommerce_enabled = true AND sib.sellable = true) ) )
          LIMIT 1`,
        [productId],
      )
  const row = rows[0] ?? ciRows[0]
  if (!row) return null
  const fp = Number(row.price)
  const priceCents = Number.isFinite(fp) && fp > 0 ? Math.round(fp * 100) : null
  if (priceCents == null) {
    throw new QuickOrderError("This product is not available for online purchase yet.", 400)
  }
  return { name: String(row.name ?? "Item"), priceCents }
}

export type QuickOrderResult = {
  orderId: string
  totalCents: number
  email: string
  customerId: string | null
  productName: string
}

export async function createQuickOrder(input: {
  productId: string
  quantity?: number
  email: string
  source?: string
}): Promise<QuickOrderResult> {
  const productId = String(input.productId || "")
  const email = String(input.email || "").trim().toLowerCase()
  const quantity = Math.max(1, Math.min(MAX_QTY, Number(input.quantity) || 1))

  if (!productId || !isUuid(productId)) throw new QuickOrderError("Invalid product id.", 400)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new QuickOrderError("A valid email is required to check out.", 400)
  }

  const product = await resolveQuickProduct(productId)
  if (!product) throw new QuickOrderError("This product is no longer available.", 404)
  const amountCents = product.priceCents * quantity
  if (amountCents <= 0) throw new QuickOrderError("Invalid amount.", 400)

  // Resolve the customer record by email (the express route's pattern).
  const all = (await repo.list("customers")) as any[]
  const customer = all.find((c: any) => String(c.email || "").toLowerCase() === email) || null

  const orderItems = [{ productId, name: product.name, quantity, unitPrice: fmt(product.priceCents) }]
  const commerceOrderId = crypto.randomUUID()
  const commerceOrder = (await repo.create("commerce_orders", {
    id: commerceOrderId,
    tenant_id: TENANT_ID,
    customer_id: customer?.id || null,
    customer_email: email,
    email,
    subtotal: fmt(amountCents),
    total_amount: fmt(amountCents),
    status: "pending",
    payment_status: "unpaid",
    fulfillment_status: "pending",
    fulfillment_method: "ship",
    metadata: {
      flow_type: "shop",
      source: input.source || "quick_order",
      plan: "once",
      cart_items: orderItems,
    },
  } as any)) as any

  const orderId = String(commerceOrder?.id || commerceOrderId)
  if (commerceOrder?.id) {
    for (const oi of orderItems) {
      try {
        await repo.create("commerce_order_items", {
          id: crypto.randomUUID(),
          tenant_id: TENANT_ID,
          order_id: orderId,
          product_id: oi.productId,
          name: oi.name,
          quantity: oi.quantity,
          unit_price: oi.unitPrice,
        } as any)
      } catch (e: any) {
        console.error("[shop/quick-order] commerce_order_items insert failed:", e?.message)
      }
    }

    // Seller attribution — same writer as express checkout, failure-isolated.
    try {
      await attributeCommerceOrder(
        (sql, params) => pgQueryStrict<Record<string, unknown>>(sql, params),
        {
          tenantId: TENANT_ID,
          orderId,
          productIds: [productId],
          customerName: [customer?.firstName, customer?.lastName].filter(Boolean).join(" ").trim() || null,
        },
      )
    } catch (e: any) {
      console.error("[shop/quick-order] seller attribution failed:", e?.message)
    }
  }

  return { orderId, totalCents: amountCents, email, customerId: customer?.id || null, productName: product.name }
}

export type CommerceOrderSnapshot = {
  id: string
  paymentStatus: string | null
  totalCents: number | null
  email: string | null
  customerId: string | null
  cartItems: { productId: string; name: string; quantity: number; unitPrice: string }[]
}

export async function getCommerceOrder(orderId: string): Promise<CommerceOrderSnapshot | null> {
  if (!orderId || !isUuid(orderId)) return null
  const rows = await pgQueryStrict<Record<string, unknown>>(
    `SELECT id::text AS id, payment_status, total_amount, customer_id::text AS customer_id,
            customer_email, email, metadata
       FROM commerce_orders WHERE id = $1::text LIMIT 1`,
    [orderId],
  )
  const row = rows[0]
  if (!row) return null
  const meta = (row.metadata || {}) as Record<string, unknown>
  const cartItems = Array.isArray(meta.cart_items)
    ? (meta.cart_items as any[]).map((ci) => ({
        productId: String(ci?.productId || ""),
        name: String(ci?.name || "Item"),
        quantity: Number(ci?.quantity) || 1,
        unitPrice: String(ci?.unitPrice || "$0.00"),
      }))
    : []
  return {
    id: String(row.id),
    paymentStatus: row.payment_status ? String(row.payment_status) : null,
    totalCents: parseMoneyToCents(row.total_amount),
    email: String(row.customer_email || row.email || "") || null,
    customerId: row.customer_id ? String(row.customer_id) : null,
    cartItems,
  }
}

export type FinalizeResult = {
  orderId: string
  totalCents: number | null
  email: string | null
  customerId: string | null
  alreadyPaid: boolean
}

// Paid-flip for webhook-less provider flows (PayPal capture). Mirrors the
// Stripe webhook's shapes: commerce_orders → confirmed/paid, plus the
// payment_transactions ledger row (amount in DOLLARS, upsert semantics
// via ON CONFLICT (provider_transaction_id) DO NOTHING). Idempotent.
export async function finalizeQuickOrderPaid(input: {
  orderId: string
  provider: string
  providerRef: string
  amountCents?: number | null
}): Promise<FinalizeResult> {
  const order = await getCommerceOrder(input.orderId)
  if (!order) throw new QuickOrderError("Order not found.", 404)

  if (input.amountCents != null && order.totalCents != null && input.amountCents !== order.totalCents) {
    throw new QuickOrderError("The paid amount does not match the order total.", 400)
  }

  const alreadyPaid = order.paymentStatus === "paid"
  if (!alreadyPaid) {
    await repo.update("commerce_orders", order.id, {
      status: "confirmed",
      payment_status: "paid",
      updated_at: new Date().toISOString(),
    } as any)
  }

  // Unified ledger — same columns the Stripe webhook writes.
  try {
    await pgQueryStrict(
      `INSERT INTO payment_transactions
         (provider, provider_transaction_id, transaction_type, status, amount, currency,
          customer_id, order_id, metadata, processed_at, tenant_id)
       VALUES ($1, $2, 'payment', 'completed', $3, 'USD', $4, $5, $6::jsonb, now(), $7)
       ON CONFLICT (provider_transaction_id) DO NOTHING`,
      [
        input.provider,
        input.providerRef,
        order.totalCents != null ? order.totalCents / 100 : null,
        order.customerId,
        order.id,
        JSON.stringify({ flow_type: "shop", provider: input.provider }),
        TENANT_ID,
      ],
    )
  } catch (e: any) {
    console.error("[shop/quick-order] ledger write failed:", e?.message)
  }

  // Gift card tender — an order paid through a webhook-less provider may
  // still carry a gift card application recorded at checkout; debit it
  // here so EVERY paid path settles the card exactly once (the lib is
  // idempotent on the order's debited flag). Failure-isolated.
  try {
    const { redeemGiftCardForOrder } = await import("@/lib/gift-cards")
    await redeemGiftCardForOrder(order.id)
  } catch (e: any) {
    console.error("[shop/quick-order] gift card debit failed:", e?.message)
  }

  // Seller attribution backfill — converge an order that reached payment
  // without its stamp (the webhook runs the same backfill). Failure-isolated.
  if (order.cartItems.length > 0) {
    try {
      await attributeCommerceOrder(
        (sql, params) => pgQueryStrict<Record<string, unknown>>(sql, params),
        {
          tenantId: TENANT_ID,
          orderId: order.id,
          productIds: order.cartItems.map((ci) => ci.productId).filter(Boolean),
          customerName: null,
        },
      )
    } catch (e: any) {
      console.error("[shop/quick-order] attribution backfill failed:", e?.message)
    }
  }

  return {
    orderId: order.id,
    totalCents: order.totalCents,
    email: order.email,
    customerId: order.customerId,
    alreadyPaid,
  }
}
