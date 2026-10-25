import { NextRequest, NextResponse } from "next/server";
import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
import { runHealthChecks } from "@/lib/admin/health-checks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET /api/cron/system-health — K6 · the scheduled health-check runner.
// Registered in vercel.json. Runs the platform health checks
// (lib/admin/health-checks) and records them into
// platform_integration_health_registry + activity_log, which is what
// gives the System Health screen its integration status and uptime
// history. An admin can also run the same checks on demand via
// POST /api/admin/system-health.
// Gate: CRON_SECRET — the platform cron pattern.
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = req.headers.get("authorization");
    const querySecret = req.nextUrl.searchParams.get("secret");
    const authorized = auth === `Bearer ${cronSecret}` || querySecret === cronSecret;
    if (!authorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const out = await withPg(async (c) => runHealthChecks(c as any, TENANT_ID())).catch(() => null);
  if (!out) return NextResponse.json({ error: "DB unavailable — the database probe itself failed" }, { status: 503 });
  return NextResponse.json({ ok: true, ...out });
}
