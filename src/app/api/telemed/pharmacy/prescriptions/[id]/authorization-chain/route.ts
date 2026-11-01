import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolvePharmacyActor, rxSessionUser } from "@/lib/telemedicine/prescriptions"
import { getAuthorizationChain } from "@/lib/telemedicine/vet-authorization"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/telemed/pharmacy/prescriptions/[id]/authorization-chain —
// the chain of authorization for an uploaded prescription, read by the
// pharmacy partner before dispensing (Sunny, 2026-10-28): who uploaded
// it, who the vet of record is, how the authorization request reached
// them, when, and what they answered — then the fill itself. Every
// entry is a real row (clinical.uploaded_prescriptions /
// clinical.external_vets / clinical.vet_authorization_requests);
// nothing is synthesized for display. The caller must hold the
// partner's pharmacy_profiles record, same guard as the queue.
// ============================================================================

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  const { id } = await params
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const found = await getAuthorizationChain(client, id)
    if (!found) return { kind: "not_found" as const }
    return { kind: "ok" as const, ...found }
  })
  if (!result) return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  if (result.kind === "not_partner") {
    return NextResponse.json({ error: "This account is not the fulfillment partner pharmacy." }, { status: 403 })
  }
  if (result.kind === "not_found") {
    return NextResponse.json({ error: "No uploaded prescription with that id." }, { status: 404 })
  }
  return NextResponse.json({ prescription: result.rx, chain: result.chain })
}
