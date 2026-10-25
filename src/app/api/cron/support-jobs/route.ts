import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { runSupportJobs } from "@/lib/support/jobs"
import { releaseDueHeldReplies } from "@/lib/support/presend"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET /api/cron/support-jobs — the Support Desk's §13 QUEUE CONSUMER
// pass, platform-wide:
//   1. Reclaim stuck 'running' jobs (heartbeat older than the stale
//      lease) — requeue or dead-letter per attempts.
//   2. Claim + execute due 'queued' jobs of REGISTERED types
//      (webhook_delivery today) with the claim/heartbeat/settle
//      discipline in jobs.ts. Unregistered types stay queued and are
//      named in the response — never executed, never dropped.
//   3. Release due §16 held replies (undo window elapsed) per tenant.
// The consumer writes no self-row — its work product IS the settled
// job rows plus this response, and the §13 ops surface reads them.
//
// The support sweep also runs the consumer per tenant inside its own
// pass, so queued work drains on the sweep's schedule even between
// invocations of this route.
//
// Gate: CRON_SECRET (Authorization: Bearer <redacted> or ?secret=), the
// support-sweep rule — when CRON_SECRET is not set, the route is open
// (local/dev convenience, matching the pattern).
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

  const out = await withPg(async (c) => {
    const jobs = await runSupportJobs(c, { tenantId: null })
    const tenants = await c.query(`SELECT id::text AS id FROM public.tenants ORDER BY id`)
    let heldReleased = 0
    for (const t of tenants.rows as any[]) {
      const r = await releaseDueHeldReplies(c, t.id as string).catch(() => ({ released: [] as unknown[] }))
      heldReleased += r.released.length
    }
    return NextResponse.json({ ok: true, jobs, heldReleased })
  })

  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
}
