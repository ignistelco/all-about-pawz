import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTelemedVet, rxSessionUser } from "@/lib/telemedicine/patients"
import { resolvePharmacyActor } from "@/lib/telemedicine/prescriptions"
import { CareStoreMissingError } from "@/lib/telemedicine/care-stores"
import { listInsurancePartners } from "@/lib/telemedicine/insurance-partners"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Telemedicine §7.2 — the care team's read of the ACTIVE insurance
// partners (clinical.insurance_partners): who the platform works
// with on claims, their contacts and claims portals. Party-gated
// like the commercial read (vet or the partner pharmacy).

export async function GET() {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  try {
    const result = await withPg(async (client) => {
      const vet = await resolveTelemedVet(client, user.authUserId)
      const partner = vet ? null : await resolvePharmacyActor(client, user.authUserId)
      if (!vet && !partner) return { kind: "not_party" as const }
      const partners = await listInsurancePartners(client, { activeOnly: true })
      return { kind: "ok" as const, partners }
    })
    if (!result) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }
    if (result.kind === "not_party") {
      return NextResponse.json(
        { error: "This account is not a telemedicine veterinarian or the partner pharmacy." },
        { status: 403 },
      )
    }
    return NextResponse.json({ partners: result.partners })
  } catch (err) {
    if (err instanceof CareStoreMissingError) {
      return NextResponse.json({ partners: [], provisioned: false })
    }
    throw err
  }
}
