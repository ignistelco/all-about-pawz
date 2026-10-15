import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  getMyTriageSession,
  TELE_TRIAGE_DISCLOSURE,
} from "@/lib/telemedicine/triage"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/triage/[id] — §9.1.2, owner face: one of
// the customer's own triage sessions, with the §2.1 handoff state and the
// §10.1 routing action the urgency score decides. A session that is not
// theirs reads as not found — no existence leak.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const session = await withPg((client) => getMyTriageSession(client, identity, id))
  if (!session) {
    return NextResponse.json({ error: "Triage session not found." }, { status: 404 })
  }
  return NextResponse.json({ session, disclosure: TELE_TRIAGE_DISCLOSURE })
}
