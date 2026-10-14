import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolvePharmacyActor,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { getPartnerFulfillmentDetail } from "@/lib/telemedicine/fulfillment"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/telemed/pharmacy/prescriptions/[id]/fulfillment — the
// partner's fulfillment detail for one prescription routed to them
// (§16.3 verification state + §16.4 delivery/tracking facts on the Rx
// record + §16.7 adverse-event reports filed against it).

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const detail = await getPartnerFulfillmentDetail(client, partner, id)
    return { kind: "ok" as const, detail }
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
  if (!result.detail) {
    return NextResponse.json(
      { error: "That prescription isn't in your queue." },
      { status: 404 },
    )
  }
  return NextResponse.json(result.detail)
}
