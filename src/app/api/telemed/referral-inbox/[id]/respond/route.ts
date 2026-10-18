import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { respondToReferral } from "@/lib/telemedicine/referral-delivery"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ============================================================================
// POST /api/telemed/referral-inbox/[id]/respond — a referral partner
// responds to a pet owner whose lead was delivered to them. The
// response is kept on the delivery, mirrored onto the lead, and the
// owner is notified (email + in-app) naming the veterinarian. The
// delivery row is the authorization — no session or prescribing
// rights are conferred by holding a referral.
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
    return NextResponse.json({ ok: false, error: "That referral id isn't valid." }, { status: 400 })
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
    const act = await respondToReferral(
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
  if (!result.act.ok) {
    return NextResponse.json({ ok: false, error: "That referral isn't in your inbox." }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}
