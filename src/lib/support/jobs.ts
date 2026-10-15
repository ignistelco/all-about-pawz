import { executeWebhookDelivery } from "./webhooks"
import { STALE_RUNNING_MINUTES } from "./ops"

// ============================================================================
// §13 QUEUE CONSUMER (support-gaps build) — the worker ops.ts's census
// recorded as missing: "there is NO queue consumer anywhere in the
// codebase — nothing SELECTs 'queued' rows to execute them."
//
// DISCIPLINE (the store's own columns + the codebase's idioms):
//   CLAIM — queued rows whose next_attempt_at has arrived, oldest
//   first, taken with FOR UPDATE SKIP LOCKED so two consumers never
//   claim the same row; claiming stamps status 'running',
//   started_at, attempts+1, and updated_at (the heartbeat).
//   HEARTBEAT — updated_at is touched before and after execution.
//   A 'running' row whose heartbeat is older than the ops surface's
//   STALE_RUNNING_MINUTES is stuck by the desk's own definition and
//   is reclaimed first: back to 'queued' for another attempt, or
//   'dead_letter' when its attempts are spent.
//   EXECUTE — only REGISTERED types run (the registry below). A
//   queued row of an unregistered type is left queued and NAMED in
//   the run summary — never executed, never silently dropped.
//   SETTLE — success: 'succeeded' + finished_at. Failure: back to
//   'queued' with a backoff next_attempt_at while attempts remain,
//   else 'dead_letter' + finished_at. Terminal states are the
//   store's vocabulary (queued/running/succeeded/failed/dead_letter);
//   'failed' stays the producers' synchronous-run terminal state.
//
// The synchronous producers (sla_sweep, retention) record their own
// runs inline and never leave 'queued' rows; the consumer never
// touches 'running' rows younger than the stale lease, so it cannot
// fight a live producer.
// ============================================================================

export interface SupportJob {
  id: string
  tenantId: string | null
  type: string
  status: string
  attempts: number
  maxAttempts: number
  payload: any
}

export type JobExecutor = (
  client: any, tenantId: string, job: SupportJob,
) => Promise<Record<string, unknown>>

const EXECUTORS: Record<string, JobExecutor> = {
  webhook_delivery: async (client, tenantId, job) => executeWebhookDelivery(client, tenantId, job),
}

export function registeredJobTypes(): string[] {
  return Object.keys(EXECUTORS)
}

export function isRegisteredJobType(type: string): boolean {
  return type in EXECUTORS
}

const BACKOFF_MINUTES_PER_ATTEMPT = 5
const CLAIM_BATCH = 25

/** Touch the heartbeat on a running row. */
async function heartbeat(client: any, jobId: string) {
  await client.query(
    `UPDATE public.support_jobs SET updated_at = now() WHERE id = $1::uuid`,
    [jobId],
  ).catch(() => {})
}

/**
 * Reclaim stuck 'running' rows (heartbeat older than the stale
 * lease): requeue while attempts remain, dead-letter when spent.
 * Producer-owned types are included — a producer that died
 * mid-request left exactly this shape, and the ops surface already
 * calls it stuck.
 */
export async function reclaimStaleJobs(
  client: any, tenantId: string | null,
): Promise<{ requeued: number; deadLettered: number }> {
  const rows = await client.query(
    `SELECT id::text AS id, attempts, max_attempts FROM public.support_jobs
      WHERE status = 'running'
        AND ($1::uuid IS NULL OR tenant_id = $1::uuid)
        AND COALESCE(updated_at, started_at, created_at) < now() - ($2::int || ' minutes')::interval
      FOR UPDATE SKIP LOCKED`,
    [tenantId, STALE_RUNNING_MINUTES],
  )
  let requeued = 0
  let deadLettered = 0
  for (const r of rows.rows as any[]) {
    if (Number(r.attempts) >= Number(r.max_attempts)) {
      await client.query(
        `UPDATE public.support_jobs
            SET status = 'dead_letter', finished_at = now(), updated_at = now(),
                last_error = COALESCE(last_error, 'lease expired: running beyond the stale window with attempts spent')
          WHERE id = $1::uuid`,
        [r.id],
      )
      deadLettered++
    } else {
      await client.query(
        `UPDATE public.support_jobs
            SET status = 'queued', started_at = NULL, next_attempt_at = now(), updated_at = now(),
                last_error = COALESCE(last_error, 'lease expired: reclaimed by the consumer')
          WHERE id = $1::uuid`,
        [r.id],
      )
      requeued++
    }
  }
  return { requeued, deadLettered }
}

