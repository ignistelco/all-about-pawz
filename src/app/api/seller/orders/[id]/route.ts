import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic"

async function authedEmail(): Promise<string | null> {
  const store = await cookies()
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value)
  return payload ? ((payload as any).email || "") : null
}

async function getSellerId(c: any, tenant: string, email: string) {
  const r = await c.query(
    `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
    [tenant, email]
  )
  return r.rows[0]?.id || null
}

// GET /api/seller/orders/[id] — order detail for the signed-in seller:
// the order row, its line items, and a timeline built only from real fields.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("orders");
  if (denied) return denied;
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    if (!id) return NextResponse.json({ error: "Missing order id" }, { status: 400 })
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const { rows } = await c.query(
        `SELECT o.id, o.email, o.customer_email, o.customer_id, o.status,
                o.payment_status, o.fulfillment_status, o.fulfillment_method,
                o.subtotal, o.total_amount, o.shipping_address, o.notes,
                o.tracking_number, o.carrier, o.tracking_status, o.created_at
           FROM public.commerce_orders o
          WHERE o.id::text = $1 AND o.metadata->>'seller_id' = $2
          LIMIT 1`,
        [id, String(sellerId)]
      )
      const order = rows[0]
      if (!order) return { error: "Order not found", status: 404 }

      let items: any[] = []
      try {
        const ir = await c.query(
          `SELECT id, product_id, name, quantity, unit_price, created_at
             FROM public.commerce_order_items
            WHERE order_id::text = $1
            ORDER BY created_at ASC`,
          [String(order.id)]
        )
        items = ir.rows
      } catch {
        items = []
      }

      // Timeline derived only from fields that actually exist on the row.
      const timeline: { at: string; title: string; detail?: string }[] = []
      if (order.created_at)
        timeline.push({ at: order.created_at, title: "Order placed" })
      if (order.payment_status)
        timeline.push({
          at: order.created_at,
          title: `Payment ${String(order.payment_status).replace(/_/g, " ")}`,
        })
      if (order.tracking_number || order.carrier)
        timeline.push({
          at: order.created_at,
          title: "Shipped",
          detail: [order.carrier, order.tracking_number].filter(Boolean).join(" · "),
        })
      if (order.tracking_status && order.tracking_status !== order.fulfillment_status)
        timeline.push({
          at: order.created_at,
          title: "Tracking update",
          detail: String(order.tracking_status).replace(/_/g, " "),
        })
      if (String(order.status).toLowerCase() === "cancelled")
        timeline.push({ at: order.created_at, title: "Order cancelled" })

      return { order, items, timeline }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: "Failed to load this order — please try again." },
      { status: 500 }
    )
  }
}

// POST /api/seller/orders/[id] — the single-order actions the detail
// surface carries (tree quick actions E.1 acknowledge, E.3 ship,
// E.6 cancel, E.7 update tracking). The bulk route covers the same
// transitions for lists; this is their per-order form, with the same
// scoping (the seller's own orders only, via metadata seller_id) and
// the same field vocabulary the label flow writes (fulfillment_status,
// carrier, tracking_number). Ship here records a shipment the seller
// made with their own carrier — it never invents a label or tracking
// number; buying a platform label lives in bulk ship / shipping labels.
// Body: { action: "acknowledge" | "ship" | "cancel" | "update_tracking",
//         carrier?, tracking_number?, reason? }
const SHIPPED_LIKE = ["shipped", "delivered", "fulfilled", "complete", "completed"]

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("orders");
  if (denied) return denied;
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const { id } = await params
    if (!id) return NextResponse.json({ error: "Missing order id" }, { status: 400 })

    const body = await req.json().catch(() => ({}))
    const action = typeof body?.action === "string" ? body.action : ""
    if (!["acknowledge", "ship", "cancel", "update_tracking"].includes(action)) {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
    const carrier = typeof body?.carrier === "string" ? body.carrier.trim().slice(0, 80) : ""
    const trackingNumber = typeof body?.tracking_number === "string" ? body.tracking_number.trim().slice(0, 120) : ""
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : ""
    if ((action === "ship" || action === "update_tracking") && (!carrier || !trackingNumber)) {
      return NextResponse.json(
        { error: "Add the carrier and the tracking number from the shipment — both are required." },
        { status: 400 },
      )
    }
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await getSellerId(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const { rows } = await c.query(
        `SELECT id, status, fulfillment_status, carrier, tracking_number
           FROM public.commerce_orders
          WHERE id::text = $1 AND metadata->>'seller_id' = $2
          LIMIT 1`,
        [id, String(sellerId)],
      )
      const order = rows[0]
      if (!order) return { error: "Order not found", status: 404 }

      const status = String(order.status || "").toLowerCase()
      const fulfillment = String(order.fulfillment_status || "pending").toLowerCase()
      const cancelled = status === "cancelled" || fulfillment === "cancelled"
      const shipped = SHIPPED_LIKE.includes(fulfillment)

      if (action === "acknowledge") {
        if (cancelled) return { error: "This order is cancelled — it can't be acknowledged.", status: 409 }
        if (shipped) return { error: "This order has already shipped.", status: 409 }
        if (fulfillment === "acknowledged") return { error: "This order is already acknowledged.", status: 409 }
        await c.query(
          `UPDATE public.commerce_orders
              SET fulfillment_status = 'acknowledged', updated_at = now()
            WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
          [id, String(sellerId)],
        )
        return { ok: true, action, fulfillment_status: "acknowledged" }
      }

      if (action === "ship") {
        if (cancelled) return { error: "This order is cancelled — it can't be shipped.", status: 409 }
        if (shipped) return { error: "This order has already shipped — use Update tracking to change its details.", status: 409 }
        await c.query(
          `UPDATE public.commerce_orders
              SET fulfillment_status = 'shipped', carrier = $3, tracking_number = $4,
                  metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                    'shipped_at', now()::text,
                    'shipped_by', 'seller'),
                  updated_at = now()
            WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
          [id, String(sellerId), carrier, trackingNumber],
        )
        return { ok: true, action, fulfillment_status: "shipped", carrier, tracking_number: trackingNumber }
      }

      if (action === "update_tracking") {
        if (cancelled) return { error: "This order is cancelled.", status: 409 }
        if (!shipped) return { error: "This order hasn't shipped yet — ship it first, then tracking can be updated.", status: 409 }
        await c.query(
          `UPDATE public.commerce_orders
              SET carrier = $3, tracking_number = $4, updated_at = now()
            WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
          [id, String(sellerId), carrier, trackingNumber],
        )
        return { ok: true, action, carrier, tracking_number: trackingNumber }
      }

      // cancel
      if (cancelled) return { error: "This order is already cancelled.", status: 409 }
      if (shipped) return { error: "This order has already shipped — it can no longer be cancelled here.", status: 409 }
      await c.query(
        `UPDATE public.commerce_orders
            SET status = 'cancelled', fulfillment_status = 'cancelled',
                metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                  'cancelled_by', 'seller',
                  'cancel_reason', $3::text,
                  'cancelled_at', now()::text),
                updated_at = now()
          WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
        [id, String(sellerId), reason || null],
      )
      return { ok: true, action, status: "cancelled", fulfillment_status: "cancelled" }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: "That update didn't go through — please try again." },
      { status: 500 },
    )
  }
}
