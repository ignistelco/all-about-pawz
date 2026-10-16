import { NextRequest, NextResponse } from "next/server"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { clubPrices, getStripe, hasShippingClub } from "@/lib/shipping-club"
import { pgQuery } from "@/lib/pg"
import { ensureStripeCustomerForEmail } from "@/lib/stripe-customer"

// POST /api/shipping-club/checkout { interval: "monthly" | "annual" } — Stripe subscription checkout.
export const dynamic = "force-dynamic"

function origin(req: NextRequest): string {
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim()
  const proto = host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https"
  return host ? `${proto}://${host}` : (process.env.NEXT_PUBLIC_SITE_URL || "https://www.aapawz.com").replace(/\/$/, "")
}

export async function POST(req: NextRequest) {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null }))
  if (!user?.email) return NextResponse.json({ error: "Sign in to join.", code: "NO_SESSION" }, { status: 401 })
  const email = String(user.email).toLowerCase()

  const stripe = getStripe()
  if (!stripe) return NextResponse.json({ error: "Payments aren't configured yet." }, { status: 503 })
  if (await hasShippingClub(email).catch(() => false)) {
    return NextResponse.json({ error: "You're already a member.", code: "ALREADY_MEMBER" }, { status: 409 })
  }

  const body = await req.json().catch(() => ({}))
  const annual = body?.interval === "annual"
  const { monthlyCents, annualCents } = await clubPrices()
  const base = origin(req)

  // Attach-or-create the member's Stripe customer — the same one their
  // shop and booking payments resolve to — so the club's card is saved
  // on file (subscription-mode Checkout saves the payment method to the
  // attached customer). Before this, the session carried only
  // customer_email and Stripe minted an unlinked duplicate per signup.
  // Best-effort: any failure keeps the customer_email behavior.
  const stripeCustomerId = await ensureStripeCustomerForEmail(email, { name: user.name || null }).catch(() => null)

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    ...(stripeCustomerId ? { customer: stripeCustomerId } : { customer_email: email }),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: annual ? annualCents : monthlyCents,
          recurring: { interval: annual ? "year" : "month" },
          tax_behavior: "inclusive",
          product_data: {
            name: "All About Pawz Free Shipping Club",
            description: "Shipping on every shop order is credited back at checkout. Cancel any time.",
          },
        },
      },
    ],
    success_url: `${base}/free-shipping?joined=1`,
    cancel_url: `${base}/free-shipping?cancelled=1`,
    metadata: { type: "shipping_club", email, interval: annual ? "annual" : "monthly" },
    subscription_data: { metadata: { type: "shipping_club", email } },
  })

  await pgQuery(
    `INSERT INTO shipping_memberships (email, stripe_checkout_session_id, billing_interval) VALUES ($1,$2,$3)`,
    [email, session.id, annual ? "annual" : "monthly"],
  )
  return NextResponse.json({ url: session.url })
}
