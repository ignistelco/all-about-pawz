import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { claimSession } from "@/lib/telemedicine/sessions"
import { notifyConsultClaimed } from "@/lib/telemedicine/notifications"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ============================================================================
// POST /api/telemed/sessions/[id]/claim — §2.3: claim a waiting session
// from the consultation queue. Gated by vet.start_session; the claim
// act writes the assignment trail row (see sessions.ts).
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
    return NextResponse.json({ ok: false, error: "That consult id isn't valid." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const act = await claimSession(
      client,
      vet,
      { actorId: user.authUserId ?? null, req },
      id,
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
  if (act.ok) {
    // §20.1 — the customer hears that a vet picked up their consult
    // (email + SMS + in-app, all fail-soft in notifications.ts; a
    // failed send never un-claims the session).
    try {
      await withPg(async (client) => {
        await notifyConsultClaimed(client, id)
      })
    } catch {
      /* notification leg only */
    }
    return NextResponse.json({ ok: true })
  }
  if (act.error === "forbidden_action") {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Your account doesn't have permission to start telemedicine sessions. An admin can grant it in Settings → Users.",
      },
      { status: 403 },
    )
  }
  if (act.error === "session_not_found") {
    return NextResponse.json({ ok: false, error: "That consult isn't in the queue." }, { status: 404 })
  }
  if (act.error === "already_claimed") {
    return NextResponse.json(
      { ok: false, error: "That consult was just claimed by another veterinarian." },
      { status: 409 },
    )
  }
  return NextResponse.json(
    { ok: false, error: "That consult can't be claimed right now." },
    { status: 409 },
  )
}
