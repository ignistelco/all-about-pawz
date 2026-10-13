import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getStripe } from "@/lib/stripe"
import { getTenantStripeAccount, insertTenantStripeAccount } from "@/lib/stripe-connect"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/admin/stripe-connections/connect
//
// Starts (or resumes) Stripe Connect onboarding for the resolved tenant —
// the master shop or whichever franchise tenant the admin is switched to.
// Creates the tenant's Express account on first call and stores its id in
// tenant_stripe_accounts; every call returns a fresh account-onboarding
// link. Bank details are entered on Stripe's hosted pages only.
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

  try {
    let row = await getTenantStripeAccount(tenant)

    if (!row) {
      const account = await stripe.accounts.create({
        type: "express",
        country: "US",
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
      })
      row = await insertTenantStripeAccount(tenant, account.id)
      if (!row) {
        return NextResponse.json(
          { error: "Stripe account was created but could not be saved — please try again" },
          { status: 500 },
        )
      }
    }

    const base = (
      req.nextUrl.origin ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      "https://www.aapawz.com"
    ).replace(/\/$/, "")

    const link = await stripe.accountLinks.create({
      account: row.stripe_account_id,
      refresh_url: `${base}/admin/stripe-connections?refresh=1`,
      return_url: `${base}/admin/stripe-connections?return=1`,
      type: "account_onboarding",
    })

    return NextResponse.json({ url: link.url })
  } catch (e: any) {
    console.error("[stripe-connections/connect]", e?.message)
    return NextResponse.json(
      { error: e?.message || "Could not start Stripe onboarding" },
      { status: 502 },
    )
  }
}
