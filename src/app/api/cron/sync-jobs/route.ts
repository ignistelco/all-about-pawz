import { NextRequest, NextResponse } from "next/server"
import { drainSyncJobs } from "@/lib/sync/handlers"
import { isMissingSyncJobsTable } from "@/lib/sync/jobs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET /api/cron/sync-jobs — the sync triangle's runner pass.
// Claims due sync_jobs (migration 20261080) and executes them against the
// Stripe + Algolia handlers: product syncs enqueued by product writes, the
// manual endpoint's leftovers, and feed follow-through fan-outs. §9.4
// retry profile (1s/10s/1min/10min/1hr, dead after the 5th attempt) is the
// engine's contract. Scheduled every minute in vercel.json; claims are
// SKIP LOCKED, so overlapping passes are safe.
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=<secret>) —
// the platform cron rule, identical to /api/cron/event-drain.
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
    const summary = await drainSyncJobs(25)
    return NextResponse.json({ ok: true, ...summary })
  } catch (e) {
    if (isMissingSyncJobsTable(e)) {
      // Honest pre-migration state: the runner exists, the record set
      // doesn't — yet. Not an error the platform hides.
      return NextResponse.json(
        { ok: false, error: "sync_jobs migration pending (20261080)", migrationPending: true },
        { status: 503 },
      )
    }
    throw e
  }
}
