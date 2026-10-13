import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getStripe } from "@/lib/stripe"
import { getTenantStripeAccount, syncTenantStripeAccount } from "@/lib/stripe-connect"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/admin/stripe-connections/status
//
// Real connection state for the resolved tenant. No row in
// tenant_stripe_accounts → { connected: false }. With a row, the Stripe
// account is retrieved live and its flags are synced back into the row
// before responding, so what the admin sees is Stripe's current truth.
export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("payments", "read")
  if (gate) return gate

  const tenant = resolveTenantId(req)
  const row = await getTenantStripeAccount(tenant)

  if (!row) {
    return NextResponse.json({ connected: false })
  }

  const stripe = getStripe()
  if (!stripe) {
    // Can't refresh from Stripe — return the last synced flags, labelled.
    return NextResponse.json({
      connected: true,
      synced: false,
      stripe_account_id: row.stripe_account_id,
      charges_enabled: row.charges_enabled,
      payouts_enabled: row.payouts_enabled,
      onboarding_complete: row.onboarding_complete,
      updated_at: row.updated_at,
    })
  }

  try {
    const account = await stripe.accounts.retrieve(row.stripe_account_id)
    const synced = (await syncTenantStripeAccount(tenant, account)) || row
    return NextResponse.json({
      connected: true,
      synced: true,
      stripe_account_id: synced.stripe_account_id,
      charges_enabled: synced.charges_enabled,
      payouts_enabled: synced.payouts_enabled,
      onboarding_complete: synced.onboarding_complete,
      updated_at: synced.updated_at,
    })
  } catch (e: any) {
    console.error("[stripe-connections/status]", e?.message)
    return NextResponse.json(
      { error: e?.message || "Could not read Stripe account status" },
      { status: 502 },
    )
  }
}
