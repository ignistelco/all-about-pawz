import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { getVcprRule } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/vcpr?state=TN — the patient's state VCPR
// rule (state_vcpr_rules): whether a virtual VCPR may be established there,
// whether synchronous video is required, and the Rx day-supply caps. The
// booking flow shows this rule and the booking POST enforces it — the law
// of the patient's state, read from the designed table, never hard-coded.
export async function GET(req: NextRequest) {
  const { user } = await telemedSession()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const state = (req.nextUrl.searchParams.get("state") || "").toUpperCase()
  if (!/^[A-Z]{2}$/.test(state)) {
    return NextResponse.json({ error: "A 2-letter state is required." }, { status: 400 })
  }
  const rule = await withPg((client) => getVcprRule(client, state))
  if (!rule) {
    return NextResponse.json(
      { error: `No VCPR rule is on file for ${state}.` },
      { status: 404 },
    )
  }
  return NextResponse.json({ rule })
}
