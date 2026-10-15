import { NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getAdminFeeSchedule } from "@/lib/telemedicine/billing"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/admin/telemed/fee-schedule — Telemedicine §8.4 "Fee
// schedule (role-aware: vet fees / pharmacy margins)" (tree: "8.4 Fee
// schedule (role-aware: vet fees / pharmacy margins) ✎ ⚡ M3,M11"),
// the admin face.
//
// The schedule as RECORDED facts only: the gross consult fees
// recorded on the tenant's sessions (their distribution) and the
// payout rates recorded on its vets (veterinarians
// .payout_rate_multiplier — the vet's share of the gross; the
// platform fee is the remainder, derived at record time on
// consultation_payments, never a standalone rule). Pharmacy margins
// are reported as represented = false: no margin is recorded
// anywhere — the fulfillment partner's economics are contract terms
// under the single-partner model, and no pricing store exists
// (§15.3). Gate: telemed module read.
// ============================================================================

export async function GET(req: Request) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  try {
    const tenantId = resolveTenantId(req)
    const feeSchedule = await withPg((client) =>
      getAdminFeeSchedule(client, tenantId),
    ).catch(() => null)
    if (!feeSchedule) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    return NextResponse.json({ ok: true, feeSchedule })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
