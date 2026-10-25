import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import type { SellerQueryFn } from "@/lib/sellers/attribution"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

// ---------------------------------------------------------------------------
// GET /api/cron/tracking-refresh — the missed-event recovery sweep
// (contract step 10). Packages still in motion whose last tracking
// check is stale get re-read from their carrier through the SAME
// refresh door a seller or admin triggers — a Shippo webhook that
// never arrived (or arrived while we were down) is recovered by
// asking the carrier, and the monotonic writer applies the answer
// exactly as if the event had landed. Scheduled every 30 minutes
// in vercel.json; the pass is idempotent and safe under overlap
// (every write goes through the one decider).
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=
// <secret>), the platform cron rule — when CRON_SECRET is not set,
// the route is open (local/dev convenience, matching the pattern).
// ---------------------------------------------------------------------------

const q: SellerQueryFn = async (sql, params) =>
  (await pgQuery(sql, params as any[])) as Record<string, unknown>[]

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

  try {
    const { sweepStaleTrackingPackages } = await import("@/lib/fulfillment/tracking")
    const summary = await sweepStaleTrackingPackages(q, { limit: 50, staleHours: 6 })
    if (!summary.available) {
      return NextResponse.json({ ok: true, available: false, reason: "tracking_store_not_installed" })
    }
    return NextResponse.json({ ok: true, ...summary })
  } catch (e: any) {
    console.error("[cron/tracking-refresh]", e?.message || e)
    return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 })
  }
}
