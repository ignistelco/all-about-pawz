// ---------------------------------------------------------------------------
// lib/crm/automation-scheduler.ts — BL-9: the §1.21 Automation Center
// scheduler (defect census B1.2).
//
// Before this module, every §1.21 automation was a manual Run button and
// the crm_automation_* tables were unwired on every leg. This runner puts
// them on a clock, over the tables the schema already carries:
//
//   Schedule definitions → public.crm_automation_workflows
//     One row per (tenant, automation): name, status, and a
//     trigger_definition of { kind: "schedule", interval_hours,
//     system_action }. The runner ensures the seven built-in definitions
//     exist (INSERT ... ON CONFLICT DO NOTHING — an admin who pauses or
//     edits a definition is never overridden), and only ever executes
//     definitions whose system_action names a registered automation
//     below. Unregistered scheduled definitions are reported in the tick
//     summary, never executed, never dropped (the support-jobs rule).
//
//   Execution → lib/admin/automation-executor.executeSystemAutomation
//     The same executor the Automation Center's Run buttons call through
//     /api/admin/system/actions — one code path for manual and scheduled
//     runs. This module defines no automation behaviour of its own.
//
//   Run history → public.crm_automation_runs
//     One row per execution: claimed as status 'running' BEFORE the
//     executor fires, then settled to 'succeeded' / 'failed' with the
//     executor's response in result and any failure in error_message.
//
// Due rule: a definition is due when it has no run row newer than its
// interval (the claim row itself counts, so a crashed or duplicate tick
// cannot re-fire inside the window; claims are taken under a per-workflow
// advisory lock inside a transaction so two simultaneous ticks cannot
// both claim). A 'running' row older than 60 minutes is a claim whose
// tick died unsettled — the next tick settles it as failed so the
// definition can become due again instead of wedging forever.
// ---------------------------------------------------------------------------

import { pgExec, pgQueryStrict } from "@/lib/pg";
import { withPg } from "@/lib/crm/enterprise";
import { executeSystemAutomation } from "@/lib/admin/automation-executor";

export interface ScheduledAutomation {
  /** Registry action name the UI sends, e.g. "sys_run_rebooking". */
  action: string;
  /** Prefix-stripped executor key, e.g. "run_rebooking". */
  shortAction: string;
  /** Definition name (the Automation Center card label). */
  name: string;
  /** Default cadence written into the definition's trigger. */
  intervalHours: number;
}

// The seven §1.21 Automation Center jobs (census leaves 1.21.1–1.21.7),
// in the Automation Center's own order. Appointment reminders scan a
// rolling 24-hour window, so they run hourly; the rest are daily batches
// whose selections and outbox dedupes are day-scale by design.
export const SCHEDULED_AUTOMATIONS: ScheduledAutomation[] = [
  { action: "sys_run_rebooking", shortAction: "run_rebooking", name: "Rebooking Automation", intervalHours: 24 },
  { action: "sys_run_appt_reminders", shortAction: "run_appt_reminders", name: "Appointment Reminders", intervalHours: 1 },
  { action: "sys_run_vaccine_reminders", shortAction: "run_vaccine_reminders", name: "Vaccine Reminders", intervalHours: 24 },
  { action: "sys_run_unsigned_docs", shortAction: "run_unsigned_docs", name: "Unsigned Document Reminders", intervalHours: 24 },
  { action: "sys_run_birthday_msgs", shortAction: "run_birthday_msgs", name: "Birthday Messages", intervalHours: 24 },
  { action: "sys_run_winback", shortAction: "run_winback", name: "Win-Back Campaign", intervalHours: 24 },
  { action: "sys_run_payment_reminders", shortAction: "run_payment_reminders", name: "Payment Reminders", intervalHours: 24 },
];

const REGISTRY_BY_ACTION = new Map(SCHEDULED_AUTOMATIONS.map((a) => [a.action, a]));
const REGISTERED_ACTIONS = SCHEDULED_AUTOMATIONS.map((a) => a.action);

// Interval guard: a hand-edited trigger with a non-numeric interval falls
// back to 24h instead of breaking the due-selection query for everyone.
const INTERVAL_SQL = `CASE WHEN w.trigger_definition->>'interval_hours' ~ '^[0-9]+(\\.[0-9]+)?$'
                           THEN (w.trigger_definition->>'interval_hours')::numeric
                           ELSE 24 END`;

interface DueWorkflow {
  id: string;
  tenant_id: string;
  name: string;
  system_action: string;
  interval_hours: number;
}

