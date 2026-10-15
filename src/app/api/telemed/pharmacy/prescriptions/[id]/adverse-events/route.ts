import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolvePharmacyActor,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import {
  filePartnerAdverseEvent,
  getPartnerFulfillmentDetail,
} from "@/lib/telemedicine/fulfillment"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// §16.7 adverse-event reports — the dispensing partner's door into the
// ONE incident store (telemed_incidents, reporter_type 'pharmacy',
// incident_type 'adverse_event'), where §11's admin review lifecycle
// works them. POST files against a prescription routed to this
// partner; GET reads every adverse-event report filed against it.

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const filed = await filePartnerAdverseEvent(
      client,
      partner,
      user.authUserId ?? null,
      req,
      id,
      {
        severity: String(body?.severity || ""),
        description: String(body?.description || ""),
      },
    )
    return { kind: "filed" as const, filed }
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
  const { filed } = result
  if (!filed.ok) {
    switch (filed.error) {
      case "not_found":
        return NextResponse.json(
          { error: "That prescription isn't in your queue." },
          { status: 404 },
        )
      case "not_reportable":
        return NextResponse.json(
          { error: `A ${filed.status} prescription can't take an adverse-event report from the pharmacy.` },
          { status: 422 },
        )
      case "bad_severity":
        return NextResponse.json(
          { error: "Severity must be low, medium, high, or critical." },
          { status: 400 },
        )
      case "description_required":
        return NextResponse.json(
          { error: "Describe the adverse event." },
          { status: 400 },
        )
    }
  }
  return NextResponse.json({ incident: filed.incident }, { status: 201 })
}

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
  return NextResponse.json({ adverseEvents: result.detail.adverseEvents })
}
