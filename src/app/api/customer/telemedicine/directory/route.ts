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
//
// §10.1 emergency intent: intent=emergency (where Pawzsly's crisis
// routing lands a high-urgency triage outcome) orders emergency / 24hr
// practices first, nearest first when the visitor's coordinates ride
// along as lat/lng — validated to the same ranges the geocode routes
// use. emergency=1 stays the harder filter it already was (emergency
// practices only).
export async function GET(req: NextRequest) {
  const { user } = await telemedSession()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const sp = req.nextUrl.searchParams
  const latRaw = sp.get("lat")
  const lngRaw = sp.get("lng")
  const lat =
    latRaw != null &&
    Number.isFinite(Number(latRaw)) &&
    Math.abs(Number(latRaw)) <= 90
      ? Number(latRaw)
      : null
  const lng =
    lngRaw != null &&
    Number.isFinite(Number(lngRaw)) &&
    Math.abs(Number(lngRaw)) <= 180
      ? Number(lngRaw)
      : null
  const out = await withPg((client) =>
    searchDirectory(client, {
      q: sp.get("q") || undefined,
      state: sp.get("state") || undefined,
      zip: sp.get("zip") || undefined,
      region: sp.get("region") || undefined,
      emergency: sp.get("emergency") === "1",
      emergencyIntent: sp.get("intent") === "emergency",
      lat,
      lng,
    }),
  )
  return NextResponse.json({ practices: out ?? [] })
}
