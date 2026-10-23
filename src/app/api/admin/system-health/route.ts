import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { pgQueryStrict } from "@/lib/pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/system-health
//
// The recorded signals behind Admin → Settings → System Health (K6).
// Every value in this payload traces to a row in a real store:
//   integrations → public.platform_integration_health_registry — the
//     platform's designed health registry (platform-level by design: its
//     rows carry a nullable tenant_id and a platform-wide UNIQUE
//     integration_code). Rows are written by the live probe
//     (POST /api/admin/system-health/probe), which measures the real
//     services; until a probe runs, an empty list is the truthful
//     state, returned as-is.
//   supportJobs  → public.support_jobs — the support desk's job queue
//     (migration 20261037). Counts are grouped by the table's real status
//     vocabulary: queued / running / succeeded / failed / dead_letter.
//   aiIncidents  → public.ai_incidents — the AI Ops incident log.
//   backups      → public.platform_backups — rows written by the tenant
//     backup engine (src/lib/backups/engine.ts), tenant-scoped.
//
// Latency readings come only from probes the probe route recorded —
// this GET never invents one. Reads use pgQueryStrict — if the
// database cannot be read, the route 500s and the screen says the
// recorded data could not be loaded, rather than dressing a failed read
// up as a healthy zero.
export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "read");
  if (gate) return gate;

  try {
    const tenant = resolveTenantId(req);

    const integrations = await pgQueryStrict<{
      integration_code: string;
      display_name: string;
      category: string | null;
      status: string;
      last_checked_at: string | null;
      last_success_at: string | null;
      last_error: string | null;
      latency_ms: number | null;
      consecutive_failures: number;
      tenant_id: string | null;
    }>(
      `SELECT integration_code, display_name, category, status,
              last_checked_at, last_success_at, last_error,
              latency_ms, consecutive_failures, tenant_id
         FROM public.platform_integration_health_registry
        ORDER BY display_name`,
    );

    const jobCounts = await pgQueryStrict<{ status: string; n: number }>(
      `SELECT status, count(*)::int AS n
         FROM public.support_jobs
        WHERE tenant_id = $1 OR tenant_id IS NULL
        GROUP BY status`,
      [tenant],
    );
    const jobByStatus: Record<string, number> = {};
    let jobTotal = 0;
    for (const r of jobCounts) {
      jobByStatus[r.status] = r.n;
      jobTotal += r.n;
    }
    const recentFailedJobs = await pgQueryStrict<{
      type: string;
      status: string;
      attempts: number;
      max_attempts: number;
      last_error: string | null;
      updated_at: string;
    }>(
      `SELECT type, status, attempts, max_attempts, last_error, updated_at
         FROM public.support_jobs
        WHERE (tenant_id = $1 OR tenant_id IS NULL)
          AND status IN ('failed', 'dead_letter')
        ORDER BY updated_at DESC
        LIMIT 5`,
      [tenant],
    );

    const incidentCounts = await pgQueryStrict<{ status: string; n: number }>(
      `SELECT status, count(*)::int AS n
         FROM public.ai_incidents
        WHERE tenant_id = $1
        GROUP BY status`,
      [tenant],
    );
    const incidentByStatus: Record<string, number> = {};
    let incidentTotal = 0;
    for (const r of incidentCounts) {
      incidentByStatus[r.status] = r.n;
      incidentTotal += r.n;
    }
    const recentIncidents = await pgQueryStrict<{
      title: string;
      severity: string;
      status: string;
      created_at: string;
    }>(
      `SELECT title, severity, status, created_at
         FROM public.ai_incidents
        WHERE tenant_id = $1
        ORDER BY created_at DESC
        LIMIT 5`,
      [tenant],
    );

    const backups = await pgQueryStrict<{
      backup_type: string;
      status: string;
      size_bytes: number | null;
      started_at: string | null;
      completed_at: string | null;
      error_message: string | null;
      created_at: string;
    }>(
      `SELECT backup_type, status, size_bytes, started_at, completed_at,
              error_message, created_at
         FROM public.platform_backups
        WHERE tenant_id = $1
        ORDER BY created_at DESC
        LIMIT 5`,
      [tenant],
    );

    return NextResponse.json({
      ok: true,
      tenantId: tenant,
      generatedAt: new Date().toISOString(),
      integrations: integrations.map((r) => ({
        code: r.integration_code,
        name: r.display_name,
        category: r.category,
        status: r.status,
        lastCheckedAt: r.last_checked_at,
        lastSuccessAt: r.last_success_at,
        lastError: r.last_error,
        latencyMs: r.latency_ms,
        consecutiveFailures: r.consecutive_failures,
        tenantId: r.tenant_id,
      })),
      supportJobs: {
        total: jobTotal,
        byStatus: jobByStatus,
        recentFailures: recentFailedJobs.map((r) => ({
          type: r.type,
          status: r.status,
          attempts: r.attempts,
          maxAttempts: r.max_attempts,
          lastError: r.last_error,
          updatedAt: r.updated_at,
        })),
      },
      aiIncidents: {
        total: incidentTotal,
        byStatus: incidentByStatus,
        recent: recentIncidents.map((r) => ({
          title: r.title,
          severity: r.severity,
          status: r.status,
          createdAt: r.created_at,
        })),
      },
      backups: backups.map((r) => ({
        backupType: r.backup_type,
        status: r.status,
        sizeBytes: r.size_bytes,
        startedAt: r.started_at,
        completedAt: r.completed_at,
        errorMessage: r.error_message,
        createdAt: r.created_at,
      })),
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Failed to read recorded health data" },
      { status: 500 },
    );
  }
}
