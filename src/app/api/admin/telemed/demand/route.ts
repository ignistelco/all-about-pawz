import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { listDemandQueue } from "@/lib/telemedicine/growth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/admin/telemed/demand — Telemedicine §22.1, the recruiting
// queue: owner demand leads (vet_leads) with their routing state,
// counts by status, and unrouted demand by ZIP section — the signal
// vet recruiting works from under the free-leads model. Admin-gated
// (§11 idiom); read-only. See growth.ts for the census.
// ============================================================================

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const out = await withPg((client) => listDemandQueue(client, tenant)).catch(
    () => null,
  )
  if (!out) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  return NextResponse.json(out)
}
