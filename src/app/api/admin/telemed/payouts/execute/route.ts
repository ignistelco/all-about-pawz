import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { executeTelemedVetPayout } from "@/lib/telemedicine/payout-execution"
import { PayoutExecutionError } from "@/lib/payments/execution-gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// POST /api/admin/telemed/payouts/execute { payoutId }
// The execution act for a telemed vet payout (§17.3) — the sibling of
// the §17 route's recorded acts. Those record; this executes, as far as
// code goes: preflight (scheduled + due + not frozen, vet Connect
// account, mode gate) and then THE §20.5 SIGNATURE BOUNDARY — the
// owner-gated e-signature leg. Until that vendor lands, every execution
// refuses at the boundary with code SIGNATURE_BOUNDARY and the exact
// reason, after all other preflights pass. No payout is marked released
// without a real Stripe transfer behind it.
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  const b = await req.json().catch(() => ({}))
  const payoutId = String(b.payoutId || "")
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payoutId)) {
    return NextResponse.json({ error: "payoutId must be a payout uuid" }, { status: 400 })
  }
  const tenant = resolveTenantId(req)

  try {
    const out = await withPg(async (c) => executeTelemedVetPayout(c as any, tenant, payoutId))
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    return NextResponse.json({ ok: true, execution: out })
  } catch (e) {
    if (e instanceof PayoutExecutionError) {
      const status = e.code === "NOT_FOUND" ? 404 : e.code === "MODE_GATE" || e.code === "SIGNATURE_BOUNDARY" ? 403 : 409
      return NextResponse.json({ ok: false, error: e.message, code: e.code }, { status })
    }
    throw e
  }
}
