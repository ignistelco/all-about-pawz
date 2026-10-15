import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getTelemedRegulatory } from "@/lib/telemedicine/regulatory"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/telemed/regulatory — Telemedicine §21, regulatory &
// compliance: the per-state rules table (state_vcpr_rules) with its
// legal-review stamps, licensure coverage (veterinarian_licenses,
// the partner's pharmacy_profiles license state), the §6.2
// controlled-substances posture (DEA gate enforced at transmission;
// the state flag display-only — Sunny's open point, reported not
// flipped), and the payments-compliance record state
// (consultation_payments under the decided agency / destination-
// charge model). See src/lib/telemedicine/regulatory.ts for the full
// §21 census — every section names its source store, gaps are stated
// on the shape (non-resident pharmacy licenses have no store), and
// nothing here moves money or writes anything. Admin-gated like
// every /api/admin/telemed route (§11 idiom); read-only.
// ============================================================================

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const out = await withPg(async (client) => {
    return getTelemedRegulatory(client, tenant)
  }).catch(() => null)
  if (!out) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  return NextResponse.json(out)
}
