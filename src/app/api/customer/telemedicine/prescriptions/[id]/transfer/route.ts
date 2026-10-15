import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { MASTER_TENANT, requestRxRouting } from "@/lib/telemedicine/customer"
import {
  patientRefForSession,
  requestIp,
  requestUserAgent,
  writePharmacyAudit,
} from "@/lib/telemedicine/audit"
import { telemedSession } from "@/lib/telemedicine/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/customer/telemedicine/prescriptions/[id]/transfer — §19.5 Rx
// transfer request. The request is recorded on the prescription's own
// pharmacy routing fields (pharmacy_status = 'transfer_requested',
// pharmacy_partner = the pharmacy the customer names) — prescriptions is
// the designed Rx store and has no separate request table. Ownership is
// enforced in SQL through the consult-session join: a customer can only
// ever touch an Rx written under THEIR consults.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { user, identity } = await telemedSession()
  if (!identity) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* a target pharmacy name is required below either way */
  }
  const target = String(body?.targetPharmacy || "").trim()
  if (target.length < 2) {
    return NextResponse.json(
      { error: "Name the pharmacy you want this prescription transferred to." },
      { status: 400 },
    )
  }
  const updated = await withPg(async (client) => {
    const u = await requestRxRouting(
      client,
      identity,
      id,
      "transfer_requested",
      target.slice(0, 200),
    )
    if (u) {
      // HIPAA-standard audit trail: the request is tagged with the
      // prescription's own id in pharmacy_audit_log (fail-soft).
      await writePharmacyAudit(client, {
        tenantId: MASTER_TENANT(),
        actorId: user?.authUserId ?? null,
        crmCustomerId: identity.crmCustomerId,
        actorType: "pet_owner",
        action: "prescription.transfer_requested",
        prescriptionId: id,
        patientRef: await patientRefForSession(client, MASTER_TENANT(), u.sessionId),
        reason: `transfer requested by pet_owner to "${target.slice(0, 200)}"`,
        ipAddress: requestIp(req),
        userAgent: requestUserAgent(req),
      })
    }
    return u
  })
  if (!updated) {
    return NextResponse.json(
      { error: "That prescription isn’t on your account." },
      { status: 404 },
    )
  }
  return NextResponse.json({ prescription: updated })
}
