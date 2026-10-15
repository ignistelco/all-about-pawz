import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { searchDirectory } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/directory — §19.1 vet discovery & search
// over the real local-practice referral directory (vet_referrals, active
// rows, this tenant). Filters are query parameters; every predicate is in
// the SQL. The telemedicine provider roster is a separate read (/vets) —
// directory practices are in-person referral care, NOT bookable vets, and
// the response keeps them in separate fields so the UI never blurs them.
export async function GET(req: NextRequest) {
  const { user } = await telemedSession()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const sp = req.nextUrl.searchParams
  const out = await withPg((client) =>
    searchDirectory(client, {
      q: sp.get("q") || undefined,
      state: sp.get("state") || undefined,
      region: sp.get("region") || undefined,
      emergency: sp.get("emergency") === "1",
    }),
  )
  return NextResponse.json({ practices: out ?? [] })
}
