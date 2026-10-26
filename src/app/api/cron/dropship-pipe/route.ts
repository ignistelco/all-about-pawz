import { NextRequest, NextResponse } from "next/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

// ---------------------------------------------------------------------------
// GET /api/cron/dropship-pipe — the dropship order pipe's pass: the
// Supplier Orders desk, automated (lib/dropship-pipe). Claims
// 'to_order' supplier-order rows for CJ / PetDropshipper / PETKIT,
// runs the AI mapping step, and — only for suppliers whose
// app_settings live switch is on — fires the desk's push functions.
// Every other supplier stays dry-run (the would-be payload is
// recorded on the attempt ledger) or manual, exactly as before.
//
// Scheduled every 15 minutes in vercel.json. Idempotent under
// overlap: the attempt ledger's claim is the lock, placed attempts
// never re-place, and unknown outcomes reconcile from the supplier
// instead of re-firing.
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=
// <secret>), the platform cron rule — when CRON_SECRET is not set,
// the route is open (local/dev convenience, matching the pattern).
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

  try {
    const { runDropshipPipe } = await import("@/lib/dropship-pipe/pipe")
    const limitParam = Number(new URL(req.url).searchParams.get("limit") || "")
    const summary = await runDropshipPipe({
      limit: Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 100) : undefined,
    })
    if (!summary.available) {
      return NextResponse.json({ ok: true, available: false, reason: summary.reason || "unavailable" })
    }
    return NextResponse.json({ ok: true, ...summary })
  } catch (e: any) {
    console.error("[cron/dropship-pipe]", e?.message || e)
    return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 })
  }
}
