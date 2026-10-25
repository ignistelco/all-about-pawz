import { NextRequest, NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { executeDueSettlements } from "@/lib/settlement/settlement"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

// ---------------------------------------------------------------------------
// GET /api/cron/seller-settlements — the contract step-11 execution
// sweep.
//
// Finalization records per-seller settlements and executes the ones
// due immediately; this sweep is the rest of the pipeline: pending
// settlements whose recorded payout-delay window has lapsed, ones
// blocked earlier by a seller's Connect state (they re-check on
// every pass — a seller who finishes onboarding settles without
// anyone touching the order again), and the repair pass for a
// settlement whose transfer landed but whose ledger leg failed.
// Idempotent and safe under overlap: the Stripe transfer carries a
// per-(order, seller) idempotency key, the transfer-id claim is a
// guarded update, and the GL entry is existence-guarded.
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=
// <secret>), the platform cron rule — when CRON_SECRET is not set,
// the route is open (local/dev convenience, matching the
// stripe-webhook-worker pattern).
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.get("authorization") || ""
    const querySecret = new URL(req.url).searchParams.get("secret") || ""
    const authorized = auth === `Bearer ${cronSecret}` || querySecret === cronSecret
    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  const summary = await withPg((c) =>
    executeDueSettlements(c as any, { tenantId: TENANT_ID(), limit: 200 }),
  )
  if (summary == null) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  if (!summary.available) {
    // Settlement store not installed yet (migration 20261197
    // pending) — a pre-cutover state, reported honestly rather
    // than as a failure.
    return NextResponse.json({ ok: true, available: false, reason: "seller_settlements not installed" })
  }
  return NextResponse.json({ ok: true, ...summary })
}
