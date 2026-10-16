import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { withPg } from "@/lib/crm/enterprise"
import { getStripe } from "@/lib/stripe"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/payment-methods — SA-148 Edit Payment Methods.
//
// Cards live in Stripe, never in our database: the shop customer record
// (public.customers."stripeCustomerId") points at the Stripe customer and
// every read/write goes to Stripe itself.
//
//   GET    → the customer's saved cards (brand / last4 / expiry / default)
//   DELETE ?id=<paymentMethodId> → detach a card (ownership verified:
//            the method must belong to THIS customer's Stripe customer)
//   POST   { id, action: "set_default" } → make a card the default
//
// Honest states: Stripe unconfigured → 503 stripe_not_configured; no
// Stripe customer yet → { cards: [], state: "no_stripe_customer" }; none
// saved → []. Cards arrive via POST ./setup-intent (add-a-card on this
// page) or saved at checkout (checkouts attach-or-create the Stripe
// customer via src/lib/stripe-customer.ts and set setup_future_usage).
// ============================================================================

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

function presentCard(pm: any, defaultId: string | null) {
  return {
    id: pm.id,
    brand: pm.card?.brand || "card",
    last4: pm.card?.last4 || "••••",
    expMonth: pm.card?.exp_month ?? null,
    expYear: pm.card?.exp_year ?? null,
    isDefault: defaultId === pm.id,
  }
}

async function loadCards(stripe: NonNullable<ReturnType<typeof getStripe>>, stripeCustomerId: string) {
  const [list, customer] = await Promise.all([
    stripe.paymentMethods.list({ customer: stripeCustomerId, type: "card", limit: 20 }),
    stripe.customers.retrieve(stripeCustomerId),
  ])
  const defaultId =
    customer && !customer.deleted
      ? ((customer as any).invoice_settings?.default_payment_method as string | null) || null
      : null
  return { cards: list.data.map((pm) => presentCard(pm, defaultId)), defaultId }
}

export async function GET() {
  try {
    const user = await sessionUser()
    if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    const stripe = getStripe()
    if (!stripe) {
      return NextResponse.json({ error: "stripe_not_configured", message: "Card management is unavailable right now." }, { status: 503 })
    }
    const stripeCustomerId = await stripeCustomerIdFor(user.email)
    if (!stripeCustomerId) {
      return NextResponse.json({ cards: [], state: "no_stripe_customer" })
    }
    const { cards } = await loadCards(stripe, stripeCustomerId)
    return NextResponse.json({ cards, state: cards.length ? "ok" : "no_cards" })
  } catch (e: any) {
    console.error("[GET /api/customer/payment-methods]", e)
    return NextResponse.json({ error: e.message || "Failed to load payment methods" }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await sessionUser()
    if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    const stripe = getStripe()
    if (!stripe) return NextResponse.json({ error: "stripe_not_configured" }, { status: 503 })
    const id = new URL(req.url).searchParams.get("id")
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 })
    const stripeCustomerId = await stripeCustomerIdFor(user.email)
    if (!stripeCustomerId) return NextResponse.json({ error: "not_found" }, { status: 404 })

    const pm = await stripe.paymentMethods.retrieve(id).catch(() => null)
    if (!pm || pm.customer !== stripeCustomerId) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }
    await stripe.paymentMethods.detach(id)
    const { cards } = await loadCards(stripe, stripeCustomerId)
    return NextResponse.json({ ok: true, cards })
  } catch (e: any) {
    console.error("[DELETE /api/customer/payment-methods]", e)
    return NextResponse.json({ error: e.message || "Failed to remove card" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await sessionUser()
    if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    const stripe = getStripe()
    if (!stripe) return NextResponse.json({ error: "stripe_not_configured" }, { status: 503 })
    const body = await req.json().catch(() => ({}))
    if (String(body.action || "") !== "set_default" || !body.id) {
      return NextResponse.json({ error: "action set_default with an id is required" }, { status: 400 })
    }
    const stripeCustomerId = await stripeCustomerIdFor(user.email)
    if (!stripeCustomerId) return NextResponse.json({ error: "not_found" }, { status: 404 })

    const pm = await stripe.paymentMethods.retrieve(String(body.id)).catch(() => null)
    if (!pm || pm.customer !== stripeCustomerId) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }
    await stripe.customers.update(stripeCustomerId, {
      invoice_settings: { default_payment_method: String(body.id) },
    })
    const { cards } = await loadCards(stripe, stripeCustomerId)
    return NextResponse.json({ ok: true, cards })
  } catch (e: any) {
    console.error("[POST /api/customer/payment-methods]", e)
    return NextResponse.json({ error: e.message || "Failed to update default card" }, { status: 500 })
  }
}
