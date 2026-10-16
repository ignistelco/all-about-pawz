import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  resolvePharmacyActor,
  rxSessionUser,
} from "@/lib/telemedicine/prescriptions"
import { verifyPrescriptionForFulfillment } from "@/lib/telemedicine/fulfillment"
import { pharmacyActionAllowed } from "@/lib/telemedicine/action-gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/pharmacy/prescriptions/[id]/verify — §16.3
// verification: the fulfillment partner records that they verified a
// prescription routed to them, before dispensing. The act is recorded
// on pharmacy_audit_log (the designed Rx-action store); the Rx's own
// lifecycle stays module 4's. Re-verifying returns the standing record.

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const { id } = await params
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* a note is optional */
  }
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    // §16.2 gate (action-gate.ts): dispensing work, HIPAA-strict —
    // native to the partner's staff accounts, revocable per user.
    if (!(await pharmacyActionAllowed(client, user.authUserId, "pharmacy.dispense"))) {
      return { kind: "gate_denied" as const }
    }
    const verified = await verifyPrescriptionForFulfillment(
      client,
      partner,
      user.authUserId ?? null,
      req,
      id,
      body?.note ? String(body.note) : null,
    )
    return { kind: "verified" as const, verified }
  })
  if (!result) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
  if (result.kind === "not_partner") {
    return NextResponse.json(
      { error: "This account is not the fulfillment partner pharmacy." },
      { status: 403 },
    )
  }
  if (result.kind === "gate_denied") {
    return NextResponse.json(
      { error: "Your account doesn't have the dispensing permission. An admin grants it in Settings → Users." },
      { status: 403 },
    )
  }
  const { verified } = result
  if (!verified.ok) {
    if (verified.error === "not_found") {
      return NextResponse.json(
        { error: "That prescription isn't in your queue." },
        { status: 404 },
      )
    }
    return NextResponse.json(
      {
        error: `This prescription can't be verified from its current state (${verified.status} / ${verified.pharmacyStatus ?? "no pharmacy status"}).`,
      },
      { status: 409 },
    )
  }
  return NextResponse.json({
    prescription: verified.prescription,
    verification: verified.verification,
    alreadyVerified: verified.alreadyVerified,
  })
}
