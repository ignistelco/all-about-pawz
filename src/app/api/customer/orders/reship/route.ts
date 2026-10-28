import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/orders/reship — the reship program (Customer Portal §2.4).
// A reship is a no-charge replacement shipment for an order that already
// reached the customer (lost, damaged, or wrong on arrival).
//   GET  → { eligible: [...orders that can be reshipped],
//            requests: [...my reship orders with their status] }
//   POST → { orderId, reason, productIds? } creates the replacement:
//          a new commerce_orders row (total $0.00, fulfillment pending,
//          metadata.flow_type='reship', metadata.reship_of=<original>)
//          with the original's line items copied onto it, so the
//          fulfillment surfaces pick it up like any other order.
// Ownership is resolved from the SESSION email — never a client-sent id.
// One reship per original order.
// ============================================================================

async function sessionEmail() {
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value)
  return payload?.email?.toLowerCase() || null
}

const ELIGIBLE = `(
  lower(coalesce(o.fulfillment_status, '')) IN ('shipped', 'delivered')
  OR o.tracking_number IS NOT NULL
)`

export async function GET() {
  const email = await sessionEmail()
  if (!email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const tenant = TENANT_ID()
  const out = await withPg(async (c) => {
    const eligible = await c.query(
      `SELECT o.id, o.created_at, o.total_amount, o.fulfillment_status, o.tracking_number, o.carrier,
              COALESCE((SELECT json_agg(json_build_object('productId', i.product_id, 'name', i.name, 'quantity', i.quantity) ORDER BY i.created_at)
                          FROM public.commerce_order_items i WHERE i.order_id = o.id), '[]'::json) AS items
         FROM public.commerce_orders o
        WHERE o.tenant_id = $1
          AND (lower(o.customer_email) = $2 OR lower(o.email) = $2)
          AND NOT (o.metadata @> '{"flow_type":"reship"}'::jsonb)
          AND ${ELIGIBLE}
          AND NOT EXISTS (
            SELECT 1 FROM public.commerce_orders r
             WHERE r.tenant_id = $1 AND r.metadata @> jsonb_build_object('reship_of', o.id)
          )
        ORDER BY o.created_at DESC
        LIMIT 50`,
      [tenant, email],
    )
    const requests = await c.query(
      `SELECT o.id, o.created_at, o.status, o.fulfillment_status, o.metadata,
              COALESCE((SELECT json_agg(json_build_object('productId', i.product_id, 'name', i.name, 'quantity', i.quantity) ORDER BY i.created_at)
                          FROM public.commerce_order_items i WHERE i.order_id = o.id), '[]'::json) AS items
         FROM public.commerce_orders o
        WHERE o.tenant_id = $1
          AND (lower(o.customer_email) = $2 OR lower(o.email) = $2)
          AND o.metadata @> '{"flow_type":"reship"}'::jsonb
        ORDER BY o.created_at DESC
        LIMIT 50`,
      [tenant, email],
    )
    return { eligible: eligible.rows, requests: requests.rows }
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json({
    eligible: out.eligible.map((o: any) => ({
      id: o.id,
      placedAt: o.created_at,
      total: o.total_amount,
      fulfillmentStatus: o.fulfillment_status,
      trackingNumber: o.tracking_number,
      carrier: o.carrier,
      items: o.items || [],
    })),
    requests: out.requests.map((o: any) => ({
      id: o.id,
      placedAt: o.created_at,
      status: o.status,
      fulfillmentStatus: o.fulfillment_status,
      reshipOf: o.metadata?.reship_of || null,
      reason: o.metadata?.reason || null,
      items: o.items || [],
    })),
  })
}

export async function POST(req: NextRequest) {
  const email = await sessionEmail()
  if (!email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const body = await req.json().catch(() => ({}))
  const orderId = String(body?.orderId || "")
  const reason = String(body?.reason || "").trim().slice(0, 500)
  const productIds: string[] | null = Array.isArray(body?.productIds) && body.productIds.length
    ? body.productIds.map(String)
    : null
  if (!orderId) return NextResponse.json({ error: "orderId is required." }, { status: 400 })
  if (!reason) return NextResponse.json({ error: "Tell us what happened (lost, damaged, wrong item) so the replacement is packed right." }, { status: 400 })

  const tenant = TENANT_ID()
  const crm = await getCustomerByEmail(email).catch(() => null)
  const result = await withPg(async (c) => {
    const orig = await c.query(
      `SELECT o.* FROM public.commerce_orders o
        WHERE o.tenant_id = $1 AND o.id = $2
          AND (lower(o.customer_email) = $3 OR lower(o.email) = $3)
          AND NOT (o.metadata @> '{"flow_type":"reship"}'::jsonb)
          AND ${ELIGIBLE}`,
      [tenant, orderId, email],
    )
    const original = orig.rows[0]
    if (!original) return { error: "That order can't be reshipped — it either isn't yours, hasn't shipped yet, or already has a reship.", status: 409 }
    const dupe = await c.query(
      `SELECT 1 FROM public.commerce_orders r WHERE r.tenant_id = $1 AND r.metadata @> jsonb_build_object('reship_of', $2::text) LIMIT 1`,
      [tenant, orderId],
    )
    if (dupe.rows.length) return { error: "A reship was already requested for this order.", status: 409 }

    const items = await c.query(
      `SELECT product_id, name, quantity, unit_price FROM public.commerce_order_items WHERE order_id = $1 ORDER BY created_at`,
      [orderId],
    )
    const chosen = productIds ? items.rows.filter((i: any) => productIds.includes(String(i.product_id))) : items.rows
    if (chosen.length === 0) return { error: "No matching items on that order to reship.", status: 400 }

    const reshipId = crypto.randomUUID()
    await c.query(
      `INSERT INTO public.commerce_orders
         (id, tenant_id, customer_id, customer_email, email, subtotal, total_amount, status,
          payment_status, fulfillment_status, fulfillment_method, shipping_address, notes, metadata)
       VALUES ($1, $2, $3, $4, $4, '0.00', '0.00', 'pending', 'paid', 'pending',
               $5, $6, $7, $8::jsonb)`,
      [
        reshipId,
        tenant,
        original.customer_id || (crm ? String(crm.id) : null),
        email,
        original.fulfillment_method || "ship",
        original.shipping_address || null,
        `Reship of order ${orderId}: ${reason}`,
        JSON.stringify({ flow_type: "reship", reship_of: orderId, reason, source: "customer_portal" }),
      ],
    )
    for (const i of chosen) {
      await c.query(
        `INSERT INTO public.commerce_order_items (id, tenant_id, order_id, product_id, name, quantity, unit_price)
         VALUES ($1, $2, $3, $4, $5, $6, '0.00')`,
        [crypto.randomUUID(), tenant, reshipId, i.product_id, i.name, i.quantity],
      )
    }
    return { ok: true, reshipId }
  })
  if ((result as any)?.error) {
    return NextResponse.json({ error: (result as any).error }, { status: (result as any).status || 400 })
  }
  return NextResponse.json(result, { status: 201 })
}
