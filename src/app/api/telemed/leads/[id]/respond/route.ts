import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { respondToLead } from "@/lib/telemedicine/sessions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ============================================================================
// POST /api/telemed/leads/[id]/respond — §3: a vet responds to a triage
// lead (vet.review_lead — a lead-only grant; it confers no session or
// prescribing rights). The response text lives on the lead; the audit
// trail carries the lead's ID only.
// ============================================================================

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
    return NextResponse.json({ ok: false, error: "That lead id isn't valid." }, { status: 400 })
  }
  const body = (await req.json().catch(() => null)) as { notes?: unknown } | null
  const notes = typeof body?.notes === "string" ? body.notes.trim().slice(0, 4000) : ""
  if (!notes) {
    return NextResponse.json(
      { ok: false, error: "Write your response to the pet owner first." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const act = await respondToLead(
      client,
      vet,
      { actorId: user.authUserId ?? null, req },
      id,
      notes,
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
          "Your account doesn't have permission to review leads. An admin can grant it in Settings → Users.",
      },
      { status: 403 },
    )
  }
  return NextResponse.json({ ok: false, error: "That lead no longer exists." }, { status: 404 })
}
