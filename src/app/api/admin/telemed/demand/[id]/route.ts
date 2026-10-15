import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import { adminRouteDemandLead } from "@/lib/telemedicine/growth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/admin/telemed/demand/[id] — Telemedicine §22.1, the admin
// recruiting act on one demand lead:
//   { action: "route" } → match the lead to a directory practice from
//   its recorded ZIP section and stamp the routing (vet_referral_id +
//   sent_to_vet_at, status 'sent'); audited as demand.routed. A lead
//   with no matching practice stays 'new' — unserved demand is the
//   recruiting signal, never a forced assignment.
// ============================================================================

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 })
  }
  const body = await req.json().catch(() => null)
  const action = String(body?.action || "")
  if (action !== "route") {
    return NextResponse.json(
      { error: `Unknown action "${action}" — use "route"` },
      { status: 400 },
    )
  }
  const tenant = resolveTenantId(req)
  const actorId = await getActorIdFromRequest(req).catch(() => null)
  const out = await withPg((client) =>
    adminRouteDemandLead(client, tenant, id, actorId, req),
  ).catch(() => null)
  if (!out) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  if (!out.found) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 })
  }
  return NextResponse.json({
    ok: true,
    routed: out.routed,
    reason: out.reason ?? null,
    lead: out.lead,
  })
}
