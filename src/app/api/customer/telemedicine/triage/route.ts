import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  listMyTriageSessions,
  TELE_TRIAGE_DISCLOSURE,
} from "@/lib/telemedicine/triage"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/triage — §9.1.2, owner face: the
// customer's own Pawzsly tele-triage sessions (triage_sessions, tenant +
// client predicates in SQL). Sessions the pipeline collected without an
// identity belong to no owner and never appear here.
export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const sessions = await withPg((client) => listMyTriageSessions(client, identity))
  return NextResponse.json({
    sessions: sessions ?? [],
    disclosure: TELE_TRIAGE_DISCLOSURE,
  })
}
