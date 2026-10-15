import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  matchLocalPractices,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/referrals"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/telemed/referrals/match?sessionId=… — §5.2, referral match (to
// local vet): the network practices local to the patient on one of the
// vet's own consults — the consult's patient state matched against
// practice addresses, emergency and 24-hour practices first.

export async function GET(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const sessionId = req.nextUrl.searchParams.get("sessionId")
  if (!sessionId) {
    return NextResponse.json({ error: "A consult session is required." }, { status: 400 })
  }
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const match = await matchLocalPractices(client, vet, sessionId)
    if (!match) return { kind: "not_found" as const }
    return { kind: "ok" as const, match }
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
    return NextResponse.json({ error: "That consult isn't on your roster." }, { status: 404 })
  }
  return NextResponse.json({
    patientState: result.match.patientState,
    practices: result.match.practices,
  })
}
