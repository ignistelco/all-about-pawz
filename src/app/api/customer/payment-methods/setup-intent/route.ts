import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { getStripe } from "@/lib/stripe"
import { ensureStripeCustomerForEmail } from "@/lib/stripe-customer"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/customer/payment-methods/setup-intent
//
// Starts an add-a-card for the SIGNED-IN customer: resolves (or creates)
// their Stripe customer from the session — never from the request body —
// and returns a SetupIntent client secret. The browser confirms the
// SetupIntent with Stripe Elements, so the card number goes straight to
// Stripe; this route (and our database) only ever sees the intent id.
// The confirmed card attaches to the customer's Stripe customer and then
// shows up in GET /api/customer/payment-methods like any saved card.
//
// Honest states: no session → 401; Stripe unconfigured → 503
// stripe_not_configured; no resolvable customer record → 503
// customer_unavailable (nothing was created or charged).
// ============================================================================

async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (payload) return sessionFromPayload(payload)
  return null
}

export async function POST() {
  const user = await sessionUser()
  if (!user?.email) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const stripe = getStripe()
  if (!stripe) {
    return NextResponse.json(
      { error: "Card management is unavailable right now.", state: "stripe_not_configured" },
      { status: 503 },
    )
  }

  // Attach-or-create: a customer with no Stripe customer yet gets one now,
  // linked to their account record — the same customer their checkouts use.
  const stripeCustomerId = await ensureStripeCustomerForEmail(user.email, {
    name: user.name || null,
    createCustomerRow: true,
  })
  if (!stripeCustomerId) {
    return NextResponse.json(
      { error: "We couldn't start card setup for your account — please try again.", state: "customer_unavailable" },
      { status: 503 },
    )
  }

  try {
    const intent = await stripe.setupIntents.create({
      customer: stripeCustomerId,
      payment_method_types: ["card"],
      usage: "off_session",
      metadata: { source: "customer_portal_payment_methods" },
    })
    if (!intent.client_secret) {
      return NextResponse.json(
        { error: "We couldn't start card setup — please try again." },
        { status: 500 },
      )
    }
    return NextResponse.json({ clientSecret: intent.client_secret })
  } catch {
    return NextResponse.json(
      { error: "We couldn't start card setup — please try again." },
      { status: 500 },
    )
  }
}
