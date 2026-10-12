import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"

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
      { error: e instanceof Error ? e.message : "Failed to load order" },
      { status: 500 }
    )
  }
}
