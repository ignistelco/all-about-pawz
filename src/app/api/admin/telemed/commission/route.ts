import { NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getCommissionStructure } from "@/lib/telemedicine/payouts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/admin/telemed/commission — Telemedicine §17.2 COMMISSION &
// FEE STRUCTURE, the admin read (tree: "17.2 Commission & fee
// structure ⚡ M3 P1"). Gate: telemed module, read.
//
// The structure AS RECORDED: each vet's recorded payout rate
// (veterinarians.payout_rate_multiplier — set by credentialing on
// the roster record) beside the splits on the charges recorded under
// it, plus the tenant's recorded rate distribution. The tree names
// no rate-setting act in §17.2 and this face sets nothing — a READ
// of recorded facts, its source named on the shape (payouts.ts).
// NO live Stripe call is made or attempted here.
// ============================================================================

export async function GET(req: Request) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  try {
    const tenantId = resolveTenantId(req)
    const commission = await withPg((client) =>
      getCommissionStructure(client, tenantId),
    ).catch(() => null)
    if (!commission) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    return NextResponse.json({ ok: true, commission })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
