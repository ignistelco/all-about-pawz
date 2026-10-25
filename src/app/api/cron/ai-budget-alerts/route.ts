import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { checkAndAlertBudget } from "@/lib/ai/budget-alerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET /api/cron/ai-budget-alerts — J5 · Budget alerts, the scheduled leg.
// Registered in vercel.json (daily). The budget check itself
// (lib/ai/budget-alerts: evaluate 30-day recorded AI spend against the
// tenant's configured monthly limit; on breach, record the alert in
// ai_budget_alerts and notify active staff) previously ran ONLY when an
// admin opened the cost alerts endpoint — a budget could be breached
// for weeks with no alert because nobody looked. This runner evaluates
// every tenant daily; the lib's own per-period idempotency (one alert
// row per tenant+period, ON CONFLICT DO NOTHING) makes re-runs safe.
// Tenants with no configured limit evaluate to "no limit" and are
// reported as such — never alerted on an invented threshold.
// Gate: CRON_SECRET — the platform cron pattern (see
// /api/cron/analytics-exports).
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = req.headers.get("authorization");
    const querySecret = req.nextUrl.searchParams.get("secret");
    const authorized = auth === `Bearer ${cronSecret}` || querySecret === cronSecret;
    if (!authorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const summary = await withPg(async (c) => {
    const tenants = await c.query(`SELECT id::text AS id FROM public.tenants ORDER BY id`);
    const perTenant: Record<string, unknown>[] = [];
    for (const t of tenants.rows as any[]) {
      const tenantId = String(t.id);
      try {
        const res = await checkAndAlertBudget(c as any, tenantId, null);
        perTenant.push({
          tenant: tenantId,
          state: res.state,
          limit_usd: res.limitUsd,
          spend_30d: res.spend30d,
          alerted: res.alerted,
          already_alerted: res.alreadyAlerted,
          notified: res.notifiedCount,
        });
      } catch (e: any) {
        perTenant.push({
          tenant: tenantId,
          state: "error",
          error: e?.message ? String(e.message).slice(0, 300) : "budget check failed",
        });
      }
    }
    return perTenant;
  }).catch(() => null);

  if (!summary) return NextResponse.json({ error: "DB unavailable" }, { status: 503 });
  return NextResponse.json({ ok: true, tenants: summary });
}
