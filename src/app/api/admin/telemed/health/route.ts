import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getTelemedPlatformHealth } from "@/lib/telemedicine/health"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/telemed/health — Telemedicine §20.7, marketplace health &
// partner analytics: counts of the designed telemed stores only,
// each section naming its source (see src/lib/telemedicine/health.ts
// for the census — no composite score exists by design, because no
// designed definition for one exists). Admin-gated like every
// /api/admin/telemed route (§11 idiom); read-only.
// ============================================================================

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const out = await withPg(async (client) => {
    return getTelemedPlatformHealth(client, tenant)
  }).catch(() => null)
  if (!out) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  return NextResponse.json(out)
}
