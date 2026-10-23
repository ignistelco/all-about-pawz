import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { withPg } from "@/lib/crm/enterprise";
import { ensureAnalyticsDefinitions, computeSellerMetrics } from "@/lib/analytics/platform";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// ---------------------------------------------------------------------------
// GET  /api/cron/seller-kpi-rollup — BL-8 / census B6.1: the seller KPI
//        rollup JOB. Registered in vercel.json (daily).
// POST /api/cron/seller-kpi-rollup — the on-demand recompute through the
//        same lib: body { tenantId, sellerId? } recomputes one seller
//        (or the whole tenant when sellerId is omitted).
//
// THE GAP THIS CLOSES: seller_metric_facts / seller_kpi_snapshots — the
// stores the seller Analytics (FactsView) and Performance (KpiView)
// surfaces read — had exactly two writers, both human-triggered: the
// admin desk's compute (POST /api/admin/analytics/sellers) and the
// seller's own compute (POST /api/seller/analytics {action:"compute"}).
// Nothing ran on a cadence, so a seller's facts moved only when an
// operator or the seller happened to press the button — the single
// cause of the 12 PARTIAL Analytics/Performance leaves in the census
// re-audit (B6.1: "Build the rollup job; the readers are already
// real."). This runner is that job: for every tenant it seeds any
// missing metric/KPI definitions and runs computeSellerMetrics — the
// platform's measurement engine, unchanged — so the facts the readers
// serve are never older than the last daily run.
//
// The compute itself keeps the engine's honesty rules: rates are
// written only over a real attributed-order denominator (never a
// fabricated 0/0), manual-override facts are governed and never
// touched, and a same-day rerun replaces that day's rows (idempotent).
// A tenant whose run fails is reported as failed with its error and
// the run continues — a failure is recorded, never hidden.
//
// Gate: CRON_SECRET — the same rule as /api/cron/analytics-exports
// (Authorization: Bearer <secret> or ?secret=<secret>; when CRON_SECRET
// is not set the route is open, matching the platform's cron pattern).
// ---------------------------------------------------------------------------

function authorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return true;
  const auth = req.headers.get("authorization");
  const querySecret = req.nextUrl.searchParams.get("secret");
  return auth === `Bearer ${cronSecret}` || querySecret === cronSecret;
}

type RollupOutcome = {
  tenant: string;
  sellerId?: string;
  status: "succeeded" | "failed";
  sellersComputed?: number;
  factsWritten?: number;
  snapshotsWritten?: number;
  error?: string;
};

type PgClientLike = Parameters<typeof computeSellerMetrics>[0];

async function runRollup(
  client: PgClientLike,
  tenantId: string,
  sellerId?: string,
): Promise<RollupOutcome> {
  try {
    await ensureAnalyticsDefinitions(client, tenantId);
    const computed = await computeSellerMetrics(client, tenantId, sellerId ? { sellerId } : undefined);
    return {
      tenant: tenantId,
      ...(sellerId ? { sellerId } : {}),
      status: "succeeded",
      sellersComputed: computed.sellersComputed,
      factsWritten: computed.factsWritten,
      snapshotsWritten: computed.snapshotsWritten,
    };
  } catch (e) {
    return {
      tenant: tenantId,
      ...(sellerId ? { sellerId } : {}),
      status: "failed",
      error: e instanceof Error ? e.message.slice(0, 500) : "rollup failed",
    };
  }
}

async function recordRun(outcomes: RollupOutcome[], trigger: "cron" | "on_demand") {
  await withPg(async (c) => {
    await c.query(
      `INSERT INTO public.activity_log (id, entity, "entityId", action, summary, actor, tenant_id)
       VALUES ($1, 'seller_kpi_rollup', $2, 'rollup_run', $3, 'cron', $4::uuid)`,
      [
        randomUUID(),
        outcomes[0]?.tenant ?? "fleet",
        JSON.stringify({ trigger, outcomes }).slice(0, 2000),
        outcomes[0]?.tenant ?? null,
      ],
    );
  }).catch(() => null);
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const outcomes = await withPg(async (c) => {
    const tenants = await c.query(`SELECT id::text AS id FROM public.tenants ORDER BY id`);
    const results: RollupOutcome[] = [];
    for (const t of tenants.rows as Record<string, unknown>[]) {
      results.push(await runRollup(c, String(t.id)));
    }
    return results;
  }).catch(() => null);

  if (!outcomes) return NextResponse.json({ error: "DB unavailable" }, { status: 503 });
  await recordRun(outcomes, "cron");
  return NextResponse.json({ ok: true, tenants: outcomes });
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim() : "";
  const sellerId = typeof body.sellerId === "string" ? body.sellerId.trim() : "";
  if (!tenantId) {
    return NextResponse.json({ error: "tenantId is required" }, { status: 400 });
  }

  const outcome = await withPg(async (c) => runRollup(c, tenantId, sellerId || undefined)).catch(() => null);
  if (!outcome) return NextResponse.json({ error: "DB unavailable" }, { status: 503 });
  await recordRun([outcome], "on_demand");
  if (outcome.status === "failed") {
    return NextResponse.json({ ok: false, ...outcome }, { status: 500 });
  }
  return NextResponse.json({ ok: true, ...outcome });
}
