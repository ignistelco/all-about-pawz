import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  captureDemandLead,
  listMyDemandLeads,
} from "@/lib/telemedicine/growth"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/telemedicine/demand — Telemedicine §22.1, the owner side
// of the free-leads loop: a signed-in pet owner records a CONSENTED
// demand lead (vet_leads) when no bookable vet serves them yet, and
// reads their own leads + the directory practice each was routed to.
// Consent is a hard gate and is recorded as data on the lead
// (consent_to_contact + consent_at). See growth.ts for the census —
// the partner referral-code half of §22.1 is gated on a store that
// does not exist (Sunny's schema call), and the public anonymous
// intake (POST /api/vet-leads) feeds this same store from triage.
// ============================================================================

// GET — the owner's own demand leads (their index; not audited).
export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const leads = await withPg((client) => listMyDemandLeads(client, identity))
  return NextResponse.json({ leads: leads ?? [] })
}

// POST — capture (or refresh the open) demand lead, routed at capture
// when a directory practice matches the owner's state / ZIP section.
export async function POST(req: NextRequest) {
  const { user, identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  const s = (v: unknown, max: number) =>
    typeof v === "string" ? v.trim().slice(0, max) : ""
  const zip = s(b.zip, 10) || null

  const result = await withPg((client) =>
    captureDemandLead(
      client,
      identity,
      user?.authUserId ?? null,
      req,
      {
        consent: b.consent === true,
        ownerName: s(b.ownerName, 120),
        phone: s(b.phone, 40) || null,
        zip,
        petName: s(b.petName, 80) || null,
        petSpecies: s(b.petSpecies, 40) || null,
        petBreed: s(b.petBreed, 80) || null,
        need: s(b.need, 2000),
        crmPetId:
          typeof b.crmPetId === "string" && /^[0-9a-f-]{36}$/i.test(b.crmPetId)
            ? b.crmPetId
            : null,
      },
    ),
  ).catch(() => null)

  if (!result) {
    return NextResponse.json(
      { error: "Could not record your request right now." },
      { status: 503 },
    )
  }
  if (!result.ok) {
    const status =
      result.code === "CONSENT_REQUIRED" ||
      result.code === "NAME_REQUIRED" ||
      result.code === "NEED_REQUIRED"
        ? 400
        : result.code === "PET_NOT_FOUND"
          ? 422
          : 500
    return NextResponse.json({ error: result.error, code: result.code }, { status })
  }
  return NextResponse.json(
    { ok: true, created: result.created, routed: result.routed, lead: result.lead },
    { status: result.created ? 201 : 200 },
  )
}
