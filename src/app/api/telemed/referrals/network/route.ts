import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  listReferralNetwork,
  resolveTelemedVet,
  rxSessionUser,
} from "@/lib/telemedicine/referrals"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/telemed/referrals/network — §5.1, the referral network: the
// tenant's active directory practices (vet_referrals), the same read the
// §19 directory surface runs. A referral targets one of these practices
// or an external practice by name. Filters are query parameters; every
// predicate is in the SQL.

export async function GET(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const sp = req.nextUrl.searchParams
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (!vet) return { kind: "not_a_vet" as const }
    const practices = await listReferralNetwork(client, {
      q: sp.get("q") || undefined,
      state: sp.get("state") || undefined,
      region: sp.get("region") || undefined,
      emergency: sp.get("emergency") === "1",
    })
    return { kind: "ok" as const, practices }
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
  return NextResponse.json({ practices: result.practices })
}
