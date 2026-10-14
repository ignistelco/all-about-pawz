import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  listTriageQueue,
  TELE_TRIAGE_DISCLOSURE,
  TRIAGE_URGENCY_TIERS,
} from "@/lib/telemedicine/triage"
import { telemedStaffSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/admin/telemedicine/triage — §9.1.2, vet/staff face: the
// tele-triage session queue for this tenant, highest urgency first,
// with queue counts. Gated on the portal identity (resolvePortalUser
// scopes admin / employee / vet) — the telemedicine portal's working
// scopes. Optional ?urgency=<tier> filter over the pipeline's own tiers.
export async function GET(req: NextRequest) {
  const user = await telemedStaffSession()
  if (!user) {
    return NextResponse.json(
      { error: "Staff sign-in required." },
      { status: 401 },
    )
  }
  const urgencyParam = req.nextUrl.searchParams.get("urgency")
  const urgency =
    urgencyParam &&
    (TRIAGE_URGENCY_TIERS as readonly string[]).includes(
      urgencyParam.toUpperCase(),
    )
      ? urgencyParam.toUpperCase()
      : null
  const result = await withPg((client) => listTriageQueue(client, { urgency }))
  return NextResponse.json({
    sessions: result?.sessions ?? [],
    counts: result?.counts ?? { total: 0, byUrgency: {}, unlinked: 0, emergencies: 0 },
    disclosure: TELE_TRIAGE_DISCLOSURE,
  })
}
