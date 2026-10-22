import { NextRequest, NextResponse } from "next/server"
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context"
import {
  checkSellerTaxFormThreshold,
  createSellerPayoutLink,
  getSelfServeProfileBySeller,
  syncSellerConnect,
} from "@/lib/onboarding/self-serve-seller"

export const dynamic = "force-dynamic"

// GET /api/seller/self-serve — the self-serve seller's standing state
// for portal prompts: payout (Stripe Connect) status and the DEFERRED
// tax form. Reading this state runs the $2,000 threshold check — the
// first read after the seller's recorded earnings cross it flips the
// flag and files the desk ticket (once), and the portal prompt rides
// this response.
export async function GET() {
  try {
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    const { sellerId } = sc.ctx
    const profile = await getSelfServeProfileBySeller(sellerId)
    if (!profile) {
      // A seller who arrived through the older approval path has no
      // self-serve packet — nothing to prompt about here.
      return NextResponse.json({ ok: true, selfServe: false })
    }
    const taxForm = await checkSellerTaxFormThreshold(sellerId).catch(() => null)
    const payout = await syncSellerConnect(sellerId).catch(() => null)
    return NextResponse.json({
      ok: true,
      selfServe: true,
      payout: payout
        ? {
            chargesEnabled: payout.chargesEnabled,
            payoutsEnabled: payout.payoutsEnabled,
            onboardingComplete: payout.onboardingComplete,
          }
        : null,
      payoutNameMatch: profile.payout_name_match ?? "unverified",
      taxForm: taxForm
        ? {
            status: taxForm.status,
            recordedEarnings: taxForm.recordedEarnings,
            threshold: taxForm.threshold,
            ticketRef: taxForm.ticketRef,
          }
        : null,
    })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load self-serve state" },
      { status: 500 },
    )
  }
}

// POST /api/seller/self-serve { action: "payout_link" } — a fresh
// Stripe hosted-onboarding link for the seller's Connect account (the
// resume path when the seller left Stripe's flow unfinished).
export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({}))
    if (b?.action !== "payout_link") {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
    const sc = await sellerContext()
    if (!sc.ok) {
      const err = sellerContextError(sc.reason)
      return NextResponse.json({ error: err.error }, { status: err.status })
    }
    const link = await createSellerPayoutLink(sc.ctx.sellerId, req.nextUrl.origin)
    if ("error" in link) return NextResponse.json({ error: link.error }, { status: 502 })
    return NextResponse.json({ ok: true, url: link.url })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create payout link" },
      { status: 500 },
    )
  }
}
