import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getStripe } from "@/lib/stripe"
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import {
  syncSellerConnectStatus,
  SellerConnectError,
} from "@/lib/sellers/connect"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/seller/connect/sync — refresh the signed-in seller's
// Connect state from Stripe (accounts.retrieve) and persist the flags
// to seller_stripe_accounts (lib/sellers/connect.ts). The same sync
// runs on Stripe's account.updated webhook; this face exists so a
// seller returning from hosted onboarding sees their true state
// immediately instead of waiting on the webhook. Sync never creates
// an account.
// ============================================================================

export async function POST() {
  try {
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    const { tenant, sellerId } = sc.ctx
    const stripe = getStripe()
    const out = await withPg(async (c) =>
      syncSellerConnectStatus(c, stripe, tenant, sellerId),
    )
    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    return NextResponse.json({ ok: true, connect: out })
  } catch (e) {
    if (e instanceof SellerConnectError) {
      const status = e.code === "STRIPE_UNCONFIGURED" ? 503 : 502
      return NextResponse.json(
        { ok: false, error: e.message, code: e.code.toLowerCase() },
        { status },
      )
    }
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to refresh payout status" },
      { status: 500 },
    )
  }
}
