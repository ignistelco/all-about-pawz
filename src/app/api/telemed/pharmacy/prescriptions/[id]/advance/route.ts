import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import {
  advanceFulfillment,
  resolvePharmacyActor,
  rxSessionUser,
  type AdvanceAction,
} from "@/lib/telemedicine/prescriptions"
import { pharmacyActionAllowed } from "@/lib/telemedicine/action-gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/telemed/pharmacy/prescriptions/[id]/advance — the partner
// records fulfillment progression on a prescription routed to them
// (§6.4 status, §16.4 tracking): accept → ship (tracking number required,
// recorded as DATA — no carrier is called) → deliver (completes the Rx:
// status fulfilled). Every step is written to pharmacy_audit_log with
// the partner's identity.

const ACTIONS: AdvanceAction[] = ["accept", "ship", "deliver"]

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
    /* action validation below answers */
  }
  const action = String(body?.action || "") as AdvanceAction
  if (!ACTIONS.includes(action)) {
    return NextResponse.json(
      { error: "Action must be accept, ship, or deliver." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    const partner = await resolvePharmacyActor(client, user.authUserId)
    if (!partner) return { kind: "not_partner" as const }
    // §16.2 gate (action-gate.ts): dispensing work, HIPAA-strict —
    // native to the partner's staff accounts, revocable per user.
    if (!(await pharmacyActionAllowed(client, user.authUserId, "pharmacy.dispense"))) {
      return { kind: "gate_denied" as const }
    }
    const advanced = await advanceFulfillment(
      client,
      partner,
      user.authUserId ?? null,
      req,
      id,
      action,
      {
        trackingNumber: body?.trackingNumber ? String(body.trackingNumber).slice(0, 200) : null,
        pharmacyOrderId: body?.pharmacyOrderId ? String(body.pharmacyOrderId).slice(0, 200) : null,
      },
    )
    return { kind: "advanced" as const, advanced }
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
  const { advanced } = result
  if (!advanced.ok) {
    switch (advanced.error) {
      case "not_found":
        return NextResponse.json(
          { error: "That prescription isn't in your queue." },
          { status: 404 },
        )
      case "tracking_required":
        return NextResponse.json(
          { error: "A tracking number is required to mark a prescription shipped." },
          { status: 400 },
        )
      case "bad_transition":
        return NextResponse.json(
          {
            error: `This prescription can't move from its current state (${advanced.status} / ${advanced.pharmacyStatus ?? "no pharmacy status"}).`,
          },
          { status: 409 },
        )
    }
  }
  return NextResponse.json({ prescription: advanced.prescription })
}
