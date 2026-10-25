import { NextRequest, NextResponse, after } from "next/server"
import { CHECKOUT_SCOPE_COOKIE, resolveOwnerScope } from "@/lib/shop/checkout-attempt"
import { createPaypalCheckout } from "@/lib/shop/checkout-paypal"
import { sendOrderPlacedAlert } from "@/lib/email"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ===========================================================================
// POST /api/shop/checkout/paypal/create — start the PayPal custom
// payment method for the custom checkout page.
//
// Body: the checkout inputs (same shape as /api/shop/checkout/attempt)
// + quoteRevision + previousCheckoutId?.
//
//   • The server recomputes the canonical quote; a stale revision
//     answers 409 WITH the fresh quote and NO PayPal order is created
//     against a superseded total.
//   • An open PayPal attempt at the same revision for the same owner
//     (session user, or the httpOnly guest-scope cookie) is RETRIEVED
//     — its live approval link is re-read from PayPal — never
//     duplicated.
//   • On success the response carries the PayPal approval URL; the
//     page redirects the shopper there (PayPal is always a full
//     redirect — the button is labeled for exactly that). The
//     provider mapping is already persisted on the order when this
//     answers, so the return and the webhook resolve by it, never
//     by anything the browser claims.
//   • Guest checkout works: no session is required on this path.
// ===========================================================================

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const owner = await resolveOwnerScope(req)

    const result = await createPaypalCheckout(req, body, owner)
    if (!result.ok) {
      const res = NextResponse.json(
        { error: result.error, ...(result.quote ? { quote: result.quote } : {}) },
        { status: result.status },
      )
      if (owner.mintedToken) {
        res.cookies.set(CHECKOUT_SCOPE_COOKIE, owner.mintedToken, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 60 * 60 * 24 * 7,
        })
      }
      return res
    }

    if (result.alert) {
      const alert = result.alert as any
      after(async () => {
        await sendOrderPlacedAlert(alert).catch((e: any) =>
          console.error("[shop/checkout/paypal] order alert failed:", e?.message),
        )
      })
    }

    const res = NextResponse.json({
      checkoutId: result.checkoutId,
      paypalOrderId: result.paypalOrderId,
      approveUrl: result.approveUrl,
      retrieved: result.retrieved,
      quote: result.quote,
    })
    if (owner.mintedToken) {
      res.cookies.set(CHECKOUT_SCOPE_COOKIE, owner.mintedToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      })
    }
    return res
  } catch (e: any) {
    console.error("[shop/checkout/paypal/create]", e?.message)
    return NextResponse.json(
      { error: "PayPal couldn't start — you have not been charged. Please try again." },
      { status: 500 },
    )
  }
}
