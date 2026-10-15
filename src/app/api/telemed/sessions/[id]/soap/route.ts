import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { getOwnSoap, saveSoap, type SoapFields } from "@/lib/telemedicine/sessions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ============================================================================
// /api/telemed/sessions/[id]/soap — §2.6: the consult's SOAP record
// (the vet's case notes on the session itself).
//
// GET reads the vet's own session record (working notes included —
// they are the author's own). POST saves the provided sections and
// optionally finalizes; finalizing locks the record (finalized notes
// are the shared clinical record). Gated by vet.write_case_notes.
// Note TEXT travels only between this route and the session row — it
// never enters the audit trail (IDs + section names only).
// ============================================================================

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "That consult id isn't valid." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const soap = await getOwnSoap(client, vet, id)
    if (!soap) return { kind: "not_found" as const }
    return { kind: "ok" as const, soap }
  })
  if (!result) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 })
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { ok: false, error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  if (result.kind === "not_found") {
    return NextResponse.json({ ok: false, error: "That consult isn't on your schedule." }, { status: 404 })
  }
  return NextResponse.json({ ok: true, soap: result.soap })
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "That consult id isn't valid." }, { status: 400 })
  }
  const body = (await req.json().catch(() => null)) as {
    subjective?: unknown
    objective?: unknown
    assessment?: unknown
    plan?: unknown
    finalize?: unknown
  } | null
  if (!body) {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 })
  }
  const fields: SoapFields = {}
  for (const key of ["subjective", "objective", "assessment", "plan"] as const) {
    const v = body[key]
    if (typeof v === "string") fields[key] = v.slice(0, 20000)
  }
  const finalize = body.finalize === true
  if (Object.keys(fields).length === 0 && !finalize) {
    return NextResponse.json(
      { ok: false, error: "Nothing to save — write at least one section first." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const act = await saveSoap(
      client,
      vet,
      { actorId: user.authUserId ?? null, req },
      id,
      fields,
      finalize,
    )
    return { kind: "act" as const, act }
  })
  if (!result) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 })
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { ok: false, error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  const { act } = result
  if (act.ok) return NextResponse.json({ ok: true })
  if (act.error === "forbidden_action") {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Your account doesn't have permission to write case notes. An admin can grant it in Settings → Users.",
      },
      { status: 403 },
    )
  }
  if (act.error === "session_not_found") {
    return NextResponse.json({ ok: false, error: "That consult isn't on your schedule." }, { status: 404 })
  }
  if (act.error === "soap_finalized") {
    return NextResponse.json(
      { ok: false, error: "This consult's record is finalized and locked." },
      { status: 409 },
    )
  }
  return NextResponse.json(
    { ok: false, error: "Notes can only be edited while the consult is booked or in progress." },
    { status: 409 },
  )
}
