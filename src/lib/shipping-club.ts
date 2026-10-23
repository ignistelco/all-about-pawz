import Stripe from "stripe"
import { pgQuery } from "@/lib/pg"
import { isBathClubMember } from "@/lib/subscriptions"

// Free Shipping Club. A member's baked-in shipping (commerce_prices.shipping_cost)
// is credited back at checkout. Active Bath Club members get the same benefit.

let _stripe: Stripe | null = null
export function getStripe(): Stripe | null {
  if (!process.env.STRIPE_SECRET_KEY) return null
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
  return _stripe
}

export async function clubPrices() {
  const rows = await pgQuery<{ key: string; value: unknown }>(
    `SELECT key, value FROM app_settings WHERE key IN ('shipping.club_monthly_cents','shipping.club_annual_cents')`,
  )
  const get = (k: string, d: number) => {
    const n = Number(rows.find((r) => r.key === k)?.value)
    return Number.isFinite(n) && n > 0 ? Math.round(n) : d
  }
  return { monthlyCents: get("shipping.club_monthly_cents", 999), annualCents: get("shipping.club_annual_cents", 9900) }
}

const LIVE = new Set(["active", "trialing"])

/** Stripe is authoritative; the row is a cache so a missed webhook never grants or blocks wrongly. */
export async function hasShippingClub(email: string): Promise<boolean> {
  const rows = await pgQuery<{ id: string; stripe_subscription_id: string | null; status: string; current_period_end: string | null }>(
    `SELECT id, stripe_subscription_id, status, current_period_end FROM shipping_memberships
      WHERE lower(email) = lower($1) AND stripe_subscription_id IS NOT NULL
      ORDER BY created_at DESC LIMIT 5`,
    [email],
  )
  if (!rows.length) return false
  const stripe = getStripe()
  for (const r of rows) {
    if (stripe) {
      try {
        const sub = await stripe.subscriptions.retrieve(r.stripe_subscription_id!)
        const end = (sub as any).current_period_end ?? sub.items?.data?.[0]?.current_period_end
        await pgQuery(
          `UPDATE shipping_memberships SET status = $2, current_period_end = $3, updated_at = now() WHERE id = $1`,
          [r.id, sub.status, end ? new Date(end * 1000).toISOString() : null],
        )
        if (LIVE.has(sub.status)) return true
        continue
      } catch { /* fall back to the cached row */ }
    }
    if (LIVE.has(r.status) && (!r.current_period_end || new Date(r.current_period_end) > new Date())) return true
  }
  return false
}

export async function hasFreeShipping(email: string | null | undefined): Promise<boolean> {
  if (!email) return false
  if (await hasShippingClub(email)) return true
  return isBathClubMember(email)
}

export type ShippingClubMembership = {
  id: string
  status: string
  billingInterval: "monthly" | "annual"
  /** Current plan price for the membership's interval, from clubPrices(). */
  priceCents: number
  currentPeriodEnd: string | null
}

/**
 * The caller's own Shipping Club membership (latest row) for display —
 * My Subscriptions shows every platform subscription, and the club's rows
 * live in shipping_memberships keyed by email. Real rows only: returns
 * null when the user has never joined. Price comes from the same
 * clubPrices()/app_settings source as /free-shipping and checkout.
 */
export async function getShippingClubMembership(
  email: string | null | undefined,
): Promise<ShippingClubMembership | null> {
  if (!email) return null
  const rows = await pgQuery<{
    id: string
    status: string
    billing_interval: string | null
    current_period_end: string | null
  }>(
    `SELECT id, status, billing_interval, current_period_end FROM shipping_memberships
      WHERE lower(email) = lower($1)
      ORDER BY created_at DESC LIMIT 1`,
    [email],
  )
  const row = rows[0]
  if (!row) return null
  const prices = await clubPrices()
  const interval = row.billing_interval === "annual" ? "annual" : "monthly"
  return {
    id: row.id,
    status: row.status,
    billingInterval: interval,
    priceCents: interval === "annual" ? prices.annualCents : prices.monthlyCents,
    currentPeriodEnd: row.current_period_end,
  }
}
