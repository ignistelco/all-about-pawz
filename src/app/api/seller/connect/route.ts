import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getStripe } from "@/lib/stripe"
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import { requestIp } from "@/lib/sellers/audit"
import { deriveSellerPayoutDelay } from "@/lib/sellers/payout-delay"
import {
  resolveSellerConnectState,
  startSellerConnectOnboarding,
  SellerConnectError,
} from "@/lib/sellers/connect"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/seller/connect — the seller's Stripe Connect Express payout
// account (BL-1, the seller_stripe_accounts writer's doors).
//
// GET — the recorded state: Stripe's own flags as last synced onto
// seller_stripe_accounts (charges / payouts enabled, onboarding
// complete), plus the seller's derived payout window from the tier
// policy. This GET makes NO live Stripe call; POST
// /api/seller/connect/sync refreshes from Stripe, and Stripe's
// account.updated webhook keeps the store current between visits.
//
// POST — start or resume hosted onboarding (the onboarding wizard's
// Bank info step and Payments → Methods both land here): creates the
// Express account on first use — born with the seller's policy-derived
// payout window, persisted before the link is minted — and returns
// Stripe's hosted onboarding URL. Bank details are entered on Stripe
// only and never touch this app. Body: { returnTo?: "wizard" |
// "methods" } chooses which seller surface Stripe returns the seller
// to. When Stripe is not configured, or the tenant has configured no
// payout-delay policy to birth the account's window from, the honest
// answer is an error — never a fake success.
// ============================================================================

export async function GET() {
  try {
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    const { tenant, sellerId } = sc.ctx
    const out = await withPg(async (c) => {
      const connect = await resolveSellerConnectState(c, tenant, sellerId)
      const delay = await deriveSellerPayoutDelay(c, tenant, sellerId)
      return {
        connect,
        payoutDelay: { delayDays: delay.delayDays, source: delay.source },
      }
    })
    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    return NextResponse.json({ ok: true, ...out })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load payout account" },
      { status: 500 },
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    const { tenant, sellerId } = sc.ctx
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const base = (
      req.nextUrl.origin ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      "https://www.aapawz.com"
    ).replace(/\/$/, "")
    const returnPath =
      body.returnTo === "methods"
        ? "/seller/payments/methods"
        : "/seller/onboarding/wizard?step=3"
    const joiner = returnPath.includes("?") ? "&" : "?"
    const stripe = getStripe()
    const ipAddress = requestIp(req)
    const out = await withPg(async (c) =>
      startSellerConnectOnboarding(c, stripe, {
        tenantId: tenant,
        sellerId,
        refreshUrl: `${base}${returnPath}${joiner}connect=refresh`,
        returnUrl: `${base}${returnPath}${joiner}connect=return`,
        actorId: null,
        ipAddress,
      }),
    )
    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    return NextResponse.json({
      ok: true,
      url: out.url,
      stripeAccountId: out.stripeAccountId,
      accountCreated: out.created,
    })
  } catch (e) {
    if (e instanceof SellerConnectError) {
      const status =
        e.code === "STRIPE_UNCONFIGURED"
          ? 503
          : e.code === "SELLER_NOT_FOUND"
            ? 404
            : e.code === "PAYOUT_DELAY_UNCONFIGURED"
              ? 409
              : 502
      // Seller-portal error convention: `error` is the human sentence
      // (sellerPost surfaces it verbatim); the machine code rides in
      // `code` for callers that branch on it.
      return NextResponse.json(
        { ok: false, error: e.message, code: e.code.toLowerCase() },
        { status },
      )
    }
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to start payout setup" },
      { status: 500 },
    )
  }
}
