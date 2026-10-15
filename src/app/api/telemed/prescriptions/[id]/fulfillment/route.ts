import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { getVetFulfillmentDetail } from "@/lib/telemedicine/fulfillment"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/telemed/prescriptions/[id]/fulfillment — the prescribing
// vet's fulfillment detail for one of their own prescriptions (§16.3
// the partner's verification state, §16.4 delivery/tracking facts on
// the Rx record, §16.7 adverse-event reports filed against it by any
// entitled reporter). Ownership rides the consult-session join — a vet
// sees fulfillment state only for prescriptions they prescribed.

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
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_vet" as const }
    const detail = await getVetFulfillmentDetail(client, vet, id)
    return { kind: "ok" as const, detail }
  })
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (result.kind === "not_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  if (!result.detail) {
    return NextResponse.json(
      { error: "That prescription isn't one of yours." },
      { status: 404 },
    )
  }
  return NextResponse.json(result.detail)
}
