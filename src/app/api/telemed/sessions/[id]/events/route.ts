import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/patients"
import { getSessionTimeline } from "@/lib/telemedicine/session-events"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §2.4.2 — one session's event timeline for its vet:
// lifecycle, assignments, video participants, transcript and
// recording arrivals, and the audit trail, composed from the real
// encounter stores. A session that isn't the requester's reads as
// 404, indistinguishable from nonexistent.

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const timeline = await getSessionTimeline(client, vet, id)
    if (!timeline) return { kind: "not_found" as const }
    return { kind: "ok" as const, timeline }
  })
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (result.kind === "not_a_vet") {
    return NextResponse.json(
      { error: "This account is not a telemedicine veterinarian." },
      { status: 403 },
    )
  }
  if (result.kind === "not_found") {
    return NextResponse.json({ error: "Session not found." }, { status: 404 })
  }
  return NextResponse.json({ timeline: result.timeline })
}
