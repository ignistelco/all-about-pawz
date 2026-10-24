import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"

// ============================================================================
// telemedicine/product-orders.ts — Telemedicine §8.5: PRODUCT ORDERS,
// the owner's face on the telemedicine billing page.
//
// There is deliberately NO telemed product-order store: product orders
// bill through the commerce spine (public.commerce_orders +
// commerce_order_items — the same records the shop writes at
// checkout), including anything the owner buys off a §22.3
// vet recommendation's PDP link. What §8.5 needed was the READ: the
// signed-in owner's product orders presented beside their consult
// charges, so the telemedicine billing surface shows the whole
// money picture in one place.
//
// Identity: an order belongs to the owner when its customer_id is the
// owner's shop customer id or CRM id, or when the order's email is
// the owner's account email (guest-checkout orders carry email only).
// Amounts on the commerce spine are dollars; this face speaks cents
// like the rest of the billing surface.
// ============================================================================

export interface OwnerProductOrderItem {
  name: string
  quantity: number
  unitPriceCents: number | null
}

export interface OwnerProductOrder {
  id: string
  status: string
  paymentStatus: string | null
  fulfillmentStatus: string | null
  fulfillmentMethod: string | null
  trackingNumber: string | null
  carrier: string | null
  totalCents: number | null
  items: OwnerProductOrderItem[]
  createdAt: string
}

function cents(v: unknown): number | null {
  if (v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

export async function listOwnerProductOrders(
  client: pg.Client,
  identity: { shopCustomerId: string | null; crmCustomerId: string | null; email: string },
): Promise<OwnerProductOrder[]> {
  const ids = [identity.shopCustomerId, identity.crmCustomerId].filter(
    (v): v is string => typeof v === "string" && v.length > 0,
  )
  const email = identity.email.trim().toLowerCase()
  if (ids.length === 0 && !email) return []
  // NOTE: commerce_orders.customer_id is TEXT on the live schema
  // (verified firsthand 2026-10-24) — the id match compares as text.
  const res = await client.query(
    `SELECT o.id, o.status, o.payment_status, o.fulfillment_status,
            o.fulfillment_method, o.tracking_number, o.carrier,
            o.total_amount, o.created_at
       FROM public.commerce_orders o
      WHERE o.tenant_id = $1
        AND (
          (cardinality($2::text[]) > 0 AND o.customer_id = ANY($2::text[]))
          OR ($3 <> '' AND (lower(o.customer_email) = $3 OR lower(o.email) = $3))
        )
      ORDER BY o.created_at DESC
      LIMIT 50`,
    [MASTER_TENANT(), ids, email],
  )
  if (res.rows.length === 0) return []
  const orderIds = res.rows.map((r: any) => r.id)
  const itemsRes = await client.query(
    `SELECT order_id, name, quantity, unit_price
       FROM public.commerce_order_items
      WHERE tenant_id = $1 AND order_id = ANY($2::uuid[])
      ORDER BY created_at ASC`,
    [MASTER_TENANT(), orderIds],
  )
  const itemsByOrder = new Map<string, OwnerProductOrderItem[]>()
  for (const r of itemsRes.rows as any[]) {
    const list = itemsByOrder.get(r.order_id) ?? []
    list.push({
      name: r.name,
      quantity: Number(r.quantity ?? 1),
      unitPriceCents: cents(r.unit_price),
    })
    itemsByOrder.set(r.order_id, list)
  }
  return res.rows.map((r: any) => ({
    id: r.id,
    status: r.status,
    paymentStatus: r.payment_status ?? null,
    fulfillmentStatus: r.fulfillment_status ?? null,
    fulfillmentMethod: r.fulfillment_method ?? null,
    trackingNumber: r.tracking_number ?? null,
    carrier: r.carrier ?? null,
    totalCents: cents(r.total_amount),
    items: itemsByOrder.get(r.id) ?? [],
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }))
}
