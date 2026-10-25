import { NextRequest, NextResponse } from "next/server"
import { cancelPaypalCheckout, confirmPaypalCheckout } from "@/lib/shop/checkout-paypal"
import { paypalReturnDecisionFor } from "@/lib/shop/paypal-checkout-core"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ===========================================================================
// GET /api/shop/checkout/paypal/return — PayPal's return_url /
// cancel_url target for the custom checkout method.
//
// PayPal appends ?token=<paypalOrderId>&PayerID=<id> on approval and
// sends the buyer to the cancel_url on cancel. THIS ROUTE NEVER
// TREATS THE RETURN AS PROOF OF PAYMENT:
//   • the token only LOCATES the order — through the persisted
//     metadata.paypal_order_id mapping written at create time;
//   • approval → the order is captured SERVER-SIDE and the capture
//     verified (status + amount + currency) against the persisted
//     quote-locked expectation before anything finalizes;
//   • cancel → nothing is captured, ever; the attempt is stamped
//     cancelled and the order stays unpaid — bag intact, retry from
//     checkout on the same totals.
// Either way the browser is handed to the canonical return page
// (/shop/checkout/return?order_id=…), which renders the state from
// the server's own record through the 8-state machine. No order
// data is rendered here; the redirect carries only the order id
// the return page already accepts for gift-card completions.
// ===========================================================================

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const token = url.searchParams.get("token") || url.searchParams.get("paypal_order_id") || ""
  const cancelled = url.searchParams.get("cancelled") === "1"
  const origin = url.origin

  const decision = paypalReturnDecisionFor({ token: token || null, cancelled })

  try {
    if (decision.action === "cancelled") {
      const res = token ? await cancelPaypalCheckout(token) : { orderId: null }
      return NextResponse.redirect(
        res.orderId ? `${origin}/shop/checkout/return?order_id=${encodeURIComponent(res.orderId)}` : `${origin}/shop/checkout/return`,
        303,
      )
    }
    if (decision.action === "confirm") {
      const res = await confirmPaypalCheckout(token)
      return NextResponse.redirect(
        res.orderId ? `${origin}/shop/checkout/return?order_id=${encodeURIComponent(res.orderId)}` : `${origin}/shop/checkout/return`,
        303,
      )
    }
  } catch (e: any) {
    console.error("[shop/checkout/paypal/return]", e?.message)
  }
  return NextResponse.redirect(`${origin}/shop/checkout/return`, 303)
}
