import { NextRequest, NextResponse } from "next/server"
import { resolvePaypalConfig, createPaypalOrder } from "@/lib/paypal"
import { createQuickOrder, getCommerceOrder, QuickOrderError } from "@/lib/shop/quick-order"

// POST /api/paypal/create-order
// Two shapes:
//   { productId, quantity, email }  — quick checkout (Quick Add modal /
//     PDP): a commerce order is written first (server-verified price via
//     lib/shop/quick-order), then the PayPal order is created for its total.
//   { commerceOrderId }             — the custom /checkout page: the order
//     already exists (the checkout intent created it); the PayPal order is
//     created for that order's recorded total.
// Returns { paypalOrderId, commerceOrderId } for the SDK's createOrder.
export async function POST(req: NextRequest) {
  const cfg = await resolvePaypalConfig()
  if (!cfg.enabled) {
    return NextResponse.json({ error: "PayPal is not available yet." }, { status: 503 })
  }

  const body = await req.json().catch(() => ({}))

  try {
    let commerceOrderId: string
    let totalCents: number
    let description: string

    if (body.commerceOrderId) {
      const order = await getCommerceOrder(String(body.commerceOrderId))
      if (!order) {
        return NextResponse.json({ error: "Order not found." }, { status: 404 })
      }
      if (order.paymentStatus === "paid") {
        return NextResponse.json({ error: "This order is already paid." }, { status: 400 })
      }
      if (order.totalCents == null || order.totalCents <= 0) {
        return NextResponse.json({ error: "This order has no payable total." }, { status: 400 })
      }
      commerceOrderId = order.id
      totalCents = order.totalCents
      description = `Order ${order.id.slice(0, 8).toUpperCase()} — All About Pawz`
    } else {
      const quick = await createQuickOrder({
        productId: String(body.productId || ""),
        quantity: Number(body.quantity) || 1,
        email: String(body.email || ""),
        source: "paypal_quick_checkout",
      })
      commerceOrderId = quick.orderId
      totalCents = quick.totalCents
      description = `${quick.productName} — All About Pawz`
    }

    const paypalOrder = await createPaypalOrder({
      amountCents: totalCents,
      description,
      referenceId: commerceOrderId,
    })

    // Record the PayPal order id on the commerce order (metadata) so the
    // PayPal WEBHOOK can reconcile a completed capture back to this
    // order if the buyer's browser never returns to call /capture
    // (owner wiring 2026-10-21). Failure-isolated: the checkout must
    // never fail because the back-reference write did.
    try {
      const { pgQuery } = await import("@/lib/pg")
      await pgQuery(
        `UPDATE public.commerce_orders
            SET metadata = COALESCE(metadata, '{}'::jsonb) || $1::jsonb
          WHERE id = $2::uuid`,
        [JSON.stringify({ paypal_order_id: paypalOrder.id }), commerceOrderId],
      )
    } catch (e: any) {
      console.error("[paypal/create-order] metadata link failed:", e?.message)
    }

    return NextResponse.json({ paypalOrderId: paypalOrder.id, commerceOrderId })
  } catch (e: any) {
    if (e instanceof QuickOrderError) {
      return NextResponse.json({ error: e.message }, { status: e.status })
    }
    console.error("[paypal/create-order] failed:", e?.message)
    return NextResponse.json({ error: "Could not start PayPal checkout. Please try again." }, { status: 500 })
  }
}
