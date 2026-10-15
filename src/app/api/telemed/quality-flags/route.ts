import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  isFlagSeverity,
  listVetQualityFlags,
  raisePeerReviewFlag,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/quality"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §11.1 / §11.2 — the vet's quality-flags face. GET lists
// the flags clinical ops has raised ON this vet (the data graph's
// "Clinical quality flags ← M11 Admin": admin writes, telemed sees).
// POST files a PEER REVIEW (§11.2): a flag with flag_type
// 'peer_review' on a consult the filing vet participated in — the
// session's own vet, or a vet linked by a session assignment. The
// flag's subject is the consult's vet. Identity: the pawz-auth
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

export async function GET() {
  const { user, response } = await vetOrResponse()
  if (response) return response
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const flags = await listVetQualityFlags(client, vet)
    return { kind: "ok" as const, flags }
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
  return NextResponse.json({ flags: result.flags })
}

export async function POST(req: NextRequest) {
  const { user, response } = await vetOrResponse()
  if (response) return response
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const sessionId = body?.sessionId ? String(body.sessionId).trim() : ""
  const severityRaw = body?.severity
    ? String(body.severity).trim()
    : "warning"
  const notes = body?.notes ? String(body.notes).trim().slice(0, 4000) : ""
  if (!sessionId || !UUID_RE.test(sessionId)) {
    return NextResponse.json(
      { error: "Name the consult being reviewed." },
      { status: 400 },
    )
  }
  if (!isFlagSeverity(severityRaw)) {
    return NextResponse.json(
      { error: "Severity must be info, warning, serious, or critical." },
      { status: 400 },
    )
  }
  if (!notes) {
    return NextResponse.json(
      { error: "Write the review — a peer review with no substance is not a review." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user?.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const created = await raisePeerReviewFlag(
      client,
      vet,
      user?.authUserId ?? null,
      req,
      { sessionId, severity: severityRaw, notes },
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
    return NextResponse.json(
      {
        error:
          result.created.error === "not_participant"
            ? "You can only review a consult you took part in."
            : "That consult does not exist.",
      },
      { status: result.created.error === "not_participant" ? 403 : 404 },
    )
  }
  return NextResponse.json({ flag: result.created.flag }, { status: 201 })
}
