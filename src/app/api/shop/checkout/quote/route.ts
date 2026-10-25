import { NextRequest, NextResponse } from "next/server"
import { buildCheckoutQuote, type CheckoutQuoteInput } from "@/lib/shop/checkout-quote"
import { CHECKOUT_SCOPE_COOKIE, resolveOwnerScope } from "@/lib/shop/checkout-attempt"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ===========================================================================
// POST /api/shop/checkout/quote — the server-canonical quote for the
// custom checkout page (contract step 4).
//
// Body: { items, deliveryMethod, email, address{...}, couponCode?,
//         giftCardCode?, selections? }
// Answers the full quote object (lines, fulfillment groups with rated
// Shippo options per seller+origin, discount, shipping, included-tax
// line, gift-card tender, totals) stamped with a revision. No order
// is created and nothing is charged here — the attempt endpoint
// recomputes this exact quote and locks the payment to its revision.
//
// Also establishes the guest ownership scope cookie (httpOnly) so the
// attempt created later in the flow belongs to this browser whether
// or not the shopper is signed in. The cookie value is a random
// token; only its hash is ever stored server-side.
// ===========================================================================

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const owner = await resolveOwnerScope(req)

    const input: CheckoutQuoteInput = {
      items: Array.isArray(body?.items) ? body.items : [],
      deliveryMethod: body?.deliveryMethod === "pickup" ? "pickup" : "ship",
      email: typeof body?.email === "string" ? body.email : "",
      address:
        body?.address && typeof body.address === "object"
          ? {
              address: String(body.address.address || ""),
              addressLine2: String(body.address.addressLine2 || ""),
              city: String(body.address.city || ""),
              state: String(body.address.state || ""),
              postalCode: String(body.address.postalCode || ""),
            }
          : null,
      couponCode: typeof body?.couponCode === "string" && body.couponCode.trim() ? body.couponCode.trim() : null,
      giftCardCode: typeof body?.giftCardCode === "string" && body.giftCardCode.trim() ? body.giftCardCode.trim() : null,
      selections:
        body?.selections && typeof body.selections === "object"
          ? (body.selections as Record<string, string>)
          : null,
    }
    if (input.items.length === 0) {
      return NextResponse.json({ error: "Your bag is empty." }, { status: 400 })
    }

    const built = await buildCheckoutQuote(input)
    if (!built.ok) {
      return NextResponse.json({ error: built.error }, { status: built.status })
    }

    const res = NextResponse.json({ quote: built.quote })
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
    console.error("[shop/checkout/quote]", e?.message)
    return NextResponse.json({ error: "We couldn't quote this order — please try again." }, { status: 500 })
  }
}
