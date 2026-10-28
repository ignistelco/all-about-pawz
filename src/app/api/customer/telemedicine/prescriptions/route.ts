import { NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  listMyPrescriptions,
  listPharmacyPartners,
} from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"
import { listMyUploadedPrescriptions } from "@/lib/telemedicine/vet-authorization"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/customer/telemedicine/prescriptions — §19.2 + §19.5 data: the
// customer's own prescriptions (only ever reached through THEIR consult
// sessions — the join carries the client predicate) plus the platform's
// pharmacy partners for the comparison surface. Partners carry name /
// license state / status ONLY: no table in the schema holds a pharmacy's
// price or delivery ETA for a prescription, so the response has no price
// fields for the UI to invent from — quotes come from the pharmacy.
export async function GET() {
  const { identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const out = await withPg(async (client) => ({
    prescriptions: await listMyPrescriptions(client, identity),
    pharmacyPartners: await listPharmacyPartners(client),
    // Uploaded prescriptions (the customer's own vet wrote them) sit in
    // the same inbox, as their own list: their authorization chain is a
    // different shape from a platform Rx's VCPR provenance, and merging
    // the two would blur exactly the distinction the pharmacy reads.
    uploadedPrescriptions: identity.crmCustomerId
      ? await listMyUploadedPrescriptions(client, identity.crmCustomerId).catch(() => [])
      : [],
  }))
  return NextResponse.json({
    prescriptions: out?.prescriptions ?? [],
    pharmacyPartners: out?.pharmacyPartners ?? [],
    uploadedPrescriptions: out?.uploadedPrescriptions ?? [],
  })
}
