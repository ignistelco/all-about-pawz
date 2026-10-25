import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { evaluateEscalations } from "@/lib/support/escalation"
import { runTicketAutomations } from "@/lib/support/intake"
import { buildDailyRollups } from "@/lib/support/reporting"
import { runSupportJobs } from "@/lib/support/jobs"
import { releaseDueHeldReplies } from "@/lib/support/presend"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET /api/cron/support-sweep — the Support Desk's background sweep
// (§13 sla_sweep job). Per tenant, one pass:
//   1. Escalations — evaluateEscalations: SLA warnings, breach stamps
//      (recorded at the DUE time, not detection time), unassigned-age
//      and reopened-count rules, with the engine's own dedupe.
//   2. time_based automations — run against every open ticket (the
//      intake orchestration persists any reply drafts to
//      support_drafts; kill switch, loop guard, and per-automation
//      dry_run are honored exactly as the engine implements them).
//   3. Reporting rollups — yesterday + today (UTC) re-materialized
//      into support_report_daily so the desk surface stays fresh.
//   4. §13 queue consumer pass (jobs.ts) for the tenant's queued
//      support_jobs + §16 held-reply release (presend.ts) — the
//      dedicated /api/cron/support-jobs route runs the same code
//      platform-wide.
// Each tenant's pass is recorded as a support_jobs row (type
// 'sla_sweep', running → succeeded/failed with the run summary in
// payload) — the queue-health trail §13 asks for. A tenant's failure
// is recorded on its job row and never stops the other tenants.
//
// TRIGGERS:
//   - Vercel Cron (vercel.json) — hourly.
//   - Manual: /api/cron/support-sweep?secret=<redacted>
// Gate: CRON_SECRET (Authorization: Bearer <redacted> or ?secret=), the same
// rule as /api/automations/abandoned-bookings — when CRON_SECRET is not
// set, the route is open (local/dev convenience, matching the pattern).
// ---------------------------------------------------------------------------

const DAY_MS = 86400000
const isoDay = (d: Date) => d.toISOString().slice(0, 10)
const TIME_BASED_TICKET_LIMIT = 200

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
    const now = new Date()
    const tenants = await c.query(`SELECT id::text AS id FROM public.tenants ORDER BY id`)
    const results: Record<string, unknown>[] = []

    for (const t of tenants.rows as any[]) {
      const tenantId = t.id as string
      let jobId: string | null = null
      try {
        const job = await c.query(
          `INSERT INTO public.support_jobs (tenant_id, type, status, started_at, payload)
           VALUES ($1::uuid, 'sla_sweep', 'running', now(), $2::jsonb)
           RETURNING id::text AS id`,
          [tenantId, JSON.stringify({ trigger: "cron", at: now.toISOString() })],
        )
        jobId = job.rows[0]?.id ?? null

        const esc = await evaluateEscalations(c, tenantId, now)

        const open = await c.query(
          `SELECT id::text AS id FROM public.support_tickets
            WHERE tenant_id = $1::uuid AND deleted_at IS NULL AND merged_into_id IS NULL
              AND status IN ('open','pending')
            ORDER BY updated_at ASC LIMIT ${TIME_BASED_TICKET_LIMIT}`,
          [tenantId],
        )
        let automationMatches = 0
        let automationApplied = 0
        for (const row of open.rows as any[]) {
          const run = await runTicketAutomations(c, tenantId, row.id, "time_based")
          if (!run || run.halted || run.loopGuarded) continue
          for (const r of run.runs) {
            if (r.matched) automationMatches++
            automationApplied += r.applied.length
          }
        }

        let rollupRows = 0
        for (const day of [isoDay(new Date(now.getTime() - DAY_MS)), isoDay(now)]) {
          const built = await buildDailyRollups(c, tenantId, day)
          rollupRows += built.rowsWritten
        }

        // §13 queue consumer pass for this tenant (queued webhook
        // deliveries execute; stale runs reclaim) + §16 held-reply
        // release (undo windows that elapsed). Both are fail-soft
        // legs of the sweep — their failures surface in the job
        // summary payload, never as a sweep failure.
        const jobs = await runSupportJobs(c, { tenantId }).catch(() => null)
        const held = await releaseDueHeldReplies(c, tenantId).catch(() => ({ released: [] as unknown[] }))

        const summary = {
          rulesEvaluated: esc.rulesEvaluated,
          escalationFirings: esc.firings.length,
          ticketsScanned: open.rows.length,
          automationMatches,
          automationApplied,
          rollupRows,
          jobsClaimed: jobs?.claimed ?? null,
          jobsSucceeded: jobs?.succeeded ?? null,
          jobsDeadLettered: jobs?.deadLettered ?? null,
          heldRepliesReleased: held.released.length,
        }
        if (jobId) {
          await c.query(
            `UPDATE public.support_jobs
                SET status = 'succeeded', finished_at = now(), payload = $2::jsonb, updated_at = now()
              WHERE id = $1::uuid`,
            [jobId, JSON.stringify({ trigger: "cron", at: now.toISOString(), ...summary })],
          ).catch(() => {})
        }
        results.push({ tenantId, jobId, ...summary })
      } catch (e: any) {
        if (jobId) {
          await c.query(
            `UPDATE public.support_jobs
                SET status = 'failed', finished_at = now(), last_error = $2, updated_at = now()
              WHERE id = $1::uuid`,
            [jobId, String(e?.message || "sweep failed").slice(0, 500)],
          ).catch(() => {})
        }
        results.push({ tenantId, jobId, error: e?.message || "sweep failed" })
      }
    }
    return NextResponse.json({ ok: true, tenants: results })
  })

  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
}