/** Claim up to `limit` due queued rows of registered types. */
export async function claimJobs(
  client: any, tenantId: string | null, limit = CLAIM_BATCH,
): Promise<SupportJob[]> {
  const types = registeredJobTypes()
  if (!types.length) return []
  const r = await client.query(
    `UPDATE public.support_jobs j
        SET status = 'running', started_at = now(), finished_at = NULL,
            attempts = attempts + 1, updated_at = now()
      WHERE j.id IN (
        SELECT id FROM public.support_jobs
         WHERE status = 'queued' AND type = ANY($2::text[])
           AND ($1::uuid IS NULL OR tenant_id = $1::uuid)
           AND (next_attempt_at IS NULL OR next_attempt_at <= now())
         ORDER BY created_at ASC
         LIMIT $3
         FOR UPDATE SKIP LOCKED
      )
      RETURNING j.id::text AS id, j.tenant_id::text AS tenant_id, j.type,
                j.attempts, j.max_attempts, j.payload`,
    [tenantId, types, Math.max(1, Math.floor(limit))],
  )
  return (r.rows as any[]).map((x) => ({
    id: x.id, tenantId: x.tenant_id ?? null, type: x.type, status: "running",
    attempts: Number(x.attempts), maxAttempts: Number(x.max_attempts), payload: x.payload ?? {},
  }))
}

async function settleSuccess(client: any, job: SupportJob, result: Record<string, unknown>) {
  await client.query(
    `UPDATE public.support_jobs
        SET status = 'succeeded', finished_at = now(), next_attempt_at = NULL,
            last_error = NULL, updated_at = now(),
            payload = COALESCE(payload, '{}'::jsonb) || $2::jsonb
      WHERE id = $1::uuid`,
    [job.id, JSON.stringify({ last_run: { at: new Date().toISOString(), result } })],
  )
}

async function settleFailure(client: any, job: SupportJob, message: string): Promise<"requeued" | "dead_letter"> {
  const spent = job.attempts >= job.maxAttempts
  if (spent) {
    await client.query(
      `UPDATE public.support_jobs
          SET status = 'dead_letter', finished_at = now(), last_error = $2, updated_at = now()
        WHERE id = $1::uuid`,
      [job.id, message.slice(0, 500)],
    )
    return "dead_letter"
  }
  await client.query(
    `UPDATE public.support_jobs
        SET status = 'queued', started_at = NULL, last_error = $2, updated_at = now(),
            next_attempt_at = now() + ($3::int || ' minutes')::interval
      WHERE id = $1::uuid`,
    [job.id, message.slice(0, 500), job.attempts * BACKOFF_MINUTES_PER_ATTEMPT],
  )
  return "requeued"
}

export interface JobPassSummary {
  claimed: number
  succeeded: number
  requeued: number
  deadLettered: number
  reclaimedRequeued: number
  reclaimedDeadLettered: number
  unregisteredQueued: { type: string; count: number }[]
  failures: { jobId: string; type: string; error: string }[]
}

/**
 * One consumer pass: reclaim stale runs, then claim + execute due
 * queued jobs of registered types. Tenant-scoped when tenantId is
 * given (the sweep's per-tenant pass), platform-wide when null (the
 * dedicated cron route).
 */
export async function runSupportJobs(
  client: any, opts: { tenantId?: string | null; limit?: number } = {},
): Promise<JobPassSummary> {
  const tenantId = opts.tenantId ?? null
  const reclaimed = await reclaimStaleJobs(client, tenantId)
  const jobs = await claimJobs(client, tenantId, opts.limit ?? CLAIM_BATCH)
  const summary: JobPassSummary = {
    claimed: jobs.length,
    succeeded: 0,
    requeued: 0,
    deadLettered: 0,
    reclaimedRequeued: reclaimed.requeued,
    reclaimedDeadLettered: reclaimed.deadLettered,
    unregisteredQueued: [],
    failures: [],
  }
  for (const job of jobs) {
    const executor = EXECUTORS[job.type]
    try {
      await heartbeat(client, job.id)
      const result = await executor(client, job.tenantId as string, job)
      await heartbeat(client, job.id)
      await settleSuccess(client, job, result)
      summary.succeeded++
    } catch (e: any) {
      const message = String(e?.message || "job failed")
      const outcome = await settleFailure(client, job, message)
      if (outcome === "requeued") summary.requeued++
      else summary.deadLettered++
      summary.failures.push({ jobId: job.id, type: job.type, error: message.slice(0, 300) })
    }
  }
  const unreg = await client.query(
    `SELECT type, count(*)::int AS n FROM public.support_jobs
      WHERE status = 'queued' AND NOT (type = ANY($2::text[]))
        AND ($1::uuid IS NULL OR tenant_id = $1::uuid)
      GROUP BY type ORDER BY type`,
    [tenantId, registeredJobTypes()],
  ).catch(() => ({ rows: [] as any[] }))
  summary.unregisteredQueued = (unreg.rows as any[]).map((r) => ({ type: r.type, count: r.n }))
  return summary
}
