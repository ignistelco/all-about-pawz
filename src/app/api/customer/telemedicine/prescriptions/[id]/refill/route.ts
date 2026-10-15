import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  listMyPrescriptions,
  MASTER_TENANT,
  requestRxRouting,
} from "@/lib/telemedicine/customer"
import {
  patientRefForSession,
  requestIp,
  requestUserAgent,
  writePharmacyAudit,
} from "@/lib/telemedicine/audit"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/customer/telemedicine/prescriptions/[id]/refill — §19.4
// reorder for a prescription: a refill request, recorded on the Rx's
// pharmacy routing state ('refill_requested') — only when the prescribing
// vet actually allowed refills (refills_allowed > 0, read from the real
// row). No refills on file → an honest refusal, never a fake order.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  const result = await withPg(async (client) => {
    const mine = await listMyPrescriptions(client, identity)
    const rx = mine.find((r) => r.id === id)
    if (!rx) return { error: "That prescription isn’t on your account.", status: 404 }
    if (rx.refillsAllowed <= 0) {
      return {
        error:
          "This prescription has no refills on file. Book a follow-up consult and the vet can write a new one.",
        status: 422,
      }
    }
    if (rx.status === "cancelled" || rx.status === "expired") {
      return {
        error: `This prescription is ${rx.status} and can’t be refilled.`,
        status: 422,
      }
    }
    const updated = await requestRxRouting(client, identity, id, "refill_requested", null)
    if (updated) {
      // HIPAA-standard audit trail: tagged with the prescription's own id
      // in pharmacy_audit_log (fail-soft — telemedicine/audit.ts).
      await writePharmacyAudit(client, {
        tenantId: MASTER_TENANT(),
        actorId: user?.authUserId ?? null,
        crmCustomerId: identity.crmCustomerId,
        actorType: "pet_owner",
        action: "prescription.refill_requested",
        prescriptionId: id,
        patientRef: await patientRefForSession(client, MASTER_TENANT(), updated.sessionId),
        reason: "refill requested by pet_owner",
        ipAddress: requestIp(req),
        userAgent: requestUserAgent(req),
      })
    }
    return updated
      ? { prescription: updated }
      : { error: "That prescription isn’t on your account.", status: 404 }
  })
  if (!result) {
    return NextResponse.json({ error: "Database unavailable." }, { status: 503 })
  }
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }
  return NextResponse.json({ prescription: result.prescription })
}
