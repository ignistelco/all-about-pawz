import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  listPartnerQueue,
  resolvePharmacyActor,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/telemed/pharmacy/queue — the fulfillment partner's inbound Rx
// queue (§16.2's data face; per Sunny's addendum the partner runs their
// own queue system — this is the platform's record of what stands
// transmitted to them). The caller must hold the partner's
// pharmacy_profiles record (portal_user_id = their auth user id).

export async function GET(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const queue = await listPartnerQueue(client, partner)
    return { kind: "ok" as const, partner, queue }
  })
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (result.kind === "not_partner") {
    return NextResponse.json(
      { error: "This account is not the fulfillment partner pharmacy." },
      { status: 403 },
    )
  }
  return NextResponse.json({
    partner: { name: result.partner.pharmacyName, deaVerified: result.partner.deaVerified },
    queue: result.queue,
  })
}