export interface SchedulerExecution {
  tenantId: string;
  workflowId: string;
  name: string;
  action: string;
  outcome: "succeeded" | "failed" | "skipped-claimed";
  runId: string | null;
  detail: string;
}

export interface SchedulerTickSummary {
  tenants: number;
  definitionsEnsured: number;
  staleClaimsSettled: number;
  due: number;
  executed: SchedulerExecution[];
  unregistered: Array<{ tenantId: string; name: string; systemAction: string | null }>;
}

/** Ensure the seven built-in schedule definitions exist for one tenant. */
async function ensureDefinitions(tenantId: string): Promise<number> {
  let created = 0;
  for (const a of SCHEDULED_AUTOMATIONS) {
    const rows = await pgQueryStrict<{ id: string }>(
      `INSERT INTO public.crm_automation_workflows
         (id, tenant_id, name, workflow_type, status, trigger_definition,
          condition_definition, action_definition, allow_reentry)
       VALUES (gen_random_uuid(), $1, $2, 'system_automation', 'active', $3::jsonb,
               '{}'::jsonb, $4::jsonb, false)
       ON CONFLICT (tenant_id, name) DO NOTHING
       RETURNING id::text AS id`,
      [
        tenantId,
        a.name,
        JSON.stringify({ kind: "schedule", interval_hours: a.intervalHours, system_action: a.action }),
        JSON.stringify({ system_action: a.action }),
      ],
    );
    created += rows.length;
  }
  return created;
}

/** Settle claims whose tick died before recording an outcome. */
async function settleStaleClaims(): Promise<number> {
  return pgExec(
    `UPDATE public.crm_automation_runs
        SET status = 'failed', executed_at = now(),
            error_message = 'Run never settled — the claiming tick ended before recording an outcome; marked failed by the scheduler.'
      WHERE status = 'running'
        AND created_at < now() - INTERVAL '60 minutes'`,
  );
}

/** Active, registered, scheduled definitions whose interval has elapsed. */
async function findDueWorkflows(): Promise<DueWorkflow[]> {
  const rows = await pgQueryStrict<{
    id: string; tenant_id: string; name: string;
    system_action: string; interval_hours: string;
  }>(
    `SELECT w.id::text AS id, w.tenant_id::text AS tenant_id, w.name,
            w.action_definition->>'system_action' AS system_action,
            (${INTERVAL_SQL})::text AS interval_hours
       FROM public.crm_automation_workflows w
      WHERE w.status = 'active'
        AND w.trigger_definition->>'kind' = 'schedule'
        AND w.action_definition->>'system_action' = ANY($1)
        AND NOT EXISTS (
          SELECT 1 FROM public.crm_automation_runs r
           WHERE r.workflow_id = w.id AND r.tenant_id = w.tenant_id
             AND r.created_at > now() - ((${INTERVAL_SQL}) || ' hours')::interval
        )
      ORDER BY w.tenant_id, w.name`,
    [REGISTERED_ACTIONS],
  );
  return rows.map((r) => ({
    id: r.id,
    tenant_id: r.tenant_id,
    name: r.name,
    system_action: r.system_action,
    interval_hours: Number(r.interval_hours) || 24,
  }));
}

/** Scheduled definitions naming no registered automation: reported, never run. */
async function findUnregisteredScheduled(): Promise<SchedulerTickSummary["unregistered"]> {
  const rows = await pgQueryStrict<{ tenant_id: string; name: string; system_action: string | null }>(
    `SELECT w.tenant_id::text AS tenant_id, w.name,
            w.action_definition->>'system_action' AS system_action
       FROM public.crm_automation_workflows w
      WHERE w.status = 'active'
        AND w.trigger_definition->>'kind' = 'schedule'
        AND NOT (w.action_definition->>'system_action' = ANY($1))
      ORDER BY w.tenant_id, w.name`,
    [REGISTERED_ACTIONS],
  );
  return rows.map((r) => ({ tenantId: r.tenant_id, name: r.name, systemAction: r.system_action }));
}

const CLAIM_SQL = `
  INSERT INTO public.crm_automation_runs
    (id, tenant_id, workflow_id, enrollment_id, action_type, status, scheduled_for, result)
  VALUES (gen_random_uuid(), $1, $2, NULL, $3, 'running', now(), '{}'::jsonb)
  RETURNING id::text AS id`;

const RECENT_SQL = `
  SELECT id FROM public.crm_automation_runs
   WHERE workflow_id = $1 AND tenant_id = $2
     AND created_at > now() - ($3 || ' hours')::interval
   LIMIT 1`;

