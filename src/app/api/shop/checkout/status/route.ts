import { NextRequest, NextResponse } from "next/server"
import {
  loadOrderForStatus,
  readAttemptStatus,
  resolveOwnerScope,
  scopeOwnsOrder,
} from "@/lib/shop/checkout-attempt"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ===========================================================================
// POST /api/shop/checkout/status — the server-read payment state for
// one checkout attempt (contract step 3/6 evidence surface).
//
// Body: { checkoutId }
// Ownership is verified against the attempt's stored owner scope
// (session user or the httpOnly guest cookie) before anything is
// read. The state is derived from a SERVER-SIDE Stripe retrieve of
// the attempt's PaymentIntent (lib/shop/checkout-attempt
// .readAttemptStatus) mapped through the 8-state machine — the
// browser's account of the payment is never consulted. The response
// carries NO secrets: state, order number, totals only.
// ===========================================================================

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const checkoutId = typeof body?.checkoutId === "string" ? body.checkoutId : ""
    if (!checkoutId) {
      return NextResponse.json({ error: "checkoutId is required." }, { status: 400 })
    }
    const owner = await resolveOwnerScope(req)
    const order = await loadOrderForStatus(checkoutId)
    if (!order) {
      return NextResponse.json({ error: "That checkout couldn't be found." }, { status: 404 })
    }
    if (!scopeOwnsOrder(order.metadata, owner.scope)) {
      return NextResponse.json({ error: "That checkout belongs to a different session." }, { status: 403 })
    }
    const status = await readAttemptStatus(checkoutId)
    if (!status) {
      return NextResponse.json({ error: "That checkout couldn't be found." }, { status: 404 })
    }
    return NextResponse.json(status)
  } catch (e: any) {
    console.error("[shop/checkout/status]", e?.message)
    return NextResponse.json({ error: "We couldn't read that checkout's status." }, { status: 500 })
  }
}
