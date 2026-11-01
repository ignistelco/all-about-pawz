import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { writeTelemedAudit } from "@/lib/telemedicine/audit"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { telemedSession } from "@/lib/telemedicine/session"
import { fillUploadedPrescription } from "@/lib/telemedicine/vet-authorization"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/customer/telemedicine/prescriptions/[id]/fill — the
// customer's Fill click on an uploaded prescription in their inbox
// (Sunny, 2026-10-28).
//
// Fill is gated by the authorization chain: the prescription goes to
// the chosen pharmacy partner ONLY when the vet of record has approved
// it. On success the partner is notified through its queue — the
// 'fill_requested' state is what the partner queue reads — and the
// hand-off is written to the telemed audit log.
//
// Platform prescriptions (written by a platform vet in a consult) do
// not pass through here: they were authorized at write time under the
// vet's VCPR and are routed by sendPrescriptionToPharmacy; an id that
// names one gets an honest 409 saying so, never a fake fill.
// ============================================================================

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, identity } = await telemedSession()
  if (!identity?.crmCustomerId) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const body = (await req.json().catch(() => null)) as { pharmacyPartnerId?: string } | null
  const pharmacyPartnerId = String(body?.pharmacyPartnerId || "").trim()
  if (!pharmacyPartnerId) {
    return NextResponse.json({ error: "Choose the pharmacy to fill this prescription." }, { status: 400 })
  }

  const result = await withPg(async (client) => {
    const fill = await fillUploadedPrescription(client, {
      clientId: identity.crmCustomerId as string,
      rxId: id,
      pharmacyPartnerId,
    })
    if (!fill.ok) {
      // Distinguish "platform prescription" from "not yours / unknown":
      // a platform Rx id is a real prescription, just not this flow's.
      if (fill.status === 404) {
        const platform = await client.query(
          `SELECT id FROM clinical.prescriptions WHERE id = $1 LIMIT 1`,
          [id],
        ).catch(() => ({ rows: [] as any[] }))
        if (platform.rows[0]) {
          return {
            ok: false as const,
            status: 409,
            error:
              "This prescription was written by a platform veterinarian and is routed by them — it doesn’t need a separate fill request.",
          }
        }
      }
      return { ok: false as const, status: fill.status, error: fill.error }
    }
    await writeTelemedAudit(client, {
      tenantId: MASTER_TENANT(),
      actorId: (user as any)?.authUserId ?? identity.crmCustomerId,
      actorType: "pet_owner",
      action: "uploaded_rx.fill_requested",
      patientRef: fill.rx.petId,
      reason: null,
      details: {
        uploadedPrescriptionId: fill.rx.id,
        pharmacyPartnerId,
        pharmacyPartnerName: fill.rx.pharmacyPartnerName,
      },
    }).catch(() => {})
    return { ok: true as const, rx: fill.rx }
  })

  if (!result) return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ prescription: result.rx })
}
