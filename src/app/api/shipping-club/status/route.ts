import { NextResponse } from "next/server"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { getShippingClubMembership, getStripe, hasFreeShipping } from "@/lib/shipping-club"
import { pgQuery } from "@/lib/pg"

// GET /api/shipping-club/status — membership state, self-healing.
//
// A signup writes a PENDING row keyed by its Stripe checkout session;
// activation normally lands via the webhook's checkout.session.completed
// branch. If that event never arrives, the paid membership would sit
// pending forever and the member would never see their benefit — so this
// route is the verifier (the same verify-on-read pattern as
// /api/subscriptions/status): for each of the caller's pending rows, ask
// Stripe whether the session paid, and write exactly what the webhook
// would have written. Both paths racing is safe — the write is the same.
export const dynamic = "force-dynamic"

async function verifyPending(email: string): Promise<void> {
  const stripe = getStripe()
  if (!stripe) return
  const rows = await pgQuery<{ id: string; stripe_checkout_session_id: string }>(
    `SELECT id, stripe_checkout_session_id FROM shipping_memberships
      WHERE lower(email) = lower($1) AND status = 'pending' AND stripe_checkout_session_id IS NOT NULL
      ORDER BY created_at DESC LIMIT 5`,
    [email],
  )
  for (const row of rows) {
    try {
      const session = await stripe.checkout.sessions.retrieve(row.stripe_checkout_session_id)
      if (!session) continue
      if (session.payment_status === "paid") {
        const subId = typeof session.subscription === "string" ? session.subscription : (session.subscription as any)?.id ?? null
        const custId = typeof session.customer === "string" ? session.customer : (session.customer as any)?.id ?? null
        let status = "active"
        let periodEnd: string | null = null
        if (subId) {
          const sub = await stripe.subscriptions.retrieve(subId)
          if (sub) {
            status = sub.status
            const end = (sub as any).current_period_end ?? sub.items?.data?.[0]?.current_period_end
            if (end) periodEnd = new Date(end * 1000).toISOString()
          }
        }
        await pgQuery(
          `UPDATE shipping_memberships
              SET stripe_subscription_id = $2, stripe_customer_id = $3, status = $4,
                  current_period_end = COALESCE($5, current_period_end), updated_at = now()
            WHERE id = $1`,
          [row.id, subId, custId, status, periodEnd],
        )
      } else if (session.status === "expired") {
        await pgQuery(
          `UPDATE shipping_memberships SET status = 'cancelled', updated_at = now() WHERE id = $1`,
          [row.id],
        )
      }
    } catch (e: any) {
      console.error("[shipping-club/status] verify failed:", e?.message)
    }
  }
}

export async function GET() {
  const { user } = await sessionForSiteFlow().catch(() => ({ user: null }))
  if (user?.email) {
    await verifyPending(String(user.email).toLowerCase()).catch(() => {})
  }
  const member = user?.email ? await hasFreeShipping(user.email) : false
  // The caller's own club row for display surfaces (My Subscriptions) —
  // read AFTER verifyPending so a just-paid membership shows its settled
  // state. Null when the user has never joined.
  const membership = user?.email
    ? await getShippingClubMembership(String(user.email)).catch(() => null)
    : null
  return NextResponse.json(
    { signedIn: Boolean(user?.email), member, membership },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
