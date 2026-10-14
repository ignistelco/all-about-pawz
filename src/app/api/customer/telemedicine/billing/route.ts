import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { telemedSession } from "@/lib/telemedicine/session"
import { listOwnerSessionCharges } from "@/lib/telemedicine/billing"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/customer/telemedicine/billing — Telemedicine §8 BILLING,
// the pet owner's face (tree section 8; the platform charges the
// OWNER for the consult under the decided agency model — the
// platform is Merchant of Record; the vet is paid out by the
// platform).
//
// The owner's own consults with their recorded charge
// (consultation_payments — the charge's gross, the platform fee, the
// vet's payout, and its recorded status) and the §8.3 insurance
// coordination picture beside each charge (their claims on that
// session, as recorded). A consult with no recorded charge yet
// reports charge = null beside its recorded session fee — §19 takes
// no payment at booking; the charge record is a separate leg.
//
// Reads are the owner's own index and are NOT audit-logged (audit.ts
// THE LINE). NO live Stripe call is made or attempted here.
// ============================================================================

export async function GET() {
  const session = await telemedSession()
  if (!session.user) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }
  const identity = session.identity
  if (!identity?.crmCustomerId) {
    return NextResponse.json({ ok: true, charges: [] })
  }
  try {
    const charges = await withPg((client) =>
      listOwnerSessionCharges(client, identity),
    ).catch(() => null)
    if (!charges) {
      return NextResponse.json(
        { ok: false, error: "db_unavailable" },
        { status: 503 },
      )
    }
    return NextResponse.json({ ok: true, charges })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: "db_unavailable", message: err instanceof Error ? err.message : "db" },
      { status: 503 },
    )
  }
}