/**
 * Claim one due definition by inserting its 'running' run row. The
 * recent-run re-check and the insert run inside one transaction under a
 * per-workflow advisory lock, so a duplicate tick — even a simultaneous
 * one — observes the claim and stands down (returns null).
 */
async function claimRun(w: DueWorkflow): Promise<string | null> {
  const viaClient = await withPg(async (c) => {
    await c.query("BEGIN");
    try {
      await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`crm-automation:${w.id}`]);
      const recent = await c.query(RECENT_SQL, [w.id, w.tenant_id, String(w.interval_hours)]);
      if (recent.rows.length > 0) {
        await c.query("ROLLBACK");
        return { claimed: null as string | null };
      }
      const ins = await c.query(CLAIM_SQL, [w.tenant_id, w.id, w.system_action]);
      await c.query("COMMIT");
      return { claimed: ins.rows[0].id as string };
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    }
  });
  if (viaClient) return viaClient.claimed;

  // No session-pooler connection in this environment: checked insert
  // without the lock — still exact for sequential ticks.
  const recent = await pgQueryStrict(RECENT_SQL, [w.id, w.tenant_id, String(w.interval_hours)]);
  if (recent.length > 0) return null;
  const ins = await pgQueryStrict<{ id: string }>(CLAIM_SQL, [w.tenant_id, w.id, w.system_action]);
  return ins[0]?.id ?? null;
}

/** Record the outcome on the claimed run row. */
async function settleRun(
  runId: string,
  tenantId: string,
  status: "succeeded" | "failed",
  result: Record<string, unknown>,
  errorMessage: string | null,
): Promise<void> {
  const updated = await pgExec(
    `UPDATE public.crm_automation_runs
        SET status = $1, executed_at = now(), result = $2::jsonb, error_message = $3
      WHERE id = $4::uuid AND tenant_id = $5`,
    [status, JSON.stringify(result), errorMessage, runId, tenantId],
  );
  if (updated !== 1) {
    throw new Error(`Run record ${runId} could not be settled (update affected ${updated} rows)`);
  }
}

/**
 * One scheduler tick: ensure definitions for every tenant, settle stale
 * claims, then claim and execute every due automation through the shared
 * executor and record each outcome. Throws only on infrastructure
 * failure (DB unreachable, definition write failed) — individual
 * automation failures are recorded on their run rows and reported.
 */
export async function runCrmAutomationScheduler(): Promise<SchedulerTickSummary> {
  const tenants = await pgQueryStrict<{ id: string }>(
    `SELECT id::text AS id FROM public.tenants ORDER BY id`,
  );

  let definitionsEnsured = 0;
  for (const t of tenants) {
    definitionsEnsured += await ensureDefinitions(t.id);
  }

  const staleClaimsSettled = await settleStaleClaims();
  const due = await findDueWorkflows();
  const unregistered = await findUnregisteredScheduled();

  const executed: SchedulerExecution[] = [];
  for (const w of due) {
    const entry = REGISTRY_BY_ACTION.get(w.system_action);
    if (!entry) continue; // findDueWorkflows already filters to registered actions
    const runId = await claimRun(w);
    if (!runId) {
      executed.push({
        tenantId: w.tenant_id, workflowId: w.id, name: w.name, action: w.system_action,
        outcome: "skipped-claimed", runId: null,
        detail: "A run inside the current interval already exists — this tick stood down.",
      });
      continue;
    }
    try {
      const result = await executeSystemAutomation(entry.shortAction, {
        tenant: w.tenant_id,
        payload: {},
        action: w.system_action,
        actorId: null,
        ip: null,
      });
      const failed = result.status >= 400 || result.body.ok === false;
      const errorMessage = failed
        ? String(result.body.error ?? `Executor returned status ${result.status}`)
        : null;
      await settleRun(runId, w.tenant_id, failed ? "failed" : "succeeded", result.body, errorMessage);
      executed.push({
        tenantId: w.tenant_id, workflowId: w.id, name: w.name, action: w.system_action,
        outcome: failed ? "failed" : "succeeded", runId,
        detail: String(result.body.message ?? errorMessage ?? ""),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await settleRun(runId, w.tenant_id, "failed", { ok: false, error: message }, message).catch(() => undefined);
      executed.push({
        tenantId: w.tenant_id, workflowId: w.id, name: w.name, action: w.system_action,
        outcome: "failed", runId, detail: message,
      });
    }
  }

  return {
    tenants: tenants.length,
    definitionsEnsured,
    staleClaimsSettled,
    due: due.length,
    executed,
    unregistered,
  };
}
