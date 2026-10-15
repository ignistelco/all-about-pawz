import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { getPartnerProfile } from "@/lib/telemedicine/pharmacy-profile"
import {
  resolvePharmacyActor,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// §15.1 — the fulfillment partner's own profile face (the ONE partner
// profile §15 collapsed to under Sunny's 2026-10-14 addendum): the
// partner reads its pharmacy_profiles record with its license, DEA,
// Vet-VIPPS, liability-insurance and W-9 standings derived from the
// recorded facts (lib/telemedicine/pharmacy-profile.ts carries the
// full §15 census + collapse mapping). The caller must hold the
// partner's record (portal_user_id = their auth user id) and reads
// ONLY that record. No other §15 leaf survives the collapse as a
// platform surface — formulary, pricing, compounding, delivery
// options and ratings/SLAs are the partner's own system or contract
// terms with the one partner.
//
// The record is a verified credentialing record: every field is a
// credentialing fact or platform state, and the store carries no
// partner-maintainable field. Writes therefore refuse (PATCH, below)
// — standing is derived, never self-attested. Corrections route
// through credentialing; the partner's §13.5 support intake
// (credentialing_issues) is its channel.

const NOT_PARTNER = NextResponse.json(
  { error: "This account is not the fulfillment partner pharmacy." },
  { status: 403 },
)

async function partnerOrResponse() {
  const user = await rxSessionUser()
  if (!user) {
    return {
      response: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    }
  }
  return { user }
}

export async function GET() {
  const { user, response } = await partnerOrResponse()
  if (response) return response
  const tenant = MASTER_TENANT()
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user?.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    const profile = await getPartnerProfile(client, tenant, partner)
    if (!profile) return { kind: "not_partner" as const }
    return { kind: "ok" as const, profile }
  })
  if (!result) {
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 },
    )
  }
  if (result.kind === "not_partner") return NOT_PARTNER
  return NextResponse.json({ profile: result.profile })
}

export async function PATCH() {
  const { user, response } = await partnerOrResponse()
  if (response) return response
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user?.authUserId)
    return { isPartner: Boolean(partner) }
  })
  if (!result?.isPartner) return NOT_PARTNER
  return NextResponse.json(
    {
      error:
        "The partner profile is a verified credentialing record — its fields are set through credentialing, not self-service, and cannot be edited here.",
    },
    { status: 405 },
  )
}
