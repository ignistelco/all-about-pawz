import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  isIncidentSeverity,
  listVetIncidents,
  reportIncident,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/quality"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §11.3 — incident reporting (the telemed_incidents
// store's first writer). POST files a report: born 'open',
// reporter_type 'vet', the filer stamped as reporter_vet_id +
// reporter_user_id. A session / prescription link, when given, must be
// a record the reporting vet participated in. GET lists the vet's own
// filed reports. Review belongs to clinical ops (admin) — see
// /api/admin/telemed/incidents/[id]/advance. Identity: the pawz-auth
// session's auth user id → veterinarians.user_id (the roster record).

async function vetOrResponse() {
  const user = await rxSessionUser()
  if (!user) {
    return {
      response: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    }
  }
  return { user }
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const incidentType = body?.incidentType
    ? String(body.incidentType).trim().slice(0, 100)
    : ""
  const severityRaw = body?.severity
    ? String(body.severity).trim()
    : "medium"
  const description = body?.description
    ? String(body.description).trim().slice(0, 4000)
    : ""
  const containsPhi = body?.containsPhi !== false
  const sessionId = body?.sessionId ? String(body.sessionId).trim() : null
  const prescriptionId = body?.prescriptionId
    ? String(body.prescriptionId).trim()
    : null
  if (!incidentType) {
    return NextResponse.json(
      { error: "Name the kind of incident being reported." },
      { status: 400 },
    )
  }
  if (!isIncidentSeverity(severityRaw)) {
    return NextResponse.json(
      { error: "Severity must be low, medium, high, or critical." },
      { status: 400 },
    )
  }
  if (!description) {
    return NextResponse.json(
      { error: "Describe what happened — the report is the record." },
      { status: 400 },
    )
  }
  if (sessionId && !UUID_RE.test(sessionId)) {
    return NextResponse.json(
      { error: "The linked consult is not a valid id." },
      { status: 400 },
    )
  }
  if (prescriptionId && !UUID_RE.test(prescriptionId)) {
    return NextResponse.json(
      { error: "The linked prescription is not a valid id." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const created = await reportIncident(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      {
        incidentType,
        severity: severityRaw,
        description,
        containsPhi,
        sessionId,
        prescriptionId,
      },
    )
    return { kind: "done" as const, created }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "No veterinarian record is linked to this sign-in." },
      { status: 403 },
    )
  }
  if (!result.created.ok) {
    const messages: Record<string, string> = {
      session_not_found: "That consult does not exist.",
      not_participant:
        "You can only report on a consult you took part in.",
      prescription_not_found: "That prescription does not exist.",
      prescription_session_mismatch:
        "That prescription belongs to a different consult.",
    }
    return NextResponse.json(
      { error: messages[result.created.error] },
      { status: result.created.error === "not_participant" ? 403 : 404 },
    )
  }
  return NextResponse.json({ incident: result.created.incident }, { status: 201 })
}

export async function GET() {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const incidents = await listVetIncidents(client, vet)
    return { kind: "ok" as const, incidents }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "No veterinarian record is linked to this sign-in." },
      { status: 403 },
    )
  }
  return NextResponse.json({ incidents: result.incidents })
}
