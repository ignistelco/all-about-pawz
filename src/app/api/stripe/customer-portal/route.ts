import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { withPg } from "@/lib/crm/enterprise"
import { getStripe } from "@/lib/stripe"
import { callbackBase } from "@/lib/site-url"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/stripe/customer-portal
// Creates a Stripe Billing Portal session for the SIGNED-IN customer.
// The Stripe customer is derived from the caller's own session — a
// customer ID from the request body is never trusted or read: before
// 2026-10-15 this route minted portal sessions for any customerId
// posted to it, with no session at all, exposing that customer's
// invoices and card management inside Stripe to anyone holding their
// UUID. The route's own header comment claimed the session-derived
// behavior the code never implemented; it does now.

async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (payload) return sessionFromPayload(payload)
  return null
}

async function stripeCustomerIdFor(email: string): Promise<string | null> {
  const out = await withPg(async (client) => {
    const r = await client.query(
      `SELECT "stripeCustomerId" AS stripe_id FROM public.customers
        WHERE lower(email) = lower($1) AND "stripeCustomerId" IS NOT NULL
        LIMIT 1`,
      [email],
    )
    return r.rows[0]?.stripe_id ? String(r.rows[0].stripe_id) : null
  })
  return out ?? null
}

export async function POST(req: NextRequest) {
  const user = await sessionUser()
  if (!user?.email) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }

  const stripeCustomerId = await stripeCustomerIdFor(user.email)
  if (!stripeCustomerId) {
    return NextResponse.json(
      { error: "No Stripe billing account is linked to your account yet." },
      { status: 400 },
    )
  }

  const stripe = getStripe()
  if (!stripe) {
    return NextResponse.json(
      { error: "Billing isn't configured yet.", state: "stripe_not_configured" },
      { status: 503 },
    )
  }

  const origin = callbackBase(req)
  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: stripeCustomerId,
      return_url: `${origin}/customer/profile/payment-methods`,
    })
    return NextResponse.json({ url: session.url })
  } catch {
    return NextResponse.json(
      { error: "Couldn't open the billing portal — please try again." },
      { status: 500 },
    )
  }
}
