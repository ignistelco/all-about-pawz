import { NextRequest, NextResponse } from "next/server";
import { runCrmAutomationScheduler } from "@/lib/crm/automation-scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET /api/cron/crm-automations — BL-9: the §1.21 Automation Center
// scheduler tick (hourly via vercel.json crons).
//
// Until this route existed, the seven §1.21 automations (rebooking,
// appointment reminders, vaccine reminders, unsigned documents, birthday
// messages, win-back, payment reminders) ran only when an admin pressed
// a Run button, and the crm_automation_* tables were unwired on every
// leg. Each tick, lib/crm/automation-scheduler:
//   1. Ensures a schedule definition exists in crm_automation_workflows
//      for every (tenant, automation) — created once, never overridden.
//   2. Settles stale 'running' claims left by a tick that died mid-run.
//   3. Claims every due definition (advisory-locked; the claim IS the
//      'running' row in crm_automation_runs) and executes it through the
//      SAME executor the manual Run buttons use
//      (lib/admin/automation-executor via /api/admin/system/actions),
//      settling each run row succeeded/failed with the outcome.
// Per-automation cadence lives on the definition's trigger_definition
// (hourly for appointment reminders, daily for the rest), so this hourly
// tick simply fires whatever is due.
//
// Gate: CRON_SECRET (Authorization: Bearer <secret> or ?secret=<secret>)
// — the platform pattern shared with the other cron/internal routes;
// when CRON_SECRET is not set, the route is open (local/dev convenience).
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = req.headers.get("authorization") || "";
    const querySecret = new URL(req.url).searchParams.get("secret") || "";
    const authorized = auth === `Bearer ${cronSecret}` || querySecret === cronSecret;
    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  try {
    const summary = await runCrmAutomationScheduler();
    return NextResponse.json({ ok: true, ...summary });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
