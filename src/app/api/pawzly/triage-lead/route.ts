import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { createVetLeadForTriageSession } from "@/lib/telemedicine/triage"

// POST /api/pawzly/triage-lead — create a vet lead from a Pawzsly
// tele-triage session (Telemedicine §9 handoff; framework I-7).
//
// The designed path: the lead lands in clinical.vet_leads — the store
// partner vets work from — linked by triage_session_id, under the same
// consent rule as every vet_leads writer: consent is a hard gate and is
// recorded as data. The session id is the unguessable uuid of the
// session-token model the triage store runs on. Owner/pet facts are
// inherited from the session's CRM identity when it has one; guests
// supply their contact in the body.

export const dynamic = "force-dynamic"

const hits = new Map<string, { n: number; t: number }>()
function limited(ip: string): boolean {
  const now = Date.now()
  const h = hits.get(ip)
  if (!h || now - h.t > 600_000) {
    hits.set(ip, { n: 1, t: now })
    return false
  }
  return ++h.n > 5
}

const s = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) || null : null

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  if (limited(ip)) {
    return NextResponse.json(
      { error: "Too many requests. Please try again shortly." },
      { status: 429 },
    )
  }

  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  const sessionId = typeof b.triageSessionId === "string" ? b.triageSessionId : ""
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return NextResponse.json({ error: "A triage session is required." }, { status: 400 })
  }
  if (b.consent !== true) {
    return NextResponse.json(
      { error: "Please agree to be contacted by a veterinarian." },
      { status: 400 },
    )
  }
  const ownerEmail = s(b.ownerEmail, 200)
  if (ownerEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 })
  }

  try {
    const result = await withPg((c) =>
      createVetLeadForTriageSession(c, {
        sessionId,
        consent: true,
        ownerName: s(b.ownerName, 120),
        ownerEmail,
        ownerPhone: s(b.ownerPhone, 40),
        ownerZip: s(b.ownerZip, 10),
      }),
    )
    if (!result) {
      return NextResponse.json(
        { error: "Could not submit right now. Please call (901) 722-1114." },
        { status: 503 },
      )
    }
    if (!result.ok) {
      if (result.code === "SESSION_NOT_FOUND") {
        return NextResponse.json(
          { error: "That triage session could not be found." },
          { status: 404 },
        )
      }
      if (result.code === "CONTACT_REQUIRED") {
        return NextResponse.json(
          { error: "Your name and an email or phone are required so a vet can reach you." },
          { status: 400 },
        )
      }
      return NextResponse.json(
        { error: "Please agree to be contacted by a veterinarian." },
        { status: 400 },
      )
    }
    return NextResponse.json({ ok: true, id: result.id, existing: result.existing })
  } catch (e) {
    console.error("[pawzly/triage-lead]", e)
    return NextResponse.json(
      { error: "Could not submit right now. Please call (901) 722-1114." },
      { status: 500 },
    )
  }
}
