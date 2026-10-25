import { NextRequest, NextResponse, after } from "next/server"
import {
  CHECKOUT_SCOPE_COOKIE,
  initCheckoutAttempt,
  resolveOwnerScope,
} from "@/lib/shop/checkout-attempt"
import { sendOrderPlacedAlert } from "@/lib/email"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ===========================================================================
// POST /api/shop/checkout/attempt — secure payment-attempt init for
// the custom checkout page (contract steps 3 + 6).
//
// Body: the checkout inputs (items, delivery, contact, address,
// couponCode?, giftCardCode?, selections) + quoteRevision +
// previousCheckoutId?.
//
//   • The server recomputes the canonical quote from the inputs; a
//     stale revision answers 409 WITH the fresh quote (refresh path).
//   • An open attempt at the same revision for the same owner
//     (session user, or the httpOnly guest-scope cookie) is
//     RETRIEVED — never duplicated.
//   • The client secret is returned ONLY in this JSON body, to the
//     verified owner. It is never placed in a URL, logged, or sent
//     to analytics (grep this diff: clientSecret appears only as
//     this response field and in Elements/confirm calls client-side).
//   • Guest checkout works: no session is required on this path.
// ===========================================================================

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const owner = await resolveOwnerScope(req)

    const result = await initCheckoutAttempt(req, body, owner)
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

    // Salon alert for a newly created order — via after(), the
    // supported pattern the unified intent route established (the
    // response never waits on mail).
    if (result.alert) {
      const alert = result.alert as any
      after(async () => {
        await sendOrderPlacedAlert(alert).catch((e: any) =>
          console.error("[shop/checkout] order alert failed:", e?.message),
        )
      })
    }

    const res = NextResponse.json({
      checkoutId: result.checkoutId,
      clientSecret: result.clientSecret,
      giftCardOnly: result.giftCardOnly,
      state: result.state,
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
    console.error("[shop/checkout/attempt]", e?.message)
    return NextResponse.json({ error: "Checkout failed — you have not been charged. Please try again." }, { status: 500 })
  }
}
