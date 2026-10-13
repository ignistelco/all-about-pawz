import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getStripe } from "@/lib/stripe"
import { getTenantStripeAccount } from "@/lib/stripe-connect"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/admin/stripe-connections/dashboard-link
//
// Creates a one-time login link to the tenant's Stripe Express dashboard,
// where the business manages payouts, bank details, and tax forms — all on
// Stripe. Requires a connected account; Stripe itself rejects login links
// for accounts that haven't finished onboarding, and that error is surfaced
// as-is.
export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("payments", "write")
  if (gate) return gate

  const stripe = getStripe()
  if (!stripe) {
    return NextResponse.json(
      { error: "Stripe is not configured (STRIPE_SECRET_KEY missing)" },
      { status: 503 },
    )
  }

  const tenant = resolveTenantId(req)
  const row = await getTenantStripeAccount(tenant)
  if (!row) {
    return NextResponse.json(
      { error: "No Stripe account is connected for this tenant yet" },
      { status: 400 },
    )
  }

  try {
    const link = await stripe.accounts.createLoginLink(row.stripe_account_id)
    return NextResponse.json({ url: link.url })
  } catch (e: any) {
    console.error("[stripe-connections/dashboard-link]", e?.message)
    return NextResponse.json(
      { error: e?.message || "Could not create Stripe dashboard link" },
      { status: 502 },
    )
  }
}
