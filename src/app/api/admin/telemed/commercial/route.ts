import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import {
  getTenantPartnerLiability,
  listCommercialDocuments,
  TELEMED_AUDIENCES,
} from "@/lib/telemedicine/commercial"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/telemed/commercial — the §12 COMMERCIAL oversight read
// (Telemedicine tree §12; the data graph's telemed contracts run both
// directions — admin authors the instruments in the Document Center,
// the parties read them in the portal; this is the desk's view of
// exactly what each party sees).
//
// GET — the tenant's published §12 instruments for BOTH telemed
//   audiences (vet + pharmacy) from doc_articles, plus the fulfillment
//   partner's §12.2 professional-liability standing from
//   pharmacy_profiles. Authoring stays in /admin/docs; this face
//   writes nothing. Acceptance records are absent by design of the
//   schema — no telemed acceptance store exists (commercial.ts census).
// ============================================================================

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const out = await withPg(async (client) => {
    const perAudience = await Promise.all(
      TELEMED_AUDIENCES.map(async (audience) => ({
        audience,
        documents: await listCommercialDocuments(client, tenant, audience),
      })),
    )
    const partner = await getTenantPartnerLiability(client, tenant)
    return { perAudience, partner }
  }).catch(() => null)
  if (!out) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  return NextResponse.json({
    audiences: out.perAudience,
    counts: {
      documents: out.perAudience.reduce((n, a) => n + a.documents.length, 0),
    },
    partner: out.partner
      ? { name: out.partner.pharmacyName, liability: out.partner.liability }
      : null,
  })
}
