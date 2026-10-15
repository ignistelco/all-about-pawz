import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import {
  getPharmacyLiabilityStanding,
  listCommercialDocuments,
  resolvePharmacyActor,
  resolveTelemedVet,
  vetLiabilityStanding,
  type TelemedAudience,
} from "@/lib/telemedicine/commercial"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/telemed/commercial — Telemedicine §12 COMMERCIAL, the
// party's own face: the published §12 instruments addressed to their
// Document Center audience (vet / pharmacy) plus their §12.2
// professional-liability standing. The documents are read from
// doc_articles — authored only in the Document Center (/admin/docs),
// never here; the list is honestly empty until one is authored.
// Acceptance tracking is NOT part of this face: no telemed acceptance
// store exists (see commercial.ts's census) — that waits on Sunny's
// schema call. A caller who is neither a roster vet nor the partner
// pharmacy is refused.

export async function GET(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const tenant = MASTER_TENANT()
  const result = await withPg(async (client) => {
    const vet = await resolveTelemedVet(client, user.authUserId)
    if (vet) {
      const audience: TelemedAudience = "vet"
      const documents = await listCommercialDocuments(client, tenant, audience)
      return {
        kind: "ok" as const,
        audience,
        party: { type: "vet" as const, name: vet.displayName },
        documents,
        liability: vetLiabilityStanding(),
      }
    }
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (partner) {
      const audience: TelemedAudience = "pharmacy"
      const documents = await listCommercialDocuments(client, tenant, audience)
      const liability = await getPharmacyLiabilityStanding(client, tenant, partner)
      return {
        kind: "ok" as const,
        audience,
        party: { type: "pharmacy" as const, name: partner.pharmacyName },
        documents,
        liability,
      }
    }
    return { kind: "not_party" as const }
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
  return NextResponse.json({
    audience: result.audience,
    party: result.party,
    documents: result.documents,
    liability: result.liability,
  })
}
