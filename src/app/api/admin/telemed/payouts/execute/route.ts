import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import { executeTelemedVetPayout } from "@/lib/telemedicine/payout-execution"
import { PayoutExecutionError } from "@/lib/payments/execution-gate"
import {
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// POST /api/admin/telemed/payouts/execute { payoutId }
// The execution act for a telemed vet payout (§17.3) — the sibling of
// the §17 route's recorded acts. Those record; this EXECUTES, on the
// owner's 2026-10-16 ruling: telemed money is Stripe Connect Express,
// the same rail as sellers (the seller payout executor's discipline —
// mode gate, fail-closed preflights, real transfer, balanced journal
// entry, outbox event, audit, repair path). Refusals are honest codes:
// a frozen payout waits on its Case, an unenabled account waits on
// Stripe onboarding, a missing GL account waits on the chart — and no
// payout is marked released without a real Stripe transfer behind it.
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
  const actorId = await getActorIdFromRequest(req).catch(() => null)

  try {
    const out = await withPg(async (c) =>
      executeTelemedVetPayout(c as any, tenant, payoutId, {
        actorId,
        ipAddress: requestIp(req),
        userAgent: requestUserAgent(req),
      }),
    )
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    return NextResponse.json({ ok: true, execution: out })
  } catch (e) {
    if (e instanceof PayoutExecutionError) {
      const status = e.code === "NOT_FOUND" ? 404 : e.code === "MODE_GATE" ? 403 : 409
      return NextResponse.json({ ok: false, error: e.message, code: e.code }, { status })
    }
    throw e
  }
}
