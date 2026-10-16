import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { withPg } from "@/lib/crm/enterprise";
import { validateExplorerSql } from "@/lib/analytics/platform";
import { runGovernedExplorerQuery, rowsToCsv } from "@/lib/analytics/explorer-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// GET /api/cron/analytics-exports — I4 SCHEDULED EXPORTS runner.
// Registered in vercel.json (daily). For every tenant, each admin saved
// query (seller_report_definitions, report_type 'admin_saved_query') whose
// definition carries a schedule is checked for due-ness against its last
// recorded run in public.analytics_export_runs (migration 20261091):
//   · 'daily'  — due when no run exists or the last began ≥ 20h ago
//   · 'weekly' — due when no run exists or the last began ≥ 6 days ago
// Any other recorded schedule string is NOT executed — it is reported in
// the response as unsupported rather than silently treated as scheduled.
// Due queries execute through the SAME governed gate as the interactive
// explorer (validateExplorerSql + read-only transaction + 5s timeout +
// 500-row cap, via lib/analytics/explorer-run), render to CSV, and record
// the run (status, row count, CSV, error) — a failed run is recorded as
// failed with its error, never hidden. Every run also lands on the
// explorer's activity_log governance trail (actor 'cron').
// Gate: CRON_SECRET — the same rule as /api/cron/support-sweep
// (Authorization: Bearer <redacted> or ?secret=<redacted> when CRON_SECRET is
// not set the route is open, matching the platform's cron pattern).
// ---------------------------------------------------------------------------

const DUE_MS: Record<string, number> = {
  daily: 20 * 60 * 60 * 1000,
  weekly: 6 * 24 * 60 * 60 * 1000,
};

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
      const defs = await c.query(
        `SELECT id::text AS id, name, definition
           FROM public.seller_report_definitions
          WHERE tenant_id = $1::uuid AND seller_id IS NULL
            AND report_type = 'admin_saved_query'
            AND definition->>'schedule' IS NOT NULL
            AND definition->>'schedule' <> ''`,
        [tenantId],
      ).catch(() => ({ rows: [] as any[] }));
      const ran: Record<string, unknown>[] = [];
      const skipped: Record<string, unknown>[] = [];
      for (const d of defs.rows as any[]) {
        const def = (d.definition ?? {}) as Record<string, unknown>;
        const schedule = typeof def.schedule === "string" ? def.schedule.trim().toLowerCase() : "";
        const sql = typeof def.sql === "string" ? def.sql : "";
        const dueMs = DUE_MS[schedule];
        if (!dueMs) {
          skipped.push({ name: d.name, schedule, reason: "unsupported schedule (only daily/weekly run unattended)" });
          continue;
        }
        const last = await c.query(
          `SELECT max(created_at) AS last_run FROM public.analytics_export_runs WHERE definition_id = $1::uuid`,
          [d.id],
        ).catch(() => ({ rows: [] as any[] }));
        const lastRun = last.rows[0]?.last_run ? new Date(last.rows[0].last_run).getTime() : null;
        if (lastRun !== null && Date.now() - lastRun < dueMs) {
          skipped.push({ name: d.name, schedule, reason: "not due" });
          continue;
        }
        // Due: validate + run through the governed gate, record the run.
        let status: "succeeded" | "failed" = "succeeded";
        let rowCount: number | null = null;
        let truncated = false;
        let csv: string | null = null;
        let errorText: string | null = null;
        try {
          const checked = validateExplorerSql(sql);
          if (checked.error || !checked.sql) throw new Error(checked.error || "invalid saved SQL");
          const res = await runGovernedExplorerQuery(checked.sql);
          rowCount = res.rows.length;
          truncated = res.truncated;
          csv = rowsToCsv(res.columns, res.rows);
        } catch (e: any) {
          status = "failed";
          errorText = e?.message ? String(e.message).slice(0, 500) : "export run failed";
        }
        await c.query(
          `INSERT INTO public.analytics_export_runs
             (tenant_id, definition_id, definition_name, schedule, status, row_count, truncated, csv_text, error)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9)`,
          [tenantId, d.id, String(d.name), schedule, status, rowCount, truncated, csv, errorText],
        );
        await c.query(
          `INSERT INTO public.activity_log (id, entity, "entityId", action, summary, actor, tenant_id)
           VALUES ($1, 'analytics_explorer', $2, 'scheduled_export_run', $3, 'cron', $4::uuid)`,
          [randomUUID(), String(d.id), JSON.stringify({ name: d.name, schedule, status, rowCount, truncated }).slice(0, 2000), tenantId],
        ).catch(() => null);
        ran.push({ name: d.name, schedule, status, rowCount, error: errorText });
      }
      perTenant.push({ tenant: tenantId, ran, skipped });
    }
    return perTenant;
  }).catch(() => null);

  if (!summary) return NextResponse.json({ error: "DB unavailable" }, { status: 503 });
  return NextResponse.json({ ok: true, tenants: summary });
}
