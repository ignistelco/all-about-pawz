import { NextRequest, NextResponse } from "next/server"
import { requireAdminApi } from "@/lib/admin/gate"
import { listEntitledTenants, runTenantBackup } from "@/lib/backups/engine"

// ============================================================================
// GET /api/cron/tenant-backups — the nightly per-tenant backup sweep.
//
// Backups are a PAID add-on (tenants.backup_addon_enabled). Every night this
// runs one full snapshot per ENTITLED tenant via the shared engine
// (src/lib/backups/engine.ts): the tenant's rows from the core operational
// tables are archived as JSON to the private `tenant-backups` bucket and
// recorded in platform_backups. Non-entitled tenants are never selected —
// and the engine re-checks the flag per tenant, so a tenant whose add-on
// lapsed between selection and run is refused, not backed up.
//
// TRIGGERS:
//   - Vercel Cron (vercel.json) — nightly 06:30 UTC (~1:30 AM Memphis).
//   - Manual: /api/cron/tenant-backups?secret=$CRON_SECRET
//
// Gate: CRON_SECRET (Authorization: Bearer / x-cron-secret / ?secret=) or an
// authenticated admin session — same rule as /api/cron/subscription-reminders.
//
// One tenant's failure never stops the sweep: each run is isolated and the
// response reports per-tenant outcomes with the real error.
// ============================================================================

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

export async function GET(req: NextRequest) {
  // ---- Auth: CRON_SECRET bearer/x-cron-secret/?secret= or an admin session ----
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")
    const headerSecret = req.headers.get("x-cron-secret") || ""
    const querySecret = new URL(req.url).searchParams.get("secret") || ""
    const authorized = bearer === cronSecret || headerSecret === cronSecret || querySecret === cronSecret
    if (!authorized) {
      const adminGate = await requireAdminApi()
      if (adminGate) return adminGate
    }
  } else {
    const adminGate = await requireAdminApi()
    if (adminGate) return adminGate
  }

  try {
    const tenants = await listEntitledTenants()
    const results: Array<Record<string, unknown>> = []
    let completed = 0
    let failed = 0

    for (const t of tenants) {
      try {
        const r = await runTenantBackup(t.id, { source: "cron" })
        completed++
        results.push({
          tenant: t.id,
          tenantName: t.name,
          status: "completed",
          backupId: r.id,
          sizeBytes: r.sizeBytes,
          totalRows: r.totalRows,
          tableCount: r.tableCount,
        })
      } catch (e: any) {
        failed++
        results.push({
          tenant: t.id,
          tenantName: t.name,
          status: "failed",
          backupId: e?.backupId || null,
          error: e?.message || "Backup failed",
        })
      }
    }

    return NextResponse.json({ checked: tenants.length, completed, failed, results })
  } catch (err: any) {
    console.error("[GET /api/cron/tenant-backups]", err)
    return NextResponse.json({ error: err.message || "Failed" }, { status: 500 })
  }
}
