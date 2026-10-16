import { NextRequest, NextResponse } from "next/server"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { enqueueSyncJob, isMissingSyncJobsTable } from "@/lib/sync/jobs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// POST /api/internal/sync/feed-followthrough — the feed-sync edge
// function's follow-through door. A feed run updates the database and,
// historically, told nobody: products changed in Supabase never reached
// Stripe or Algolia. The edge function POSTs the changed product ids here
// after a run; this route records ONE feed_followthrough job, and the
// sync-jobs runner fans it out into per-product Stripe + Algolia jobs.
//
// Body: { productIds: string[] }
// Gate: CRON_SECRET — the same service-secret rule as the cron routes
// (Authorization: Bearer <secret> or ?secret=<secret>); when CRON_SECRET
// is unset the route follows the platform pattern and stays open for
// local/dev. While migration 20261080 is unapplied the route answers
// 503 migrationPending — the follow-through is recorded nowhere rather
// than silently dropped.
// ---------------------------------------------------------------------------

function authorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return true
  const auth = req.headers.get("authorization") || ""
  const querySecret = new URL(req.url).searchParams.get("secret") || ""
  return auth === `Bearer ${cronSecret}` || querySecret === cronSecret
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const body = await req.json().catch(() => null)
  const productIds: string[] = Array.isArray(body?.productIds)
    ? body.productIds.filter((x: unknown) => typeof x === "string" && x)
    : []
  if (!productIds.length) {
    return NextResponse.json({ error: "productIds must be a non-empty array" }, { status: 400 })
  }

  try {
    const job = await withPg(async (c) => {
      // Idempotency: the same feed run re-POSTed converges on one job —
      // the key is the sorted id set, so retries of the same run are
      // no-ops while a genuinely new run (different ids) is a new job.
      const key = `feed:${[...productIds].sort().join(",")}`
      return enqueueSyncJob(c as any, {
        tenantId: TENANT_ID(),
        jobType: "feed_followthrough",
        payload: { productIds, via: "feed_sync_edge_function" },
        idempotencyKey: key,
      })
    })
    if (!job) {
      return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 })
    }
    return NextResponse.json({ ok: true, jobId: job.id, productIds: productIds.length })
  } catch (e) {
    if (isMissingSyncJobsTable(e)) {
      return NextResponse.json(
        { ok: false, error: "sync_jobs migration pending (20261080)", migrationPending: true },
        { status: 503 },
      )
    }
    throw e
  }
}
