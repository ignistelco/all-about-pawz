import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  getTriageSession,
  TELE_TRIAGE_DISCLOSURE,
} from "@/lib/telemedicine/triage"
import { telemedStaffSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/admin/telemedicine/triage/[id] — §9.1.2, vet/staff face: one
// triage session in full — the collected intake (symptoms, urgency, red
// flags, follow-ups, the triage note that passes to the vet at §2.1
// intake) and the handoff chain state (intake → escalated → consult
// linked → referral routed). Same portal-identity gate as the queue.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await telemedStaffSession()
  if (!user) {
    return NextResponse.json(
      { error: "Staff sign-in required." },
      { status: 401 },
    )
  }
  const { id } = await params
  const session = await withPg((client) => getTriageSession(client, id))
  if (!session) {
    return NextResponse.json({ error: "Triage session not found." }, { status: 404 })
  }
  return NextResponse.json({ session, disclosure: TELE_TRIAGE_DISCLOSURE })
}
